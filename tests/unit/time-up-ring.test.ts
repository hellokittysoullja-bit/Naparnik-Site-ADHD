import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Звонок «время вышло» (30.12): слышный, один раз, вовремя и в фоновой вкладке. Звук — подставной: считаем ноты и их громкость */
type Note = { at: number; loud: number; heard: boolean }
type Gain = { cut: boolean; out: Gain | null; loud: number; gain: object; connect: (to: Gain) => void; disconnect: () => void }
let clock = 0
let notes: Note[] = []

class FakeContext {
  state = 'running'
  destination = { end: true }
  get currentTime() {
    return clock
  }
  resume() {}
  createGain() {
    const node: Gain = {
      cut: false,
      out: null,
      loud: 0,
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime: (v: number) => void (node.loud = v), exponentialRampToValueAtTime() {} },
      connect: (to) => void (node.out = to),
      disconnect: () => void (node.cut = true),
    }
    return node
  }
  createOscillator() {
    let out: Gain
    return {
      type: '',
      frequency: { value: 0 },
      connect: (to: typeof out) => void (out = to),
      start: (at: number) => notes.push({ at, loud: out.loud, get heard() { return !out.cut && !out.out?.cut } }),
      stop() {},
    }
  }
}

describe('звонок в конце сессии', () => {
  let sound: typeof import('@/lib/reward-sound')
  const heard = () => notes.filter((n) => n.heard)
  beforeEach(async () => {
    clock = 100
    notes = []
    vi.resetModules()
    vi.stubGlobal('window', { AudioContext: FakeContext, matchMedia: () => ({ matches: true }) })
    sound = await import('@/lib/reward-sound')
  })

  it('громче зова с паузы, и «уменьшить движение» его не глушит', () => {
    sound.playPauseCall()
    const call = Math.max(...notes.map((n) => n.loud))
    notes = []
    sound.playTimeUp()
    expect(heard().length).toBeGreaterThanOrEqual(6)
    expect(Math.min(...heard().map((n) => n.loud))).toBeGreaterThan(call)
  })
  it('вкладка в фоне: звенит ровно в срок и второй раз не звонит, когда экран проснулся позже', () => {
    sound.ringIn(60)
    expect(Math.min(...heard().map((n) => n.at))).toBe(160)
    const planned = heard().length
    clock = 195
    sound.hushRing()
    sound.playTimeUp()
    expect(heard()).toHaveLength(planned)
  })
  it('вернулся раньше срока: фоновый звонок снят, звонит сам экран', () => {
    sound.ringIn(60)
    clock = 130
    sound.hushRing()
    expect(heard()).toEqual([])
    clock = 160
    sound.playTimeUp()
    expect(Math.min(...heard().map((n) => n.at))).toBeCloseTo(160, 1)
  })
  it('ушёл второй раз — звонок один', () => {
    sound.ringIn(60)
    sound.ringIn(30)
    expect(Math.min(...heard().map((n) => n.at))).toBe(130)
    expect(heard().every((n) => n.at < 135)).toBe(true)
  })
  it('после фонового звонка следующая сессия звонит как обычно', () => {
    sound.ringIn(10)
    clock = 115
    sound.playTimeUp()
    notes = []
    clock = 500
    sound.playTimeUp()
    expect(heard().length).toBeGreaterThan(0)
  })
})
