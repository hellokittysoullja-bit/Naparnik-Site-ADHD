import { describe, expect, it } from 'vitest'
import { initialKb, RELEASE_MS, shrunk, stepKb, type KbState } from '@/lib/keyboard-open'

const run = (s: KbState, steps: [height: number, focused: boolean, now: number][], width = 393) =>
  steps.reduce((st, [height, focused, now]) => stepKb(st, { width, height, focused, now }), s)

describe('клавиатура сжала окно (13.12)', () => {
  it('фокус в поле замораживает высоту ДО сжатия: промежуточные шаги Telegram ничего не перестраивают', () => {
    let s = run(initialKb(393, 852), [[852, true, 0]])
    expect(s.frozen).toBe(true)
    expect(shrunk(s, 852)).toBe(false) // окно ещё полное — меню на месте
    for (const h of [820, 760, 640, 516]) {
      s = run(s, [[h, true, 1]])
      expect(s.base).toBe(852)
      expect(shrunk(s, h)).toBe(true)
    }
  })

  it('фокус ушёл, а клавиатура ещё уезжает — экран держится, пока окно не вернётся', () => {
    let s = run(initialKb(393, 852), [[852, true, 0], [516, true, 10], [516, false, 20]])
    expect(s.frozen).toBe(true)
    s = run(s, [[700, false, 120]])
    expect(s.frozen).toBe(true)
    s = run(s, [[852, false, 200]])
    expect(s.frozen).toBe(false)
  })

  it('страховка: окно так и не вернулось — отпускаем через RELEASE_MS', () => {
    let s = run(initialKb(393, 852), [[852, true, 0], [516, true, 10], [516, false, 20]])
    s = run(s, [[516, false, 20 + RELEASE_MS - 1]])
    expect(s.frozen).toBe(true)
    s = run(s, [[516, false, 20 + RELEASE_MS]])
    expect(s.frozen).toBe(false)
  })

  it('фокус перешёл на другое поле — снова держим без срока', () => {
    let s = run(initialKb(393, 852), [[852, true, 0], [516, true, 10], [516, false, 20], [516, true, 30]])
    s = run(s, [[516, true, 99999]])
    expect(s.frozen).toBe(true)
  })

  it('окно выросло (Telegram раскрылся) — новая обычная высота; поворот — заново', () => {
    let s = run(initialKb(393, 600), [[852, false, 0]])
    expect(s.base).toBe(852)
    s = run(s, [[393, false, 1]], 852)
    expect(s.base).toBe(393)
  })

  it('без фокуса сжатие окна — не клавиатура', () => {
    const s = run(initialKb(393, 852), [[516, false, 0]])
    expect(s.frozen).toBe(false)
    expect(shrunk(s, 516)).toBe(false)
  })
})
