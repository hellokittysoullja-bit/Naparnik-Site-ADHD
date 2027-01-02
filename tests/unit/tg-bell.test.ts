import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { momentOf } from '@/lib/tg/call'
import { REACH, type Bell } from '@/lib/tg/clock'
import { BotWorld, type Server } from '../helpers/bot-world'
import { rng, run } from '../helpers/fake-telegram'

/**
 * Свой будильник и своя память вместе (lib/tg/bell.ts, clock.ts, notebook.ts): обещанное приходит в ту самую минуту, один раз, и не
 * пропадает, что бы ни случилось с каналом, с очередью и с самим сервером.
 */
const T0 = Date.parse('2027-01-05T09:00:00+03:00')
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

beforeEach(() => {
  vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:abc')
  vi.stubEnv('TG_STORE_CHAT_ID', '-1001234567890')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
const moscow = (time: string, day = '2027-01-05') => Date.parse(`${day}T${time}:00+03:00`)

describe('звонок в ту самую минуту', () => {
  it('«напомни в 12:07» приходит в 12:07, а не по четвертям часа', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12:07 позвонить маме'))
    expect(w.to(1).at(-1)).toContain('12:07')
    await w.until(moscow('12:06'), s)
    const before = w.came.length
    await w.until(moscow('12:10'), s)
    expect(w.came).toHaveLength(before + 1)
    expect(w.came.at(-1)!.text).toMatch(/12:07[\s\S]*позвонить маме|позвонить маме/i)
    expect(w.came.at(-1)!.at - moscow('12:07')).toBeLessThan(15 * SEC)
  })

  it('«через 3 минуты» теперь успевает, «через 20 секунд» честно нет', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни через 3 минуты выключить плиту'))
    const asked = Date.now()
    await w.until(asked + 4 * MIN, s)
    expect(w.came.at(-1)!.text).toContain('плиту')
    expect(Math.abs(w.came.at(-1)!.at - asked - 3 * MIN)).toBeLessThan(MIN + 15 * SEC)
  })

  it('через две недели: очередь столько не держит, письма идут цепочкой, а приходит вовремя', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни 19 января в 11:20 заплатить за квартиру'))
    expect(w.clock.letters.at(-1)!.at - Date.now()).toBeLessThanOrEqual(REACH)
    const before = w.came.length
    await w.until(moscow('11:19', '2027-01-19'), s)
    expect(w.came).toHaveLength(before)
    await w.until(moscow('11:21', '2027-01-19'), s)
    expect(w.came.at(-1)!.text).toContain('квартиру')
  })

  it('одно и то же время — одно письмо, сколько бы раз его ни заводили', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    await vi.advanceTimersByTimeAsync(MIN)
    const other = w.server()
    await run(other.book.rearm())
    await run(s.book.rearm())
    expect(w.clock.letters.filter((l) => l.bell.k === 'ring')).toHaveLength(1)
  })

  it('в письме нет ни слов, ни номера чата: очередь хостинга видит только шифр', async () => {
    const send = vi.fn().mockResolvedValue({ messageId: '1' })
    vi.doMock('@vercel/queue', () => ({ send }))
    const { vercelClock, bellOf } = await import('@/lib/tg/clock')
    const at = Date.now() + HOUR
    expect(await vercelClock.ring(at, { k: 'ring', at, c: 555123, p: [] }, `ring:555123:${at}`)).toBe(true)
    const [topic, letter, opts] = send.mock.calls[0]
    expect(topic).toBe('tg-bell')
    expect(JSON.stringify([letter, opts])).not.toContain('555123')
    expect(opts).toMatchObject({ delaySeconds: 3600, retentionSeconds: 3600 + 86_400 })
    expect(bellOf(letter)).toMatchObject({ k: 'ring', c: 555123 })
    expect(bellOf({ s: 'мусор' })).toBe(null)
    expect(bellOf({ scheduleId: 'x', payload: null })).toBe(null)
    vi.doUnmock('@vercel/queue')
  })
})

