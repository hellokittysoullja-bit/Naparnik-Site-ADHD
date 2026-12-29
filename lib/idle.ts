/** Когда браузер свободен. requestIdleCallback в Safari появился недавно и включён не у всех */
export function whenIdle(run: () => void): void {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 5000 })
  else window.setTimeout(run, 1500)
}
