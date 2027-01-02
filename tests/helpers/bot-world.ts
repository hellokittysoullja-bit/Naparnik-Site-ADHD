import { vi } from 'vitest'
import { answerBell } from '@/lib/tg/bell'
import { handleUpdate, type Deps } from '@/lib/tg/bot'
import { bellNow, type Bell } from '@/lib/tg/clock'
import { Notebook } from '@/lib/tg/notebook'
import { insist } from '@/lib/tg/open'
import { isRound, round } from '@/lib/tg/round'
import { FakeClock, FakeTelegram, run } from './fake-telegram'

/**
 * Бот на своей памяти целиком, без настоящего Telegram и хостинга: канал, очередь писем и несколько серверов, которые появляются
 * и исчезают. Время подставное, поэтому две недели проходят за секунды.
 */
export type Server = { book: Notebook; deps: Deps; busy: number; dead: boolean; death: Promise<false>; die: () => void }
export type Came = { chat: number; text: string; at: number; keys: string[] }

export class BotWorld {
  tg = new FakeTelegram()
  clock = new FakeClock()
  servers: Server[] = []
  came: Came[] = []
  /** когда умирали серверы */
  deaths: number[] = []
  /** сообщение человеку не ушло */
  lost = () => false
  private update = 1

  /** канал пуст: завести память, как это делает страница подключения */
  async start(): Promise<Server> {
    const s = this.server()
    const why = await run(s.book.create())
    if (why) throw new Error(why)
    await run(s.book.heard())
    await run(s.book.rearm())
    return s
  }
  server(): Server {
    let die = () => {}
    const death = new Promise<false>((done) => (die = () => done(false)))
    const s: Server = { busy: 0, dead: false, death, die, book: null as never, deps: null as never }
    /** умерший сервер больше ничего не делает: всё, что он начал, не закончится никогда */
    const alive = <T extends object>(what: T): T =>
      new Proxy(what, {
        get: (t, k) => {
          const f = Reflect.get(t, k) as unknown
          if (typeof f !== 'function') return f
          return async (...a: unknown[]) => {
            if (s.dead) return new Promise(() => {})
            const r = (await f.apply(t, a)) as unknown
            return s.dead ? new Promise(() => {}) : r
          }
        },
      })
    s.book = new Notebook(alive(this.tg.drawer()), alive(this.clock), (work) => {
      s.busy++
      const end = () => void s.busy--
      work.then(end, end)
    })
    s.deps = {
      store: s.book,
      now: () => Date.now(),
      site: 'https://x',
      sign: (v) => v,
      wait: async () => {},
      breakdown: async (task) => ({ steps: [`Начать: ${task}`, 'Дальше'], fallback: false }),
      converse: async () => null,
      calls: true,
      keeps: true,
      send: async (method, body) => {
        await new Promise((r) => setTimeout(r, 120))
        if (s.dead) return new Promise(() => {})
        if (this.lost()) return null
        if (method === 'sendMessage') {
          const rows = (body.reply_markup as { inline_keyboard?: { callback_data?: string }[][] } | undefined)?.inline_keyboard ?? []
          this.came.push({ chat: Number(body.chat_id), text: String(body.text), at: Date.now(), keys: rows.flat().flatMap((b) => b.callback_data ?? []) })
        }
        return { message_id: this.came.length }
      },
    }
    this.servers.push(s)
    return s
  }
  /** как на сайте перед каждым сообщением (lib/tg/deps.ts): открыть память и узнать, можно ли обещать */
  private async ready(s: Server) {
    await insist(async () => {
      await s.book.open()
      s.deps.calls = await s.book.clockWorks()
    })
  }
  /** человек написал боту */
  async say(s: Server, chat: number, text: string) {
    await this.ready(s)
    return handleUpdate({ update_id: this.update++, message: { chat: { id: chat, type: 'private' }, text } } as never, s.deps)
  }
  /** человек нажал кнопку */
  async press(s: Server, chat: number, data: string) {
    await this.ready(s)
    return handleUpdate({ update_id: this.update++, callback_query: { id: 'q', data, message: { chat: { id: chat }, message_id: 1, text: '' } } } as never, s.deps)
  }
  /** прозвенело письмо (lib/tg/round.ts, ringing); null — внеочередной обход */
  async ring(s: Server, bell: Bell | null) {
    if (isRound(bell) && !(await round(s.book, bellNow(bell)()))) return 0
    return answerBell({ ...s.deps, now: bellNow(bell) }, bell)
  }
  /** сервер умирает: прямо сейчас или через столько, посреди того, что делает */
  async kill(s: Server, inMs = 0): Promise<false> {
    await new Promise((r) => setTimeout(r, inMs))
    s.dead = true
    this.deaths.push(Date.now())
    this.servers = this.servers.filter((x) => x !== s)
    s.die()
    return false
  }
  /** дождаться минуты at и отдать все письма, чей час настал */
  async until(at: number, s: Server) {
    while (Date.now() < at) {
      const next = Math.min(at, ...this.clock.letters.map((l) => l.at))
      await vi.advanceTimersByTimeAsync(Math.max(0, next - Date.now()))
      for (const bell of this.clock.take()) await run(this.ring(s, bell))
    }
  }
  /** что пришло этому человеку с такого-то времени */
  to(chat: number, since = 0) {
    return this.came.filter((m) => m.chat === chat && m.at >= since).map((m) => m.text)
  }
}