describe('ничего не пропадает', () => {
  it('сервер упал, не успев записать обещанное: оно возвращается из письма', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'привет'))
    await vi.advanceTimersByTimeAsync(MIN)
    // с этой секунды канал молчит, а сервера больше нет
    w.tg.fault = () => 'down'
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    w.servers = []
    await vi.advanceTimersByTimeAsync(5 * MIN)
    w.tg.fault = () => null
    const other = w.server()
    expect((await run(other.book.getUser(1)))?.promised ?? []).toHaveLength(0)
    await w.until(moscow('12:02'), other)
    expect(w.came.at(-1)!.text).toContain('маме')
  })

  it('отменённое и стёртое письмо не воскрешает', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    await run(w.say(s, 2, 'напомни в 12 позвонить папе'))
    const id = (await run(s.book.getUser(1)))!.promised![0].id
    await run(w.press(s, 1, `dc:${id}`))
    await run(w.say(s, 2, '/forget'))
    await run(w.press(s, 2, 'forget:yes')).catch(() => {})
    await vi.advanceTimersByTimeAsync(MIN)
    const had = w.came.length
    await w.until(moscow('12:30'), w.server())
    expect(w.came.slice(had).map((m) => m.text).filter((t) => /маме/.test(t))).toEqual([])
  })

  it('письмо потерялось: обход раз в четверть часа находит просроченное', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    w.clock.letters = []
    await vi.advanceTimersByTimeAsync(moscow('12:11') - Date.now())
    await run(w.ring(s, null))
    expect(w.came.at(-1)!.text).toContain('маме')
  })

  it('очередь не приняла письмо: заведётся при ближайшем обходе', async () => {
    const w = new BotWorld()
    const s = await w.start()
    w.clock.broken = true
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    expect(w.clock.letters.filter((l) => l.bell.k === 'ring')).toHaveLength(0)
    w.clock.broken = false
    await vi.advanceTimersByTimeAsync(10 * MIN)
    await run(w.ring(s, null))
    expect(w.clock.letters.filter((l) => l.bell.k === 'ring')).toHaveLength(1)
    await w.until(moscow('12:01'), s)
    expect(w.came.at(-1)!.text).toContain('маме')
  })

  it('«уже позвал» не записалось: молчит, а потом зовёт один раз', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    await vi.advanceTimersByTimeAsync(MIN)
    const had = w.came.length
    await vi.advanceTimersByTimeAsync(moscow('12:00') - Date.now())
    w.tg.fault = (m) => (m === 'edit' ? 'down' : null)
    for (const b of w.clock.take()) await run(w.ring(s, b))
    expect(w.came).toHaveLength(had)
    w.tg.fault = () => null
    await w.until(moscow('12:20'), s)
    expect(w.came.slice(had).filter((m) => /маме/.test(m.text))).toHaveLength(1)
  })
})

describe('сервер умер на полуслове', () => {
  it('вычеркнул, но не написал: напоминание возвращается и приходит, когда очередь отдаст письмо ещё раз', async () => {
    for (let ms = 200; ms <= 4000; ms += 200) {
      vi.setSystemTime(T0)
      const w = new BotWorld()
      const s = await w.start()
      await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
      await run(w.say(s, 1, 'напоминай каждый день в 12 пить таблетки'))
      await vi.advanceTimersByTimeAsync(MIN)
      const had = w.came.length
      await vi.advanceTimersByTimeAsync(moscow('12:00') - Date.now())
      const [bell] = w.clock.take()
      void w.ring(s, bell)
      await run(w.kill(s, ms))
      // письмо вернулось в очередь
      await vi.advanceTimersByTimeAsync(MIN)
      const other = w.server()
      await run(w.ring(other, bell))
      await w.until(moscow('12:20'), other)
      await run(w.ring(other, null))
      const texts = w.came.slice(had).map((m) => m.text)
      for (const what of ['маме', 'таблетки']) {
        const n = texts.filter((t) => t.includes(what)).length
        // ушло, а отметиться не успел — придёт и второй раз; ни разу — нельзя
        expect([1, 2], `${what}: умер через ${ms} мс`).toContain(n)
      }
      // завтра таблетки по-прежнему на месте и один раз
      const next = w.came.length
      await w.until(moscow('12:05', '2027-01-06'), other)
      expect(w.came.slice(next).filter((m) => m.text.includes('таблетки'))).toHaveLength(1)
    }
  })

  it('пообещал и умер, не успев записать: второе и третье обещание тоже не пропали', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    await vi.advanceTimersByTimeAsync(MIN)
    const had = w.came.length
    // ближайшее уже заведено, а у этих двух — свои письма: они в очереди раньше, чем человек прочтёт «записал»
    w.tg.fault = (m) => (m === 'edit' ? 'down' : null)
    await run(w.say(s, 1, 'напомни в 13 забрать посылку'))
    await run(w.say(s, 1, 'напомни 20 января в 15 оплатить свет'))
    expect(w.came.length).toBe(had + 2)
    await run(w.kill(s))
    w.tg.fault = () => null
    const other = w.server()
    expect((await run(other.book.getUser(1)))!.promised).toHaveLength(1)
    await w.until(moscow('13:02'), other)
    expect(w.came.slice(had + 2).map((m) => /маме|посылку/.exec(m.text)?.[0])).toEqual(['маме', 'посылку'])
    await w.until(moscow('15:02', '2027-01-20'), other)
    expect(w.came.at(-1)!.text).toContain('свет')
  })
})

