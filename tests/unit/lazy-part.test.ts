import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lazyCode, lazyPart, warm } from '@/lib/lazy-part'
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
    vi.stubGlobal('window', { requestIdleCallback: (f: () => void) => run.push(f) })
    const got: string[] = []
    lazyPart(async () => (got.push('часть'), Hello))
    const code = lazyCode(async () => (got.push('код'), 42))
    lazyCode(async () => {
      got.push('без сети')
      throw new Error('offline')
    })
    warm()
    expect(got).toEqual([])
    run.forEach((f) => f())
    await new Promise((r) => setTimeout(r, 0))
    expect(got).toEqual(expect.arrayContaining(['часть', 'код', 'без сети']))
    expect(await code()).toBe(42)
  })
  it('браузер без requestIdleCallback (Safari) — по таймеру', () => {
    const later = vi.fn()
    vi.stubGlobal('window', { setTimeout: later })
    warm()
    expect(later).toHaveBeenCalledOnce()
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
