import { describe, expect, it } from 'vitest'
import { stampBursts, timing, titleBursts } from '@/components/deal-closed/scene'
import { stampWords } from '@/components/deal-closed/stamp'

const pieces = (list: { count: number }[]) => list.reduce((n, b) => n + b.count, 0)

describe('праздник закрытого дела', () => {
  it('длинный список вычёркивается быстрее: ждать кнопок не дольше четырёх секунд при любом деле', () => {
    for (let n = 2; n <= 18; n++) {
      const t = timing(n)
      expect(t.step * (n - 1)).toBeLessThan(930)
      // последняя галочка встала раньше, чем падает печать
      expect(t.list + t.step * (n - 1) + 230).toBeLessThanOrEqual(t.stamp)
      expect(t.buttons).toBeLessThan(4000)
    }
  })
  it('залп печати больше залпа надписи', () => {
    const at = { x: 1, y: 1 }
    expect(pieces(stampBursts(at, at, 390))).toBeGreaterThan(2 * pieces(titleBursts(at, 390)))
  })
  it('слова печати: сколько шагов и какой сегодня день', () => {
    expect(stampWords(12, new Date(2026, 11, 31))).toEqual({ top: 'СДЕЛАНО', ribbon: '12 ИЗ 12', date: '31 ДЕКАБРЯ' })
    expect(stampWords(3, new Date(2027, 4, 1)).date).toBe('1 МАЯ')
  })
})
