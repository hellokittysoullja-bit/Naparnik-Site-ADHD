'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { FocusCat } from '@/components/focus-cat'
import { plural } from '@/lib/plural'
import { useReducedMotion } from '@/lib/reduced-motion'
import { trimLabel } from '@/lib/utils'
import { playClosed } from './scene'
import { drawStamp, stampWords } from './stamp'

/** Насколько плотно стоят шаги на листке: кегль, просвет между строками, поля листка. Первая — как на согласованном макете */
const DENSE = [
  { font: 14, gap: 6.5, tick: 15, title: 21, pad: '20px 20px 22px' },
  { font: 13, gap: 4.5, tick: 14, title: 19, pad: '17px 18px 19px' },
  { font: 12, gap: 3, tick: 12, title: 17, pad: '14px 16px 16px' },
] as const

const all = (n: number) => (n === 2 ? ['Оба', 'шага'] : [n % 10 === 1 && n % 100 !== 11 ? 'Весь' : 'Все', `${n} ${plural(n, 'шаг', 'шага', 'шагов')}`])

/** Печать — справа, чуть выше середины листка; название в две строки она не закрывает: короткий листок под ним подрастает */
function seat(note: HTMLElement, name: HTMLElement, stamp: HTMLElement) {
  const under = name.offsetHeight > parseFloat(getComputedStyle(name).lineHeight) * 1.5 ? name.offsetTop + name.offsetHeight - 14 : 0
  if (note.offsetHeight < under + 130) note.style.minHeight = `${under + 130}px`
  const h = note.offsetHeight
  stamp.style.top = `${Math.round(Math.min(h - 128, Math.max(h * 0.47 - 61, under)))}px`
}

/**
 * Дело закрыто целиком (владелец 31.12): листок со всеми шагами, печать и конфетти вместо обычного «Сделано.». Кнопки
 * под листком даёт Фокус. Коснулся экрана — сразу итог; «уменьшить движение» — итог без сцены
 */
