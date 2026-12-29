/**
 * Фоны экрана с кольцом (владелец 26.12: «синяя ночь, фиолетовый закат, зелёный лес — чередовались на рандом, но никогда
 * не повторялись»). Нарисованы кодом, мелками: design/scene/ring/draw.py. Порядок — перемешанный круг: за четыре сессии
 * человек видит все четыре, и новый круг не начинается с того, чем кончился прошлый, — подряд один фон не выпадает.
 */
export type RingBg = { key: 'blue' | 'violet' | 'forest' | 'newyear'; name: string; top: string; bottom: string }

export const RING_BGS: readonly RingBg[] = [
  { key: 'blue', name: 'Синяя ночь', top: '#1d2769', bottom: '#17314c' },
  { key: 'violet', name: 'Фиолетовый закат', top: '#38235f', bottom: '#361f4d' },
  { key: 'forest', name: 'Зелёный лес', top: '#134248', bottom: '#174139' },
  // с падающим снегом (владелец 28.12)
  { key: 'newyear', name: 'Новогодняя ночь', top: '#1a2463', bottom: '#2d4189' },
]
export const ringSrc = (key: RingBg['key'], size: '' | 'mini' | 'wide' = '') => `/scene/ring/${key}${size && `-${size}`}.webp`

const KEY = 'naparnik:ringBg'
type State = { now: string; next: string[] }

const known = (v: unknown): v is RingBg['key'] => RING_BGS.some((b) => b.key === v)
const byKey = (k: string) => RING_BGS.find((b) => b.key === k) ?? RING_BGS[0]

/** перемешанный круг, который не начинается с `last` */
export function shuffled(last: string, random: () => number = Math.random): RingBg['key'][] {
  const a = RING_BGS.map((b) => b.key)
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  if (a[0] === last) a.push(a.shift()!)
  return a
}

function read(): State {
  let now = ''
  let next: string[] = []
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<State> | null
    if (known(v?.now)) now = v.now
    if (Array.isArray(v?.next)) next = v.next.filter(known)
  } catch {
    /* хранилище закрыто или запись битая */
  }
  if (!next.length || next[0] === now) next = shuffled(now)
  return { now, next }
}
function write(s: State) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* приватный режим */
  }
}

/** фон идущей сессии (после обновления страницы — тот же) */
export function currentRing(): RingBg {
  if (typeof window === 'undefined') return RING_BGS[0]
  const s = read()
  if (!s.now) write(s)
  return byKey(s.now || s.next[0])
}
/** какой фон будет у следующей сессии — его картинку готовим заранее, пока человек выбирает шаг */
export function upcomingRing(): RingBg {
  const s = read()
  write(s)
  return byKey(s.next[0])
}
/** сессия началась: берём следующий фон из очереди */
export function takeRing(): RingBg {
  const [now, ...next] = read().next
  write({ now, next })
  return byKey(now)
}
