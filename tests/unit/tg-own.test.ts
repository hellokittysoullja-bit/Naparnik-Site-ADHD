import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FakeHost as Host } from '../helpers/fake-host'
import { ownChat, storeChat } from '@/lib/tg/config'
import { webhookSecret } from '@/lib/tg/telegram'

/**
 * Бесплатная память и свой будильник целиком, как у владельца: страница подключения, канал, переменная в Vercel, разговор и само
 * напоминание. Подставные здесь только Telegram и очередь хостинга, и обе отвечают настоящими форматами: запросы к ним делает тот
 * же код и та же библиотека, что на сайте.
 */
const host = vi.hoisted(() => {
  // номер сборки библиотека очереди читает один раз, при загрузке: на хостинге он есть всегда
  process.env.VERCEL_DEPLOYMENT_ID = 'dpl_test'
  return { now: null as unknown as Host }
})
vi.mock('next/server', async (real) => ({ ...(await real<object>()), after: (work: unknown) => host.now.after(work) }))

const T0 = Date.parse('2027-01-05T09:00:00+03:00')
const SEC = 1000
const MIN = 60 * SEC
const moscow = (time: string) => Date.parse(`2027-01-05T${time}:00+03:00`)
const OIDC = `e30.${Buffer.from(JSON.stringify({ exp: 4_000_000_000 })).toString('base64url')}.x`

type Routes = Record<'hook' | 'bell' | 'tick' | 'setup' | 'status' | 'pause' | 'link', (req: Request) => Promise<Response> | Response>
let routes: Routes
let SITE: string
let update = 1

beforeAll(async () => {
  const [hook, bell, tick, setup, status, pause, link, h] = await Promise.all([
    import('@/app/api/tg/route'),
    import('@/app/api/tg/bell/route'),
    import('@/app/api/tg/tick/route'),
    import('@/app/api/tg/setup/route'),
    import('@/app/api/tg/status/route'),
    import('@/app/api/tg/pause/route'),
    import('@/app/api/tg/link/route'),
    import('../helpers/fake-host'),
    // то, что сайт грузит по ходу дела: в подставном времени загрузка длилась бы «минуты»
    import('@/lib/tg/bell'),
    import('@/lib/tg/calling'),
    import('@vercel/queue'),
  ])
  routes = { hook: hook.POST, bell: bell.POST, tick: tick.POST, setup: setup.GET, status: status.POST, pause: pause.POST, link: link.POST }
  SITE = h.SITE
}, 60_000)

