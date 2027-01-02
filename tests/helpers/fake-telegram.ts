import { vi } from 'vitest'
import type { Drawer, Look, Put } from '@/lib/tg/channel'
import type { Bell, Clock } from '@/lib/tg/clock'

/**
 * Подставной Telegram: закрытый канал с сообщениями, файлами и закреплениями, каким его видит бот. Умеет всё, чем настоящий
 * портит жизнь: отвечать с задержкой, терять ответ на уже сделанное, просить подождать, отдавать закреплённое с опозданием.
 * Два входа: drawer() — сразу действиями (быстро и по подставным часам), fetch — как настоящий HTTP, для проверки самих запросов.
 */
export type Fault = 'down' | 'lost' | { wait: number } | null
type File = { id: string; tag: string; data: Buffer }
type Message = { id: number; by: 'bot' | 'owner'; text?: string; file?: File; caption?: string; changed: number; before?: File }

/**
 * Прожить несколько случайных «жизней» и собрать все неудачи разом. SEEDS=7001-7040 — другие и больше, чем обычно: так правку
 * памяти проверяют сотнями (lib/ai/README.md)
 */
export async function lives(usual: number, live: (seed: number) => Promise<void>): Promise<string[]> {
  const [from, to] = (process.env.SEEDS ?? `1-${usual}`).split('-').map(Number)
  const bad: string[] = []
  for (let seed = from; seed <= to; seed++) await live(seed).catch((e: unknown) => void bad.push(`${seed}: ${e instanceof Error ? e.message : e}`))
  return bad
}

const wait = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve())
const GONE = 'Bad Request: message to edit not found'

export class FakeTelegram {
  readonly chat = -1001234567890
  readonly bot = { id: 777, username: 'naparnik_bot', is_bot: true }
  type = 'channel'
  username?: string
  /** бота выгнали из канала */
  kicked = false
  rights = { can_post_messages: true, can_edit_messages: true }
  members = 2
  messages = new Map<number, Message>()
  pins = new Set<number>()
  files = new Map<string, File>()
  /** что бот написал людям и сделал ещё: метод и тело */
  sent: { method: string; body: Record<string, unknown> }[] = []
  /** запросы к каналу: для проверки, что бот не частит */
  log: { method: string; at: number }[] = []

  /** сколько запрос идёт туда и обратно, мс */
  there: (method: string) => number = () => 0
  back: (method: string) => number = () => 0
  fault: (method: string) => Fault = () => null
  /** на столько getChat отстаёт от правки файла */
  lag = () => 0
  /** сообщений и правок в одном чате за минуту; дальше Telegram просит подождать */
  perMinute = 20

  private nextId = 1
  private nextFile = 1

  private file(data: Buffer): File {
    const n = this.nextFile++
    const f = { id: `file-${n}`, tag: `tag-${n}`, data: Buffer.from(data) }
    this.files.set(f.id, f)
    return f
  }
  /** владелец написал или закрепил что-то сам */
  owner(text: string, pin = false, file?: Buffer) {
    const m: Message = { id: this.nextId++, by: 'owner', text, changed: Date.now(), ...(file ? { file: this.file(file) } : {}) }
    this.messages.set(m.id, m)
    if (pin) this.pins.add(m.id)
    return m.id
  }
  /** закреплённое последним по дате отправки: его и отдаёт getChat */
  get top(): Message | undefined {
    const id = Math.max(-1, ...this.pins)
    return this.messages.get(id)
  }
  /** сколько раз писали в канал */
  get writes() {
    return this.log.filter((l) => l.method === 'send' || l.method === 'edit').length
  }

