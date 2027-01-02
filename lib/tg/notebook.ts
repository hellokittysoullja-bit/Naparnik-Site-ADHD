import { randomUUID } from 'node:crypto'
import { after } from 'next/server'
import { momentOf, soonest } from './call'
import type { Drawer, Put } from './channel'
import { REACH, type Clock } from './clock'
import { callKey, merge3 } from './merge'
import { seal, unseal } from './seal'
import { freshHistory, HISTORY_TTL_MS, LINK_TTL_S, newUser, USER_TTL_S, type Call, type Claimed, type LinkPayload, type Store, type TgUser } from './store'

/**
 * Своя память бота (02.01, владелец: «полностью она наша… бесплатная, навсегда»): один зашифрованный файл в закрытом канале
 * владельца. Ни базы, ни чужого сервиса: файл можно скачать, а ключ к нему лежит в Vercel (lib/tg/seal.ts).
 *
 * Как устроено. Вся память — одна страница (Page). Сервер держит её у себя и сверяется с каналом одним коротким вопросом: метка
 * файла та же — значит, никто не писал. Правка сразу видна в памяти сервера, а в канал уходит следом, одной записью на всё, что
 * накопилось: человек получает ответ и не ждёт записи.
 *
 * Как не терять правки. Запереть файл на время записи Telegram не умеет, и два сервера могут написать поверх друг друга. Поэтому
 * каждая правка — действие, которое можно повторить, а на странице отмечено, докуда записаны действия каждого сервера (writers).
 * После записи сервер проверяет канал ещё раз: его отметки нет — запись перекрыли, и он повторяет свои действия поверх чужих.
 * Записи об одном человеке складываются (lib/tg/merge.ts). Последняя страховка — в самом письме будильника лежит копия обещания
 * (lib/tg/bell.ts): даже если память пропала, напоминание придёт.
 *
 * В канале два сообщения: сама память (его отдаёт getChat — закреплено последним) и запасная копия под ней, которая обновляется
 * раз в сутки. Память никогда не создаётся и не переписывается сама собой: нет файла — его заводит только страница подключения,
 * а файл, который не открылся или записан более новой версией сайта, бот не трогает.
 */
const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** столько не переспрашиваем канал: всё, что читает одно сообщение, — один вопрос Telegram */
const RECHECK = 1.5 * SECOND
/** правки копятся столько и уходят одной записью */
const GATHER = 400
/** между записями; одному чату Telegram разрешает около 20 в минуту */
const SPACING = 3 * SECOND
const HURRY = SECOND
const PER_MINUTE = 18
/** через столько проверяем, что нашу запись никто не перекрыл */
const VERIFY = 1.8 * SECOND
/** записанное помним ещё столько: пока может долететь чужая запись по старой странице */
const KEEP = MINUTE
/** столько после последней правки пробуем записать, если канал молчит или просит подождать */
const PATIENCE = 45 * SECOND
/** кто ждёт записи, ждёт не дольше: ему ещё успеть ответить, пока функцию не остановили (maxDuration = 60) */
const WAIT = 20 * SECOND
/** столько запрос держит сервер ради записи */
const HOLD = 50 * SECOND
/** другой сервер писал так недавно — значит, работает и сейчас */
const BUSY = 2 * MINUTE
/** что не открылось, снова пробуем не раньше */
const COOLING = 30 * SECOND
/** просроченное (не дошло, или ждало своей очереди) — ещё раз через столько */
export const LATER = 5 * MINUTE
/** плановый обход: вдруг чьё-то письмо не дошло */
const ROUND = 15 * MINUTE
/** двое зовут одного и того же человека: столько держится «я уже зову» */
const CLAIM = 30 * SECOND
/** взялся написать и за столько не отчитался: функция живёт не дольше минуты, значит, умерла на полуслове */
const DEAD = 65 * SECOND
/** отменённое обещание и обещание стёртого человека ещё могут лежать в письме будильника */
const GONE_FOR = 8 * DAY
const VERSION = 1

type Open = [by: string, at: number, calls: Call[]]
type Row = {
  u: TgUser
  /** когда написать */
  at?: number
  /** заведённые звонки: о чём (коротко) → на какое время */
  bells?: Record<string, number>
  /** о чём, какой сервер и когда взялся ему написать: двое об одном и том же не пишут */
  marks?: Record<string, [by: string, at: number]>
  /** кто, когда и о чём взялся написать и ещё не отчитался */
  open?: Open[]
  /** что и когда из обещанного убрано: пока живы старые письма будильника, оно не вернётся. Со знаком минус — вернули обратно */
  off?: Record<string, number>
  /** когда о человеке писали: полгода без единого обращения — и запись стирается */
  t: number
}
export type Page = {
  v: number
  /** номер записи: растёт с каждой */
  n: number
  at: number
  /** это запасная копия, а память — в сообщении main */
  copy?: true
  main?: number
  users: Record<string, Row>
  /** кто и когда стёр себя: старое письмо будильника его не вернёт */
  gone: Record<string, number>
  /** одноразовые коды; без p — уже прочитан */
  links: Record<string, { p?: LinkPayload; until: number }>
  /** чат 0 — связь только что сняли */
  devices: Record<string, [chat: number, at: number]>
  seen: Record<string, number>
  src: Record<string, number>
  /** докуда записаны действия каждого сервера */
  writers: Record<string, [seq: number, at: number]>
  /** asked — просили прозвенеть на пробу; rang — последний раз звонил; round — до какого времени заведены обходы */
  clock: { asked?: number; rang?: number; round?: number }
  /** паузы в Фокусе, которые человек уже снял: о них не зовём */
  dropped: Record<string, number>
  spare?: { m: number; at: number }
}

