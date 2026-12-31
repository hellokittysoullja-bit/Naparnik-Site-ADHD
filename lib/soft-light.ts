/**
 * Размытый прямоугольник с наклонным градиентом — картинкой: то же, что `background: linear-gradient(…)` с `filter: blur()`,
 * но размыто один раз и лежит в холсте в десятки раз меньше экрана. Размытое пятно не содержит мелких деталей, поэтому
 * шага в треть радиуса хватает: растянутая картинка отличается от настоящего размытия не больше чем на единицу из 255.
 */

/** Градиент CSS: угол и цвета (место 0..1, затем oklch: светлота, насыщенность, оттенок, непрозрачность) */
export type Ramp = { angle: number; stops: readonly (readonly [at: number, l: number, c: number, h: number, a: number])[] }

type Lab = [l: number, a: number, b: number, alpha: number]

/** цвета CSS смешивает в oklab, умножив на непрозрачность; у полностью прозрачного цвета своего оттенка нет */
const lab = ([, l, c, h, a]: Ramp['stops'][number]): Lab => {
  const t = (h * Math.PI) / 180
  return [l * a, c * Math.cos(t) * a, c * Math.sin(t) * a, a]
}

const gamma = (v: number) => {
  const c = Math.min(1, Math.max(0, v))
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
}

/** oklab, умноженный на непрозрачность → sRGB, умноженный на неё же */
function rgb([L, A, B, alpha]: Lab): [number, number, number, number] {
  if (alpha <= 0) return [0, 0, 0, 0]
  const l0 = L / alpha, a0 = A / alpha, b0 = B / alpha
  const l = (l0 + 0.3963377774 * a0 + 0.2158037573 * b0) ** 3
  const m = (l0 - 0.1055613458 * a0 - 0.0638541728 * b0) ** 3
  const s = (l0 - 0.0894841775 * a0 - 1.291485548 * b0) ** 3
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * alpha,
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * alpha,
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * alpha,
    alpha,
  ]
}

export function rampAt(ramp: Ramp, t: number): [number, number, number, number] {
  const s = ramp.stops
  let i = 0
  while (i < s.length - 2 && t > s[i + 1][0]) i++
  const from = lab(s[i]), to = lab(s[i + 1]), k = Math.min(1, Math.max(0, (t - s[i][0]) / (s[i + 1][0] - s[i][0])))
  return rgb([0, 1, 2, 3].map((j) => from[j] + (to[j] - from[j]) * k) as Lab)
}

/** Размытие по одной стороне: `n` значений по `cell` точек */
function smear(from: Float32Array, to: Float32Array, n: number, step: number, lines: number, jump: number, sigma: number) {
  const r = Math.ceil(3 * sigma), k = Array.from({ length: r + 1 }, (_, i) => Math.exp(-(i * i) / (2 * sigma * sigma)))
  const sum = k[0] + 2 * k.slice(1).reduce((a, b) => a + b, 0)
  for (let y = 0; y < lines; y++)
    for (let x = 0; x < n; x++)
      for (let c = 0; c < 4; c++) {
        let v = 0
        for (let d = -r; d <= r; d++) {
          const q = x + d
          if (q >= 0 && q < n) v += from[y * jump + q * step + c] * k[Math.abs(d)]
        }
        to[y * jump + x * step + c] = v / sum
      }
}

/** Рисует в холст прямоугольник w×h с градиентом `ramp`, размытый на `blur` точек, с полями по 3·blur со всех сторон */
export function blurredRamp(el: HTMLCanvasElement, w: number, h: number, ramp: Ramp, blur: number): void {
  const out = 3 * blur, step = blur / 3
  const nx = Math.ceil((w + 2 * out) / step), ny = Math.ceil((h + 2 * out) / step)
  const sx = (w + 2 * out) / nx, sy = (h + 2 * out) / ny
  // линия градиента CSS: через середину, длина |w·sin| + |h·cos|
  const t = (ramp.angle * Math.PI) / 180, dx = Math.sin(t), dy = -Math.cos(t), len = Math.abs(w * dx) + Math.abs(h * dy)
  let a = new Float32Array(nx * ny * 4), b = new Float32Array(nx * ny * 4)
  /** какая часть клетки лежит внутри прямоугольника */
  const inside = (p: number, size: number, max: number) => Math.max(0, Math.min(p + size, max) - Math.max(p, 0)) / size
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const px = x * sx - out, py = y * sy - out, part = inside(px, sx, w) * inside(py, sy, h)
      if (!part) continue
      const cx = Math.min(w, Math.max(0, px + sx / 2)), cy = Math.min(h, Math.max(0, py + sy / 2))
      const color = rampAt(ramp, ((cx - w / 2) * dx + (cy - h / 2) * dy) / len + 0.5)
      for (let c = 0; c < 4; c++) a[(y * nx + x) * 4 + c] = color[c] * part
    }
  smear(a, b, nx, 4, ny, nx * 4, blur / sx)
  ;[a, b] = [b, a]
  smear(a, b, ny, nx * 4, nx, 4, blur / sy)
  el.width = nx
  el.height = ny
  const ctx = el.getContext('2d')
  if (!ctx) return
  const img = ctx.createImageData(nx, ny)
  for (let i = 0; i < b.length; i += 4) {
    const alpha = b[i + 3]
    if (alpha < 1 / 1020) continue
    for (let c = 0; c < 3; c++) img.data[i + c] = Math.round((b[i + c] / alpha) * 255)
    img.data[i + 3] = Math.round(alpha * 255)
  }
  ctx.putImageData(img, 0, 0)
}
