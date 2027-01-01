import { keepPagesHere } from '@/lib/kept-pages'
import { peekActiveSession } from '@/lib/memory'

/**
 * Сайт обновился, а на телефоне ещё прежний (01.01). Экран открывается с телефона, не дожидаясь сети (public/sw.js), поэтому первый
 * запуск после обновления показывает прошлую версию. Воркер тут же сверяется с сервером, кладёт новую целиком и говорит об этом сюда:
 *  - человек ещё ничего не нажал — страница тихо открывается заново, уже новая: тоже с телефона, за доли секунды;
 *  - уже что-то делает, идёт сессия, открыт лист — не трогаем: новая версия откроется в следующий заход;
 *  - вкладку не закрывали часами — сверяемся при возвращении, по тем же правилам.
 * Сама собой страница открывается заново не чаще раза в десять минут: две версии на разных серверах не должны её гонять
 */
const EARLY_MS = 15_000
const AWAY_MS = 30 * 60_000
const AGAIN_MS = 10 * 60_000
const KEY = 'naparnik:renewedAt'

const calm = (since: number, touched: number) => {
  const field = document.activeElement
  return (
    document.visibilityState === 'visible' &&
    performance.now() - since < EARLY_MS &&
    touched < since &&
    !peekActiveSession() &&
    !document.querySelector('[role="dialog"]') &&
    !((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value)
  )
}

/** можно ли сейчас; заодно запоминает, что обновились */
const once = () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < AGAIN_MS) return false
    sessionStorage.setItem(KEY, String(Date.now()))
    return true
  } catch {
    return false // хранилища нет — не запомнили бы, что уже обновлялись
  }
}

/** Сверка с сервером: `look` — сейчас, иначе та, что началась вместе с запуском. Отвечает воркер, а где его нет — сама страница */
function asker(paths: string[], tell: () => void): { ask: (look: boolean) => void; stop: () => void } {
  const here = () => window.location.pathname
  // именно `in`: сборщик считает navigator.serviceWorker всегда существующим и ветку `if (!sw)` молча выбрасывает
  if (!('serviceWorker' in navigator)) return { ask: () => void keepPagesHere(here(), paths).then((changed) => changed && tell()).catch(() => {}), stop: () => {} }
  const sw = navigator.serviceWorker
  const news = (e: MessageEvent) => {
    if ((e.data as { fresh?: boolean } | null)?.fresh) tell()
  }
  sw.addEventListener('message', news)
  sw.startMessages()
  return { ask: (look) => sw.controller?.postMessage(look ? { look: here() } : { news: here() }), stop: () => sw.removeEventListener('message', news) }
}

export function watchVersion(paths: string[], reload: () => void = () => window.location.reload()): () => void {
  // до нас человек уже мог что-то нажать: браузер это помнит
  let touched = navigator.userActivation?.hasBeenActive === false ? -1 : performance.now()
  let since = 0
  let hiddenAt = 0
  const touch = () => void (touched = performance.now())
  const { ask, stop } = asker(paths, () => {
    if (calm(since, touched) && once()) reload()
  })
  const seen = () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    if (!hiddenAt || Date.now() - hiddenAt < AWAY_MS) return
    since = performance.now()
    ask(true)
  }
  const TOUCH = ['pointerdown', 'keydown'] as const
  TOUCH.forEach((t) => window.addEventListener(t, touch, { capture: true, passive: true }))
  document.addEventListener('visibilitychange', seen)
  ask(false)
  return () => {
    TOUCH.forEach((t) => window.removeEventListener(t, touch, { capture: true }))
    document.removeEventListener('visibilitychange', seen)
    stop()
  }
}
