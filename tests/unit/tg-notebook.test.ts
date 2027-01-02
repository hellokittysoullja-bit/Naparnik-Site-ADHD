import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callKey } from '@/lib/tg/merge'
import { Notebook, type Page } from '@/lib/tg/notebook'
import { seal, unseal } from '@/lib/tg/seal'
import type { Call, TgUser } from '@/lib/tg/store'
import { FakeClock, FakeTelegram, rng, run } from '../helpers/fake-telegram'

/**
 * Своя память бота (lib/tg/notebook.ts): один зашифрованный файл в закрытом канале. Проверяем то, чего человек не должен заметить:
 * два сервера пишут одновременно, Telegram тормозит, теряет ответы и просит подождать, владелец случайно удалил сообщение.
 */
const T0 = Date.parse('2027-01-05T09:00:00+03:00')
const SEC = 1000
const MIN = 60 * SEC
const DAY = 24 * 60 * MIN

beforeEach(() => {
  vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:abc')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const person = (id: number, more: Partial<TgUser> = {}): TgUser => ({ id, createdAt: Date.now(), tz: 180, ignored: 0, lastActive: Date.now(), variant: 0, ...more })
const promise = (id: number, step: string, hour = 12, more: Partial<Call> = {}): Call => ({ id, step, task: '', day: '2027-01-06', hour, minute: 0, made: Date.now(), from: 'ask', ...more })
const server = (tg: FakeTelegram, clock: FakeClock | null = null) => new Notebook(tg.drawer(), clock, () => {})
async function ready(tg = new FakeTelegram(), clock: FakeClock | null = null) {
  const book = server(tg, clock)
  expect(await run(book.open())).toBe('empty')
  expect(await run(book.create())).toBe(null)
  return { tg, book, clock }
}
const pageOf = (tg: FakeTelegram): Page => {
  const r = unseal<Page>(tg.top!.file!.data)
  if (!r.ok) throw new Error(r.why)
  return r.data
}
const settle = (ms = 30 * SEC) => vi.advanceTimersByTimeAsync(ms)
const steps = (u: TgUser | null) => (u?.promised ?? []).map((c) => c.step).sort()

describe('память заводится только нарочно', () => {
  it('в пустом канале бот ничего не пишет сам; страница подключения кладёт память и запасную копию, обе закреплены', async () => {
    const tg = new FakeTelegram()
    const book = server(tg)
    expect(await run(book.open())).toBe('empty')
    await expect(run(book.getUser(1))).rejects.toThrow('empty')
    expect(tg.writes).toBe(0)
    expect(await run(book.create())).toBe(null)
    expect(tg.messages.size).toBe(2)
    expect(tg.pins.size).toBe(2)
    expect(pageOf(tg).copy).toBeUndefined()
    expect([...tg.messages.values()].every((m) => /Не удаляй/.test(m.caption!))).toBe(true)
  })

  it('завести второй раз нельзя: лежащее остаётся как было', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1))
    await run(book.flush())
    const other = server(tg)
    expect(await run(other.create())).toBe(null)
    expect(await run(other.getUser(1))).toMatchObject({ id: 1 })
    expect(tg.messages.size).toBe(2)
  })

  it('в открытом канале память не заводится', async () => {
    const tg = new FakeTelegram()
    tg.username = 'public_channel'
    const book = server(tg)
    expect(await run(book.create())).toBe('public')
    expect(tg.writes).toBe(0)
  })

  it('закреплённое владельцем остаётся на месте, если памяти ещё нет', async () => {
    const tg = new FakeTelegram()
    const note = tg.owner('мой список', true)
    expect(await run(server(tg).open())).toBe('empty')
    expect([...tg.pins]).toEqual([note])
  })
})

