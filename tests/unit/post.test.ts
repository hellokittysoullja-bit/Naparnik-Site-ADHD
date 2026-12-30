import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { post, SILENCE_MS, streamed } from '@/lib/post'

/** Сеть «есть, но молчит» (30.12): у каждого запроса экрана есть срок, и ответа «ничего» достаточно, чтобы идти дальше */
const hang = (_u: unknown, init: RequestInit) => new Promise<Response>((_ok, no) => init.signal!.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))))
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
/** чем кончилось обещание — без «необработанных» ошибок */
const outcome = <T>(p: Promise<T>) => {
  const o: { value?: T; error?: unknown; done: boolean } = { done: false }
  p.then(
    (value) => Object.assign(o, { value, done: true }),
    (error) => Object.assign(o, { error, done: true }),
  )
  return o
}

describe('post', () => {
  it('ответ — разобранным; отказ, не JSON и обрыв — null', async () => {
    const answers: (() => Response | Promise<Response>)[] = [() => json({ a: 1 }), () => json({}, 429), () => json({}, 503), () => new Response('<html>Войдите в сеть</html>'), () => Promise.reject(new TypeError('Failed to fetch'))]
    vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!()))
    expect(await post('/api/x', {})).toEqual({ a: 1 })
    for (let i = 0; i < 4; i++) expect(await post('/api/x', {})).toBeNull()
    expect(answers).toEqual([])
  })
  it('молчание дольше срока — null, а сам запрос снят', async () => {
    let gone = false
    vi.stubGlobal('fetch', (u: unknown, init: RequestInit) => {
      init.signal!.addEventListener('abort', () => (gone = true))
      return hang(u, init)
    })
    const o = outcome(post('/api/x', {}, { ms: 3000 }))
    await vi.advanceTimersByTimeAsync(2900)
    expect(o.done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(o).toMatchObject({ done: true, value: null })
    expect(gone).toBe(true)
  })
  it('заголовки пришли, а тело застряло — тот же срок', async () => {
    vi.stubGlobal('fetch', async (_u: unknown, init: RequestInit) => {
      const body = new ReadableStream({ start: (c) => init.signal!.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) })
      return new Response(body)
    })
    const o = outcome(post('/api/x', {}))
    await vi.advanceTimersByTimeAsync(8100)
    expect(o).toMatchObject({ done: true, value: null })
  })
  it('экран отменил: до запроса — на сервер ничего не уходит, посреди — запрос снят', async () => {
    const spy = vi.fn(hang)
    vi.stubGlobal('fetch', spy)
    expect(await post('/api/x', {}, { signal: AbortSignal.abort() })).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    const stop = new AbortController()
    const o = outcome(post('/api/x', {}, { signal: stop.signal }))
    stop.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(o).toMatchObject({ done: true, value: null })
  })
})

describe('streamed: ответ по частям', () => {
  const text = async (r: Response) => {
    const from = r.body!.getReader()
    let all = ''
    for (;;) {
      const { done, value } = await from.read()
      if (done) return all
      all += new TextDecoder().decode(value)
    }
  }
  const parts = (signal: AbortSignal | null | undefined, ...list: (string | number)[]) =>
    new ReadableStream<Uint8Array>({
      async start(c) {
        signal?.addEventListener('abort', () => {
          try {
            c.error(new DOMException('aborted', 'AbortError'))
          } catch {}
        })
        for (const p of list) {
          if (typeof p === 'number') await new Promise((go) => setTimeout(go, p))
          else c.enqueue(new TextEncoder().encode(p))
        }
        c.close()
      },
    })
  it('идёт — приходит целиком, сколько бы ни шёл весь', async () => {
    vi.stubGlobal('fetch', async (_u: unknown, init: RequestInit) => new Response(parts(init.signal, 'при', SILENCE_MS - 1000, 'вет', SILENCE_MS - 1000, '!'), { status: 200, headers: { 'x-a': '1' } }))
    const o = outcome(streamed('/api/companion', {}).then(async (r) => [r.status, r.headers.get('x-a'), await text(r)]))
    await vi.advanceTimersByTimeAsync(SILENCE_MS * 2)
    expect(o.value).toEqual([200, '1', 'привет!'])
  })
  it('молчит до первых слов — ошибка, и не AbortError: на него кот промолчал бы', async () => {
    vi.stubGlobal('fetch', hang)
    const o = outcome(streamed('/api/companion', {}))
    await vi.advanceTimersByTimeAsync(SILENCE_MS + 10)
    expect(o.done).toBe(true)
    expect((o.error as Error).name).toBe('Error')
  })
  it('замолчал посреди ответа — та же ошибка', async () => {
    vi.stubGlobal('fetch', async (_u: unknown, init: RequestInit) => new Response(parts(init.signal, 'при', 10 * SILENCE_MS, 'вет')))
    const o = outcome(streamed('/api/companion', {}).then(text))
    await vi.advanceTimersByTimeAsync(SILENCE_MS + 10)
    expect(o.done).toBe(true)
    expect((o.error as Error).name).toBe('Error')
  })
  it('остановил сам человек — AbortError, как и раньше', async () => {
    vi.stubGlobal('fetch', hang)
    const stop = new AbortController()
    const o = outcome(streamed('/api/companion', { signal: stop.signal }))
    stop.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect((o.error as Error).name).toBe('AbortError')
  })
})
