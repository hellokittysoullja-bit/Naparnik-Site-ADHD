'use client'

import { useState } from 'react'

/** Кольцо таймера в рисунке 156 × 156: радиус 72 */
const LENGTH = 2 * Math.PI * 72
/** Длина дуги в пикселях телефона (кольцо 220 px, плотность 3) */
const PIXELS = 1914

/**
 * Дуга оставшегося времени: убывает по часовой стрелке от 12 часов (Tiimo), начало — под искрой.
 *
 * Каждый её сдвиг — перерисовка кольца вместе со свечением. За секунду она проходит один-два пикселя, поэтому рисуется не
 * 60 раз в секунду, а столько, чтобы шаг был не длиннее трети пикселя: глазу это то же движение, телефону — в 15 раз меньше
 * работы всю сессию (31.12). Плавный ход остался там, где он виден: короткий шаг, «+5 минут», возвращение из фона.
 */
export function RingArc({ progress, total, still }: { progress: number; total: number; still: boolean }) {
  const [at, setAt] = useState({ progress, far: false })
  if (at.progress !== progress) setAt({ progress, far: Math.abs(progress - at.progress) * total > 3 })
  const steps = Math.ceil((PIXELS / Math.max(1, total)) * 3)
  const pace = at.far || steps > 30 ? 'linear' : `steps(${steps}, end)`
  return (
    <svg className="sui focus-ring-arc pointer-events-none absolute -left-4 -top-4 size-[calc(100%+2rem)]" viewBox="0 0 156 156" aria-hidden="true">
      <circle
        cx="78"
        cy="78"
        r="72"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="6.5"
        strokeLinecap="round"
        style={{
          strokeDasharray: `${LENGTH * (1 - progress)} ${LENGTH}`,
          strokeDashoffset: -LENGTH * progress,
          transform: 'rotate(-90deg)',
          transformOrigin: '78px 78px',
          transition: still ? 'none' : `stroke-dashoffset 1s ${pace}, stroke-dasharray 1s ${pace}`,
        }}
      />
    </svg>
  )
}
