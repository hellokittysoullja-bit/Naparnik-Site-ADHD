import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { catFirst } from '@/lib/idle'
import { atTouch, inIdle, keepTrying, lazyCode, lazyPart, warm } from '@/lib/lazy-part'
import { inField, upsertDeal } from '@/lib/deals'
import { listOf, splitDump } from '@/lib/dump'
import { installStorage } from './storage-stub'

/** 29.12, №11: сеть пропала посреди сессии, и вместо итога открывался экран «Ой. Я споткнулся»: next/dynamic бросал ошибку */
describe('часть экрана без сети — пустое место, а не ошибка экрана', () => {
  afterEach(() => vi.unstubAllGlobals())
  const Hello = ({ name }: { name: string }) => createElement('p', null, `Привет, ${name}`)

  it('не скачалась — пусто; скачалась со второй попытки — встала; больше не качается', async () => {
    let tries = 0
    const Part = lazyPart<{ name: string }>(async () => {
      tries++
      if (tries === 1) throw new Error('ChunkLoadError')
      return Hello
    })
    const html = () => renderToStaticMarkup(createElement(Part, { name: 'кот' }))
    expect(html()).toBe('')
    expect(await Part.load()).toBe(false)
    expect(html()).toBe('')
    expect(await Part.load()).toBe(true)
    expect(html()).toBe('<p>Привет, кот</p>')
    await Part.load()
    expect(tries).toBe(2)
  })
  it('заранее качаются все части, и ни одна неудача не выходит наружу', async () => {
    const run: (() => void)[] = []
    vi.stubGlobal('window', Object.assign(new EventTarget(), { requestIdleCallback: (f: () => void) => run.push(f) }))
    vi.stubGlobal('document', new EventTarget())
    const got: string[] = []
    lazyPart(async () => (got.push('часть'), Hello))
    const code = lazyCode(async () => (got.push('код'), 42))
    lazyCode(async () => {
      got.push('без сети')
      throw new Error('offline')
    })
    const stop = warm()
    expect(got).toEqual([])
    run.forEach((f) => f())
    await new Promise((r) => setTimeout(r, 150))
    expect(got).toEqual(expect.arrayContaining(['часть', 'код', 'без сети']))
    expect(await code()).toBe(42)
    stop()
  })
  it('браузер без requestIdleCallback (Safari) — по таймеру', () => {
    const later = vi.fn()
    vi.stubGlobal('window', { setTimeout: later })
    warm()
    expect(later).toHaveBeenCalledOnce()
  })
})

/** 30.12, полный прогон под нагрузкой: «сеть вернулась» пришло раньше, чем сорвалась старая попытка, — и карточка итога не вставала никогда */
describe('качать, пока не выйдет', () => {
  const page = () => {
    const win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('window', win)
    vi.stubGlobal('document', doc)
    return { win, doc }
  }
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  /** попытки: в какую секунду начаты */
  const attempts = (answers: (() => Promise<boolean>)[]) => {
    const from = Date.now()
    const at: number[] = []
    return { at, load: () => (at.push(Math.round((Date.now() - from) / 1000)), answers[Math.min(at.length, answers.length) - 1]()) }
  }
  const no = () => Promise.reject(new Error('ChunkLoadError'))
  const yes = async () => true

  it('не вышло — ещё раз через 1, 2, 4… секунды, вышло — один раз сообщили и замолчали', async () => {
    const { win } = page()
    const { at, load } = attempts([no, no, async () => false, yes])
    const done = vi.fn()
    keepTrying(load, done)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(at).toEqual([0, 1, 3, 7])
    expect(done).toHaveBeenCalledOnce()
    win.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(at).toHaveLength(4)
  })
  it('сети нет долго — не чаще раза в полминуты', async () => {
    page()
    const { at, load } = attempts([no])
    const stop = keepTrying(load)
    await vi.advanceTimersByTimeAsync(300_000)
    stop()
    expect(at.length).toBeLessThan(16)
    expect(at.at(-1)! - at.at(-2)!).toBe(30)
  })
  it('сеть вернулась — сразу, а если старая попытка ещё не сорвалась — через секунду после неё', async () => {
    const { win } = page()
    let fail = () => {}
    const { at, load } = attempts([no, no, no, no, no, () => new Promise((_, bad) => (fail = () => bad(new Error('старая'))))])
    const stop = keepTrying(load)
    await vi.advanceTimersByTimeAsync(31_000)
    // шестая попытка (на 31-й секунде) висит, и в это время приходит «сеть есть»
    expect(at).toEqual([0, 1, 3, 7, 15, 31])
    await vi.advanceTimersByTimeAsync(4_000)
    win.dispatchEvent(new Event('online'))
    expect(at).toHaveLength(6)
    fail()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(at.at(-1)).toBe(36)
    stop()
  })
  it('экран снова на виду — сразу; скрыли — нет', async () => {
    const { doc } = page()
    const { at, load } = attempts([no])
    const stop = keepTrying(load)
    await vi.advanceTimersByTimeAsync(16_000)
    const before = at.length
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(at).toHaveLength(before)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(at).toHaveLength(before + 1)
    stop()
  })
  it('ушли с экрана — больше не качаем и не сообщаем, даже если старая попытка удалась', async () => {
    const { win } = page()
    let ok = () => {}
    const { at, load } = attempts([() => new Promise((good) => (ok = () => good(true)))])
    const done = vi.fn()
    keepTrying(load, done)()
    ok()
    win.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(at).toHaveLength(1)
    expect(done).not.toHaveBeenCalled()
  })
})

