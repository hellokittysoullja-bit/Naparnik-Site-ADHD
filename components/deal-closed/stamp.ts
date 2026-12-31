/**
 * Печать «Сделано» на листке закрытого дела (владелец 31.12: «печать более красивую, более детали красивые»): зубчатый
 * край, лучи вокруг лапы, лента «12 из 12», дата и следы краски. Рисуется кодом один раз, до начала сцены, в маленький
 * холст; дальше это одна готовая картинка, которую двигает видеокарта. Лапа — контур отпечатка из эталона кота
 * (public/mascot/reveal/print-cat.svg). Все размеры — в своих единицах: печать 212 × 212.
 */
const INK = '#d8362f'
const BOX = 212
const TURN = Math.PI * 2

/** Мелкие повреждения краски: каждый раз одни и те же, от запуска к запуску печать не меняется */
function sand(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

function paw(): Path2D {
  const p = new Path2D('M32 37C47 36 62 50 62 66C62 82 50 88 38 88C25 88 2 82 2 66C2 50 17 38 32 37Z')
  for (const [x, y, rx, ry, turn] of [
    [17, 13.5, 10.5, 12, -12],
    [60, 17.5, 12, 13, 8],
    [87, 45.5, 10, 10.5, 0],
  ]) {
    const pad = new Path2D()
    pad.ellipse(x, y, rx, ry, (turn * Math.PI) / 180, 0, TURN)
    p.addPath(pad)
  }
  return p
}
const spark = (r: number) => new Path2D(`M0 ${-r}Q0 0 ${r} 0Q0 0 0 ${r}Q0 0 ${-r} 0Q0 0 0 ${-r}Z`)
function star(r: number): Path2D {
  let d = ''
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5
    const q = i % 2 ? r * 0.45 : r
    d += `${i ? 'L' : 'M'}${Math.sin(a) * q} ${-Math.cos(a) * q}`
  }
  return new Path2D(`${d}Z`)
}
function edge(): Path2D {
  const p = new Path2D()
  for (let i = 0; i <= 900; i++) {
    const a = (i / 900) * TURN
    const r = 96 + 6.5 * Math.abs(Math.sin(20 * a))
    if (i) p.lineTo(Math.sin(a) * r, -Math.cos(a) * r)
    else p.moveTo(Math.sin(a) * r, -Math.cos(a) * r)
  }
  p.closePath()
  p.arc(0, 0, 91.5, 0, TURN)
  return p
}

export type StampWords = { top: string; ribbon: string; date: string }

