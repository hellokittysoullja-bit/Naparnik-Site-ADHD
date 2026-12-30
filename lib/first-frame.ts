import { useLayoutEffect } from 'react'

/**
 * Первый кадр экрана, чьё содержимое живёт только на устройстве (Фокус, знакомство, «Не могу начать», переписка, «Дела»,
 * Мир), — сразу готовый (16.11, владелец: «с первой миллисекунды то, что нужно»). В HTML такого экрана нет его
 * содержимого — только каркас, и раньше при обновлении человек видел пустоту или заглушку, а потом экран.
 *
 * Скрипт первого кадра (lib/app-prepaint.ts) на этих адресах прячет страницу (`html[data-hold]`, globals.css): пока на
 * ней нет видимого содержимого, браузер не меняет кадр и держит прежний (страницу, с которой пришли, или её же до
 * обновления). Экран снимает запрет этим хуком в момент, когда его настоящее содержимое уже в DOM, — до отрисовки
 * (useLayoutEffect), поэтому первый показанный кадр — готовый экран. Если код не загрузился, запрет снимает сам скрипт
 * через HOLD_MS — страница никогда не остаётся скрытой.
 */
export { HOLD_MS, HOLD_ROUTES } from './first-frame-routes'

/** сколько ждать свои буквы: из памяти браузера они приходят за пару кадров, а на медленной сети экран важнее */
const LETTERS_MS = 300

/**
 * `letters` — начертания, от которых зависит высота экрана («500 16px Manrope»). Без них строк бывает больше: шрифт приходил
 * через кадр после текста, реплика кота становилась на строку короче, и карточка под ней прыгала (30.12, переписка)
 */
export function useFirstFrameReady(ready: boolean, letters?: readonly string[]) {
  useLayoutEffect(() => {
    if (!ready) return
    const show = () => (window as unknown as { __nfReady?: () => void }).__nfReady?.()
    if (!letters || !document.documentElement.hasAttribute('data-hold') || !document.fonts?.load) return show()
    window.setTimeout(show, LETTERS_MS)
    void Promise.all(letters.map((f) => document.fonts.load(f, 'Привет, 1'))).then(show, show)
  }, [ready, letters])
}