describe('чужой глаз и чужой ключ', () => {
  it('в файле не видно ни слов, ни номеров людей', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(555123, { promised: [promise(1, 'Позвонить психиатру')] }))
    await run(book.flush())
    for (const f of tg.files.values()) expect(f.data.includes('психиатр') || f.data.includes('555123')).toBe(false)
  })

  it('сменили токен: файл не трогаем, а со старым токеном рядом он открывается и закрывается новым', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1, { task: 'Отчёт' }))
    await run(book.flush())
    const was = tg.top!.file!.tag
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:new')
    expect(await run(server(tg).open())).toBe('locked')
    expect(await run(server(tg).create())).toBe('locked')
    expect(tg.top!.file!.tag).toBe(was)
    vi.stubEnv('TELEGRAM_BOT_TOKEN_PREV', '123:abc')
    const again = server(tg)
    expect(await run(again.getUser(1))).toMatchObject({ task: 'Отчёт' })
    await again.saveUser(person(2))
    await run(again.flush())
    vi.stubEnv('TELEGRAM_BOT_TOKEN_PREV', '')
    expect(await run(server(tg).getUser(1))).toMatchObject({ task: 'Отчёт' })
  })

  it('испорченный файл и файл более новой версии сайта не перезаписываются', async () => {
    for (const [data, why] of [
      [Buffer.concat([seal({ v: 1 }).subarray(0, 40), Buffer.from('мусор')]), 'broken'],
      [seal({ v: 99, n: 1, users: {}, writers: {} }), 'newer'],
    ] as const) {
      const tg = new FakeTelegram()
      tg.owner('', true, data)
      const book = server(tg)
      expect(await run(book.open())).toBe(why)
      expect(await run(book.create())).toBe(why)
      expect(tg.writes).toBe(0)
    }
  })
})

describe('запись', () => {
  it('ответ человеку записи не ждёт, а десять правок подряд — одна запись', async () => {
    const { tg, book } = await ready()
    const was = tg.writes
    for (let i = 1; i <= 10; i++) await book.saveUser(person(i))
    expect(tg.writes).toBe(was)
    expect(await run(book.getUser(7))).toMatchObject({ id: 7 })
    await settle()
    expect(tg.writes).toBe(was + 1)
    expect(Object.keys(pageOf(tg).users)).toHaveLength(10)
  })

  it('новый сервер видит всё, что записал прежний', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1, { device: 'd1', promised: [promise(1, 'Врач')] }))
    await book.bindDevice('d1', 1)
    await book.countSource('tiktok')
    await run(book.flush())
    const other = server(tg)
    expect(steps(await run(other.getUser(1)))).toEqual(['Врач'])
    expect(await run(other.chatOfDevice('d1'))).toBe(1)
    expect(pageOf(tg).src).toEqual({ tiktok: 1 })
  })

  it('ответ Telegram потерялся, а запись дошла: счётчик не удваивается', async () => {
    const { tg, book } = await ready()
    let lose = true
    tg.fault = (m) => (m === 'edit' && lose ? 'lost' : null)
    await book.countSource('reels')
    await settle(5 * SEC)
    lose = false
    await settle()
    expect(pageOf(tg).src).toEqual({ reels: 1 })
  })

  it('Telegram просит подождать — ждём и записываем', async () => {
    const { tg, book } = await ready()
    let busy = true
    tg.fault = (m) => (m === 'edit' && busy ? { wait: 7 } : null)
    await book.saveUser(person(1))
    await settle(2 * SEC)
    busy = false
    await settle()
    expect(pageOf(tg).users[1]).toBeDefined()
  })

  it('не чаще, чем разрешает Telegram, даже если пишут без остановки', async () => {
    const { tg, book } = await ready()
    for (let i = 0; i < 300; i++) {
      await book.saveUser(person(1 + (i % 50), { clicks: i }))
      await settle(SEC)
    }
    await settle()
    for (let t = T0; t < Date.now(); t += SEC) expect(tg.log.filter((l) => (l.method === 'edit' || l.method === 'send') && l.at >= t && l.at < t + MIN).length).toBeLessThanOrEqual(20)
    expect(pageOf(tg).users[50].u.clicks).toBe(299)
  })

  it('канал не отвечает: отвечаем по памяти, flush честно падает, а потом всё доезжает', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1))
    await run(book.flush())
    await settle()
    tg.fault = () => 'down'
    await book.saveUser(person(2))
    expect(await run(book.getUser(1))).toMatchObject({ id: 1 })
    await expect(run(book.flush())).rejects.toThrow()
    tg.fault = () => null
    await book.saveUser(person(3))
    await run(book.flush())
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2', '3'])
  })
})