export function drawStamp(canvas: HTMLCanvasElement, px: number, words: StampWords): void {
  canvas.width = canvas.height = px
  const g = canvas.getContext('2d')
  if (!g) return
  const font = (size: number) => (g.font = `800 ${size}px Manrope, sans-serif`)
  const ring = (r: number) => {
    g.beginPath()
    g.arc(0, 0, r, 0, TURN)
  }
  const placed = (x: number, y: number, turn: number, draw: () => void) => {
    g.save()
    g.translate(x, y)
    g.rotate(turn)
    draw()
    g.restore()
  }
  /** вырезать, а не закрасить: сквозь прорезь видна бумага */
  const cut = (draw: () => void) => {
    g.save()
    g.globalCompositeOperation = 'destination-out'
    draw()
    g.restore()
  }
  /** слово по дуге; `low` — по нижней, тоже слева направо. Возвращает половину занятого угла */
  const around = (text: string, r: number, gap: number, low = false) => {
    const wide = [...text].map((c) => g.measureText(c).width + gap)
    const sum = wide.reduce((a, v) => a + v, 0) - gap
    let at = -sum / 2
    g.textAlign = 'center'
    ;[...text].forEach((c, i) => {
      const mid = (at + (wide[i] - gap) / 2) / r
      placed(0, 0, low ? -mid : mid, () => g.fillText(c, 0, low ? r : -r))
      at += wide[i]
    })
    return sum / r / 2
  }

  g.setTransform(px / BOX, 0, 0, px / BOX, px / 2, px / 2)
  g.fillStyle = g.strokeStyle = INK
  g.lineJoin = g.lineCap = 'round'
  // край и тонкое кольцо внутри него
  g.fill(edge(), 'evenodd')
  g.lineWidth = 1.6
  ring(87.6)
  g.stroke()
  // слово сверху, искры по бокам от него
  font(20)
  const half = around(words.top, 66, 4.4) + 0.2
  for (const s of [-half, half]) placed(0, 0, s, () => placed(0, -73, 0, () => g.fill(spark(7))))
  // лучи и тёмный круг с лапой
  g.lineWidth = 1.5
  g.beginPath()
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TURN
    const inner = i % 2 ? 55 : 52.5
    g.moveTo(Math.sin(a) * 59.5, -Math.cos(a) * 59.5)
    g.lineTo(Math.sin(a) * inner, -Math.cos(a) * inner)
  }
  g.stroke()
  ring(48.5)
  g.fill()
  cut(() => {
    placed(1.5, -15.5, -0.12, () => {
      g.scale(0.49, 0.49)
      g.translate(-48.5, -45)
      g.fill(paw())
    })
    for (const [x, y, r] of [
      [-32, -20, 5],
      [35, -25, 3.8],
      [-24, -35, 2.8],
    ])
      placed(x, y, 0, () => g.fill(spark(r)))
  })
  // лента: просвет вокруг, тело, загнутые концы, прорезанные буквы и строчка
  cut(() => g.fill(new Path2D('M-108 19.5H108V54.5H-108Z')))
  g.fill(new Path2D('M-80 23.5Q0 18.5 80 23.5V50.5Q0 45.5 -80 50.5Z'))
  for (const s of [-1, 1]) {
    g.save()
    g.scale(s, 1)
    g.fill(new Path2D('M83.5 28.5L104 30.5L97 42.5L104 56.5L83.5 55Z'))
    g.fill(new Path2D('M70 52.1L80 52.9L80 58.5Z'))
    g.restore()
  }
  cut(() => {
    font(words.ribbon.length > 8 ? 17 : 19)
    g.textAlign = 'center'
    g.fillText(words.ribbon, 0.5, 41.5)
    const side = g.measureText(words.ribbon).width / 2 + 14
    for (const x of [-side, side]) placed(x, 35.4, 0, () => g.fill(star(4.6)))
    g.lineWidth = 1.1
    g.stroke(new Path2D('M-77 26.3Q0 21.3 77 26.3'))
    g.stroke(new Path2D('M-77 47.7Q0 42.7 77 47.7'))
  })
  font(12.5)
  around(words.date, 81, 1.6, true)
  // краска легла неровно: крапинки и места, где подушечка была суше
  cut(() => {
    const r = sand(11)
    for (let i = 0; i < 420; i++) {
      g.globalAlpha = 0.3 + r() * 0.55
      g.beginPath()
      g.arc((r() - 0.5) * BOX, (r() - 0.5) * BOX, 0.25 + r() ** 4 * 1.5, 0, TURN)
      g.fill()
    }
    g.globalAlpha = 1
    for (let i = 0; i < 18; i++) {
      const [x, y, size] = [(r() - 0.5) * 190, (r() - 0.5) * 190, 6 + r() * 15]
      const dry = g.createRadialGradient(x, y, 0, x, y, size)
      dry.addColorStop(0, 'rgba(0,0,0,.22)')
      dry.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = dry
      g.fillRect(x - size, y - size, size * 2, size * 2)
    }
    const light = g.createLinearGradient(-60, -80, 70, 95)
    light.addColorStop(0.6, 'rgba(0,0,0,0)')
    light.addColorStop(1, 'rgba(0,0,0,.22)')
    g.fillStyle = light
    g.fillRect(-BOX / 2, -BOX / 2, BOX, BOX)
  })
}

const MONTHS = ['ЯНВАРЯ', 'ФЕВРАЛЯ', 'МАРТА', 'АПРЕЛЯ', 'МАЯ', 'ИЮНЯ', 'ИЮЛЯ', 'АВГУСТА', 'СЕНТЯБРЯ', 'ОКТЯБРЯ', 'НОЯБРЯ', 'ДЕКАБРЯ']
export const stampWords = (steps: number, day = new Date()): StampWords => ({
  top: 'СДЕЛАНО',
  ribbon: `${steps} ИЗ ${steps}`,
  date: `${day.getDate()} ${MONTHS[day.getMonth()]}`,
})
