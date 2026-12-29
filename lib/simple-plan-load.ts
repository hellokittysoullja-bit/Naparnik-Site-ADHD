/**
 * Простые планы — отдельный кусок кода: нужен он, только когда сервер молчит, и в общий пакет страниц не входит. Зато
 * качается заранее, в простое, на любом экране /app: когда сеть пропадёт, качать его будет поздно (№164).
 */
export const loadSimplePlan = () => import('@/lib/simple-plan')

export function preloadSimplePlan(): void {
  const get = () => void loadSimplePlan().catch(() => {})
  // requestIdleCallback в Safari появился недавно и включён не у всех
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(get, { timeout: 5000 })
  else window.setTimeout(get, 1500)
}
