/**
 * Запросы экранов к своему серверу — одна дверь (30.12). Сеть бывает «есть, но молчит»: метро, чужой вайфай, тоннель. Голый
 * fetch тогда висит минутами, и вместе с ним висят «Считаю время…», «думает» у кота и очередь следующих запросов. Поэтому
 * срок есть у каждого: не ответили — то же самое, что сети нет, и экран идёт своим путём без неё. Новый голый
 * fetch('/api/…') на экране роняет tests/unit/everywhere.test.ts
 */
type Ask = { ms?: number; signal?: AbortSignal | null; keepalive?: boolean }

/** Ответ сервера; null — отказ, обрыв, отмена или молчание дольше срока */
export async function post<T>(path: string, body: unknown, { ms = 8000, signal, keepalive }: Ask = {}): Promise<T | null> {
  // отменили раньше, чем спросили
  if (signal?.aborted) return null
  const stop = new AbortController()
  const abort = () => stop.abort()
  const timer = setTimeout(abort, ms)
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
      signal: stop.signal,
      ...(keepalive ? { keepalive } : {}),
    })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

/** Сервер сам отвечает не позже 12 с (lib/ai/agents/chat.ts): дольше — это уже сеть */
export const SILENCE_MS = 16_000

/**
 * То же для ответа, который едет по частям (переписка): молчание до первых слов и посреди них — ошибка, а не вечное «думает».
 * Ошибка своя, не AbortError: его библиотека чата считает «остановил сам человек», и кот промолчал бы
 */
export async function streamed(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const stop = new AbortController()
  const abort = () => stop.abort()
  if (init.signal?.aborted) abort()
  init.signal?.addEventListener('abort', abort, { once: true })
  const inTime = async <T>(job: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const silence = new Promise<never>((_, no) => {
      timer = setTimeout(() => {
        no(new Error('сеть молчит'))
        abort()
      }, SILENCE_MS)
    })
    try {
      return await Promise.race([job, silence])
    } finally {
      clearTimeout(timer)
    }
  }
  const res = await inTime(fetch(input, { ...init, signal: stop.signal }))
  if (!res.body) return res
  const from = res.body.getReader()
  const body = new ReadableStream<Uint8Array>({
    async pull(to) {
      const { done, value } = await inTime(from.read())
      if (done) to.close()
      else to.enqueue(value)
    },
    cancel: (why) => from.cancel(why),
  })
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
}
