'use client'

import type { ReactNode } from 'react'
import { domAnimation, LazyMotion } from 'motion/react'
import { button, circle, div, ellipse, li, p, span } from 'motion/react-m'

/**
 * Анимации экранов /app без протяжки и без «перелётов» раскладки (31.12). Полный `motion` из motion/react весит в полтора
 * раза больше и при открытии меряет на экране каждый свой элемент — а тянуть пальцем у нас можно только реплику в переписке
 * (components/drag-later.tsx). Здесь тот же `motion.div` с теми же свойствами, кроме drag, layout и layoutId.
 * Элементы — поимённо из motion/react-m: `m` из motion/react тащит за собой и полный `motion` (в его react.mjs они стоят
 * рядом), это +13 КБ каждому экрану. Нужен ещё один — дописать его сюда.
 * Экран с такими анимациями обязан стоять внутри <Moving>, иначе они не заиграют: страница оборачивает его сама
 * (app/app/…/page.tsx), вкладки — в components/tab-*.tsx; сторож — tests/unit/everywhere.test.ts.
 */
export { AnimatePresence } from 'motion/react'
export const motion = { button, circle, div, ellipse, li, p, span }
export { useReducedMotion } from '@/lib/reduced-motion'

export function Moving({ children }: { children: ReactNode }) {
  return <LazyMotion features={domAnimation}>{children}</LazyMotion>
}
