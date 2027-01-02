import { applyPlan, handleUpdate, reschedule, tick, type CatReply, type Deps } from '@/lib/tg/bot'
import { clockText, everyText, momentOf, onWhen, soonest, toTheMinute } from '@/lib/tg/call'
import { MemoryStore, type Call, type TgUser } from '@/lib/tg/store'
import { wallAt, wallKey } from '@/lib/plan-when'
import { ASKS, HUSHES, MOVES, NOT_MOVES, PENDINGS } from '../fixtures/remind'

/**
 * Робот разговаривает с ботом наугад: просит напомнить, передумывает, жмёт кнопки, пропадает на неделю, присылает план с
 * сайта. После каждого хода и каждой рассылки сверяет слова бота с его расписанием. Так 30.12 нашлись ошибки, которых не
 * видно в отдельных примерах: план на 22:00 становился ежедневным зовом в 22:00, ответ на старый вопрос стирал новый план.
 *
 * Что проверяется: сказанные день и час стоят в расписании; обещанное приходит вовремя, один раз и не пропадает молча;
 * ночью приходит только то, о чём просили на этот час; своё приглашение — не чаще раза в день и с 9 до 21.
 */
const MIN = 60_000
const HOUR = 60 * MIN
const QUARTER = 15 * MIN
const first = (table: string) => table.trim().split('\n').map((row) => row.split(' | ')[0])
const asks = first(ASKS)
const hushes = first(HUSHES)
const pendings = first(PENDINGS)
const moves = first(MOVES)
const chat = first(NOT_MOVES)
const ANSWERS = [
  '10', 'в 12', 'в 15:30', 'завтра', 'в пятницу', 'завтра в 11', 'вечером', 'нет, лучше в 13', 'и ещё в 18', 'в 10 и в 20', '5 января', 'через час', 'отмена', 'не надо', 'спасибо', 'не знаю',
  'таблетки', 'про врача завтра', 'в 3 ночи', 'в 25', 'каждый день', 'каждый день в 10 и в 20', 'напоминай каждый день в 9 и в 21', 'по субботам', 'в 7', 'в 22', 'напомни в 22', 'напомни попозже', 'ну ладно',
  'позвонить маме', 'помыть посуду', 'мне плохо',
]
const COMMANDS = ['/remind', '/pause', '/stop', '/time', '/step', '/help', '/start', '/tone', 'стоп']
const BUTTONS = ['rm:9', 'rm:13', 'rm:19', 'rm:own', 'rm:none', 'skip', 'skip:22:0', 'skip:10:15', 'pause', 'stop', 'nx', 'tone:soft', 'sp:study', 'dc:1', 'dc:2', 'dc:5', 'dc:99', 'mv:1', 'mv:2', 'mv:5', 'mv:99']
/** план с сайта */
const SITE = [{ firstStep: 'Открыть файл', startTime: 'завтра в 10' }, { firstStep: 'Открыть файл', startTime: '8:00' }, { firstStep: 'Собрать сумку', startTime: 'вечером' }, { firstStep: 'Собрать сумку' }, { firstStep: 'Налоги', startTime: '15.11 в 18:00' }, { firstStep: 'Налоги', startTime: '22:30' }]
/** о чём кот договорился в разговоре */
const TALKS: Record<string, CatReply> = {
  'давай завтра в десять откроем отчёт': { text: '', plan: { task: 'Отчёт', firstStep: 'Открыть отчёт', startTime: 'завтра в 10' } },
  'запиши план на отчёт': { text: '', plan: { task: 'Отчёт', firstStep: 'Открыть отчёт' } },
  'давай вечером про стирку': { text: '', plan: { task: 'Стирка', firstStep: 'Собрать бельё', startTime: 'вечером' } },
  'поехали': { text: 'Погнали.', startFocus: { firstStep: 'Открыть отчёт' } },
}
const WAITS = [15, 30, 60, 180, 600, 1440, 2880, 10_080]

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), s | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const DAY_WORD = /(?<!\p{L})(?:сегодня|завтра|послезавтра|кажд(?:ый|ую|ое) \p{L}+|во? (?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)|\d{1,2} (?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря))(?!\p{L})/gu
/** где бот говорит не о том, когда позовёт: примеры, шаг в кавычках, вопрос про пояс, то, что уже прошло, срок паузы */
const ASIDE = /«[^»]*»|[Нн]апример[^.?!]*[.?!]?|Сколько у тебя[^.]*\.|Понял, время[^.]*\.|Время, которое сегодня уже прошло[^.]*\.|Сегодня уже поздно[^.]*\.|Это время сегодня[^.]*\.|Пауза до[^.]*\.|(?:буду|буду звать тебя) раз в день[^.?]*[.?]|[Кк]аждый день звать не буду\./g