it('ответ Telegram потерялся, а запись легла: кто её ждал, не висит', async () => {
  const { tg, book } = await ready()
  for (const fault of ['lost', 'down'] as const) {
    let once = true
    tg.fault = (m) => (m === 'edit' && once ? ((once = false), fault) : null)
    await book.saveUser(person(fault === 'lost' ? 1 : 2))
    await run(book.flush(), 15 * SEC)
  }
  expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
  await settle()
  // и правка, которую записали, не остаётся в очереди навсегда
  await settle(2 * MIN)
  await book.saveUser(person(3))
  await run(book.flush())
  expect((book as unknown as { ops: unknown[] }).ops).toHaveLength(1)
})

describe('с каналом что-то случилось', () => {
  const filled = async () => {
    const it = await ready()
    await it.book.saveUser(person(1, { task: 'Отчёт', promised: [promise(1, 'Врач')] }))
    await run(it.book.flush())
    await settle()
    return it
  }

  it('владелец закрепил в канале своё: бот убирает это с верха и работает дальше', async () => {
    const { tg, book } = await filled()
    const note = tg.owner('важное', true)
    await book.saveUser(person(2))
    await run(book.flush())
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
    expect(tg.pins.has(note)).toBe(false)
    expect(tg.messages.has(note)).toBe(true)
    expect(steps(await run(server(tg).getUser(1)))).toEqual(['Врач'])
  })

  it('память открепили: новый сервер находит её по запасной копии и закрепляет обратно', async () => {
    const { tg } = await filled()
    const main = tg.top!.id
    tg.pins.delete(main)
    expect(steps(await run(server(tg).getUser(1)))).toEqual(['Врач'])
    expect(tg.top!.id).toBe(main)
    expect(tg.messages.size).toBe(2)
  })

  it('открепили всё: сервер, который помнит, возвращает на место', async () => {
    const { tg, book } = await filled()
    tg.pins.clear()
    await settle(5 * SEC)
    expect(steps(await run(book.getUser(1)))).toEqual(['Врач'])
    await settle()
    expect(pageOf(tg).copy).toBeUndefined()
    expect(steps(pageOf(tg).users[1].u)).toEqual(['Врач'])
    expect(tg.messages.size).toBe(2)
  })

  it('память удалили: сервер, который помнит, кладёт её заново', async () => {
    const { tg, book } = await filled()
    const was = tg.top!.id
    tg.messages.delete(was)
    tg.pins.delete(was)
    await book.saveUser(person(2))
    await run(book.flush())
    await settle()
    expect(tg.top!.id).not.toBe(was)
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
    expect(tg.messages.size).toBe(2)
    // и запасная копия знает, где теперь память
    const copy = [...tg.messages.values()].map((m) => unseal<Page>(m.file!.data)).find((r) => r.ok && r.data.copy)
    expect(copy!.ok && copy!.data.main).toBe(tg.top!.id)
  })

  it('память удалили, а сервера, который помнит, уже нет: поднимается из запасной копии', async () => {
    const { tg, book } = await filled()
    // копия обновляется раз в сутки
    await settle(DAY)
    await book.saveUser(person(3))
    await run(book.flush())
    await settle()
    const was = tg.top!.id
    tg.messages.delete(was)
    tg.pins.delete(was)
    const late = server(tg)
    expect(await run(late.getUser(1))).toMatchObject({ task: 'Отчёт' })
    await settle()
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '3'])
    expect(tg.messages.size).toBe(2)
  })

  it('удалили запасную копию: назавтра она появляется снова, а сверху по-прежнему память', async () => {
    const { tg, book } = await filled()
    const copy = [...tg.pins].find((id) => id !== tg.top!.id)!
    tg.messages.delete(copy)
    tg.pins.delete(copy)
    await settle(DAY + MIN)
    await book.saveUser(person(2))
    await run(book.flush())
    await settle(MIN)
    expect(pageOf(tg).copy).toBeUndefined()
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
    expect(tg.messages.size).toBe(2)
    const spare = [...tg.messages.values()].find((m) => m.id !== tg.top!.id)!
    const r = unseal<Page>(spare.file!.data)
    expect(r.ok && r.data.copy && r.data.main).toBe(tg.top!.id)
    expect(steps(await run(server(tg).getUser(1)))).toEqual(['Врач'])
  })

  it('два сервера одновременно кладут удалённую память заново: остаётся одна', async () => {
    const { tg, book } = await filled()
    const other = server(tg)
    await run(other.getUser(1))
    tg.there = (m) => (m === 'send' ? 600 : 50)
    const was = tg.top!.id
    tg.messages.delete(was)
    tg.pins.delete(was)
    await settle(5 * SEC)
    await Promise.all([book.saveUser(person(2)), other.saveUser(person(3))])
    await settle(2 * MIN)
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2', '3'])
    expect(tg.messages.size).toBe(2)
  })

  it('бота выгнали из канала: новый сервер честно говорит, что памяти нет, и ничего не теряет, когда бота вернули', async () => {
    const { tg, book } = await filled()
    tg.kicked = true
    expect(await run(server(tg).open())).toBe('closed')
    await book.saveUser(person(2))
    await expect(run(book.flush())).rejects.toThrow('closed')
    expect(await run(book.open())).toBe('closed')
    tg.kicked = false
    await settle(MIN)
    expect(steps(await run(book.getUser(1)))).toEqual(['Врач'])
    await settle(MIN)
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
  })

  it('стёртое по сроку: разговор старше суток и человек, которого не было полгода', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1, { history: [{ who: 'user', text: 'мне грустно', at: Date.now() }] }))
    await book.saveUser(person(2, { task: 'Отчёт' }))
    await run(book.flush())
    // обещано «не дольше суток», а следующая запись может быть и через час с лишним: убираем заранее
    await settle(DAY - 100 * MIN)
    await book.saveUser(person(3))
    await run(book.flush())
    expect(pageOf(tg).users[1].u.history).toBeUndefined()
    await settle(181 * DAY)
    await book.saveUser(person(4))
    await run(book.flush())
    expect(Object.keys(pageOf(tg).users)).toEqual(['4'])
  })
})

