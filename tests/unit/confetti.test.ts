import { afterEach, expect, it, vi } from 'vitest'
import { confetti } from '@/components/break-reveal/confetti'

afterEach(() => vi.unstubAllGlobals())

/** где бумажки через секунду, если экран рисует раз в `step` мс: холст подставной, запоминает только места */
function after(step: number): { x: number; y: number }[] {
  let at: { x: number; y: number }[] = []
  let next: ((now: number) => void) | null = null
  let seed = 7
  const pen = new Proxy({ clearRect: () => (at = []), translate: (x: number, y: number) => at.push({ x, y }) } as Record<string, unknown>, { get: (t, k) => t[k as string] ?? (() => {}), set: () => true })
  vi.stubGlobal('window', { devicePixelRatio: 2, innerWidth: 390, innerHeight: 844 })
  vi.stubGlobal('document', { createElement: () => ({ setAttribute() {}, style: {}, getContext: () => pen, remove() {} }), body: { appendChild() {} } })
  vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => ((next = f), 1))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const random = vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647)
  confetti([{ x: 195, y: 120, count: 40, angle: -Math.PI / 2, spread: 2.1, speed: [380, 900] }], { duration: 3000 })
  for (let now = 1000; now <= 2000; now += step) next!(now)
  random.mockRestore()
  return at
}

it('на слабом телефоне бумажки летят туда же и с той же скоростью, а не зависают', () => {
  const smooth = after(1000 / 60)
  expect(smooth).toHaveLength(40)
  for (const step of [100, 200]) {
    const slow = after(step)
    expect(slow).toHaveLength(40)
    const off = slow.map((p, i) => Math.hypot(p.x - smooth[i].x, p.y - smooth[i].y))
    expect(Math.max(...off)).toBeLessThan(16)
  }
})
