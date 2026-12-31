/**
 * База готовых планов, которая лежит в самом телефоне (30.12, владелец: «без интернета как с интернетом, всё из базы»). Те же
 * планы, минуты и разбор слов, что на сервере, и тот же код (lib/pocket-base.worker.ts), поэтому ответ слово в слово тот же.
 * Файл качается один раз и впрок (lib/offline-files.ts), работает в отдельном потоке, просыпается от первого вопроса и
 * уходит, когда больше не спрашивают. Спрашивает его только lib/post.ts: лежит на телефоне — первым, нет — когда сервер отказал,
 * молчит или сети нет
 */
export type Asked = { id: number; path: string; body: unknown }
export type Told = { id: number; said: string | null; sure: boolean }

/** адрес с версией содержимого ставит next.config.ts; без сборки (dev, тесты) базы нет, и всё идёт прежним путём */
export const POCKET_URL = process.env.NEXT_PUBLIC_POCKET_BASE ?? ''
/** на что база отвечает без сервера */
export const inPocket = (path: string) => /^\/api\/(?:breakdown|estimate|compile)$/.test(path) && POCKET_URL !== '' && typeof Worker !== 'undefined'

/** поток не сказал ни слова столько — не ждём его и у следующего вопроса, пока не заговорит */
const MUTE_MS = 1500
let kept = false
/**
 * Файл базы этой версии лежит на телефоне (его приносит public/sw.js): спрашивать её можно первой. Нет, лежит прошлая или поток
 * молчит (WebKit 252664) — первым отвечает сервер
 */
export async function pocketHere(): Promise<boolean> {
  if (line?.spoke) return true
  if (line && Date.now() - line.since > MUTE_MS) return false
  if (!kept) kept = typeof caches !== 'undefined' && (await caches.match(POCKET_URL).then(Boolean, () => false))
  return kept
}
/** разбудить базу заранее: человек поставил курсор в поле и сейчас спросит */
export async function wakePocket(): Promise<void> {
  if (!inPocket('/api/compile') || line || !(await pocketHere()) || line) return
  // первый вопрос лёгкий: поток отозвался. Второй разворачивает остальное — опечатки, время, опасное (в 4 раза дольше первого)
  void askPocket('/api/compile', { text: 'помыть посуду вечером' }, DEAD_MS)
  void askPocket('/api/estimate', { task: 'отбалансировать стенд с Олегом', steps: ['Открыть чертёж'] }, DEAD_MS)
}

/** ни слова за это время — поток не завёлся, следующему вопросу нужен новый */
const DEAD_MS = 20_000
/** развёрнутая база — это память телефона: молчат две минуты — уходит */
const IDLE_MS = 120_000

type Line = { worker: Worker; since: number; spoke: boolean; waits: Map<number, (told: Told | null) => void>; rest?: ReturnType<typeof setTimeout> }
let line: Line | null = null
let last = 0

function hangUp(l: Line) {
  clearTimeout(l.rest)
  l.worker.terminate()
  if (line === l) line = null
  l.waits.forEach((tell) => tell(null))
  l.waits.clear()
}

function dial(): Line | null {
  if (line && !line.spoke && Date.now() - line.since > DEAD_MS) hangUp(line)
  if (line) return line
  try {
    const l: Line = { worker: new Worker(POCKET_URL), since: Date.now(), spoke: false, waits: new Map() }
    l.worker.onmessage = ({ data }: MessageEvent<Told>) => {
      l.spoke = true
      l.waits.get(data.id)?.(data)
    }
    // файла нет на телефоне или он не читается
    l.worker.onerror = () => hangUp(l)
    line = l
    return l
  } catch {
    return null
  }
}

/**
 * Ответ базы — тот же JSON, что у сервера; null — базы на телефоне нет или она не успела за `ms` (в Safari бывает, что поток
 * молча не запускается, WebKit 252664). `sure` — нейросеть для этого ответа не нужна
 */
export function askPocket(path: string, body: unknown, ms: number): Promise<{ said: unknown; sure: boolean } | null> {
  const l = dial()
  if (!l) return Promise.resolve(null)
  clearTimeout(l.rest)
  const id = ++last
  return new Promise<Told | null>((go) => {
    const late = setTimeout(() => settle(null), ms)
    const settle = (told: Told | null) => {
      clearTimeout(late)
      l.waits.delete(id)
      if (!l.waits.size && line === l) l.rest = setTimeout(() => hangUp(l), IDLE_MS)
      go(told)
    }
    l.waits.set(id, settle)
    l.worker.postMessage({ id, path, body } satisfies Asked)
  }).then((told) => (told?.said == null ? null : { said: JSON.parse(told.said), sure: told.sure }))
}
