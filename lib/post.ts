import { askPocket, inPocket, pocketHere } from '@/lib/pocket-base'

/**
 * Запросы экранов к своему серверу — одна дверь (30.12). Сеть бывает «есть, но молчит»: метро, чужой вайфай, тоннель. Голый
 * fetch тогда висит минутами, и вместе с ним висят «Считаю время…», «думает» у кота и очередь следующих запросов. Поэтому
 * срок есть у каждого: не ответили — то же самое, что сети нет, и экран идёт своим путём без неё. Новый голый
 * fetch('/api/…') на экране роняет tests/unit/everywhere.test.ts.
 * Разбить дело, оценить время, разложить «Вывали всё» телефон умеет и сам: база готовых планов лежит в нём (lib/pocket-base.ts).
 * Поэтому на эти три вопроса без сети приходит тот же ответ, что с сетью, и экран разницы не видит. Файл базы уже на телефоне —
 * он отвечает первым, без сети и за миллисекунды (31.12); сервер нужен, когда базы ещё нет или дело знает только нейросеть
 */
const DEADLINE_MS = 8000
type Ask = { ms?: number; signal?: AbortSignal | null; keepalive?: boolean }

/** Ответ сервера или базы в телефоне; null — отказ, обрыв, отмена или молчание дольше срока */
export async function post<T>(path: string, body: unknown, opts: Ask = {}): Promise<T | null> {
  // отменили раньше, чем спросили
  if (opts.signal?.aborted) return null
  return inPocket(path) ? ((await withPocket(path, body, opts)) as T | null) : ((await server(path, body, opts)) as T | null)
}

async function server(path: string, body: unknown, { ms = DEADLINE_MS, signal, keepalive }: Ask): Promise<unknown> {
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
    return res.ok ? await res.json() : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

/** Сервер с базой отвечает за доли секунды, с нейросетью — до трёх. Молчит дольше — заодно спрашиваем телефон */
export const SLOW_MS = 2500
/** столько базе нужно, чтобы проснуться на слабом телефоне, даже если срок почти вышел */
const WAKE_MS = 4000

/** база на телефоне отвечает за миллисекунды, спящая — за доли секунды. Дольше не ждём: заодно спрашиваем сервер */
export const HEAD_START_MS = 400

/**
 * База лежит на телефоне — первым отвечает он (31.12): знает точно — сервер не спрашиваем вовсе. Не знает («простой план» — нужна
 * нейросеть) или ещё просыпается — спрашиваем сервер, и берём, что придёт раньше: его ответ или точный ответ телефона.
 * Базы на телефоне нет — первый сервер. Отказал или сети нет — сразу отвечает телефон. Молчит — телефон отвечает за него, если
 * знает точно; если нет, ждём сервер до конца срока и только потом берём ответ телефона
 */
async function withPocket(path: string, body: unknown, opts: Ask): Promise<unknown> {
  const enough = new AbortController()
  const quit = () => enough.abort()
  opts.signal?.addEventListener('abort', quit, { once: true })
  const till = Date.now() + (opts.ms ?? DEADLINE_MS)
  let slow: ReturnType<typeof setTimeout> | undefined
  let head: ReturnType<typeof setTimeout> | undefined
  let told: ReturnType<typeof askPocket> | undefined
  const pocket = () => (told ??= askPocket(path, body, Math.max(till - Date.now(), WAKE_MS)))
  try {
    const mine = await pocketHere()
    if (mine && !opts.signal?.aborted) {
      const over = new Promise<null>((go) => {
        head = setTimeout(() => go(null), HEAD_START_MS)
        enough.signal.addEventListener('abort', () => go(null), { once: true })
      })
      const quick = await Promise.race([pocket(), over])
      if (quick?.sure && !opts.signal?.aborted) return quick.said
    }
    if (opts.signal?.aborted) return null
    const answer = server(path, body, { ...opts, ms: Math.max(till - Date.now(), 0), signal: enough.signal }).then(async (said) => said ?? (opts.signal?.aborted ? null : ((await pocket())?.said ?? null)))
    const sure = new Promise<unknown>((go) => {
      slow = setTimeout(() => void pocket().then((t) => t?.sure && go(t.said)), mine ? 0 : SLOW_MS)
    })
    return await Promise.race([answer, sure])
  } finally {
    clearTimeout(slow)
    clearTimeout(head)
    opts.signal?.removeEventListener('abort', quit)
    // телефон ответил раньше: запрос к серверу больше не нужен
    quit()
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
