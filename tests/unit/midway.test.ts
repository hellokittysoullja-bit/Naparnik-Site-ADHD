import { describe, expect, it } from 'vitest'
import { isAhead, midwayOf, reached, type Midway } from '@/lib/midway'

/** Всё, что кот скажет за сессию, если смотреть на часы раз в секунду (или реже — вкладка в фоне) */
function said(minutes: number, everySec = 1, from = 0): [number, Midway][] {
  const out: [number, Midway][] = []
  let last = from ? reached(minutes, from / (minutes * 60)) : null
  for (let s = from; s < minutes * 60; s += everySec) {
    const m = reached(minutes, s / (minutes * 60))
    if (m && isAhead(m, last)) out.push([s, (last = m)])
  }
  return out
}

describe('поддержка по ходу сессии', () => {
  it('говорит правду: четверть — на четверти, половина — на половине', () => {
    expect(said(20)).toEqual([[300, 'quarter'], [600, 'middle'], [1020, 'late']])
  })
  it('минута проходит без слов, в коротком шаге — только половина', () => {
    expect(said(1)).toEqual([])
    expect(said(5)).toEqual([[150, 'middle']])
  })
  it('вкладка спала: одна реплика о том, где мы сейчас, а не все пропущенные подряд', () => {
    expect(said(20, 900)).toEqual([[900, 'middle']])
  })
  it('вернулся в сессию на второй половине — «четверти» уже не будет', () => {
    expect(said(20, 1, 700).map(([, m]) => m)).toEqual(['late'])
  })
  it('«+5» после половины: к четверти кот не возвращается', () => {
    expect(isAhead(reached(30, 0.4)!, 'middle')).toBe(false)
  })
  it('у любой длины не больше трёх реплик, и между ними не меньше минуты', () => {
    for (let m = 1; m <= 60; m++) {
      const at = said(m).map(([s]) => s)
      expect(at.length, `${m} мин`).toBeLessThanOrEqual(midwayOf(m).length)
      for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1], `${m} мин`).toBeGreaterThanOrEqual(60)
    }
  })
})