export function DealClosed({ title, steps, onReady, children }: { title: string; steps: string[]; onReady: () => void; children: ReactNode }) {
  const still = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const stamp = useRef<HTMLCanvasElement>(null)
  const scene = useRef<ReturnType<typeof playClosed> | null>(null)
  const tell = useRef(onReady)
  // сколько места: сначала шаги плотнее, а не помогло — середина списка одной строкой
  const [dense, setDense] = useState(0)
  const [room, setRoom] = useState(steps.length)
  const [fits, setFits] = useState(false)
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const e = root.current
    if (!e || fits) return
    const over = e.getBoundingClientRect().bottom + parseFloat(getComputedStyle(e).marginBottom) - window.innerHeight
    if (over <= 0.5) setFits(true)
    else if (dense < DENSE.length - 1) setDense(dense + 1)
    else {
      const row = e.querySelector('li')?.getBoundingClientRect().height ?? 15
      const next = Math.max(3, Math.min(room - 1, steps.length - Math.ceil(over / (row + DENSE[dense].gap)) - 1))
      if (next < room) setRoom(next)
      else setFits(true)
    }
  }, [dense, room, fits, steps.length])

  useLayoutEffect(() => {
    const e = root.current
    const canvas = stamp.current
    if (!fits || !e || !canvas) return
    const part = (name: string, from: Element = e) => from.querySelector<HTMLElement>(`[data-dc="${name}"]`)!
    seat(part('note'), part('name'), part('stamp'))
    const press = () => drawStamp(canvas, Math.round(122 * Math.min(3, window.devicePixelRatio || 1)), stampWords(steps.length))
    press()
    // шрифт печати ещё не приехал — перерисуем, когда приедет: до удара печати больше двух секунд
    if (!document.fonts.check('800 19px Manrope', 'СДЕЛАНО1')) void document.fonts.load('800 19px Manrope', 'СДЕЛАНО1').then(press, () => {})
    const show = () => {
      setReady(true)
      tell.current()
    }
    if (still) return show()
    const parts = (name: string) => [...e.querySelectorAll<HTMLElement>(`[data-dc="${name}"]`)]
    const play = playClosed(
      {
        cat: part('cat').firstElementChild as HTMLElement,
        glow: part('glow'),
        title: part('title'),
        sub: part('sub'),
        note: part('note'),
        rows: parts('row').map((r) => ({ ring: part('ring', r), tick: part('tick', r), line: part('line', r), text: part('text', r) })),
        stamp: part('stamp'),
        actions: [...part('actions').querySelectorAll<HTMLElement>('button, a')],
      },
      show,
    )
    scene.current = play
    return play.stop
    // сцена играет один раз: пока экран открыт, дело и шаги те же
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fits])

  const d = DENSE[dense]
  const hidden = steps.length - room
  const rows = hidden > 0 ? [...steps.slice(0, room - 2), `и ещё ${hidden + 1} ${plural(hidden + 1, 'шаг', 'шага', 'шагов')}`, steps[steps.length - 1]] : steps
  const [whole, count] = all(steps.length)
  return (
    <div
      ref={root}
      onPointerDown={() => scene.current?.skip()}
      data-deal-closed=""
      className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-2 px-4 pb-3 pt-[max(0.75rem,var(--sat))]"
    >
      <div className="relative flex flex-col items-center gap-1">
        <div data-dc="cat" className="flex [&_.cat-shadow]:hidden">
          {/* тот же кот, что сидел рядом всю сессию: новый холст и слои не создаются — праздник начинается без запинки */}
          <FocusCat expression="excited" action="celebrate" awake={!ready} label="Напарник радуется" className="size-[clamp(62px,calc((100dvh-var(--sat))*0.2-57px),112px)]" />
        </div>
        <h1 data-dc="title" className="text-[32px] font-extrabold leading-[1.1] tracking-[-0.02em]">
          Дело закрыто!
        </h1>
        {/* свечение за котом и надписью: центр — там же, где на согласованном макете, на надписи */}
        <i data-dc="glow" aria-hidden="true" className="pointer-events-none absolute bottom-[-162px] left-1/2 z-[-1] -ml-[180px] size-[360px] opacity-0" style={{ background: 'radial-gradient(closest-side,rgba(247,199,71,.30),rgba(160,236,42,.10) 55%,transparent)' }} />
      </div>
      <p data-dc="sub" className="max-w-full px-2 text-center text-[17px] leading-[1.45] text-[#f2f2ec] [overflow-wrap:anywhere]">
        «{trimLabel(title, 60)}». {whole} <b className="font-semibold text-primary">{count}</b>.
      </p>
      <section data-dc="note" aria-label="Все шаги сделаны" className="note-card relative w-full rotate-[-1.2deg]" style={{ padding: d.pad, minHeight: 148 }}>
        <p data-dc="name" className="line-clamp-2 font-extrabold leading-[1.15] tracking-[-0.02em] [overflow-wrap:anywhere]" style={{ fontSize: d.title, marginBottom: d.gap + 5.5 }}>
          {title}
        </p>
        <ul className="grid font-semibold leading-[1.2]" style={{ gap: d.gap, fontSize: d.font }}>
          {rows.map((text, i) => (
            <li key={i} data-dc="row" className="relative flex min-w-0 items-center gap-2">
              <i data-dc="ring" aria-hidden="true" className="absolute left-0 rounded-full border-2 border-[#b98a52] opacity-0" style={{ width: d.tick, height: d.tick }} />
              <svg data-dc="tick" aria-hidden="true" viewBox="0 0 24 24" width={d.tick} height={d.tick} className="shrink-0">
                <circle cx="12" cy="12" r="11" fill="#7cb518" />
                <path d="M6.5 12.5 10.5 16.5 17.5 8.5" fill="none" stroke="#fff8e6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span data-dc="text" className="relative min-w-0 opacity-[0.72]">
                <span className="block truncate">{text}</span>
                <i data-dc="line" aria-hidden="true" className="absolute inset-x-[-2px] top-[54%] h-[2.5px] origin-left rounded-[2px] bg-[#b98a52]" />
              </span>
            </li>
          ))}
        </ul>
        <span data-dc="stamp" aria-hidden="true" className="pointer-events-none absolute right-3.5 z-[3] size-[122px] rotate-[-14deg]">
          <canvas ref={stamp} className="block size-full" />
        </span>
      </section>
      <div data-dc="actions" className="mt-1 flex w-full flex-col gap-2" aria-hidden={!ready} style={{ pointerEvents: ready ? 'auto' : 'none' }}>
        {children}
      </div>
    </div>
  )
}