/**
 * empty — в канале ещё ничего нет; locked — файл закрыт другим ключом; broken — испорчен; newer — записан более новой версией
 * сайта; public — канал открытый; closed — бота туда не пускают
 */
export type Trouble = 'empty' | 'locked' | 'broken' | 'newer' | 'public' | 'closed'

/** lazy — ради неё одной в канал не пишем; saved — когда записали */
type Op = { seq: number; at: number; lazy: boolean; saved?: number; run: (p: Page) => void }

const blank = (now: number): Page => ({ v: VERSION, n: 0, at: now, users: {}, gone: {}, links: {}, devices: {}, seen: {}, src: {}, writers: {}, clock: {}, dropped: {} })

const keep = <T>(all: Record<string, T>, ok: (x: T) => boolean) => {
  for (const k of Object.keys(all)) if (!ok(all[k])) delete all[k]
}
const newest = <T>(all: Record<string, T>, max: number, at: (x: T) => number) => {
  const keys = Object.keys(all)
  if (keys.length > max) for (const k of keys.sort((a, b) => at(all[b]) - at(all[a])).slice(max)) delete all[k]
}

/** срок вышел — стираем при каждой записи: ничего не лежит дольше, чем мы обещаем на странице о данных */
function prune(p: Page, now: number) {
  for (const [id, row] of Object.entries(p.users)) {
    if (now - row.t > USER_TTL_S * SECOND) {
      delete p.users[id]
      continue
    }
    if (row.off) {
      const off = { ...row.off }
      keep(off, (at) => now - Math.abs(at) < GONE_FOR)
      row.off = some(off)
    }
    if (row.marks) {
      const marks = { ...row.marks }
      keep(marks, ([, at]) => now - at < 2 * CLAIM)
      row.marks = some(marks)
    }
    // с запасом: следующая запись может быть только через час с лишним, а разговор обещано хранить не дольше суток
    const next = now + 2 * HOUR
    if (row.u.history?.some((h) => next - h.at >= HISTORY_TTL_MS)) row.u = withHistory(row.u, next)
  }
  keep(p.devices, ([chat, at]) => now - at <= (chat ? USER_TTL_S * SECOND : HOUR))
  keep(p.links, (l) => l.until > now)
  keep(p.gone, (at) => now - at < GONE_FOR)
  keep(p.seen, (at) => now - at < HOUR)
  keep(p.dropped, (at) => now - at < HOUR)
  keep(p.writers, ([, at]) => now - at < HOUR)
  newest(p.seen, 300, (at) => at)
  newest(p.writers, 50, ([, at]) => at)
}

function withHistory(u: TgUser, now: number): TgUser {
  const { fresh } = freshHistory(u, now)
  const out = { ...u, history: fresh }
  if (!fresh.length) delete (out as TgUser).history
  return out
}

const WHEN = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const caption = (at: number, copy = false) =>
  `${copy ? 'Запасная копия памяти Напарника.' : 'Память Напарника.'} Не удаляй и не открепляй: здесь записано, кому и когда бот обещал написать. Файл зашифрован, прочитать его может только сам бот.\n\nОбновлено ${WHEN.format(at)} по Москве.`

/** функция сервера не засыпает, пока запись не дошла, но и не ждёт, пока её остановят. Вне запроса (тесты, стенд) держать нечего */
const holdRequest = (work: Promise<unknown>) => {
  try {
    after(async () => {
      let t: ReturnType<typeof setTimeout> | undefined
      await Promise.race([work, new Promise((done) => (t = setTimeout(done, HOLD)))])
      clearTimeout(t)
    })
  } catch {}
}