describe('один раз', () => {
  it('два сервера зовут одного человека в одну секунду: приходит одно сообщение', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      vi.setSystemTime(T0)
      const rand = rng(seed)
      vi.spyOn(Math, 'random').mockImplementation(rand)
      const w = new BotWorld()
      const s = await w.start()
      await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
      await run(w.say(s, 2, 'напомни в 12 позвонить папе'))
      await vi.advanceTimersByTimeAsync(MIN)
      const other = w.server()
      await run(other.book.open())
      w.tg.there = (m) => (m === 'edit' ? 150 + rand() * 700 : 30 + rand() * 120)
      w.tg.back = () => 20 + rand() * 80
      const had = w.came.length
      await vi.advanceTimersByTimeAsync(moscow('12:00') - Date.now())
      const [bell] = w.clock.take()
      await run(Promise.all([w.ring(s, bell), w.ring(other, bell)]))
      await vi.advanceTimersByTimeAsync(MIN)
      const got = w.came.slice(had).map((m) => `${m.chat} ${/маме|папе/.exec(m.text)}`)
      expect(got.sort(), `зерно ${seed}`).toEqual(['1 маме', '2 папе'])
    }
  })

  it('письмо доставили дважды — второе никого не будит', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'напомни в 12 позвонить маме'))
    await vi.advanceTimersByTimeAsync(moscow('12:00') - Date.now())
    const [bell] = w.clock.take()
    const had = w.came.length
    await run(w.ring(s, bell))
    await run(w.ring(s, bell))
    await vi.advanceTimersByTimeAsync(MIN)
    await run(w.ring(w.server(), bell))
    expect(w.came.slice(had)).toHaveLength(1)
  })

  it('пауза в Фокусе: зовёт через десять минут и один раз; продолжил раньше — молчит', async () => {
    const w = new BotWorld()
    const s = await w.start()
    await run(w.say(s, 1, 'привет'))
    const had = w.came.length
    await run(s.book.pause({ chat: 1, app: true }, 10 * MIN))
    const note = await run(s.book.pause({ chat: 1, app: true }, 10 * MIN))
    await run(w.server().book.dropPause(note!))
    await vi.advanceTimersByTimeAsync(10 * MIN)
    const bells = w.clock.take()
    for (const b of [...bells, ...bells]) await run(w.ring(s, b))
    expect(w.came.slice(had)).toHaveLength(1)
  })
})

describe('плановый обход', () => {
  const rounds = (w: BotWorld) => w.clock.letters.filter((l) => l.bell.k === 'round').map((l) => new Date(l.at + 3 * HOUR).toISOString().slice(11, 16))

  it('каждый заводит следующий: сутки тишины — раз в четверть часа, в канал — раз в час, в очереди не больше двух писем', async () => {
    const w = new BotWorld()
    const s = await w.start()
    expect(rounds(w)).toEqual(['09:15', '09:30'])
    const [asked, wrote] = [w.clock.asked, w.tg.writes]
    await w.until(Date.now() + DAY, s)
    expect(rounds(w)).toEqual(['09:15', '09:30'])
    // сто обходов в день — сто писем: из миллиона бесплатных действий очереди в месяц уходят единицы процентов
    expect(w.clock.asked - asked).toBeLessThanOrEqual(97)
    expect(w.tg.writes - wrote).toBeLessThanOrEqual(26)
    expect(await run(w.server().book.clockWorks())).toBe(true)
  })

  it('письмо обхода потерялось — второе держит цепочку; потерялись оба — её продолжит первый, кто напишет', async () => {
    const w = new BotWorld()
    const s = await w.start()
    w.clock.letters = w.clock.letters.filter((l) => l.at !== moscow('09:15'))
    await w.until(moscow('09:31'), s)
    expect(rounds(w)).toEqual(['09:45', '10:00'])
    w.clock.letters = []
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(rounds(w)).toEqual([])
    await run(w.say(w.server(), 1, 'привет'))
    expect(rounds(w)).toEqual(['11:45', '12:00'])
  })

  it('обход заводит звонок тому, у кого его нет: очередь в ту минуту не ответила', async () => {
    const w = new BotWorld()
    const s = await w.start()
    w.clock.broken = true
    await run(w.say(s, 1, 'напомни в 9:40 позвонить маме'))
    w.clock.broken = false
    const had = w.came.length
    await w.until(moscow('09:42'), s)
    expect(w.came.slice(had).map((m) => m.text).join()).toContain('маме')
    expect(w.came.at(-1)!.at - moscow('09:40')).toBeLessThan(15 * SEC)
  })
})

