import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Asked, Told } from '@/lib/pocket-base'

/** Связь экрана с базой в телефоне (lib/pocket-base.ts) и кто отвечает — сервер или телефон (lib/post.ts). 30.12 */
class Phone {
  static all: Phone[] = []
  static answers: (a: Asked) => Partial<Told> | null | undefined = () => ({ said: '{"from":"phone"}', sure: true })
  onmessage: ((e: { data: Told }) => void) | null = null
  onerror: (() => void) | null = null
  asked: Asked[] = []
  gone = false
  constructor(readonly url: string) {
    Phone.all.push(this)
  }
  postMessage(a: Asked) {
    this.asked.push(a)
    const t = Phone.answers(a)
    if (t) setTimeout(() => !this.gone && this.onmessage?.({ data: { id: a.id, said: null, sure: false, ...t } }), 300)
  }
  terminate() {
    this.gone = true
  }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const hang = (_u: unknown, init: RequestInit) => new Promise<Response>((_ok, no) => init.signal!.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))))
const later = (ms: number, body: unknown) => (_u: unknown, init: RequestInit) =>
  new Promise<Response>((ok, no) => {
    const t = setTimeout(() => ok(json(body)), ms)
    init.signal!.addEventListener('abort', () => (clearTimeout(t), no(new DOMException('aborted', 'AbortError'))))
  })
const outcome = <T,>(p: Promise<T>) => {
  const o: { value?: T; done: boolean; at?: number } = { done: false }
  void p.then((value) => Object.assign(o, { value, done: true, at: Date.now() }))
  return o
}
let post: typeof import('@/lib/post').post
let askPocket: typeof import('@/lib/pocket-base').askPocket
const start = async (url = '/pocket/base.js?v=1') => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_POCKET_BASE', url)
  ;({ post } = await import('@/lib/post'))
  ;({ askPocket } = await import('@/lib/pocket-base'))
}
beforeEach(async () => {
  vi.useFakeTimers()
  Phone.all = []
  Phone.answers = () => ({ said: '{"from":"phone"}', sure: true })
  vi.stubGlobal('Worker', Phone)
  await start()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})
const PATHS = ['/api/breakdown', '/api/estimate', '/api/compile']

describe('кто отвечает экрану', () => {
  it('сервер ответил — телефон не будим', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ from: 'server' })))
    for (const p of PATHS) expect(await post(p, {})).toEqual({ from: 'server' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(Phone.all).toEqual([])
  })
  it('сети нет или сервер отказал — телефон отвечает сразу, теми же словами', async () => {
    for (const no of [async () => Promise.reject(new TypeError('Failed to fetch')), async () => json({}, 429), async () => json({}, 503), async () => new Response('<html>Войдите в сеть</html>')]) {
      vi.stubGlobal('fetch', vi.fn(no))
      for (const p of PATHS) {
        const o = outcome(post(p, { task: 'Помыть посуду' }))
        await vi.advanceTimersByTimeAsync(400)
        expect(o).toMatchObject({ done: true, value: { from: 'phone' } })
      }
    }
    expect(Phone.all).toHaveLength(1)
    expect(Phone.all[0].asked[0]).toMatchObject({ path: '/api/breakdown', body: { task: 'Помыть посуду' } })
  })
  it('сервер молчит: телефон знает точно — отвечает через 2,5 секунды, запрос к серверу снят', async () => {
    let gone = false
    vi.stubGlobal('fetch', (u: unknown, init: RequestInit) => (init.signal!.addEventListener('abort', () => (gone = true)), hang(u, init)))
    const o = outcome(post('/api/breakdown', {}))
    await vi.advanceTimersByTimeAsync(2400)
    expect(Phone.all).toEqual([])
    await vi.advanceTimersByTimeAsync(500)
    expect(o).toMatchObject({ done: true, value: { from: 'phone' } })
    expect(gone).toBe(true)
  })
  it('телефону нужна нейросеть: ждём сервер; он ответил — его ответ, промолчал весь срок — ответ телефона', async () => {
    Phone.answers = () => ({ said: '{"from":"phone"}', sure: false })
    vi.stubGlobal('fetch', later(6000, { from: 'server' }))
    const slow = outcome(post('/api/breakdown', {}))
    await vi.advanceTimersByTimeAsync(5900)
    expect(slow.done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(slow.value).toEqual({ from: 'server' })
    vi.stubGlobal('fetch', hang)
    const never = outcome(post('/api/breakdown', {}, { ms: 7000 }))
    await vi.advanceTimersByTimeAsync(6900)
    expect(never.done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(never.value).toEqual({ from: 'phone' })
    // спросили один раз
    expect(Phone.all.flatMap((p) => p.asked)).toHaveLength(2)
  })
  it('экран отменил — ничего, и телефон не тревожим', async () => {
    vi.stubGlobal('fetch', hang)
    const stop = new AbortController()
    const o = outcome(post('/api/compile', {}, { signal: stop.signal }))
    await vi.advanceTimersByTimeAsync(1000)
    stop.abort()
    await vi.advanceTimersByTimeAsync(5000)
    expect(o).toMatchObject({ done: true, value: null })
    expect(Phone.all).toEqual([])
    expect(await post('/api/compile', {}, { signal: AbortSignal.abort() })).toBeNull()
  })
  it('остальные вопросы (переписка, память, ссылка бота) телефон на себя не берёт', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)))
    for (const p of ['/api/companion', '/api/session-voice', '/api/memory', '/api/breakdown/x']) expect(await post(p, {})).toBeNull()
    expect(Phone.all).toEqual([])
  })
  it('базы на телефоне нет: файл не открылся, сборка без базы, браузер без потоков — прежний ответ «ничего»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)))
    Phone.answers = () => null
    const o = outcome(post('/api/estimate', {}))
    await vi.advanceTimersByTimeAsync(100)
    Phone.all[0].onerror!()
    await vi.advanceTimersByTimeAsync(0)
    expect(o).toMatchObject({ done: true, value: null })
    await start('')
    expect(await post('/api/estimate', {})).toBeNull()
    await start()
    vi.stubGlobal('Worker', undefined)
    expect(await post('/api/estimate', {})).toBeNull()
    vi.stubGlobal('Worker', function () {
      throw new Error('SecurityError')
    })
    expect(await post('/api/estimate', {})).toBeNull()
    expect(Phone.all).toHaveLength(1)
  })
  it('сеть молчит, и телефон тоже: ответ не позже обещанного срока', async () => {
    Phone.answers = () => null
    vi.stubGlobal('fetch', hang)
    const o = outcome(post('/api/breakdown', {}, { ms: 8000 }))
    await vi.advanceTimersByTimeAsync(8100)
    expect(o).toMatchObject({ done: true, value: null })
  })
})

