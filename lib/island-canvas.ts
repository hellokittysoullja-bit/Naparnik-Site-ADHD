import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import { findPosition, findSprites, type Box } from '@/lib/island-sprites'
import type { IslandFindEntry } from '@/lib/memory'

/**
 * Находки острова на холсте. У того, кто с нами полгода, их сотни, и каждая была пятью-десятью узлами страницы: Мир
 * открывался полсекунды (слабый телефон), а золотые ореолы редких, мерцая, заставляли перерисовывать весь остров (31.12).
 * Рисунки те же самые — узлы из lib/island-sprites.tsx, здесь они только переводятся в контуры: второго набора нет.
 */

type Shape = { path: Path2D; fill: string; stroke: string; width: number; round: boolean; alpha: number }
type Attrs = { children?: ReactNode; [k: string]: unknown }

const num = (v: unknown) => Number(v ?? 0)

/** Контур фигуры строкой — те же данные, что у <path d> */
export function outline(type: string, a: Attrs): string {
  if (type === 'path') return String(a.d)
  if (type === 'line') return `M${num(a.x1)} ${num(a.y1)}L${num(a.x2)} ${num(a.y2)}`
  if (type === 'circle' || type === 'ellipse') {
    const rx = num(a.r ?? a.rx), ry = num(a.r ?? a.ry)
    return `M${num(a.cx) - rx} ${num(a.cy)}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`
  }
  if (type === 'rect') {
    const w = num(a.width), h = num(a.height), r = Math.min(num(a.rx), w / 2, h / 2)
    if (!r) return `M${num(a.x)} ${num(a.y)}h${w}v${h}h${-w}Z`
    return `M${num(a.x) + r} ${num(a.y)}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`
  }
  throw new Error(`остров: фигура <${type}> на холст не переводится`)
}

/** Фигуры рисунка по порядку: что и чем закрашено */
export function figures(node: ReactNode): { type: string; attrs: Attrs }[] {
  return Children.toArray(node).flatMap((el) => {
    if (!isValidElement<Attrs>(el)) return []
    return el.type === Fragment ? figures(el.props.children) : [{ type: String(el.type), attrs: el.props }]
  })
}

const shapes = new Map<string, Shape[]>()
function shapesOf(key: string): Shape[] {
  const known = shapes.get(key)
  if (known) return known
  const made = figures(findSprites[key]).map(({ type, attrs }) => {
    let path = new Path2D(outline(type, attrs))
    const scale = Number(/^scale\(([\d.]+)\)$/.exec(String(attrs.transform ?? ''))?.[1] ?? 1)
    if (scale !== 1) {
      const small = new Path2D()
      small.addPath(path, { a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 })
      path = small
    }
    // как в SVG: без fill фигура закрашена чёрным, у линии закрашивать нечего
    return { path, fill: type === 'line' ? 'none' : String(attrs.fill ?? '#000'), stroke: String(attrs.stroke ?? 'none'), width: num(attrs.strokeWidth ?? 1), round: attrs.strokeLinecap === 'round', alpha: num(attrs.opacity ?? 1) }
  })
  shapes.set(key, made)
  return made
}

/** Экран с широкой палитрой (айфон): холст в той же палитре, иначе зелёный острова на нём был бы бледнее, чем в SVG */
export function canvas2d(el: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    if (window.matchMedia('(color-gamut: p3)').matches) return el.getContext('2d', { colorSpace: 'display-p3' })
  } catch {
    /* старый браузер без палитр — обычный холст */
  }
  return el.getContext('2d')
}

/** `var(--имя, запасное)` → сам цвет: холст переменных не знает */
function painter(el: Element) {
  const css = getComputedStyle(el), known = new Map<string, string>()
  return (value: string) => {
    let c = known.get(value)
    if (c === undefined) {
      const m = /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(value)
      c = m ? css.getPropertyValue(m[1]).trim() || m[2] || 'transparent' : value
      known.set(value, c)
    }
    return c
  }
}

