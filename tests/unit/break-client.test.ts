import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askBreak } from '@/lib/break-client'
import { careOf } from '@/lib/care'
import { SIMPLE_PLANS } from '@/lib/verb-plans'

/**
 * Одна дверь к разбивке для Фокуса и знакомства (№164): что бы ни случилось с сетью и сервером, у понятного дела есть шаги,
 * у беды — звонок, у набора букв — просьба написать словами. Ждать без конца нельзя
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const server = (f: () => Response | Promise<Response>) => {
  const spy = vi.fn(async (_url: string, init: RequestInit) => {
    void init
    return f()
  })
  vi.stubGlobal('fetch', spy)
  return spy
}
const offline = () =>
  server(() => {
    throw new TypeError('Failed to fetch')
  })
const sent = (spy: ReturnType<typeof server>) => JSON.parse(String(spy.mock.calls[0][1].body)) as Record<string, unknown>

beforeEach(() => vi.useRealTimers())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const BUY = SIMPLE_PLANS.buy.map(([text, minutes]) => ({ text, minutes }))

describe('сервер ответил', () => {
  it('план базы — с минутами, «пока ждёшь» и исправленным названием', async () => {
    server(() => json({ steps: ['Собрать посуду', 'Замочить'], minutes: [2, null], wait: [false, true], source: 'library', title: 'Помыть посуду' }))
    expect(await askBreak({ task: 'помыть посудк' })).toEqual({
      kind: 'steps',
      steps: [{ text: 'Собрать посуду', minutes: 2 }, { text: 'Замочить', wait: true }],
      title: 'Помыть посуду',
      source: 'library',
    })
  })
  it('план модели и простой план сервера различимы: кот говорит о простом честно', async () => {
    for (const source of ['model', 'simple'] as const) {
      server(() => json({ steps: ['Шаг'], source }))
      expect(await askBreak({ task: 'Собрать дирижабль' })).toMatchObject({ kind: 'steps', source })
    }
  })
  it('беда по ответу сервера — с кнопками звонка; чувство — слова кота; непонятное — просьба', async () => {
    server(() => json({ steps: null, reply: 'Позвони 112', care: '103' }))
    const c = await askBreak({ task: 'странный текст' })
    expect(c.kind === 'care' && c.care.calls.length).toBeGreaterThan(0)
    server(() => json({ steps: null, reply: 'Позвони по телефону 112, там помогут.' }))
    expect(await askBreak({ task: 'странный текст' })).toMatchObject({ kind: 'care', care: { calls: ['112'] } })
    server(() => json({ steps: null, reply: 'Слышу тебя.' }))
    expect(await askBreak({ task: 'странный текст' })).toEqual({ kind: 'mood', reply: 'Слышу тебя.' })
    server(() => json({ steps: null, unclear: true }))
    expect(await askBreak({ task: 'ыыы' })).toEqual({ kind: 'unclear' })
  })
})

describe('сервер не помог — план собирает телефон', () => {
  const troubles: [string, () => void][] = [
    ['нет сети', offline],
    ['слишком много запросов', () => server(() => json({ error: 'rate' }, 429))],
    ['сервер упал', () => server(() => json({}, 500))],
    ['вместо ответа страница Wi-Fi', () => server(() => new Response('<html>Войдите в сеть</html>', { status: 200 }))],
    ['пустые шаги', () => server(() => json({ steps: [], source: 'model' }))],
    ['шаги не строками', () => server(() => json({ steps: [null, 5, '  '], source: 'model' }))],
    ['заготовка «для любого дела»', () => server(() => json({ steps: ['Открыть то, что нужно для дела'], source: 'fallback' }))],
  ]
  it.each(troubles)('%s: понятное дело получает шаги, набор букв — просьбу, чувство — ответ', async (_n, broken) => {
    broken()
    expect(await askBreak({ task: 'Купить билеты в Казань' })).toEqual({ kind: 'steps', source: 'simple', steps: BUY })
    expect(await askBreak({ task: 'фывапролд' })).toEqual({ kind: 'unclear' })
    expect((await askBreak({ task: 'мне грустно' })).kind).toBe('mood')
  })
  it('сервер завис: ждём ровно столько, сколько просили, а не без конца', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', (_u: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')))))
    let got: unknown = null
    void askBreak({ task: 'Купить хлеб', waitMs: 5000 }).then((r) => (got = r))
    await vi.advanceTimersByTimeAsync(4900)
    expect(got).toBeNull()
    await vi.advanceTimersByTimeAsync(200)
    vi.useRealTimers()
    await vi.waitFor(() => expect(got).toMatchObject({ kind: 'steps', source: 'simple' }))
  })
  it('«Ещё мельче» без сети: большой шаг дробится всегда, маленький — честное «не вышло», а не общие слова', async () => {
    offline()
    expect(await askBreak({ task: 'Перекантоваться у друзей', finer: { minutes: 40 } })).toMatchObject({ kind: 'steps', source: 'simple' })
    expect(await askBreak({ task: 'Написать введение', finer: { minutes: 30 } })).toMatchObject({ kind: 'steps', source: 'simple' })
    expect(await askBreak({ task: 'Поставить чайник', finer: { minutes: 2 } })).toEqual({ kind: 'lost' })
  })
})

describe('беда — раньше сети', () => {
  it.each(['не хочу жить', 'Вызвать скорую', 'пожар на кухне', 'болит в груди и немеет рука'])('«%s»: помощь сразу, запрос не уходит', async (task) => {
    const spy = offline()
    const r = await askBreak({ task })
    expect(r).toEqual({ kind: 'care', care: careOf(task) })
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('запрос', () => {
  it('длинное дело уходит началом, эмодзи на границе не ломает запрос; контекст доезжает', async () => {
    const spy = server(() => json({ steps: ['Шаг'], source: 'model' }))
    await askBreak({ task: `${'д'.repeat(299)}🙂 и ещё много слов`, extra: { context: { sphere: 'Работа' } } })
    expect(sent(spy)).toEqual({ context: { sphere: 'Работа' }, task: 'д'.repeat(299) })
  })
  it('экран отменил запрос — ответ не «набегает» как план сети', async () => {
    const stop = new AbortController()
    vi.stubGlobal('fetch', (_u: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')))))
    const p = askBreak({ task: 'Купить хлеб', signal: stop.signal })
    stop.abort()
    await expect(p).resolves.toMatchObject({ kind: 'steps', source: 'simple' })
  })
  it('отменили раньше, чем спросили: запрос не висит 8 секунд', async () => {
    const seen: boolean[] = []
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
      seen.push(init.signal!.aborted)
      throw new DOMException('aborted', 'AbortError')
    })
    await expect(askBreak({ task: 'Купить хлеб', signal: AbortSignal.abort() })).resolves.toMatchObject({ kind: 'steps', source: 'simple' })
    expect(seen).toEqual([true])
  })
})
