'use client'

import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { blurredRamp, type Ramp } from '@/lib/soft-light'

/**
 * СЕВЕРНОЕ СИЯНИЕ — только если найдено (rare). Два полотна с разными периодами: один слой читается как «анимация», два
 * в противофазе — как погода. Держится в верхней трети, далеко от текста; blend 'screen' складывает свет, не
 * перекрашивает сцену.
 *
 * Полотно — размытый градиент (было filter: blur на анимируемом слое). Размытие считается один раз в маленькую картинку
 * (lib/soft-light.ts), и дальше видеокарта только двигает её: живой фильтр она пересчитывала на каждом кадре, всё время,
 * пока открыт экран, — главная причина лагов у тех, кто сияние заработал (31.12).
 */
const VEILS: { className: string; ramp: Ramp; blur: number }[] = [
  {
    className: 'aurora-veil absolute inset-x-[-10%] top-0 h-full',
    blur: 40,
    ramp: { angle: 175, stops: [[0, 0.82, 0.16, 155, 0.3], [0.42, 0.78, 0.13, 190, 0.14], [0.78, 0, 0, 0, 0]] },
  },
  {
    className: 'aurora-veil aurora-veil-2 absolute inset-x-[-14%] top-0 h-[78%]',
    blur: 64,
    ramp: { angle: 168, stops: [[0, 0.86, 0.18, 145, 0.2], [0.55, 0.8, 0.12, 205, 0.1], [0.82, 0, 0, 0, 0]] },
  },
]

export function Aurora() {
  return (
    <div data-aurora-layer="" className="absolute inset-x-0 top-0 h-[46vh] overflow-hidden" style={{ mixBlendMode: 'screen' }}>
      {VEILS.map((v) => (
        <div key={v.blur} className={v.className}>
          <Veil ramp={v.ramp} blur={v.blur} />
        </div>
      ))}
    </div>
  )
}

function Veil({ ramp, blur }: { ramp: Ramp; blur: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  // до отрисовки: сияние есть уже в первом показанном кадре
  useLayoutEffect(() => {
    const el = ref.current, box = el?.parentElement
    if (!el || !box) return
    const draw = () => {
      const w = box.offsetWidth, h = box.offsetHeight
      if (w && h) blurredRamp(el, w, h, ramp, blur)
    }
    draw()
    window.addEventListener('resize', draw)
    return () => window.removeEventListener('resize', draw)
  }, [ramp, blur])
  const out = 3 * blur
  return <canvas ref={ref} width={1} height={1} className="absolute max-w-none" style={{ left: -out, top: -out, width: `calc(100% + ${2 * out}px)`, height: `calc(100% + ${2 * out}px)` } as CSSProperties} />
}
