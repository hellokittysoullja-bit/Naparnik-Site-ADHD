/** Когда браузер свободен. requestIdleCallback в Safari появился недавно и включён не у всех */
export function whenIdle(run: () => void): void {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 5000 })
  else window.setTimeout(run, 1500)
}

/** Следующий кадр уже на экране: тяжёлое после него человек не ждёт. Вкладку свернули — кадров нет, ждать их незачем */
export const painted = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => setTimeout(done))
    setTimeout(done, 500)
  })

/**
 * Сеть — сначала коту (30.12). Он уже на экране и вот-вот оживёт, а словарь, простые планы и копия экранов для работы без сети
 * качались вместе с ним: на медленной сети кот в Фокусе стоял неподвижно на секунду дольше. Теперь всё, что «потом», ждёт его,
 * но не дольше CAT_MS. Кота на экране нет — не ждёт
 */
const CAT_MS = 5000
/** кот Фокуса встаёт на место через пару перерисовок после экрана */
const SETTLE_MS = 100
const pause = (ms: number) => new Promise<void>((go) => setTimeout(go, ms))
let cat: Promise<unknown> = Promise.resolve()
export const catFirst = (coming: Promise<unknown>): void => void (cat = coming)
export const afterCat = (): Promise<void> => pause(SETTLE_MS).then(() => Promise.race([cat, pause(CAT_MS)])).then(() => {})