/** 30.12, замер на медленной сети: словарь и копия экранов качались вместе с котом, и он стоял неподвижно на секунду дольше */
describe('сеть сначала коту', () => {
  const page = () => {
    const win = Object.assign(new EventTarget(), { requestIdleCallback: (f: () => void) => setTimeout(f, 0) })
    vi.stubGlobal('window', win)
    vi.stubGlobal('document', new EventTarget())
    return win
  }
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    catFirst(Promise.resolve())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const both = () => {
    const words = vi.fn(async () => true)
    const rest = vi.fn(async () => true)
    const stops = [atTouch(words), inIdle(rest)]
    return { words, rest, stop: () => stops.forEach((s) => s()) }
  }

  it('кот едет — всё остальное ждёт; ожил — качается сразу и по одному разу', async () => {
    page()
    let alive = () => {}
    const { words, rest } = both()
    // кот Фокуса встаёт на экран чуть позже самого экрана
    await vi.advanceTimersByTimeAsync(40)
    catFirst(new Promise<void>((go) => (alive = go)))
    await vi.advanceTimersByTimeAsync(3000)
    expect(words).not.toHaveBeenCalled()
    expect(rest).not.toHaveBeenCalled()
    alive()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(words).toHaveBeenCalledOnce()
    expect(rest).toHaveBeenCalledOnce()
  })
  it('кота на экране нет — не ждём; едет слишком долго — тоже', async () => {
    page()
    const none = both()
    await vi.advanceTimersByTimeAsync(200)
    expect(none.words).toHaveBeenCalledOnce()
    expect(none.rest).toHaveBeenCalledOnce()
    catFirst(new Promise(() => {}))
    const stuck = both()
    await vi.advanceTimersByTimeAsync(5200)
    expect(stuck.words).toHaveBeenCalledOnce()
    expect(stuck.rest).toHaveBeenCalledOnce()
  })
  it.each(['pointerdown', 'keydown', 'focusin'])('человек коснулся экрана (%s) — слова едут сразу, остальное по-прежнему ждёт', async (touch) => {
    const win = page()
    catFirst(new Promise(() => {}))
    const { words, rest } = both()
    win.dispatchEvent(new Event(touch))
    win.dispatchEvent(new Event(touch))
    expect(words).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(3000)
    expect(words).toHaveBeenCalledOnce()
    expect(rest).not.toHaveBeenCalled()
  })
  it('ушли с экрана раньше — не качается ничего', async () => {
    const win = page()
    const { words, rest, stop } = both()
    stop()
    win.dispatchEvent(new Event('pointerdown'))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(words).not.toHaveBeenCalled()
    expect(rest).not.toHaveBeenCalled()
  })
})

/** №67: длинное дело с «;» внутри, открытое из «Дел», на Доме и в Фокусе распадалось на новые дела */
describe('название своего дела в поле — одно дело', () => {
  beforeEach(() => installStorage())
  const TITLE = 'Собрать справки; отнести в МФЦ; забрать паспорт'
  it('пока такого дела нет — это список, лежит — одно, сколько бы в нём ни было «;»', () => {
    expect(inField(TITLE, listOf)).toHaveLength(3)
    upsertDeal(TITLE)
    for (const split of [listOf, splitDump]) expect(inField(TITLE, split)).toEqual([TITLE])
    // регистр, пробелы и точка в конце дела не меняют
    expect(inField(`  ${TITLE.toLowerCase()}. `, listOf)).toHaveLength(1)
  })
  it('список, в котором есть и своё дело, остаётся списком', () => {
    upsertDeal('Купить хлеб')
    expect(inField('Купить хлеб; помыть посуду', listOf)).toHaveLength(2)
  })
})