const HALO = { y: -10, r: 20 }

/**
 * Рисует находки, начиная с последней по порядку поверх. `halo` — непрозрачность золотого ореола редких (0 — без него).
 * С `glow` на втором холсте остаётся только ДОБАВКА ореола, до `halo.hi`: её мерцание от 0 до 1 поверх неподвижной
 * картинки даёт ровно то же, что мерцание самих ореолов между lo и hi, — а рисунки, стоящие перед ореолом, из добавки вырезаны.
 */
type Plan = { finds: readonly IslandFindEntry[]; view: Box; scale: number; halo: { lo: number; hi: number } | null; skip?: string | null }

/** Последний нарисованный остров: в Мир заходят снова и снова, а находки те же — картинка переносится, а не рисуется заново */
let last: { key: string; pictures: HTMLCanvasElement[] } | null = null

export function drawFinds(el: HTMLCanvasElement, glow: HTMLCanvasElement | null, plan: Plan): void {
  const key = JSON.stringify([plan, !!glow, getComputedStyle(el).getPropertyValue('--color-reward')]), spots = [el, glow].filter((c) => c !== null)
  if (last?.key === key) {
    last.pictures.forEach((from, i) => {
      spots[i].width = from.width
      spots[i].height = from.height
      if (from.width && from.height) canvas2d(spots[i])?.drawImage(from, 0, 0)
    })
    return
  }
  paint(el, glow, plan)
  last = {
    key,
    pictures: spots.map((from) => {
      const copy = Object.assign(document.createElement('canvas'), { width: from.width, height: from.height })
      if (from.width && from.height) canvas2d(copy)?.drawImage(from, 0, 0)
      return copy
    }),
  }
}

function paint(el: HTMLCanvasElement, glow: HTMLCanvasElement | null, { finds, view, scale, halo, skip }: Plan): void {
  const ctx = canvas2d(el), top = glow ? canvas2d(glow) : null
  if (!ctx) return
  const color = painter(el), w = Math.round(view[2] * scale), h = Math.round(view[3] * scale)
  for (const c of [el, glow]) if (c) { c.width = w; c.height = h }
  const more = halo ? (halo.hi - halo.lo) / (1 - halo.lo) : 0, lit: { x: number; y: number; r: number }[] = []
  const put = (to: CanvasRenderingContext2D, key: string) => {
    for (const s of shapesOf(key)) {
      to.globalAlpha = s.alpha
      if (s.fill !== 'none') { to.fillStyle = color(s.fill); to.fill(s.path) }
      if (s.stroke !== 'none') { to.strokeStyle = color(s.stroke); to.lineWidth = s.width; to.lineCap = s.round ? 'round' : 'butt'; to.stroke(s.path) }
    }
  }
  finds.forEach((find, i) => {
    if (!findSprites[find.key] || find.startId === skip) return
    const { x, y, s } = findPosition(find, i), k = s * scale, at = [k, 0, 0, k, (x - view[0]) * scale, (y - view[1]) * scale] as const
    ctx.setTransform(...at)
    if (find.rarity === 'rare' && halo) {
      const ring = new Path2D(outline('circle', { cx: 0, cy: HALO.y, r: HALO.r }))
      for (const [to, alpha] of [[ctx, halo.lo], [top, more]] as const) {
        if (!to) continue
        to.setTransform(...at)
        to.globalAlpha = alpha
        to.fillStyle = color('var(--color-reward)')
        to.fill(ring)
      }
      lit.push({ x, y: y + HALO.y * s, r: HALO.r * s })
    }
    put(ctx, find.key)
    // добавка ореола не должна ложиться на то, что стоит перед ним; 44 — дальше этого от своей точки не тянется ни один рисунок
    if (top && lit.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 44 * s)) {
      top.setTransform(...at)
      top.globalCompositeOperation = 'destination-out'
      put(top, find.key)
      top.globalCompositeOperation = 'source-over'
    }
  })
}