describe('два сервера сразу', () => {
  const slow = (tg: FakeTelegram, rand: () => number) => {
    tg.there = (m) => (m === 'edit' ? 200 + rand() * 900 : 40 + rand() * 160)
    tg.back = () => 20 + rand() * 120
  }

  /** сервер, у которого каждая следующая запись летит до канала столько мс */
  const lagging = (tg: FakeTelegram, ...delays: number[]) => {
    const channel = tg.drawer()
    const edit = async (...a: Parameters<typeof channel.edit>) => {
      await new Promise((r) => setTimeout(r, delays.shift() ?? 0))
      return channel.edit(...a)
    }
    return new Notebook({ ...channel, edit }, null, () => {})
  }

  it('пишут о разных людях в одну и ту же секунду — оба на месте', async () => {
    const { tg, book } = await ready()
    const other = server(tg)
    await run(other.open())
    slow(tg, rng(1))
    await Promise.all([book.saveUser(person(1)), other.saveUser(person(2))])
    await settle()
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
  })

  it('обещают одному и тому же человеку — оба напоминания целы и с разными номерами', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1))
    await run(book.flush())
    const other = server(tg)
    await run(other.open())
    slow(tg, rng(2))
    const [a, b] = await run(Promise.all([book.getUser(1), other.getUser(1)]))
    a!.promised = [promise(1, 'Таблетки')]
    a!.lastCall = 1
    b!.promised = [promise(1, 'Стоматолог', 15, { from: 'site' })]
    b!.lastCall = 1
    b!.device = 'phone'
    await Promise.all([book.saveUser(a!), other.saveUser(b!)])
    await settle()
    const u = pageOf(tg).users[1].u
    expect(steps(u)).toEqual(['Стоматолог', 'Таблетки'])
    expect(new Set(u.promised!.map((c) => c.id)).size).toBe(2)
    // номер остаётся за тем, о чём бот написал человеку сам: под тем сообщением кнопка «✕»
    expect(u.promised!.find((c) => c.step === 'Таблетки')!.id).toBe(1)
    expect(u).toMatchObject({ device: 'phone', lastCall: 2 })
  })

  it('«пишу ему я» тут же затёрла чужая запись: отметка встаёт снова, и зовёт только один', async () => {
    const { tg, book } = await ready()
    const call = promise(1, 'Таблетки')
    await book.saveUser(person(1, { promised: [call] }))
    await run(book.flush())
    const other = lagging(tg, 700, 700, 700)
    await run(other.open())
    // второй сервер прочитал канал до нашей отметки, а его запись о другом человеке легла сразу после неё
    await other.saveUser(person(2))
    await settle(500)
    const first = book.claim(1, [call], false)
    await settle(2100)
    expect(pageOf(tg).users[1].marks).toBeUndefined()
    // и теперь сам берётся за того же человека: нашей отметки он не видел
    const got = await run(Promise.all([first, other.claim(1, [call], false)]))
    expect(got.flatMap((g) => g.calls)).toHaveLength(1)
    await settle()
    expect(Object.keys(pageOf(tg).users)).toEqual(['1', '2'])
  })

  it('своя запись ещё летит, а в канале уже чужая: не выходит так, что оба уступили друг другу', async () => {
    const { tg, book } = await ready()
    const call = promise(1, 'Таблетки')
    await book.saveUser(person(1, { promised: [call] }))
    await run(book.flush())
    const [a, b] = [lagging(tg, 0, 1300), lagging(tg, 1200)]
    await run(Promise.all([a.open(), b.open()]))
    const second = b.claim(1, [call], false)
    await settle(10)
    const first = a.claim(1, [call], false)
    await settle(100)
    // на первом тем временем пишет ещё кто-то: эта запись ляжет поверх отметки второго, не видев её
    await a.saveUser(person(3))
    void a.flush()
    const got = await run(Promise.all([first, second]))
    expect(got.flatMap((g) => g.calls)).toHaveLength(1)
  })

  it('один отменяет, другой в ту же секунду отвечает о другом — отменённое не возвращается', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1, { promised: [promise(1, 'Врач'), promise(2, 'Мама')], lastCall: 2 }))
    await run(book.flush())
    const other = server(tg)
    await run(other.open())
    slow(tg, rng(3))
    const [a, b] = await run(Promise.all([book.getUser(1), other.getUser(1)]))
    a!.promised = a!.promised!.filter((c) => c.id !== 1)
    b!.task = 'Отчёт'
    await Promise.all([book.saveUser(a!), other.saveUser(b!)])
    await settle()
    expect(steps(pageOf(tg).users[1].u)).toEqual(['Мама'])
    expect(pageOf(tg).users[1].u.task).toBe('Отчёт')
  })

  it('«Забудь всё» в одном, а другой дописывает старую запись — стёртого не возвращает', async () => {
    const { tg, book } = await ready()
    await book.saveUser(person(1, { task: 'Секрет' }))
    await run(book.flush())
    const other = server(tg)
    const late = (await run(other.getUser(1)))!
    await settle(SEC)
    const gone = (await run(book.getUser(1)))!
    await book.deleteUser(gone)
    await run(book.flush())
    late.clicks = 1
    await other.saveUser(late)
    await settle()
    expect(pageOf(tg).users[1]).toBeUndefined()
    // запасная копия тоже забыла
    for (const m of tg.messages.values()) {
      const r = unseal<Page>(m.file!.data)
      expect(r.ok && r.data.users[1]).toBeUndefined()
    }
  })

  it('отменили на одном сервере, пока другой правил ту же запись по старой копии: отметка об отмене остаётся, и старое письмо его не вернёт', async () => {
    const { tg, book } = await ready()
    const call = promise(1, 'Врач')
    await book.saveUser(person(1, { promised: [call] }))
    await run(book.flush())
    const other = server(tg)
    await run(other.open())
    const late = (await run(other.getUser(1)))!
    const now = (await run(book.getUser(1)))!
    now.promised = []
    await book.saveUser(now)
    await run(book.flush())
    await settle(3 * SEC)
    late.clicks = 5
    await other.saveUser(late)
    await settle()
    expect(steps(pageOf(tg).users[1].u)).toEqual([])
    expect(pageOf(tg).users[1].u.clicks).toBe(5)
    expect(Object.keys(pageOf(tg).users[1].off ?? {})).toEqual([callKey(call)])
    expect(await run(server(tg).lost(1, [call]))).toEqual([])
  })

  it('буря: три сервера, двенадцать человек, задержки и сбои — ни одно обещание не пропало и ни одно отменённое не вернулось', async () => {
    for (let seed = 1; seed <= 40; seed++) await storm(seed)
  })

  /** Люди пишут вперемешку, отвечает то один сервер, то другой. Что им сказали — записываем и в конце сверяем с файлом */
  async function storm(seed: number) {
    vi.setSystemTime(T0)
    const rand = rng(seed)
    vi.spyOn(Math, 'random').mockImplementation(rand)
    const { tg } = await ready()
    slow(tg, rand)
    const trouble = rand() * 0.12
    tg.fault = (m) => {
      const r = rand()
      if (r >= trouble) return null
      return r < trouble * 0.4 ? 'down' : r < trouble * 0.8 && m === 'edit' ? 'lost' : r < trouble * 0.9 && m === 'edit' ? { wait: 1 + Math.floor(rand() * 4) } : null
    }
    tg.lag = () => (rand() < 0.2 ? 400 : 0)
    const servers = [server(tg), server(tg), server(tg)]
    for (const s of servers) for (let i = 0; i < 20 && (await run(s.open().catch(() => 'down'))) !== null; i++) await settle(SEC)
    const told = new Map<string, Set<string>>()
    const off: [id: string, key: string][] = []
    let n = 0
    const talk = async (s: Notebook, id: number) => {
      const token = await s.lock(id, 60_000)
      if (!token) return
      try {
        const u = (await s.getUser(id)) ?? person(id)
        // пока кот думает, другой сервер может успеть своё
        await new Promise((r) => setTimeout(r, rand() * 1500))
        const mine = u.promised ?? []
        if (mine.length && rand() < 0.35) {
          const c = mine[Math.floor(rand() * mine.length)]
          u.promised = mine.filter((x) => x !== c)
          await s.saveUser(u)
          told.get(String(id))!.delete(c.step)
          off.push([String(id), callKey(c)])
        } else {
          const step = `дело ${++n}`
          u.lastCall = (u.lastCall ?? 0) + 1
          u.promised = [...mine, promise(u.lastCall, step)]
          u.lastActive = Date.now()
          await s.saveUser(u)
          if (!told.has(String(id))) told.set(String(id), new Set())
          told.get(String(id))!.add(step)
        }
        await s.schedule(id, Date.now() + DAY)
        // напоминание ждёт, пока запись ляжет: не дождётся — не уйдёт
        if (rand() < 0.3) await s.flush().catch(() => {})
      } catch (e) {
        // канал не ответил на первый же вопрос: человеку ничего не обещали
        if (!/канал не отвечает|не скачался/.test(String(e))) throw e
      } finally {
        await s.unlock(id, token)
      }
    }
    const talks: Promise<void>[] = []
    for (let i = 0; i < 60; i++) {
      talks.push(talk(servers[Math.floor(rand() * 3)], 1 + Math.floor(rand() * 12)))
      await settle(rand() < 0.5 ? rand() * 400 : rand() * 4000)
    }
    await run(Promise.all(talks))
    tg.fault = () => null
    await settle(2 * MIN)
    const { users } = pageOf(tg)
    for (const [id, want] of told) {
      const got = users[id]?.u
      expect(steps(got ?? null), `зерно ${seed}, человек ${id}`).toEqual([...want].sort())
      const ids = (got?.promised ?? []).map((c) => c.id)
      expect(new Set(ids).size, `зерно ${seed}: одинаковые номера`).toBe(ids.length)
    }
    for (const [id, key] of off) expect(users[id].off, `зерно ${seed}, человек ${id}: забыта отмена`).toHaveProperty([key])
    expect(tg.messages.size, `зерно ${seed}: лишние файлы в канале`).toBe(2)
  }
})
