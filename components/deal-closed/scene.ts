import { confetti, type Burst } from '@/components/break-reveal/confetti'
import { hapticReward } from '@/lib/haptics'
import { playStamp } from '@/lib/reward-sound'

/**
 * Праздник закрытого дела (владелец 31.12: второй вариант, а свечение и «Дело закрыто!» — один в один из первого).
 * Свечение за котом → надпись выпрыгивает → прилетает листок → шаги вычёркиваются → печать → конфетти → кнопки.
 *
 * Чтобы шло ровно и на самом слабом телефоне:
 *  - раскладка считается один раз, до первого кадра: дальше меняются только сдвиг, размер и прозрачность — их двигает
 *    видеокарта, а не страница;
 *  - каждое движение создаётся в свой миг и снимается по окончании: одновременно живут 5–9 маленьких слоёв, а не сорок;
 *  - печать — одна готовая картинка, конфетти — один холст поверх страницы.
 * Вид «в покое» задан в разметке (deal-closed.tsx): сцена только прячет части и отпускает их на место.
 */
const POP = 'cubic-bezier(.2,.8,.3,1)'
const RISE = 'cubic-bezier(.16,.84,.3,1)'
const NOTE = 'rotate(-1.2deg)'
const STAMP = 'rotate(-14deg)'

export type Stage = {
  cat: HTMLElement
  glow: HTMLElement
  title: HTMLElement
  sub: HTMLElement
  note: HTMLElement
  rows: { ring: HTMLElement; tick: HTMLElement; line: HTMLElement; text: HTMLElement }[]
  stamp: HTMLElement
  actions: HTMLElement[]
}

/** Когда что начинается, мс от появления экрана. Чем длиннее дело, тем быстрее идёт галочка: весь список — меньше секунды */
export function timing(rows: number) {
  const step = Math.max(45, Math.min(170, 900 / Math.max(1, rows)))
  const list = 1560
  const stamp = Math.round(list + step * Math.max(0, rows - 1) + 295)
  return { step, list, stamp, land: stamp + 270, buttons: stamp + 670, end: stamp + 2500 }
}

/** Прыжки кота одной анимацией: [начало, высота, длительность] */
function hops(cat: HTMLElement, list: [number, number, number][]): Animation {
  const k = list.flatMap(([from, h, d]) => [
    [from, 0, 1, 1],
    [from + 110, 0, 1.07, 0.9],
    [from + 110 + d * 0.42, -h, 0.96, 1.06],
    [from + 110 + d * 0.84, 0, 1, 1],
    [from + 110 + d * 0.92, 0, 1.08, 0.9],
    [from + 110 + d * 1.15, 0, 1, 1],
  ])
  const end = k[k.length - 1][0] || 1
  return cat.animate(
    k.map(([t, y, sx, sy], i) => ({
      offset: t / end,
      transform: `translateY(${y}px) scale(${sx},${sy})`,
      easing: i % 6 === 1 ? 'cubic-bezier(.2,.75,.4,1)' : i % 6 === 2 ? 'cubic-bezier(.6,0,.85,.4)' : 'ease-out',
    })),
    { duration: end },
  )
}

const middle = (e: Element) => {
  const r = e.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}
/** надпись выпрыгивает: хлопок от кота и горсть с верхних углов. Залп печати втрое больше — главный миг она, а не надпись */
export function titleBursts(cat: { x: number; y: number }, w: number): Burst[] {
  return [
    { ...cat, count: 34, angle: -Math.PI / 2, spread: 2.1, speed: [380, 900], delay: 60, stagger: 90, jitter: [14, 8] },
    { x: -10, y: -30, count: 18, angle: Math.PI * 0.3, spread: 1.1, speed: [380, 1050], stagger: 300, jitter: [10, 40] },
    { x: w + 10, y: -30, count: 18, angle: Math.PI * 0.7, spread: 1.1, speed: [380, 1050], stagger: 300, jitter: [10, 40] },
  ]
}
/** печать упала: брызги от неё и праздник на весь экран — как после разбивки (components/break-reveal/confetti.ts) */
export function stampBursts(stamp: { x: number; y: number }, cat: { x: number; y: number }, w: number): Burst[] {
  return [
    { ...stamp, count: 42, angle: -Math.PI / 2, spread: 6.2, speed: [260, 820], stagger: 60, jitter: [18, 18] },
    { x: -10, y: -30, count: 48, angle: Math.PI * 0.3, spread: 1.1, speed: [380, 1050], delay: 160, stagger: 380, jitter: [10, 40] },
    { x: w + 10, y: -30, count: 48, angle: Math.PI * 0.7, spread: 1.1, speed: [380, 1050], delay: 160, stagger: 380, jitter: [10, 40] },
    { x: w * 0.5, y: -24, count: 30, angle: Math.PI * 0.5, spread: 0.5, speed: [40, 220], delay: 310, stagger: 600, jitter: [w * 0.5, 20] },
    { ...cat, count: 36, angle: -Math.PI / 2, spread: 2.1, speed: [380, 900], delay: 220, stagger: 90, jitter: [14, 8] },
  ]
}

/**
 * Играет сцену. `skip` — коснулись экрана: сразу итог. `ready` зовётся, когда пора показать кнопки и меню; после `stop`
 * (ушли с экрана) не зовётся ничего.
 */