  private async ask<T>(method: string, act: () => T, broken: (why: string, extra?: { wait?: number; lost?: boolean }) => T): Promise<T> {
    await wait(this.there(method))
    const now = Date.now()
    const fault = this.fault(method)
    if (fault === 'down') return broken('0 fetch failed')
    if (fault && typeof fault === 'object') return broken(`429 Too Many Requests: retry after ${fault.wait}`, { wait: fault.wait })
    if (method === 'send' || method === 'edit') {
      const recent = this.log.filter((l) => (l.method === 'send' || l.method === 'edit') && now - l.at < 60_000)
      if (recent.length >= this.perMinute) return broken('429 Too Many Requests: retry after', { wait: Math.ceil((recent[0].at + 60_000 - now) / 1000) })
    }
    this.log.push({ method, at: now })
    const out = act()
    await wait(this.back(method))
    return fault === 'lost' ? broken('0 timeout', { lost: true }) : out
  }

  private look(): Look {
    if (this.kicked) return { kind: 'closed', why: '403 Forbidden: bot is not a member of the channel chat' }
    if (this.type !== 'channel' || this.username) return { kind: 'closed', why: 'public' }
    const m = this.top
    if (!m) return { kind: 'none' }
    const f = m.before && Date.now() - m.changed < this.lag() ? m.before : m.file
    return f ? { kind: 'file', message: m.id, file: f.id, tag: f.tag } : { kind: 'other', message: m.id }
  }
  private put(id: number, data: Buffer, caption: string): Put {
    const m = this.messages.get(id)
    if (this.kicked) return { ok: false, why: '403 Forbidden: bot is not a member of the channel chat' }
    if (!m) return { ok: false, why: `400 ${GONE}`, gone: true }
    if (m.by !== 'bot') return { ok: false, why: "400 Bad Request: message can't be edited", gone: true }
    Object.assign(m, { before: m.file, file: this.file(data), caption, changed: Date.now() })
    return { ok: true, message: id, file: m.file!.id, tag: m.file!.tag }
  }
  private post(data: Buffer, caption: string): Put {
    if (this.kicked) return { ok: false, why: '403 Forbidden: bot is not a member of the channel chat' }
    const m: Message = { id: this.nextId++, by: 'bot', file: this.file(data), caption, changed: Date.now() }
    this.messages.set(m.id, m)
    return { ok: true, message: m.id, file: m.file!.id, tag: m.file!.tag }
  }

  drawer(): Drawer {
    const no = (why: string, x?: { wait?: number }): Put => ({ ok: false, why, ...(x?.wait ? { wait: x.wait } : {}) })
    const boom = (why: string): never => {
      throw new Error(why)
    }
    return {
      look: () => this.ask<Look>('look', () => this.look(), (why) => ({ kind: 'down', why })),
      fetch: (id) => this.ask<Buffer | null>('fetch', () => this.files.get(id)?.data ?? null, () => null),
      edit: (id, data, caption) => this.ask<Put>('edit', () => this.put(id, data, caption), no),
      send: (data, caption) => this.ask<Put>('send', () => this.post(data, caption), no),
      pin: (id) => this.ask<boolean>('pin', () => this.messages.has(id) && Boolean(this.pins.add(id)), boom),
      unpin: (id) => this.ask<void>('unpin', () => void this.pins.delete(id), boom),
      remove: (id) => this.ask<void>('remove', () => void (this.messages.delete(id) && this.pins.delete(id)), boom),
    }
  }

