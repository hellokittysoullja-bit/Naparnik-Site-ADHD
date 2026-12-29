import { createHash, createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as pauseRoute } from '@/app/api/tg/pause/route'
import { POST as callRoute } from '@/app/api/tg/pause-call/route'
import { newUser } from '@/lib/tg/bot'
import { deviceOf } from '@/lib/tg/link'
import { pauseMessage, whoPaused } from '@/lib/tg/pause'
import { MemoryStore } from '@/lib/tg/store'
import { signInitData } from '@/lib/tg/webapp'
import { sessionElapsed } from '@/lib/memory'

/** Пауза в Фокусе (владелец 29.12): через 10 минут бот зовёт обратно; продолжил раньше — не зовёт */
const BOT = '123456:TEST-token-for-unit-tests'
const SITE = 'https://site.test'
const init = (id = 777) => signInitData({ user: JSON.stringify({ id }), auth_date: String(Math.floor(Date.now() / 1000) - 60) }, BOT)
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(SITE + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: SITE, host: 'site.test', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })

let calls: { url: string; init: RequestInit }[] = []
beforeEach(() => {
  calls = []
  vi.stubEnv('TELEGRAM_BOT_TOKEN', BOT)
  vi.stubEnv('QSTASH_TOKEN', 'q')
  vi.stubEnv('QSTASH_URL', 'https://qstash.test')
  vi.stubEnv('QSTASH_CURRENT_SIGNING_KEY', 'sign')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE)
  vi.stubGlobal('fetch', async (url: string, i: RequestInit) => {
    calls.push({ url: String(url), init: i })
    return Response.json(String(url).includes('qstash') ? { messageId: 'msg_1' } : { ok: true, result: {} })
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('поставил на паузу', () => {
  it('в мини-аппе: одно отложенное письмо на 10 минут, в нём нет ни дела, ни шага', async () => {
    const res = await pauseRoute(post('/api/tg/pause', { initData: init() }))
    expect(await res.json()).toEqual({ note: 'msg_1' })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(`https://qstash.test/v2/publish/${SITE}/api/tg/pause-call`)
    expect((calls[0].init.headers as Record<string, string>)['Upstash-Delay']).toBe('600s')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ chat: 777, app: true })
  })
  it('продолжил раньше — письмо снято по номеру', async () => {
    await pauseRoute(post('/api/tg/pause', { initData: init(), drop: 'msg_1' }))
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([['DELETE', 'https://qstash.test/v2/messages/msg_1']])
  })
  it('чужой, поддельный и никто — письма нет', async () => {
    for (const body of [{}, { initData: init().replace('777', '778') }, { token: 'x' }]) expect(await (await pauseRoute(post('/api/tg/pause', body))).json()).toEqual({ note: null })
    expect(calls).toEqual([])
  })
  it('QStash не подключён — честное null, а не ошибка', async () => {
    vi.stubEnv('QSTASH_TOKEN', '')
    expect(await (await pauseRoute(post('/api/tg/pause', { initData: init() }))).json()).toEqual({ note: null })
  })
  it('связанный браузер — чат без кнопки (сессия в его браузере); «Стоп» в боте — не зовём', async () => {
    const store = new MemoryStore()
    const token = 'a'.repeat(43)
    const u = { ...newUser(5, Date.now()), device: deviceOf(token) }
    await store.saveUser(u)
    await store.bindDevice(u.device, 5)
    expect(await whoPaused(store, { token })).toEqual({ chat: 5, app: false })
    expect(pauseMessage({ chat: 5, app: false }, SITE)).not.toHaveProperty('reply_markup')
    await store.saveUser({ ...u, stopped: true })
    expect(await whoPaused(store, { token })).toBeNull()
    await store.saveUser({ ...newUser(777, Date.now()), stopped: true })
    expect(await whoPaused(store, { initData: init() })).toBeNull()
  })
})

describe('прошло 10 минут', () => {
  const signed = (body: string, sub = `${SITE}/api/tg/pause-call`) => {
    const b = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const head = `${b({ alg: 'HS256' })}.${b({ iss: 'Upstash', sub, exp: Math.floor(Date.now() / 1000) + 60, body: createHash('sha256').update(body).digest('base64url') })}`
    return { 'upstash-signature': `${head}.${createHmac('sha256', 'sign').update(head).digest('base64url')}` }
  }
  const body = JSON.stringify({ chat: 777, app: true })
  it('бот пишет «Продолжим?» с кнопкой в тот же Фокус', async () => {
    expect((await callRoute(post('/api/tg/pause-call', body, signed(body)))).status).toBe(200)
    const sent = JSON.parse(String(calls[0].init.body))
    expect(calls[0].url).toContain('/sendMessage')
    expect(sent.text).toBe('Пауза уже 10 минут. Таймер стоит, твоё место держу. Продолжим?')
    expect(sent.reply_markup.inline_keyboard).toEqual([[{ text: 'Продолжить', web_app: { url: `${SITE}/app/session` } }]])
  })
  it('без подписи и с подписью для другого адреса — 401', async () => {
    expect((await callRoute(post('/api/tg/pause-call', body))).status).toBe(401)
    expect((await callRoute(post('/api/tg/pause-call', body, signed(body, `${SITE}/api/tg/tick`)))).status).toBe(401)
    expect(calls).toEqual([])
  })
})

it('время на паузе стоит, сколько бы ни прошло', () => {
  const s = { startedAt: 0, minutes: 25, task: 'x', startId: 's' }
  expect(sessionElapsed(s, 600_000)).toBe(600)
  expect(sessionElapsed({ ...s, pausedAt: 60_000 }, 86_400_000)).toBe(60)
  expect(sessionElapsed({ ...s, waiting: true }, 600_000)).toBe(0)
})