beforeEach(async () => {
  vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const { FakeHost } = await import('../helpers/fake-host')
  host.now = new FakeHost(routes)
  delete (globalThis as { naparnikBook?: unknown }).naparnikBook
  vi.stubGlobal('fetch', host.now.fetch)
  for (const [k, v] of Object.entries({
    TELEGRAM_BOT_TOKEN: '123:abc',
    VERCEL: '1',
    VERCEL_ENV: 'production',
    VERCEL_PROJECT_PRODUCTION_URL: 'naparnik.test',
    VERCEL_REGION: 'iad1',
    VERCEL_OIDC_TOKEN: OIDC,
    TG_STORE_CHAT_ID: '',
  }))
    vi.stubEnv(k, v)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** у каждого запроса свой адрес: сколько раз в минуту можно стучаться, проверяют другие тесты */
const from = () => ({ 'x-real-ip': `10.0.${update >> 8}.${update++ & 255}` })
const setup = async () => (await host.now.wait(routes.setup(new Request(`${SITE}/api/tg/setup`, { headers: from() })))).text()
const telegram = async (what: object, secret = webhookSecret()!) => {
  const res = await host.now.wait(routes.hook(new Request(`${SITE}/api/tg`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify({ update_id: update++, ...what }) })))
  await host.now.quiet()
  return res.status
}
const say = (chat: number, text: string) => telegram({ message: { chat: { id: chat, type: 'private' }, text } })
const post = async (route: keyof Routes, body: unknown, headers: Record<string, string> = {}) =>
  host.now.wait(routes[route](new Request(`${SITE}/api/tg/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...from(), ...headers }, body: JSON.stringify(body) })))
/** что бот написал человеку */
const to = (chat: number) => host.now.tg.sent.filter((s) => s.method === 'sendMessage' && s.body.chat_id === chat).map((s) => String(s.body.text))
/** бота добавили в канал */
const invite = (chat: object = {}, status = 'administrator') =>
  telegram({ my_chat_member: { chat: { id: host.now.tg.chat, type: 'channel', ...chat }, new_chat_member: { status } } })
const inChannel = () => [...host.now.tg.messages.values()].map((m) => m.text ?? m.caption ?? '')

/** подключить всё, как это делает владелец */
async function connect() {
  vi.stubEnv('TG_STORE_CHAT_ID', String(host.now.tg.chat))
  const page = await setup()
  expect(page).toContain('Всё готово')
  return page
}

describe('подключение за пять шагов', () => {
  it('страница ведёт за руку, бот сам пишет номер канала, а через Redeploy всё работает', async () => {
    const first = await setup()
    expect(first).toContain('✅ Бот @naparnik_bot подключён')
    expect(first).toMatch(/1\. Создай в Telegram новый канал[\s\S]*2\. Добавь в него бота @naparnik_bot[\s\S]*3\. [\s\S]*4\. [\s\S]*TG_STORE_CHAT_ID[\s\S]*5\. /)
    expect(first).toContain('Пока бот сам первым не пишет')
    expect(host.now.tg.sent.find((s) => s.method === 'setWebhook')!.body.allowed_updates).toContain('my_chat_member')

    await invite()
    const [hello] = inChannel()
    const id = /<code>(-100\d+)<\/code>/.exec(hello)![1]
    expect(hello).toContain(`${SITE}/api/tg/setup`)

    vi.stubEnv('TG_STORE_CHAT_ID', id)
    const second = await setup()
    expect(second).toContain('✅ Память бота открыта')
    expect(second).toContain('✅ Будильник работает')
    expect(second).toContain('Всё готово: бот умеет напоминать.')
    // команды напоминаний появились в меню бота
    const menu = host.now.tg.sent.filter((s) => s.method === 'setMyCommands').map((s) => JSON.stringify(s.body))
    expect(menu[0]).not.toContain('"remind"')
    expect(menu.at(-1)).toContain('"remind"')
    // повторное открытие ничего не портит и не плодит файлов
    const files = host.now.tg.messages.size
    expect(await setup()).toContain('Помнит людей: 0')
    expect(host.now.tg.messages.size).toBe(files)
  })

  it('напоминание приходит в названную минуту и один раз; в канале и в очереди слов человека не видно', async () => {
    await connect()
    await say(5, 'напомни в 12:07 позвонить маме')
    expect(to(5).at(-1)).toContain('12:07')
    await host.now.live(moscow('12:06') - Date.now())
    const had = to(5).length
    await host.now.live(90 * SEC)
    expect(to(5)).toHaveLength(had + 1)
    expect(to(5).at(-1)).toMatch(/позвонить маме/i)
    await host.now.live(40 * MIN)
    expect(to(5)).toHaveLength(had + 1)

    const stored = [...[...host.now.tg.files.values()].map((f) => f.data.toString()), ...host.now.posted, ...inChannel()]
    expect(stored.length).toBeGreaterThan(8)
    expect(stored.filter((s) => /маме|позвонить|"step"|ring/i.test(s))).toEqual([])
    // письма приняты с первого раза
    expect(host.now.delivered.every((d) => d.status === 200 && d.tries === 1)).toBe(true)
  })

  it('пауза в Фокусе зовёт через десять минут тем же будильником', async () => {
    await connect()
    // «Напоминать в Telegram» на сайте: ссылка, «Старт» в боте — и браузер связан с чатом
    const { url, token } = (await (await post('link', {})).json()) as { url: string; token: string }
    await say(5, `/start ${new URL(url).searchParams.get('start')}`)
    expect(await (await post('status', { token })).json()).toMatchObject({ available: true, linked: true })
    const pause = async (body: object) => ((await (await post('pause', { token, ...body })).json()) as { note: string | null }).note
    expect(await pause({})).toBeTruthy()
    const had = to(5).length
    await host.now.live(9 * MIN)
    expect(to(5)).toHaveLength(had)
    await host.now.live(2 * MIN)
    expect(to(5)).toHaveLength(had + 1)
    // продолжил раньше — не зовёт
    await pause({ drop: await pause({}) })
    await host.now.live(20 * MIN)
    expect(to(5)).toHaveLength(had + 1)
  })
})

describe('сбои по дороге', () => {
  it('живой сайт не ответил на звонок: сборка, которая получила письмо, пишет сама', async () => {
    await connect()
    await say(5, 'напомни в 12:07 позвонить маме')
    host.now.siteDown = true
    const had = to(5).length
    await host.now.live(moscow('12:08') - Date.now())
    expect(to(5)).toHaveLength(had + 1)
  })

  it('письмо может достаться прежней сборке: она сама ничего не решает, а зовёт живой сайт', async () => {
    await connect()
    await say(5, 'напомни в 12:07 позвонить маме')
    await host.now.live(moscow('12:08') - Date.now())
    expect(to(5).at(-1)).toMatch(/позвонить маме/i)
    expect(host.now.delivered.length).toBeGreaterThan(3)
    expect(host.now.rang).toBe(host.now.delivered.length)
  })

  it('канал молчит в ту самую минуту: письмо возвращается в очередь, и напоминание приходит, как только он ответит', async () => {
    await connect()
    await say(5, 'напомни в 12:07 позвонить маме')
    await host.now.live(moscow('12:06') - Date.now())
    const had = to(5).length
    host.now.tg.fault = (m) => (['getChat', 'editMessageMedia', 'getFile'].includes(m) ? 'down' : null)
    await host.now.live(2 * MIN)
    expect(to(5)).toHaveLength(had)
    host.now.tg.fault = () => null
    await host.now.live(4 * MIN)
    expect(to(5)).toHaveLength(had + 1)
    expect(Math.max(...host.now.delivered.map((d) => d.tries))).toBeGreaterThan(1)
  })

  it('очередь отказала: страница называет причину, а бот честно не обещает', async () => {
    vi.stubEnv('TG_STORE_CHAT_ID', String(host.now.tg.chat))
    host.now.refuses = { status: 403, error: 'Queues are not enabled' }
    const page = await setup()
    expect(page).toContain('✅ Память бота открыта')
    expect(page).toMatch(/❌ Vercel не принял будильник \(.+\)/)
    expect(page).not.toContain('Всё готово')
    await say(5, 'напомни в 12:07 позвонить маме')
    expect(to(5).at(-1)).not.toMatch(/напомню/i)
    expect((await (await post('status', {})).json()) as object).toMatchObject({ available: false })
    // заработала — и всё заработало
    host.now.refuses = null
    expect(await setup()).toContain('Всё готово')
    expect((await (await post('status', {})).json()) as object).toMatchObject({ available: true })
  })

  it('чужой не разбудит бота и не увидит памяти', async () => {
    await connect()
    expect((await post('tick', null)).status).toBe(401)
    expect((await post('tick', null, { 'x-naparnik-bell': 'wrong' })).status).toBe(401)
    expect(await telegram({ message: { chat: { id: 5, type: 'private' }, text: 'привет' } }, 'wrong')).toBe(401)
    expect(to(5)).toHaveLength(0)
    vi.stubEnv('VERCEL_ENV', 'preview')
    expect(await setup()).toContain('пробная сборка')
  })

  it('токена бота нет ни в одной строке журнала', async () => {
    await connect()
    host.now.tg.fault = () => 'down'
    await say(5, 'напомни в 12:07 позвонить маме')
    await host.now.live(MIN)
    host.now.tg.fault = () => ({ wait: 3 })
    await say(5, 'напомни в 12:08 позвонить папе')
    const log = JSON.stringify(vi.mocked(console.error).mock.calls.map((c) => c.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : x))))
    expect(log.length).toBeGreaterThan(100)
    expect(log).not.toContain('123:abc')
  })
})

describe('страница подключения говорит, что не так', () => {
  const page = async (change: () => void) => {
    vi.stubEnv('TG_STORE_CHAT_ID', String(host.now.tg.chat))
    change()
    const text = await setup()
    expect(text).not.toContain('Всё готово')
    expect(text).toContain('написано выше')
    return text
  }
  it('номер не похож на номер', async () => expect(await page(() => vi.stubEnv('TG_STORE_CHAT_ID', 'мой канал'))).toContain('не похож на номер канала'))
  it('бота нет в канале', async () => expect(await page(() => (host.now.tg.kicked = true))).toContain('не администратор'))
  it('канал открытый', async () => expect(await page(() => (host.now.tg.username = 'naparnik_news'))).toContain('Сделай канал частным'))
  it('не хватает прав', async () => expect(await page(() => (host.now.tg.rights = { can_post_messages: true, can_edit_messages: false }))).toContain('не хватает прав'))
  it('сменили токен: файл цел, нужен прежний', async () => {
    await connect()
    await say(5, 'напомни в 12:07 позвонить маме')
    delete (globalThis as { naparnikBook?: unknown }).naparnikBook
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '456:new')
    const before = host.now.tg.top!.file!.tag
    const text = await setup()
    expect(text).toContain('TELEGRAM_BOT_TOKEN_PREV')
    expect(host.now.tg.top!.file!.tag).toBe(before)
    vi.stubEnv('TELEGRAM_BOT_TOKEN_PREV', '123:abc')
    delete (globalThis as { naparnikBook?: unknown }).naparnikBook
    expect(await setup()).toContain('Помнит людей: 1')
  })
})

describe('бот пишет номер канала только туда, где это хранилище', () => {
  it.each([
    ['открытый канал', () => invite({ username: 'news' })],
    ['группа', () => invite({ type: 'supergroup' })],
    ['бота убрали', () => invite({}, 'left')],
    ['в канале подписчики', () => ((host.now.tg.members = 40), invite())],
    ['память уже есть', () => (vi.stubEnv('TG_STORE_CHAT_ID', '-1009876543210'), invite())],
    ['подключён Upstash', () => (vi.stubEnv('KV_REST_API_URL', 'https://redis.test'), vi.stubEnv('KV_REST_API_TOKEN', 't'), invite())],
  ])('%s: молчит', async (_, act) => {
    await act()
    expect(inChannel()).toEqual([])
  })
})

describe('номер канала и чья это память', () => {
  it('номер понимает в любом виде', () => {
    for (const raw of ['-1001234567890', ' -1001234567890 ', '"-1001234567890"', '1001234567890', '1234567890', '−1001234567890', 'https://t.me/c/1234567890/5', 't.me/c/1234567890', '-100 1234567890'.replace(' ', '')])
      expect(storeChat(raw), raw).toBe(-1001234567890)
    for (const raw of ['', '  ', 'мой канал', '@naparnik', 'https://t.me/naparnik', '12', '-1001234567890; drop']) expect(storeChat(raw), raw).toBe(null)
  })
  it('Upstash главнее, а пробная сборка память людей не трогает', () => {
    vi.stubEnv('TG_STORE_CHAT_ID', '-1001234567890')
    expect(ownChat()).toBe(-1001234567890)
    vi.stubEnv('VERCEL_ENV', 'preview')
    expect(ownChat()).toBe(null)
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('KV_REST_API_URL', 'https://redis.test')
    vi.stubEnv('KV_REST_API_TOKEN', 't')
    expect(ownChat()).toBe(null)
  })
  it('подключили Upstash: люди и обещания переезжают из канала, и один раз', async () => {
    await connect()
    await say(5, 'напомни в 12:07 позвонить маме')
    await say(6, 'напомни завтра в 10 забрать посылку')
    vi.stubEnv('KV_REST_API_URL', 'https://redis.test')
    vi.stubEnv('KV_REST_API_TOKEN', 't')
    expect(await setup()).toContain('Из канала переехали все, кого бот помнил: 2')
    expect(JSON.stringify([...host.now.redis].filter(([k]) => k.endsWith(':5')))).toMatch(/позвонить маме/i)
    expect([...host.now.due.entries()].sort()).toEqual([
      ['5', moscow('12:07')],
      ['6', moscow('10:00') + 24 * 60 * MIN],
    ])
    expect(await setup()).not.toContain('переехали')
  })
})
