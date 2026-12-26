import { beforeEach, describe, expect, it } from 'vitest'
import { currentRing, RING_BGS, shuffled, takeRing, upcomingRing } from '@/lib/ring-bg'

// Владелец 26.12: три фона меняются случайно, но один и тот же никогда не выпадает два раза подряд
describe('фоны экрана с кольцом', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
      configurable: true,
    })
  })

  it('500 сессий: подряд не повторяется, за каждую тройку видны все три', () => {
    const seen = Array.from({ length: 501 }, () => takeRing().key)
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1])
    for (let i = 0; i < seen.length; i += 3) expect(new Set(seen.slice(i, i + 3)).size).toBe(3)
    // порядок и правда случайный, а не по кругу
    expect(new Set(Array.from({ length: 167 }, (_, i) => seen.slice(i * 3, i * 3 + 3).join())).size).toBeGreaterThan(3)
  })

  it('заранее загружен именно тот фон, который покажут; обновление страницы его не меняет', () => {
    for (let i = 0; i < 20; i++) {
      const next = upcomingRing().key
      expect(upcomingRing().key).toBe(next)
      expect(takeRing().key).toBe(next)
      expect(currentRing().key).toBe(next)
    }
  })

  it('битая запись не роняет экран', () => {
    for (const v of ['{', 'null', '{"now":"x","next":["y",3]}', '{"now":"blue","next":["blue"]}']) {
      localStorage.setItem('naparnik:ringBg', v)
      expect(RING_BGS).toContain(currentRing())
      expect(RING_BGS).toContain(takeRing())
    }
  })

  it('новая тройка не начинается с последнего фона при любом жребии', () => {
    for (const r of [0, 0.3, 0.5, 0.7, 0.999]) for (const b of RING_BGS) expect(shuffled(b.key, () => r)[0]).not.toBe(b.key)
  })
})
