import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { figures, outline } from '@/lib/island-canvas'
import { findSprites, landmarkParts } from '@/lib/island-sprites'
import { blurredRamp, rampAt, type Ramp } from '@/lib/soft-light'

// Лаги «Мира» и «Дел» (31.12): неподвижное нарисовано один раз, живое — отдельными слоями. Здесь — что при этом ничего не потерялось.

describe('находки острова на холсте: те же рисунки, что были узлами страницы', () => {
  // всё, что умеет переводить lib/island-canvas.ts; новый рисунок с чем-то ещё потерял бы это молча
  const KNOWN = new Set(['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'opacity', 'transform', 'children'])
  for (const [key, node] of Object.entries(findSprites))
    it(key, () => {
      const all = figures(node)
      expect(all.length).toBeGreaterThan(0)
      for (const { type, attrs } of all) {
        expect(outline(type, attrs), `${key}: <${type}>`).toMatch(/^M[-\d. ]/)
        expect(outline(type, attrs)).not.toMatch(/NaN|undefined/)
        expect(Object.keys(attrs).filter((k) => !KNOWN.has(k)), `${key}: <${type}> с непонятным холсту свойством`).toEqual([])
        if (attrs.transform) expect(String(attrs.transform)).toMatch(/^scale\([\d.]+\)$/)
      }
    })

  it('контуры фигур — ровно те же места и размеры', () => {
    expect(outline('circle', { cx: 5, cy: 6, r: 2 })).toBe('M3 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z')
    expect(outline('line', { x1: 1, y1: 2, x2: 3, y2: 4 })).toBe('M1 2L3 4')
    expect(outline('rect', { x: 1, y: 2, width: 10, height: 4 })).toBe('M1 2h10v4h-10Z')
    expect(outline('rect', { x: 0, y: 0, width: 10, height: 4, rx: 2 })).toMatch(/^M2 0h6a2 2/)
    expect(() => outline('text', {})).toThrow(/не переводится/)
  })
})

describe('ориентиры: движется только то, что вынесено отдельным слоем', () => {
  landmarkParts.forEach(({ still, live }, i) =>
    it(`ориентир ${i}`, () => {
      expect(renderToStaticMarkup(still as never)).not.toMatch(/class="[^"]*sv-|<animate/)
      for (const p of live) {
        expect(p.box.every(Number.isFinite) && p.box[2] > 0 && p.box[3] > 0, p.key).toBe(true)
        expect(p.className).toMatch(/^sv-/)
        expect(isValidElement(p.node) || Array.isArray(p.node), p.key).toBe(true)
        expect(renderToStaticMarkup(p.node as ReactNode as never), p.key).not.toMatch(/sv-|<animate/)
      }
    }),
  )
})

describe('мягкий свет: размыт один раз, тот же, что у filter: blur()', () => {
  const ramp: Ramp = { angle: 90, stops: [[0, 0.8, 0.1, 150, 0], [0.5, 0.8, 0.1, 150, 0.4], [1, 0.8, 0.1, 150, 0]] }
  const draw = (w: number, h: number, blur: number) => {
    const canvas = { width: 0, height: 0, data: new Uint8ClampedArray() as Uint8ClampedArray, getContext: () => ({ createImageData: (x: number, y: number) => ({ data: new Uint8ClampedArray(x * y * 4) }), putImageData: (img: { data: Uint8ClampedArray }) => (canvas.data = img.data) }) }
    blurredRamp(canvas as unknown as HTMLCanvasElement, w, h, ramp, blur)
    return canvas
  }

  it('цвет в точках градиента — как в CSS: края прозрачные, середина на 0,4', () => {
    expect(rampAt(ramp, 0)[3]).toBe(0)
    expect(rampAt(ramp, 0.5)[3]).toBeCloseTo(0.4, 5)
    expect(rampAt(ramp, 0.25)[3]).toBeCloseTo(0.2, 5)
  })

  it('света столько же, сколько было до размытия, и к краям полей он сходит на нет', () => {
    const w = 400, h = 200, blur = 40, c = draw(w, h, blur)
    const cell = ((w + 6 * blur) / c.width) * ((h + 6 * blur) / c.height)
    let light = 0
    for (let i = 3; i < c.data.length; i += 4) light += (c.data[i] / 255) * cell
    expect(light / (w * h * 0.2)).toBeGreaterThan(0.97)
    expect(light / (w * h * 0.2)).toBeLessThan(1.03)
    for (let x = 0; x < c.width; x++) expect(c.data[x * 4 + 3]).toBeLessThanOrEqual(1)
  })

  it('холст в десятки раз меньше экрана', () => {
    const c = draw(429, 388, 40)
    expect(c.width * c.height).toBeLessThan((429 * 388) / 30)
  })
})