describe('база уже на телефоне: первым отвечает он', () => {
  /** что лежит в кэше воркера: адрес с версией */
  const keep = (url: string | null) => vi.stubGlobal('caches', { match: vi.fn(async (u: string) => (u === url ? new Response('') : undefined)) })
  const spy = (f: (u: unknown, init: RequestInit) => Promise<Response>) => {
    const s = vi.fn(f)
    vi.stubGlobal('fetch', s)
    return s
  }
  beforeEach(() => keep('/pocket/base.js?v=1'))
  it('знает точно — сервер не спрашиваем вовсе', async () => {
    const net = spy(async () => json({ from: 'server' }))
    for (const p of PATHS) {
      const o = outcome(post(p, { task: 'Помыть посуду' }))
      await vi.advanceTimersByTimeAsync(310)
      expect(o).toMatchObject({ done: true, value: { from: 'phone' } })
    }
    await vi.advanceTimersByTimeAsync(20_000)
    expect(net).not.toHaveBeenCalled()
    expect(Phone.all).toHaveLength(1)
  })
  it('нужна нейросеть — сервер сразу за ответом телефона; отказал — ответ телефона, и спросили его один раз', async () => {
    Phone.answers = () => ({ said: '{"from":"phone"}', sure: false })
    const net = spy(later(1000, { from: 'server' }))
    const o = outcome(post('/api/breakdown', {}))
    await vi.advanceTimersByTimeAsync(290)
    expect(net).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20)
    expect(net).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(o.value).toEqual({ from: 'server' })
    spy(async () => json({}, 503))
    const no = outcome(post('/api/breakdown', {}))
    await vi.advanceTimersByTimeAsync(320)
    expect(no.value).toEqual({ from: 'phone' })
    expect(Phone.all.flatMap((p) => p.asked)).toHaveLength(2)
  })
  it('просыпается долго — заодно спрашиваем сервер, и ответ тот, что пришёл раньше', async () => {
    Phone.answers = () => null
    const slow = (ms: number) => setTimeout(() => Phone.all[0].onmessage!({ data: { id: Phone.all[0].asked.at(-1)!.id, said: '{"from":"phone"}', sure: true } }), ms)
    let gone = 0
    const net = spy((u, init) => (init.signal!.addEventListener('abort', () => gone++), later(900, { from: 'server' })(u, init)))
    const server = outcome(post('/api/breakdown', {}))
    await vi.advanceTimersByTimeAsync(390)
    expect(net).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20)
    expect(net).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(900)
    expect(server.value).toEqual({ from: 'server' })
    const phone = outcome(post('/api/breakdown', {}))
    await vi.advanceTimersByTimeAsync(0)
    slow(700)
    await vi.advanceTimersByTimeAsync(710)
    expect(phone.value).toEqual({ from: 'phone' })
    expect(gone).toBeGreaterThan(0)
  })
  it('файл не читается или поток молчит — сервер, и во второй раз не ждём и его начала', async () => {
    Phone.answers = () => null
    const net = spy(later(100, { from: 'server' }))
    const broken = outcome(post('/api/estimate', {}))
    await vi.advanceTimersByTimeAsync(10)
    Phone.all[0].onerror!()
    await vi.advanceTimersByTimeAsync(110)
    expect(broken.value).toEqual({ from: 'server' })
    const mute = outcome(post('/api/estimate', {}))
    await vi.advanceTimersByTimeAsync(510)
    expect(mute.value).toEqual({ from: 'server' })
    await vi.advanceTimersByTimeAsync(1500)
    const next = outcome(post('/api/estimate', {}))
    await vi.advanceTimersByTimeAsync(110)
    expect(next.value).toEqual({ from: 'server' })
    expect(net).toHaveBeenCalledTimes(3)
  })
  it('на телефоне база прошлой версии, кэша нет или он закрыт — первым отвечает сервер', async () => {
    const net = spy(async () => json({ from: 'server' }))
    keep('/pocket/base.js?v=0')
    expect(await post('/api/breakdown', {})).toEqual({ from: 'server' })
    vi.stubGlobal('caches', { match: async () => Promise.reject(new DOMException('denied', 'SecurityError')) })
    expect(await post('/api/breakdown', {})).toEqual({ from: 'server' })
    vi.stubGlobal('caches', undefined)
    expect(await post('/api/breakdown', {})).toEqual({ from: 'server' })
    expect(net).toHaveBeenCalledTimes(3)
    expect(Phone.all).toEqual([])
  })
  it('экран отменил — сразу ничего, и сервер не тревожим', async () => {
    const net = spy(hang)
    const stop = new AbortController()
    const o = outcome(post('/api/breakdown', {}, { signal: stop.signal }))
    await vi.advanceTimersByTimeAsync(50)
    stop.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(o).toMatchObject({ done: true, value: null })
    await vi.advanceTimersByTimeAsync(1000)
    expect(net).not.toHaveBeenCalled()
  })
  it('срок общий: телефон думал, сервер молчит — ответ не позже обещанного', async () => {
    Phone.answers = () => null
    spy(hang)
    const o = outcome(post('/api/breakdown', {}, { ms: 8000 }))
    await vi.advanceTimersByTimeAsync(7900)
    expect(o.done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(o).toMatchObject({ done: true, value: null })
  })
  it('курсор в поле будит базу один раз; нет её на телефоне — не будит', async () => {
    const { wakePocket } = await import('@/lib/pocket-base')
    keep(null)
    await wakePocket()
    expect(Phone.all).toEqual([])
    keep('/pocket/base.js?v=1')
    await wakePocket()
    await wakePocket()
    await vi.advanceTimersByTimeAsync(400)
    expect(Phone.all).toHaveLength(1)
    // лёгкий вопрос и вопрос, который разворачивает опечатки, время и опасное, — по одному разу
    expect(Phone.all[0].asked.map((a) => a.path)).toEqual(['/api/compile', '/api/estimate'])
  })
})