/** короткое имя звонка: те же обещания на то же время — тот же звонок */
const bellName = (what: string | number, calls: Call[]) => {
  let h = 0x811c9dc5
  for (const ch of `${what} ${calls.map(callKey).sort().join(' ')}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193)
  return (h >>> 0).toString(36)
}

/** это обещание в этот день: у ежедневного каждый раз свой */
const occasion = (c: Call) => `${callKey(c)}@${c.day}`
/** своё приглашение «в твой час», без обещания */
const OWN = 'own'
const some = <T>(all: Record<string, T>) => (Object.keys(all).length ? all : undefined)
const still = (open: Open[], ok: (o: Open) => boolean) => {
  const left = open.filter(ok)
  return left.length ? left : undefined
}

/** вернуть в список то, о чём написать не вышло; перенесённое на следующий день — на прежнее место */
function putBack(u: TgUser, calls: Call[]): TgUser {
  const keys = new Set(calls.map(callKey))
  return { ...u, promised: [...(u.promised ?? []).filter((c) => !keys.has(callKey(c))), ...calls] }
}

export class Notebook implements Store {
  /** этот сервер среди других: по нему страница помнит, что от него уже записано */
  private me = randomUUID().slice(0, 8)
  private page: Page | null = null
  private trouble: { what: Trouble; at: number } | null = null

  /** где лежит память: сообщение канала и метка файла в нём */
  private message?: number
  private tag?: string
  /** это сообщение завели мы сами и только что */
  private created?: number
  /** метки прежних версий: канал может ответить с опозданием */
  private past = new Set<string>()
  private checked = -Infinity
  private looking?: Promise<boolean>

  private seq = 0
  private ops: Op[] = []
  /** докуда надо записать и докуда записано */
  private wanted = 0
  private saved = 0
  private dirty = 0
  private hurry = false
  /** сколько ещё раз сверить записанное */
  private checks = 0
  private retryAt = 0
  private writes: number[] = []
  private waiters: { upto: number; ok: () => void; no: (e: Error) => void }[] = []
  private running = false
  private work: Promise<void> = Promise.resolve()
  /** когда была последняя правка */
  private touched = 0
  private wake?: () => void

  /** какой запись о человеке была, когда её прочитали: чтобы сложить с тем, что за это время записали другие */
  private bases = new WeakMap<TgUser, { base: TgUser | null; at: number }>()
  private locks = new Map<number, { token: string; until: number }>()

  constructor(
    private drawer: Drawer,
    private clock: Clock | null,
    private hold: (work: Promise<unknown>) => void = holdRequest,
  ) {}

  // ——— открыть и сверить ———

  /** null — память открыта; иначе — что мешает. Telegram не ответил вовсе — исключение: это пройдёт */
  async open(): Promise<Trouble | null> {
    if (!this.page && !(this.trouble && Date.now() - this.trouble.at < COOLING)) await this.fresh(0)
    return this.trouble?.what ?? null
  }
  /** страница в памяти сервера есть, даже если канал перестал отвечать */
  get loaded() {
    return this.page !== null
  }

  private async ready(maxAge = RECHECK): Promise<Page> {
    await this.fresh(maxAge)
    if (!this.page) throw new Error(`память бота: ${this.trouble?.what ?? 'нет'}`)
    // в прошлый раз так и не записалось: пробуем снова
    if (this.wanted > this.saved) this.kick()
    return this.page
  }

  /**
   * Страница, которую только что сверили. Кому писать, решаем только по ней: по старой мы позвали бы человека ещё раз о том, о чём
   * ему уже написал другой сервер. Канал молчит — исключение: письмо будильника придёт снова через минуту
   */
  private async sure(maxAge = RECHECK): Promise<Page> {
    if (!(await this.fresh(maxAge))) throw new Error('память бота: канал не отвечает')
    if (this.trouble) throw new Error(`память бота: ${this.trouble.what}`)
    return this.ready(Infinity)
  }

  /**
   * Сверить страницу с каналом, если сверяли раньше, чем maxAge назад. false — канал не ответил, но страница у нас есть:
   * отвечать по ней можно, писать поверх неё нельзя
   */
  private async fresh(maxAge = RECHECK): Promise<boolean> {
    const need = Date.now() - maxAge
    // чужую сверку ждём, но если она началась раньше, чем нам нужно, спрашиваем ещё раз
    for (let i = 0; i < 2 && (!this.page || this.checked < need); i++) {
      this.looking ??= this.look()
        .then(
          () => true,
          (e: unknown) => {
            if (!this.page) throw e
            console.error('[tg] память: сверка не вышла', e instanceof Error ? e.message : e)
            return false
          },
        )
        .finally(() => (this.looking = undefined))
      if (!(await this.looking)) return false
      if (this.trouble) break
    }
    return true
  }

  private fail(what: Trouble) {
    this.trouble = { what, at: Date.now() }
  }

  private async look(): Promise<void> {
    const started = Date.now()
    /** закреплённое не нами: сняли, чтобы увидеть, что под ним */
    const moved: number[] = []
    for (let i = 0; i < 8; i++) {
      const it = await this.drawer.look()
      if (it.kind === 'down') throw new Error(`канал не отвечает: ${it.why}`)
      if (it.kind === 'closed') return this.fail(it.why === 'public' ? 'public' : 'closed')
      if (it.kind === 'file' && (it.tag === this.tag || this.past.has(it.tag))) {
        this.checked = started
        this.trouble = null
        return
      }
      if (it.kind === 'file') {
        const raw = await this.drawer.fetch(it.file)
        if (!raw) throw new Error('файл памяти не скачался')
        const opened = unseal<Page>(raw)
        if (opened.ok && opened.data.v > VERSION) return this.fail('newer')
        if (opened.ok) {
          const { copy, main, ...page } = opened.data
          // память лежит новее (отправлена позже), а сверху не она: её открепили — возвращаем на место
          const ours = this.message ?? main
          if (ours && ours > it.message && (await this.drawer.pin(ours))) continue
          if (!copy) return this.accept(page, { message: it.message, tag: it.tag }, started)
          // её удалили, осталась запасная копия: заводим заново из того, что свежее
          if (!this.page || page.n > this.page.n) this.rebase({ ...page, spare: { m: it.message, at: page.at } })
          return this.recreate()
        }
        if (opened.why !== 'foreign') return this.fail(opened.why)
      }
      if (it.kind === 'none') {
        if (this.message && (await this.drawer.pin(this.message))) continue
        if (this.page) return this.recreate()
        break
      }
      await this.drawer.unpin(it.message)
      moved.push(it.message)
    }
    if (this.page) return
    // ничего нашего нет: возвращаем чужое закреплённым, как было
    for (const m of moved.reverse()) await this.drawer.pin(m)
    this.fail('empty')
  }

  private accept(p: Page, at: { message: number; tag: string }, checked: number) {
    // двое заводили память заново одновременно: осталась та, что сверху, свою лишнюю убираем
    if (this.created && this.created < at.message) void this.drawer.remove(this.created).catch(() => {})
    this.created = undefined
    this.rebase(p)
    this.move(at)
    this.checked = checked
    this.trouble = null
  }

  /** чужая страница стала основой: повторяем на ней то своё, чего на ней нет */
  private rebase(p: Page) {
    const stamp = p.writers[this.me]?.[0] ?? 0
    const now = Date.now()
    for (const o of this.ops) {
      if (o.seq <= stamp) o.saved ??= now
      else {
        o.run(p)
        o.saved = undefined
      }
    }
    this.page = p
    this.reached(this.ops.some((o) => o.seq > stamp && !o.lazy) ? stamp : this.seq)
    if (this.wanted > this.saved) this.kick()
  }

  /** в канале всё по это действие: кто ждал записи — дождался. Сюда приходят и после записи, и когда её нашли в канале сами */
  private reached(seq: number) {
    this.saved = seq
    if (this.wanted <= seq) this.hurry = false
    this.waiters = this.waiters.filter((w) => w.upto > seq || void w.ok())
  }

  private move(to: { message: number; tag: string }) {
    if (this.tag && this.tag !== to.tag) this.past.add(this.tag)
    if (this.past.size > 400) this.past = new Set([...this.past].slice(-200))
    this.message = to.message
    this.tag = to.tag
  }

  /** память из канала удалили, а у сервера она есть: кладём заново */
  private async recreate(): Promise<void> {
    const upto = this.seq
    // запасная копия помнит номер прежнего сообщения: её обновим сразу после этого
    const p = this.page!
    if (p.spare) p.spare = { ...p.spare, at: 0 }
    const r = await this.drawer.send(this.print(upto), caption(Date.now()))
    if (!r.ok) throw new Error(`память не легла в канал: ${r.why}`)
    await this.drawer.pin(r.message)
    this.created = r.message
    this.move(r)
    this.written(upto)
    this.checked = Date.now()
    this.trouble = null
    this.kick()
  }

  /**
   * Завести память. Только со страницы подключения (/api/tg/setup) и только если в канале дважды подряд ничего нашего не
   * нашлось: сбой связи не должен выглядеть как пустой канал
   */
  create(): Promise<Trouble | null> {
    this.creating ??= this.begin().finally(() => (this.creating = undefined))
    return this.creating
  }
  private creating?: Promise<Trouble | null>
  private async begin(): Promise<Trouble | null> {
    for (let i = 0; i < 2; i++) {
      this.trouble = null
      await this.fresh(0)
      const what = this.trouble as { what: Trouble } | null
      if (this.page || !what) return null
      if (what.what !== 'empty') return what.what
      if (!i) await new Promise((r) => setTimeout(r, VERIFY))
    }
    const now = Date.now()
    const page = blank(now)
    // запасная копия отправлена раньше, поэтому закреплённая сверху — сама память: Telegram отдаёт последнюю по дате
    const spare = await this.drawer.send(seal({ ...page, copy: true }), caption(now, true))
    if (!spare.ok) throw new Error(spare.why)
    page.spare = { m: spare.message, at: now }
    const main = await this.drawer.send(seal(page), caption(now))
    if (!main.ok) throw new Error(main.why)
    if (!(await this.drawer.pin(main.message)) || !(await this.drawer.pin(spare.message))) throw new Error('не закрепить')
    await this.drawer.edit(spare.message, seal({ ...page, copy: true, main: main.message }), caption(now, true))
    this.page = page
    this.move(main)
    this.checked = Date.now()
    this.trouble = null
    return null
  }

  // ——— действия и запись ———

  private act(run: (p: Page) => void, lazy = false) {
    const op: Op = { seq: ++this.seq, at: Date.now(), lazy, run }
    this.ops = [...this.ops.filter((o) => op.at - (o.saved ?? (o.lazy ? o.at : op.at)) < KEEP), op]
    run(this.page!)
    if (lazy) return
    this.touched = op.at
    if (this.wanted <= this.saved) this.dirty = op.at
    this.wanted = op.seq
    this.kick()
  }

  async flush(): Promise<void> {
    if (this.wanted <= this.saved) return
    const upto = this.wanted
    const done = new Promise<void>((ok, no) => {
      const late = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== me)
        no(new Error('канал не принимает запись'))
      }, WAIT)
      const me = {
        upto,
        ok: () => (clearTimeout(late), ok()),
        no: (e: Error) => (clearTimeout(late), no(e)),
      }
      this.waiters.push(me)
    })
    this.hurry = true
    this.wake?.()
    this.kick()
    await done
  }

  /** запись одна на весь сервер, но держит её каждый, кому она нужна: запрос, который её начал, может закончиться раньше */
  private kick() {
    if (!this.running) {
      this.running = true
      this.work = this.run()
    }
    this.hold(this.work)
  }

  /** не вышло: кто ждал — узнает, а сами действия останутся и уйдут со следующей записью */
  private give(e: Error) {
    console.error('[tg] память не записалась', e.message)
    for (const w of this.waiters.splice(0)) w.no(e)
  }

  private nap(ms: number) {
    return new Promise<void>((done) => {
      const t = setTimeout(done, ms)
      this.wake = () => {
        clearTimeout(t)
        done()
      }
    }).finally(() => (this.wake = undefined))
  }

  private delay(): number {
    const now = Date.now()
    this.writes = this.writes.filter((t) => now - t < MINUTE)
    const crowd = this.writes.length >= PER_MINUTE ? this.writes[this.writes.length - PER_MINUTE] + MINUTE : 0
    const last = this.writes.length ? this.writes[this.writes.length - 1] + (this.hurry ? HURRY : SPACING) : 0
    return Math.max(0, this.retryAt - now, crowd - now, last - now, this.hurry ? 0 : this.dirty + GATHER - now)
  }

  /** пишет, сверяет записанное и заканчивает. Один на весь сервер */
  private async run(): Promise<void> {
    /** с какого времени не выходит записать и какой раз подряд */
    let since = 0
    let failed = 0
    let blind = 0
    try {
      while (this.wanted > this.saved || this.checks) {
        if (this.wanted > this.saved) {
          const wait = this.delay()
          if (wait > 0) {
            await this.nap(wait)
            continue
          }
          const r = await this.write()
          if (r.ok) {
            since = failed = 0
            continue
          }
          since ||= Date.now()
          const pause = r.wait ? r.wait * SECOND : Math.min(8, 2 ** failed++) * SECOND
          if (this.trouble || Date.now() + pause - Math.max(since, this.touched) > PATIENCE) throw new Error(this.trouble?.what ?? r.why)
          this.retryAt = Date.now() + pause + Math.random() * 300
          continue
        }
        // вторая сверка — через три таких срока: чужая запись могла идти долго
        await this.nap((this.checks > 1 || !this.crowded() ? VERIFY : 3 * VERIFY) + blind * SECOND + Math.random() * 700)
        if (this.wanted > this.saved) continue
        // канал не ответил: запись могли перекрыть, а мы бы не узнали. Спрашиваем ещё
        if (!(await this.fresh(0).catch(() => false)) && ++blind < 6) continue
        blind = 0
        this.checks--
        if (!this.checks && this.wanted <= this.saved) await this.refreshSpare()
      }
    } catch (e) {
      this.give(e instanceof Error ? e : new Error(String(e)))
    } finally {
      // здесь же, а не по окончании обещания: правка, попавшая в этот промежуток, решила бы, что её запишут, и осталась бы навсегда
      this.running = false
    }
  }

  /** пишет ли сейчас в канал кто-то ещё */
  private crowded(): boolean {
    const now = Date.now()
    return Object.entries(this.page?.writers ?? {}).some(([who, [, at]]) => who !== this.me && now - at < BUSY)
  }

  private written(upto: number) {
    for (const o of this.ops) if (o.seq <= upto) o.saved ??= Date.now()
    this.checks = this.crowded() ? 2 : 1
    this.reached(Math.max(this.saved, upto))
  }

  /** страница, какой она ляжет в канал */
  private print(upto: number): Buffer {
    const p = this.page!
    const now = Date.now()
    prune(p, now)
    p.n += 1
    p.at = now
    p.writers[this.me] = [upto, now]
    return seal(p)
  }

  private async write(): Promise<{ ok: true } | { ok: false; why: string; wait?: number }> {
    // пишем только поверх свежего: за это время мог писать другой сервер, и старая страница стёрла бы его правки
    if (!(await this.fresh(0))) return { ok: false, why: 'канал не отвечает' }
    if (this.trouble) return { ok: false, why: this.trouble.what }
    if (this.wanted <= this.saved) return { ok: true }
    const upto = this.seq
    this.writes.push(Date.now())
    const r: Put = await this.drawer.edit(this.message!, this.print(upto), caption(Date.now()))
    if (!r.ok) {
      // сообщения нет: следующая попытка увидит это сама и положит память заново
      if (r.gone) this.checked = -Infinity
      return r
    }
    this.move(r)
    this.written(upto)
    this.checked = Date.now()
    return { ok: true }
  }

  /** Раз в сутки: запасная копия. Разговоров в ней нет: они живут не дольше суток */
  private async refreshSpare(): Promise<void> {
    const p = this.page
    const now = Date.now()
    if (!p || (p.spare && now - p.spare.at < DAY)) return
    const users = Object.fromEntries(Object.entries(p.users).map(([id, r]) => [id, { ...r, u: { ...r.u, history: undefined } }]))
    const body = (main: number) => seal({ ...p, users, copy: true, main, spare: undefined })
    const r: Put = p.spare ? await this.drawer.edit(p.spare.m, body(this.message!), caption(now, true)) : { ok: false, why: 'копии нет', gone: true }
    if (r.ok) return this.act((q) => void (q.spare = { m: r.message, at: now }))
    if (!r.gone) return
    // копию удалили. Новая окажется новее самой памяти, а сверху должна остаться память: кладём обе заново, по порядку
    const spare = await this.drawer.send(body(0), caption(now, true))
    if (!spare.ok) return
    this.act((q) => void (q.spare = { m: spare.message, at: now }))
    const old = this.message!
    await this.recreate()
    await this.drawer.pin(spare.message)
    await this.drawer.edit(spare.message, body(this.message!), caption(now, true))
    this.act((q) => void (q.spare = { m: spare.message, at: now }))
    await this.drawer.unpin(old)
    // прежнюю удалить можно не всегда (боту — только двое суток), поэтому сперва опустошаем
    await this.drawer.edit(old, seal({ ...blank(now), copy: true, main: this.message }), 'Прежний файл памяти Напарника, уже пустой. Можно удалить.')
    await this.drawer.remove(old)
  }

  /** дождаться, пока всё ляжет в канал. Не легло — действия останутся и уйдут со следующей записью */
  async settle(): Promise<void> {
    await this.flush().catch(() => {})
  }

  // ——— память бота ———

  async getUser(id: number) {
    const p = await this.ready()
    const row = p.users[id]
    if (!row) return null
    const u = structuredClone(withHistory(row.u, Date.now()))
    this.bases.set(u, { base: row.u, at: Date.now() })
    return u
  }

  async saveUser(u: TgUser) {
    await this.ready(Infinity)
    const now = Date.now()
    const known = this.bases.get(u)
    const mine = JSON.parse(JSON.stringify(withHistory(u, now))) as TgUser
    // записи не было, когда мы её спросили. Могла появиться с тех пор на другом сервере: тогда наши отличия — от пустой
    const base = known ? known.base : newUser(u.id, u.createdAt)
    const since = known?.at ?? now
    this.bases.set(u, { base: mine, at: known?.at === Infinity ? Infinity : now })
    const kept = new Set((mine.promised ?? []).map(callKey))
    const taken = (base?.promised ?? []).map(callKey).filter((k) => !kept.has(k))
    /** добавлено или возвращено: написать об этом снова может любой сервер */
    const had = new Set((base?.promised ?? []).map(occasion))
    const back = (mine.promised ?? []).map(occasion).filter((k) => !had.has(k))
    this.act((q) => {
      const row = q.users[u.id]
      // человек стёр себя уже после того, как мы его прочитали: не возвращаем
      if (since === Infinity || (!row && (q.gone[u.id] ?? 0) > since)) return
      const off = { ...row?.off }
      const merged =
        !row || row.u === base
          ? mine
          : merge3(base, mine, row.u, { older: now < row.t, removed: (c) => (off[callKey(c)] ?? 0) > now, returned: (c) => -(off[callKey(c)] ?? 0) > now })
      for (const k of taken) if (Math.abs(off[k] ?? 0) <= now) off[k] = now
      // в списке, а отмечено убранным — вернули нарочно: сообщение не ушло. Судим по сложенному: своя запись могла быть старой
      for (const k of (merged.promised ?? []).map(callKey)) if (off[k] > 0) off[k] = -Math.max(now, off[k])
      const marks = { ...row?.marks }
      for (const k of back) if (marks[k]?.[1] <= now) delete marks[k]
      // сложилось из двух записей: ближайшее из обещанного не должно остаться без срока. Лишний звонок никого не разбудит
      const near = merged === mine || merged.stopped || merged.quiet ? null : soonest(merged)
      const at = near === null ? row?.at : Math.min(near, row?.at ?? near)
      q.users[u.id] = { ...row, u: merged, at, off: some(off), marks: some(marks), t: Math.max(now, row?.t ?? 0) }
      if (u.device && q.devices[u.device]?.[0] === u.id) q.devices[u.device] = [u.id, now]
    })
  }

  async deleteUser(u: TgUser) {
    await this.ready(Infinity)
    const now = Date.now()
    this.bases.set(u, { base: null, at: Infinity })
    this.act((q) => {
      // написал заново уже после этого: новая запись ни при чём
      if ((q.users[u.id]?.u.createdAt ?? 0) > now) return
      delete q.users[u.id]
      q.gone[u.id] = now
      // связь устройства стираем, только если она ведёт на этот чат: устройство могли привязать к другому
      if (u.device && q.devices[u.device]?.[0] === u.id) q.devices[u.device] = [0, now]
      // и из запасной копии тоже, не дожидаясь завтрашнего дня
      if (q.spare) q.spare = { ...q.spare, at: 0 }
    })
  }

  async schedule(id: number, at: number | null) {
    const p = await this.ready(Infinity)
    const was = p.users[id]?.at
    this.act((q) => {
      const row = q.users[id]
      if (!row) return
      // за это время срок поменяли и там: берём ближайший, лишний звонок никого не разбудит
      const both = row.at !== was && row.at !== undefined
      const next = at === null ? (both ? row.at : undefined) : both ? Math.min(at, row.at!) : at
      q.users[id] = { ...row, at: next }
    })
    if (at !== null) await this.arm(id)
  }

  async claim(id: number, calls: Call[], own: boolean): Promise<Claimed> {
    await this.ready(Infinity)
    const now = Date.now()
    const what = structuredClone(calls)
    this.act((q) => {
      const row = q.users[id]
      if (!row) return
      const [marks, off] = [{ ...row.marks }, { ...row.off }]
      const taken = (k: string) => marks[k] !== undefined && marks[k][0] !== this.me && Math.abs(now - marks[k][1]) < CLAIM
      const free = what.filter((c) => !taken(occasion(c)))
      for (const c of what) {
        const k = occasion(c)
        if (free.includes(c)) marks[k] = [this.me, now]
        // зовёт другой — и вычеркнул тоже он. Не выйдет у него — он же и вернёт, и наша отметка ему не помешает
        else if (off[callKey(c)] > marks[k][1]) off[callKey(c)] = marks[k][1]
      }
      if (own && !taken(OWN)) marks[OWN] = [this.me, now]
      q.users[id] = { ...row, marks, off: some(off), open: free.length ? [...(row.open ?? []), [this.me, now, free]] : row.open }
    })
    const mine = this.seq
    await this.flush()
    // Отметка что-то значит, только когда её видят остальные. Другой сервер мог записать своё поверх, не видев её: тогда ставим
    // ещё раз и смотрим снова, чьи отметки остались. Канал молчит — пишем человеку всё равно: два одинаковых напоминания лучше,
    // чем ни одного
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, VERIFY))
      if ((await this.fresh(0)) && this.saved >= mine) break
      if (!(await this.flush().then(() => true, () => false))) break
    }
    const row = this.page?.users[id]
    const ours = (k: string) => row !== undefined && (row.marks?.[k]?.[0] ?? this.me) === this.me
    return { calls: calls.filter((c) => ours(occasion(c))), own: own && ours(OWN) }
  }

  async called(id: number) {
    await this.ready(Infinity)
    this.act((q) => {
      const row = q.users[id]
      if (row?.open) q.users[id] = { ...row, open: still(row.open, (o) => o[0] !== this.me) }
    })
  }

  /** Сервер взялся написать и умер на полуслове: обещанное — обратно в список, ему ещё звать. Дважды лучше, чем ни разу */
  private revive(id: string, now: number) {
    const at = Date.now()
    const dead = this.page!.users[id].open!.filter((o) => at - o[1] > DEAD)
    this.act((q) => {
      const row = q.users[id]
      const mine = row?.open?.filter((o) => dead.some((d) => d[0] === o[0] && d[1] === o[1]))
      if (!row || !mine?.length) return
      const [marks, off] = [{ ...row.marks }, { ...row.off }]
      // пока никто не звал, человек мог и сам это отменить
      const left = mine.flatMap(([, since, calls]) => calls.filter((c) => (off[callKey(c)] ?? 0) <= since))
      for (const c of left) {
        off[callKey(c)] = -at
        delete marks[occasion(c)]
      }
      const u = left.length ? putBack(row.u, left) : row.u
      q.users[id] = { ...row, u, marks: some(marks), off: some(off), open: still(row.open!, (o) => !mine.includes(o)), at: left.length && !u.stopped && !u.quiet ? now : row.at }
    })
  }

  async due(now: number, limit: number) {
    const p = await this.sure()
    for (const [id, r] of Object.entries(p.users)) if (r.open?.some(([, at]) => Date.now() - at > DEAD)) this.revive(id, now)
    return Object.entries(this.page!.users)
      .filter(([, r]) => r.at !== undefined && r.at <= now)
      .sort((a, b) => a[1].at! - b[1].at!)
      .slice(0, limit)
      .map(([id]) => Number(id))
  }

  async countSource(tag: string) {
    await this.ready(Infinity)
    this.act((q) => void (q.src[tag] = (q.src[tag] ?? 0) + 1))
  }

  async putLink(code: string, payload: LinkPayload) {
    await this.ready(Infinity)
    const until = Date.now() + LINK_TTL_S * SECOND
    this.act((q) => void (q.links[code] ??= { p: payload, until }))
    // сейчас человек откроет бота, и код может прочитать другой сервер
    await this.flush()
  }
  async takeLink(code: string) {
    const hit = (await this.ready()).links[code] ?? (await this.ready(0)).links[code]
    if (!hit?.p || hit.until <= Date.now()) return null
    this.act((q) => void (q.links[code] = { until: hit.until }))
    return hit.p
  }
  async bindDevice(device: string, chatId: number | null) {
    await this.ready(Infinity)
    const now = Date.now()
    this.act((q) => {
      if ((q.devices[device]?.[1] ?? 0) <= now) q.devices[device] = [chatId ?? 0, now]
    })
  }
  async chatOfDevice(device: string) {
    return (await this.ready()).devices[device]?.[0] || null
  }
  async seen(updateId: number) {
    const p = await this.ready()
    if (updateId in p.seen) return true
    const now = Date.now()
    // уедет вместе с первой настоящей правкой: ради одной отметки в канал не пишем
    this.act((q) => void (q.seen[updateId] = now), true)
    return false
  }
  /** очередь внутри этого сервера; на разных серверах записи об одном человеке складываются */
  async lock(id: number, ttlMs: number) {
    const held = this.locks.get(id)
    if (held && held.until > Date.now()) return null
    const token = randomUUID()
    this.locks.set(id, { token, until: Date.now() + ttlMs })
    return token
  }
  async unlock(id: number, token: string) {
    if (this.locks.get(id)?.token === token) this.locks.delete(id)
  }

  // ——— будильник ———

  /**
   * Завести звонки на всё, что человеку обещано, а не только на ближайшее. В письме — копия самих обещаний: пока страница не легла
   * в канал, она у нас одна, а письмо уже в очереди хостинга, и вместе они не пропадут. true — что-то заводили
   */
  private async arm(id: number): Promise<boolean> {
    const row = this.page?.users[id]
    if (!this.clock || !row) return false
    const now = Date.now()
    const { u, open } = row
    const set = Object.values(row.bells ?? {}).filter((t) => t > now)
    const rings: { at: number; name: string; p: Call[] }[] = []
    const add = (t: number, p: Call[], what: string | number = t) => rings.push({ at: t, name: bellName(what, p), p })
    // другой сервер взялся написать и пока не отчитался: заглянем, когда будет ясно, что он умер (revive)
    for (const [by, at] of open ?? []) if (by !== this.me) add(at + DEAD + SECOND, [])
    if (row.at !== undefined) this.needed(now, row.at, u, set, add)
    const fresh = rings.filter((r) => r.at > now && !((row.bells?.[r.name] ?? 0) > now))
    if (!fresh.length) return false
    const rung = await Promise.all(
      fresh.map(async (r) => ((await this.clock!.ring(r.at, { k: 'ring', at: r.at, c: id, ...(r.p.length ? { z: u.tz, p: r.p } : {}) }, `ring:${id}:${r.at}:${r.name}`)) ? r : null)),
    )
    const ok = rung.filter((r) => r !== null)
    if (ok.length) {
      this.act((q) => {
        const it = q.users[id]
        if (it) q.users[id] = { ...it, bells: Object.fromEntries([...Object.entries(it.bells ?? {}).filter(([, t]) => t > now), ...ok.map((r) => [r.name, r.at])]) }
      }, true)
    }
    return ok.length > 0
  }

  /** какие звонки нужны этому человеку: at — когда писать, set — какие уже заведены */
  private needed(now: number, at: number, u: TgUser, set: number[], add: (t: number, p: Call[], what?: string) => void) {
    const times = new Map<number, Call[]>(at > now && at - now <= REACH ? [[at, []]] : [])
    /** дальше недели очередь не берёт: позвонит раньше, и тогда заведём снова */
    const far: Call[] = []
    for (const c of u.promised ?? []) {
      const t = momentOf(c, u)
      if (t - now > REACH) far.push(c)
      else if (t > now) times.set(t, [...(times.get(t) ?? []), c])
    }
    for (const [t, p] of times) add(t, p)
    if (far.length) add(now + REACH, far, 'far')
    else if (at - now > REACH && !set.some((t) => t < at)) add(now + REACH, [], 'far')
    // просрочено (не дошло или ждёт своей очереди): ещё раз через пять минут
    if (at <= now && !set.some((t) => t <= now + LATER)) add(now + LATER, [])
  }

  /**
   * Завести всё, что не заведено: следующий обход и звонок каждому, у кого его нет на нужное время (очередь не приняла, память
   * вернули из копии, срок дальше недели). seen — время звонка, который сейчас идёт
   */
  async rearm(seen = 0, limit = 50): Promise<void> {
    const p = await this.ready()
    await this.plan(seen)
    const all = Object.entries(p.users).filter(([, r]) => r.at !== undefined || r.open)
    for (const [id] of all.sort((a, b) => (a[1].at ?? 0) - (b[1].at ?? 0))) if ((await this.arm(Number(id))) && --limit <= 0) return
  }

  /**
   * Плановый обход: каждый заводит следующий, и всегда заведены два вперёд — одно потерянное письмо цепочку не рвёт. Порвалась
   * совсем — её продолжит любой звонок или первый, кто напишет боту или откроет сайт (clockWorks)
   */
  private async plan(seen = 0): Promise<void> {
    if (!this.clock) return
    const next = (Math.floor(Math.max(Date.now(), seen) / ROUND) + 1) * ROUND
    for (let at = Math.max(next, (this.page?.clock.round ?? 0) + ROUND); at <= next + ROUND; at += ROUND) {
      if (!(await this.clock.ring(at, { k: 'round', at }, `round:${at}`))) return
      const upto = at
      this.act((q) => void (q.clock = { ...q.clock, round: Math.max(upto, q.clock.round ?? 0) }), true)
    }
  }

  /** будильник прозвенел — значит, работает: об этом помним сутки, а записываем не чаще раза в час */
  async heard(): Promise<void> {
    const p = await this.ready()
    const now = Date.now()
    if (now - (p.clock.rang ?? 0) > HOUR) this.act((q) => void (q.clock = { ...q.clock, rang: Math.max(now, q.clock.rang ?? 0) }))
  }

  /** Звонил ли будильник за последние сутки. Нет — просим его прозвенеть сейчас, а до тех пор ничего не обещаем */
  async clockWorks(): Promise<boolean> {
    if (!this.clock) return false
    const silent = async (maxAge?: number) => Date.now() - ((await this.ready(maxAge)).clock.rang ?? 0)
    // обходы идут раз в четверть часа, а отмечаемся раз в час: молчит дольше — обходы оборвались
    const late = HOUR + 2 * ROUND
    if ((await silent(MINUTE)) < late) return true
    const ms = await silent()
    if (ms >= late) await this.plan()
    if (ms < DAY) return true
    await this.askClock()
    return false
  }
  async askClock(every = 5 * MINUTE): Promise<boolean> {
    const p = await this.ready()
    const now = Date.now()
    if (!this.clock || now - (p.clock.asked ?? 0) < every) return Boolean(this.clock)
    const ok = await this.clock.ring(now, { k: 'test', at: now }, `test:${now}`)
    if (ok) this.act((q) => void (q.clock = { ...q.clock, asked: now }))
    return ok
  }

  /** Пауза в Фокусе: позвать через столько; вернёт номер, по которому звонок можно снять */
  async pause(call: { chat: number; app: boolean }, inMs: number): Promise<string | null> {
    if (!this.clock) return null
    const id = randomUUID()
    const at = Date.now() + inMs
    return (await this.clock.ring(at, { k: 'pause', at, id, c: call.chat, app: call.app }, `pause:${id}`)) ? id : null
  }
  async dropPause(id: string): Promise<void> {
    await this.ready(Infinity)
    const now = Date.now()
    this.act((q) => void (q.dropped[id] = now))
  }
  /** продолжил раньше — не зовём */
  async pauseDropped(id: string): Promise<boolean> {
    return id in (await this.sure(0)).dropped
  }

  /** Какие из этих обещаний память потеряла: их нет ни в списке, ни среди убранных, и человек с тех пор себя не стирал */
  async lost(id: number, calls: Call[]): Promise<Call[]> {
    const p = await this.sure(0)
    const row = p.users[id]
    const known = new Set([...(row?.u.promised ?? []).map(callKey), ...Object.keys(row?.off ?? {})])
    return calls.filter((c) => c.made > (p.gone[id] ?? 0) && !known.has(callKey(c)))
  }

  /** вся память целиком: чтобы переехать в другую базу */
  async everything(): Promise<Page> {
    return structuredClone(await this.ready(0))
  }
}