  /** то же через HTTP: адреса, формы и ответы такие, как у Bot API */
  fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname
    const [, file] = /^\/file\/bot[^/]+\/(.+)$/.exec(path) ?? []
    if (file) {
      const f = this.files.get(file)
      return f ? new Response(new Uint8Array(f.data)) : new Response('', { status: 404 })
    }
    const method = path.split('/').pop()!
    const form = init?.body instanceof FormData ? init.body : null
    const body = (form ? Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) : JSON.parse(String(init?.body ?? '{}'))) as Record<string, unknown>
    const blob = form ? ([...form.values()].find((v) => typeof v !== 'string') as Blob | undefined) : undefined
    const data = blob ? Buffer.from(await blob.arrayBuffer()) : null
    const fault = this.fault(method)
    if (fault === 'down') throw new TypeError('fetch failed')
    if (fault && typeof fault === 'object') return Response.json({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: fault.wait } }, { status: 429 })
    this.log.push({ method, at: Date.now() })
    const ok = (result: unknown) => Response.json({ ok: true, result })
    const no = (code: number, description: string) => Response.json({ ok: false, error_code: code, description }, { status: code })
    const shown = (m: Message) => ({ message_id: m.id, chat: { id: this.chat }, ...(m.file ? { document: { file_id: m.file.id, file_unique_id: m.file.tag } } : { text: m.text }) })
    const mine = Number(body.chat_id) === this.chat
    if (method === 'getMe') return ok(this.bot)
    if (method === 'getFile') return this.files.has(String(body.file_id)) ? ok({ file_path: String(body.file_id) }) : no(400, 'Bad Request: invalid file_id')
    if (!mine) {
      this.sent.push({ method, body })
      return ok(method === 'sendMessage' ? { message_id: 1000 + this.sent.length } : true)
    }
    if (this.kicked) return no(403, 'Forbidden: bot is not a member of the channel chat')
    const id = Number(body.message_id)
    switch (method) {
      case 'getChat':
        return ok({ id: this.chat, type: this.type, title: 'Память', ...(this.username ? { username: this.username } : {}), ...(this.top ? { pinned_message: shown(this.top) } : {}) })
      case 'getChatMember':
        return ok({ status: 'administrator', ...this.rights })
      case 'getChatMemberCount':
        return ok(this.members)
      case 'sendDocument': {
        const r = this.post(data!, String(body.caption))
        return ok(shown(this.messages.get((r as { message: number }).message)!))
      }
      case 'editMessageMedia': {
        const r = this.put(id, data!, (JSON.parse(String(body.media)) as { caption: string }).caption)
        return r.ok ? ok(shown(this.messages.get(id)!)) : no(400, r.why.replace(/^\d+ /, ''))
      }
      case 'pinChatMessage':
        if (!this.messages.has(id)) return no(400, 'Bad Request: message to pin not found')
        this.pins.add(id)
        return ok(true)
      case 'unpinChatMessage':
        this.pins.delete(id)
        return ok(true)
      case 'deleteMessage':
        this.messages.delete(id)
        this.pins.delete(id)
        return ok(true)
      case 'sendMessage': {
        const m: Message = { id: this.nextId++, by: 'bot', text: String(body.text), changed: Date.now() }
        this.messages.set(m.id, m)
        return ok(shown(m))
      }
      default:
        return no(404, `Not Found: ${method}`)
    }
  }) as typeof globalThis.fetch
}

/** Подставная очередь хостинга: письма лежат до своего часа, одинаковый ключ — одно письмо */
export class FakeClock implements Clock {
  letters: { at: number; bell: Bell; key: string }[] = []
  rung = new Set<string>()
  /** сколько раз просили завести: каждое обращение к настоящей очереди считается в бесплатный месячный запас */
  asked = 0
  /** очередь не отвечает */
  broken = false
  trouble?: string
  async ring(at: number, bell: Bell, key: string) {
    if (this.broken) return false
    this.asked++
    if (!this.letters.some((l) => l.key === key) && !this.rung.has(key)) this.letters.push({ at, bell: structuredClone(bell), key })
    return true
  }
  /** забрать письма, чей час настал */
  take(now = Date.now()) {
    const due = this.letters.filter((l) => l.at <= now).sort((a, b) => a.at - b.at)
    this.letters = this.letters.filter((l) => l.at > now)
    for (const l of due) this.rung.add(l.key)
    return due.map((l) => l.bell)
  }
}

/** прокручивать подставное время, пока дело не закончится */
export async function run<T>(work: Promise<T>, max = 180_000): Promise<T> {
  let done = false
  const end = () => void (done = true)
  work.then(end, end)
  await vi.advanceTimersByTimeAsync(0)
  for (let t = 0; !done && t < max; t += 50) await vi.advanceTimersByTimeAsync(50)
  if (!done) throw new Error(`за ${max / 1000} секунд не закончилось`)
  return work
}

/** случайность, которую можно повторить по номеру зерна */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), s | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
