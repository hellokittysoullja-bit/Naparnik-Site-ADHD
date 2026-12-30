import { inIdle } from '@/lib/lazy-part'

/**
 * Простые планы — отдельный кусок кода: нужен он, только когда сервер молчит, и в общий пакет страниц не входит. Зато
 * качается заранее, в простое, на любом экране /app: когда сеть пропадёт, качать его будет поздно (№164).
 */
export const loadSimplePlan = () => import('@/lib/simple-plan')

export const preloadSimplePlan = (): (() => void) => inIdle(() => loadSimplePlan().then(() => true))