export function playClosed(s: Stage, ready: () => void): { skip: () => void; stop: () => void } {
  const t = timing(s.rows.length)
  const timers: number[] = []
  const live = new Set<Animation>()
  const hidden = [s.title, s.sub, s.note, s.stamp, ...s.actions, ...s.rows.map((r) => r.tick)]
  let over = false
  const at = (ms: number, act: () => void) => timers.push(window.setTimeout(act, ms))
  /** движение живёт, пока идёт; закончилось — элемент стоит, как в разметке */
  const move = (e: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const a = e.animate(frames, options)
    live.add(a)
    e.style.opacity = ''
    a.onfinish = () => live.delete(a)
    return a
  }
  const rise = (e: HTMLElement, y: number, duration: number) =>
    move(e, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }], { duration, easing: RISE })

  for (const e of hidden) e.style.opacity = '0'
  for (const r of s.rows) {
    r.line.style.transform = 'scaleX(0)'
    r.text.style.opacity = r.ring.style.opacity = '1'
  }
  // надпись и листок конфетти облетает сзади: буквы читаются. Места меряются один раз, пока ничего не двигается
  const [title, sub, note] = [s.title, s.sub, s.note].map((e) => e.getBoundingClientRect())
  const holes = [title, sub]
  const cat = () => {
    const c = middle(s.cat)
    return { x: c.x, y: c.y - s.cat.offsetHeight * 0.05 }
  }

  at(0, () => live.add(hops(s.cat, [[180, 24, 520], [t.land + 30, 54, 560], [t.land + 790, 30, 460]])))
  at(250, () => {
    live.add(
      s.glow.animate(
        [
          { opacity: 0, transform: 'scale(.4)' },
          { opacity: 1, transform: 'scale(1.05)', offset: 0.5 },
          { opacity: 0.85, transform: 'scale(1)' },
        ],
        { duration: 1100, easing: 'ease-out', fill: 'forwards' },
      ),
    )
  })
  at(430, () => confetti(titleBursts(cat(), window.innerWidth), { duration: 2200, avoid: holes }))
  at(520, () =>
    move(s.title, [{ opacity: 0, transform: 'scale(.55)' }, { opacity: 1, transform: 'scale(1.1)', offset: 0.6 }, { opacity: 1, transform: 'scale(1)' }], { duration: 520, easing: POP }),
  )
  at(860, () => rise(s.sub, 22, 420))
  at(1000, () => {
    holes.push(note)
    move(
      s.note,
      [
        { opacity: 0, transform: 'translateY(60px) rotate(3deg)' },
        { opacity: 1, transform: 'translateY(-5px) rotate(-1.8deg)', offset: 0.7 },
        { opacity: 1, transform: NOTE },
      ],
      { duration: 480, easing: POP },
    )
  })
  s.rows.forEach((r, i) => {
    const from = t.list + i * t.step
    at(from, () => {
      move(r.tick, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.35)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 230 })
    })
    at(from + 40, () => {
      r.line.style.transform = ''
      live.add(r.line.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 170, easing: 'cubic-bezier(.3,.7,.3,1)' }))
      r.text.style.opacity = ''
      live.add(r.text.animate([{ opacity: 1 }, { opacity: 0.72 }], { duration: 170 }))
    })
    // галочка в этот миг больше кружка и закрывает его целиком: гасить кружок отдельным движением незачем
    at(from + 140, () => (r.ring.style.opacity = ''))
  })
  at(t.stamp, () =>
    move(
      s.stamp,
      [
        { opacity: 0, transform: 'rotate(8deg) scale(2.9)' },
        { opacity: 1, transform: 'rotate(-6deg) scale(1.9)', offset: 0.45 },
        { opacity: 1, transform: `${STAMP} scale(.93)`, offset: 0.82 },
        { opacity: 1, transform: `${STAMP} scale(1)` },
      ],
      { duration: 330, easing: 'cubic-bezier(.5,0,.9,.6)' },
    ),
  )
  const land = () => {
    playStamp()
    hapticReward()
    confetti(stampBursts(middle(s.stamp), cat(), window.innerWidth), { duration: 3000, avoid: [title, sub, note] })
  }
  at(t.land, () => {
    live.add(
      s.note.animate(
        [{ transform: NOTE }, { transform: 'translateY(7px) rotate(-.2deg)', offset: 0.2 }, { transform: 'translateY(-3px) rotate(-1.9deg)', offset: 0.5 }, { transform: NOTE }],
        { duration: 340 },
      ),
    )
    land()
  })
  s.actions.forEach((e, i) => at(t.buttons + i * 80, () => rise(e, 14, 380)))
  at(t.buttons, ready)
  // праздник отыграл — свечение тает так же мягко, как пришло
  at(t.end - 1200, () => fadeGlow())

  function fadeGlow() {
    const from = Number(getComputedStyle(s.glow).opacity)
    s.glow.animate([{ opacity: from }, { opacity: 0 }], { duration: 1200, easing: 'ease-in-out', fill: 'forwards' })
  }
  function clear() {
    timers.forEach(clearTimeout)
    live.forEach((a) => a.cancel())
    live.clear()
    for (const e of hidden) e.style.opacity = ''
    for (const r of s.rows) {
      r.line.style.transform = r.text.style.opacity = r.ring.style.opacity = ''
    }
  }
  const begun = performance.now()
  return {
    skip() {
      // первые полсекунды — ещё тот же палец, что нажал «Сделал»; после печати пропускать нечего
      const gone = performance.now() - begun
      if (over || gone < 500 || gone > t.land) return
      over = true
      clear()
      s.glow.style.opacity = '0.85'
      window.setTimeout(fadeGlow, 1300)
      land()
      ready()
    },
    stop() {
      over = true
      clear()
    },
  }
}