describe('поток базы', () => {
  it('ответы не путаются, поток один', async () => {
    Phone.answers = (a) => ({ said: JSON.stringify(a.body), sure: true })
    const all = Promise.all([1, 2, 3].map((n) => askPocket('/api/compile', { n }, 5000)))
    await vi.advanceTimersByTimeAsync(400)
    expect(await all).toEqual([1, 2, 3].map((n) => ({ said: { n }, sure: true })))
    expect(Phone.all).toHaveLength(1)
  })
  it('две минуты не спрашивают — память телефона свободна, новый вопрос будит заново', async () => {
    void askPocket('/api/compile', {}, 5000)
    await vi.advanceTimersByTimeAsync(119_000)
    expect(Phone.all[0].gone).toBe(false)
    await vi.advanceTimersByTimeAsync(2000)
    expect(Phone.all[0].gone).toBe(true)
    const o = outcome(askPocket('/api/compile', {}, 5000))
    await vi.advanceTimersByTimeAsync(400)
    expect(o.value).toMatchObject({ sure: true })
    expect(Phone.all).toHaveLength(2)
  })
  it('поток не завёлся: первый вопрос не висит, позже пробуем новый; медленный не убиваем раньше времени', async () => {
    Phone.answers = () => null
    const first = outcome(askPocket('/api/breakdown', {}, 5000))
    await vi.advanceTimersByTimeAsync(5100)
    expect(first).toMatchObject({ done: true, value: null })
    void askPocket('/api/breakdown', {}, 5000)
    expect(Phone.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(20_000)
    Phone.answers = () => ({ said: '1', sure: true })
    const next = outcome(askPocket('/api/breakdown', {}, 5000))
    await vi.advanceTimersByTimeAsync(400)
    expect(next.value).toEqual({ said: 1, sure: true })
    expect(Phone.all).toHaveLength(2)
    expect(Phone.all[0].gone).toBe(true)
  })
  it('база не знает ответа — не выдумывает', async () => {
    Phone.answers = () => ({ said: null })
    const o = outcome(askPocket('/api/breakdown', {}, 5000))
    await vi.advanceTimersByTimeAsync(400)
    expect(o).toMatchObject({ done: true, value: null })
  })
})