describe('обещать можно, только пока будильник правда звонит', () => {
  it('ни разу не прозвенел — нет; прозвенел — да; замолчал на сутки — снова нет', async () => {
    const w = new BotWorld()
    const s = w.server()
    expect(await run(s.book.create())).toBe(null)
    expect(await run(s.book.clockWorks())).toBe(false)
    const [test] = w.clock.take()
    expect(test.k).toBe('test')
    await run(w.ring(s, test))
    expect(await run(s.book.clockWorks())).toBe(true)
    await vi.advanceTimersByTimeAsync(2 * MIN)
    expect(await run(w.server().book.clockWorks())).toBe(true)
    await vi.advanceTimersByTimeAsync(DAY)
    expect(await run(s.book.clockWorks())).toBe(false)
  })
})

describe('две недели жизни', () => {
  it('люди просят, передумывают, пропадают; серверы меняются, Telegram и очередь сбоят: всё обещанное пришло, вовремя и один раз', async () => {
    for (let seed = 1; seed <= 3; seed++) await fortnight(seed)
  })

  async function fortnight(seed: number) {
    vi.setSystemTime(T0)
    const rand = rng(seed)
    vi.spyOn(Math, 'random').mockImplementation(rand)
    const w = new BotWorld()
    await w.start()
    w.tg.there = (m) => (m === 'edit' ? 150 + rand() * 600 : 30 + rand() * 120)
    w.tg.back = () => 20 + rand() * 80
    w.tg.fault = (m) => (rand() < 0.015 ? (m === 'edit' && rand() < 0.5 ? 'lost' : 'down') : null)
    w.lost = () => rand() < 0.01
    /** что бот пообещал человеку словами: шаг → кому и когда; отменённое убираем */
    const promised = new Map<string, { chat: number; at: number; made: number }>()
    const cancelled = new Map<string, { chat: number; at: number; by: Server }>()
    let n = 0
    const any = (): Server => {
      // серверы засыпают, когда закончат работу, а вместо них встают новые
      w.servers = w.servers.filter((s) => s.busy || rand() > 0.15)
      if (!w.servers.length || (w.servers.length < 3 && rand() < 0.2)) w.server()
      return w.servers[Math.floor(rand() * w.servers.length)]
    }
    const said = (chat: number, step: string, what: RegExp) => w.came.find((m) => m.chat === chat && m.text.includes(`«${step}»`) && what.test(m.text))
    /** сервер мог умереть посреди ответа, а канал — не открыться: тогда человек ответа не увидел, и считается только то, что увидел */
    const talk = (s: Server, work: Promise<unknown>) => Promise.race([work.catch(() => void silent++), s.death])
    const ask = async (s: Server, chat: number) => {
      const step = `Позвонить мастеру ${++n}`
      const now = Date.now()
      const days = rand() < 0.3 ? 0 : rand() < 0.6 ? 1 : 2 + Math.floor(rand() * 9)
      const soon = 2 + Math.floor(rand() * 50)
      const [hour, minute] = [9 + Math.floor(rand() * 12), Math.floor(rand() * 60)]
      const day = Math.floor((now + 3 * HOUR) / DAY) * DAY - 3 * HOUR + days * DAY
      const at = days ? day + hour * HOUR + minute * MIN : now + soon * MIN
      const clock = `в ${hour}:${String(minute).padStart(2, '0')}`
      const when = !days ? `через ${soon} минут` : days === 1 ? `завтра ${clock}` : `${new Date(day + 3 * HOUR).getUTCDate()} января ${clock}`
      await talk(s, w.say(s, chat, `напомни ${when} ${step}`))
      const answer = said(chat, step, /Напомню/)
      if (!answer) return
      const real = days ? at : day + (([h, m]) => h * HOUR + m * MIN)(/(\d+):(\d+)/.exec(answer.text)!.slice(1).map(Number))
      expect(Math.abs(real - at), `${step}: ${answer.text}`).toBeLessThan(MIN)
      promised.set(step, { chat, at: real, made: now })
    }
    const cancel = async (s: Server, chat: number) => {
      const u = await Promise.race([s.book.getUser(chat).catch(() => null), s.death])
      const c = u ? u.promised?.find((x) => momentOf(x, { tz: 180 } as never) > Date.now() + 3 * MIN) : null
      if (!c) return
      await talk(s, w.press(s, chat, `dc:${c.id}`))
      promised.delete(c.step)
      // ответил «не напомню» и умер раньше, чем записал (доля секунды): одно лишнее напоминание, не страшно
      if (said(chat, c.step, /не напомню/) && !s.dead) cancelled.set(c.step, { chat, at: Date.now(), by: s })
    }
    /** очередь отдаёт письмо, пока его не примут: сайт в эту минуту мог не ответить или умереть посреди рассылки */
    const deliver = async (b: Bell) => {
      for (let i = 0; i < 5; i++) {
        const s = any()
        const work = w.ring(s, b).then(() => true, () => false)
        if (rand() < 0.05) void w.kill(s, rand() * 5 * SEC)
        if (await run(Promise.race([work, s.death]))) return void (b.k === 'round' && rounds.push(Date.now()))
        await vi.advanceTimersByTimeAsync(MIN)
      }
    }
    const talks: Promise<unknown>[] = []
    const vanished: Bell[] = []
    /** когда обход дошёл и закончился */
    const rounds: number[] = []
    let silent = 0
    /** разговоры, которые ещё идут: они вот-вот заведут письма, и время тогда нельзя прокручивать далеко вперёд */
    let open = 0
    const end = T0 + 14 * DAY
    let nextTalk = T0 + MIN
    while (Date.now() < end) {
      const at = Math.min(nextTalk, end, open ? Date.now() + 5 * SEC : Infinity, ...w.clock.letters.map((l) => l.at))
      await vi.advanceTimersByTimeAsync(Math.max(0, at - Date.now()))
      for (const b of w.clock.take()) {
        // письмо пропало совсем (сама очередь такого не делает): подберёт обход
        if (rand() < 0.01) {
          vanished.push(b)
          continue
        }
        await deliver(b)
        if (rand() < 0.02) await deliver(b)
      }
      if (Date.now() >= nextTalk) {
        nextTalk += rand() < 0.3 ? rand() * 5 * SEC : rand() * 3 * HOUR
        const hour = new Date(Date.now() + 3 * HOUR).getUTCHours()
        if (hour >= 8 && hour < 23 && Date.now() < end - 11 * DAY + 8 * DAY * rand()) {
          const s = any()
          open++
          const one = (rand() < 0.2 ? cancel : ask)(s, 1 + Math.floor(rand() * 8)).finally(() => open--)
          if (rand() < 0.01) void w.kill(s, rand() * 3 * SEC)
          talks.push(one)
          if (rand() < 0.7) await run(one)
        }
      }
    }
    await run(Promise.all(talks))
    const problems: string[] = []
    let late = 0
    let twice = 0
    for (const [step, p] of promised) {
      if (p.at > end - 30 * MIN) continue
      const got = w.came.filter((m) => m.chat === p.chat && m.text.includes(`«${step}»`) && m.at >= p.at - MIN && /договорились|обещал|просил|на месте|напоминаю/i.test(m.text))
      // написал и умер, не успев отметить: придёт ещё раз. Других причин для двух сообщений нет
      const halfway = got.length > 1 && got.slice(0, -1).every((m) => w.deaths.some((t) => t >= m.at && t - m.at < 6 * SEC))
      // две беды сразу. Письмо с обещанием пропало, и сервер умер, не успев записать его в память, или следом пропали и обходы:
      // напоминает первый, который дошёл
      const noLetter = vanished.some((b) => b.k === 'ring' && b.c === p.chat && b.at === p.at)
      if (noLetter && !got.length && w.deaths.some((t) => t >= p.made && t - p.made < MIN)) continue
      if (noLetter && got.length === 1 && !rounds.some((t) => t > p.at && t < got[0].at)) continue
      if (halfway) twice++
      else if (got.length !== 1) problems.push(`«${step}» пришло ${got.length} раз`)
      else if (got[0].at - p.at > 20 * MIN) problems.push(`«${step}» опоздало на ${Math.round((got[0].at - p.at) / MIN)} минут`)
      else if (got[0].at - p.at > MIN) late++
    }
    for (const [step, { chat, at, by }] of cancelled) {
      if (by.dead && w.deaths.some((t) => t >= at && t - at < 3 * SEC)) continue
      if (w.came.some((m) => m.chat === chat && m.at > at + 10 * SEC && m.text.includes(`«${step}»`) && /напоминаю/i.test(m.text))) problems.push(`отменённое «${step}» всё равно пришло`)
    }
    expect(silent).toBeLessThan(6)
    expect(promised.size).toBeGreaterThan(30)
    expect(twice).toBeLessThan(5)
    expect(problems, `зерно ${seed}: обещано ${promised.size}, отменено ${cancelled.size}, позже минуты ${late}`).toEqual([])
  }
})