/** Один разговор. Ошибка — с номером зерна и последними ходами; log — весь разговор */
export async function chatWithBot(seed: number, turns = 40): Promise<string[]> {
  const rand = rng(seed)
  const pick = <T,>(all: readonly T[]) => all[Math.floor(rand() * all.length)]
  const store = new MemoryStore()
  let now = Date.parse('2026-11-03T00:00:00+03:00') + Math.floor(rand() * 96) * QUARTER + Math.floor(rand() * 14) * MIN
  let sent: { text: string; keys: string[] }[] = []
  let id = 0
  store.now = () => now
  const deps: Deps = {
    store,
    now: () => now,
    site: 'https://x',
    sign: (v) => v,
    wait: async () => {},
    breakdown: async (task) => ({ steps: [`Начать: ${task}`, 'Дальше'], fallback: false }),
    converse: async (_u, text) => TALKS[text] ?? null,
    send: async (method, body) => {
      if (method !== 'sendMessage') return true
      const rows = (body.reply_markup as { inline_keyboard?: { callback_data?: string }[][] } | undefined)?.inline_keyboard ?? []
      sent.push({ text: String(body.text), keys: rows.flat().flatMap((b) => b.callback_data ?? []) })
      return { message_id: ++id }
    },
  }
  const log: string[] = []
  const fail = (why: string): never => {
    throw new Error(`${why}\n  зерно ${seed}\n${log.slice(-14).join('\n')}`)
  }
  const user = async () => (await store.getUser(1)) ?? null
  const line = (text: string) => text.replace(/\n+/g, ' / ')
  const show = (u: TgUser | null) => (u?.promised ?? []).map((c) => `#${c.id} ${c.day.slice(5)} ${clockText(c.hour, c.minute)}${c.every ? `/${c.every}` : ''}${c.held ? '⏸' : ''} «${c.step}»`).join('; ')
  let last = { text: '', keys: [] as string[] }
  const invited = new Set<string>()

  /** рассылка приходит раз в четверть часа, а свой будильник (память в канале) — ещё и ровно в назначенную минуту */
  const wait = async (minutes: number) => {
    const end = now + minutes * MIN
    while (now < end) {
      const at = store.dueAt.get(1)
      const bell = toTheMinute() && at && at > now ? at : Infinity
      now = Math.min(end, bell, Math.floor(now / QUARTER) * QUARTER + QUARTER)
      if (now % QUARTER && now !== bell) return
      const u = await user()
      const had = sent.length
      const due = u && !u.stopped && !u.quiet ? (u.promised ?? []).filter((c) => momentOf(c, u) <= now) : []
      await tick(deps)
      const came = sent.slice(had)
      const after = await user()
      if (!u || !after) continue
      const wall = wallAt(now, u.tz)
      const hour = wall.getUTCHours()
      const night = hour < 9 || hour >= 22
      for (const m of came) {
        log.push(`     ${wall.toISOString().slice(0, 16)} ПРИШЛО: ${line(m.text)}`)
        const step = /«([\s\S]+)»/.exec(m.text)?.[1]
        if (/замолчу/i.test(m.text) || due.some((c) => c.step === step || (!step && !c.step))) continue
        const day = wallKey(wall)
        if (invited.has(day)) fail(`второе приглашение за день: ${m.text}`)
        invited.add(day)
        if (hour < 9 || hour > 21) fail(`приглашение в ${hour} часов`)
      }
      // обещанное, чей час настал: пришло, перенеслось на свой следующий раз или ждёт утра
      const stuck = (after.promised ?? []).filter((c) => due.some((x) => x.id === c.id) && momentOf(c, after) <= now)
      if (!night && due.length <= 5 && stuck.length) fail(`не пришло вовремя: ${stuck.map((c) => c.step)}`)
      for (const c of stuck) if (now - momentOf(c, after) < HOUR && due.length <= 5) fail(`на этот час просили сами, а оно не пришло: ${c.step} в ${c.hour}`)
      for (const c of u.promised ?? []) if (!due.includes(c) && !(after.promised ?? []).some((x) => x.id === c.id)) fail(`пропало раньше срока: #${c.id} «${c.step}»`)
      for (const c of due) if (!stuck.some((s) => s.id === c.id) && !came.some((m) => m.text.includes(c.step))) fail(`вычеркнуто, но не сказано: «${c.step}»`)
      if (!night && (store.dueAt.get(1) ?? null) !== soonest(after)) fail('после рассылки в расписании не ближайшее')
    }
  }

  for (let i = 0; i < turns; i++) {
    const before = await user()
    sent = []
    const roll = rand()
    const act =
      roll < 0.2 ? `> ${pick(asks)}` : roll < 0.3 ? `> ${pick(moves)}` : roll < 0.31 ? `> ${pick(chat)}` : roll < 0.38 ? `> ${pick(ANSWERS)}` : roll < 0.41 ? `> ${pick(hushes)}` : roll < 0.43 ? `> ${pick(pendings)}` : roll < 0.47 ? `> ${pick(Object.keys(TALKS))}` : roll < 0.53 ? `> ${pick(COMMANDS)}`
        : roll < 0.67 ? `* ${last.keys.length && rand() < 0.7 ? pick(last.keys) : pick(BUTTONS)}` : roll < 0.73 ? `site ${JSON.stringify(pick(SITE))}` : `+ ${pick(WAITS)}`
    log.push(`${new Date(now + 3 * HOUR).toISOString().slice(0, 16)}  ${act}`)
    const rest = act.slice(act.indexOf(' ') + 1)
    const waiting = act.startsWith('+')
    if (waiting) await wait(Number(rest))
    else if (act.startsWith('>')) await handleUpdate({ message: { chat: { id: 1, type: 'private' }, text: rest } } as never, deps)
    else if (act.startsWith('*')) await handleUpdate({ callback_query: { id: 'q', data: rest, message: { chat: { id: 1 }, message_id: 1, text: last.text } } } as never, deps)
    else if (before) {
      applyPlan(before, JSON.parse(rest), { now, resume: false })
      await reschedule(deps, before)
    }

    const u = await user()
    if (!waiting) for (const m of sent) log.push(`     БОТ: ${line(m.text)}`)
    log.push(`     → ${show(u)}${u?.hour != null ? ` | раз в день ${clockText(u.hour, u.minute)}` : ''}${u?.awaiting ? ` | жду ${u.awaiting}` : ''}`)
    if (sent.length) last = sent.at(-1)!
    if (!u || waiting) continue
    // час «раз в день» выбран заново — сегодня можно позвать ещё раз
    if (u.hour !== before?.hour || act.startsWith('* rm:')) invited.clear()

    if ((store.dueAt.get(1) ?? null) !== soonest(u)) fail('в расписании не ближайшее из обещанного')
    const calls = u.promised ?? []
    if (calls.length > 30) fail('больше тридцати')
    for (const c of calls) if (!u.stopped && !u.quiet && c.made === now && momentOf(c, u) <= now) fail(`обещано в прошлое: ${show({ ...u, promised: [c] })}`)

    const said = sent.map((m) => m.text).join('\n')
    const told = said.replace(ASIDE, ' ')
    if (/(?<!\p{L})(?:напомню|напишу|напоминать|позову|звать|писать)(?!\p{L})/iu.test(told) && !/не позову|не напомню|не пишу/i.test(told)) {
      const day = (ms: number) => onWhen(wallKey(wallAt(ms, u.tz)), now, u.tz)
      const times = new Set([...calls.map((c) => clockText(c.hour, c.minute)), ...(u.hour != null ? [clockText(u.hour, u.minute)] : [])])
      const days = new Set([
        ...calls.flatMap((c) => [day(momentOf(c, u)), onWhen(c.day, now, u.tz), ...(c.every ? [everyText(c.every, c.day)] : [])]),
        ...(u.hour != null ? ['каждый день', ...(u.next !== undefined ? [day(u.next)] : []), ...(u.callFrom ? [onWhen(u.callFrom, now, u.tz)] : [])] : []),
      ])
      for (const [t] of told.matchAll(/(?<!\d)\d{1,2}:\d{2}(?!\d)/g)) if (!times.has(t)) fail(`сказано «${t}», а стоит ${[...times]}: ${said}`)
      for (const [d] of told.matchAll(DAY_WORD)) if (!days.has(d)) fail(`сказано «${d}», а стоит ${[...days]}: ${said}`)
    }
    const kept = (c: Call) => calls.some((x) => x.id === c.id || (x.made === now && x.step.toLowerCase() === c.step.toLowerCase()))
    const site = act.startsWith('site')
    for (const c of before?.promised ?? []) if (!kept(c) && !(site && c.from === 'site') && !/не напомню|не позову|не пишу|без напоминаний|не напоминаю|[Уу]брал|забыл/i.test(said)) fail(`молча пропало #${c.id} «${c.step}» после «${rest}»: ${said}`)
  }
  return log
}
