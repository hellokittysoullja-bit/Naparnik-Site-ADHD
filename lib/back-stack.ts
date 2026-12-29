import { useEffect, useRef } from 'react'
import { inTelegram } from './tg-webapp'

/**
 * Что закрывает «назад» раньше, чем уводит с экрана (29.12, №56): открытый лист, форма правки, помощь. Верхнее закрывается
 * первым, как по Esc. Слушают двое:
 *  - кнопка «Назад» Telegram (lib/tg-webapp-runtime.ts);
 *  - «назад» браузера: кнопка Android, свайп iPhone, стрелка. Пока что-то открыто, сверху в истории лежит заслонка, запись с
 *    тем же адресом: «назад» снимает её, а экран стоит. Закрыли крестиком — заслонка остаётся, и следующее «назад» проходит
 *    её насквозь. Снимать её самим нельзя: history.back() срабатывает не сразу и отменил бы переход, начатый тем же нажатием.
 */
const stack: { close: () => void }[] = []
const listeners = new Set<() => void>()
const changed = () => {
  listeners.forEach((f) => f())
  if (stack.length) setTimeout(arm)
}

/** открылось; вернёт функцию «закрылось» */
export function pushBack(close: () => void): () => void {
  const entry = { close }
  stack.push(entry)
  changed()
  return () => {
    const i = stack.indexOf(entry)
    if (i < 0) return
    stack.splice(i, 1)
    changed()
  }
}

/** закрыть верхнее; false — закрывать нечего, можно уходить с экрана */
export function closeTop(): boolean {
  const top = stack.at(-1)
  if (!top) return false
  top.close()
  return true
}

export const backStackSize = (): number => stack.length

/** следить за тем, есть ли что закрывать (видимость кнопки «Назад») */
export function onBackStack(f: () => void): () => void {
  listeners.add(f)
  return () => void listeners.delete(f)
}

export function useBackClose(open: boolean, close: () => void): void {
  const last = useRef(close)
  useEffect(() => {
    last.current = close
  })
  useEffect(() => (open ? pushBack(() => last.current()) : undefined), [open])
}

// ——— «Назад» браузера ———
/** guard — эта запись сама заслонка; base — запись под заслонкой с тем же номером */
type Mark = { guard?: string; base?: string }
type Entry = { mark: Mark; href: string; state: Record<string, unknown> }
const MARK = '__back'

/** запись истории, на которой стоим: после «назад» браузер показывает уже новую, а знать надо, откуда ушли */
let here: Entry | null = null

function read(): Entry {
  const s: unknown = window.history.state
  const state = s && typeof s === 'object' ? (s as Record<string, unknown>) : {}
  const mark = state[MARK]
  return { mark: mark && typeof mark === 'object' ? (mark as Mark) : {}, href: window.location.href, state }
}

function onPop(e: PopStateEvent) {
  const from = here
  here = read()
  if (!from?.mark.guard || here.mark.base !== from.mark.guard) return
  // сняли заслонку: экран и адрес те же, роутеру и экранам знать об этом незачем
  e.stopImmediatePropagation()
  if (!stack.length) return window.history.back()
  // пока заслонка лежала сверху, адрес мог измениться (ответ в знакомстве): запись под ней становится такой же
  window.history.replaceState({ ...from.state, [MARK]: undefined }, '', from.href)
  closeTop()
  // закрылось не всё (второй лист, следующий вопрос мастера) — заслонка нужна снова
  setTimeout(arm, 50)
}

function watch() {
  const h = window.history
  here = read()
  const push = h.pushState.bind(h)
  const replace = h.replaceState.bind(h)
  h.pushState = (s: unknown, t: string, u?: string | URL | null) => {
    push(s, t, u)
    here = read()
  }
  h.replaceState = (s: unknown, t: string, u?: string | URL | null) => {
    // адрес того же экрана поменялся — заслонка остаётся заслонкой; на месте записи другой экран — уже нет
    const same = !u || new URL(u, window.location.href).pathname === window.location.pathname
    const data = s && typeof s === 'object' ? (s as object) : {}
    replace(same && here && !(MARK in data) ? { ...data, [MARK]: here.mark } : s, t, u)
    here = read()
  }
  window.addEventListener('popstate', onPop, true)
}

/** что-то открыто, а заслонки сверху нет — кладём */
function arm() {
  if (!stack.length || !here || here.mark.guard) return
  const id = `${Date.now()}`
  try {
    window.history.replaceState({ ...here.state, [MARK]: { base: id } }, '')
    window.history.pushState({ [MARK]: { guard: id } }, '')
  } catch {
    /* Safari не даёт больше 100 записей за 30 с: «назад» уйдёт с экрана, как раньше */
  }
}

// с первой же загрузки, а не с первого листа: после обновления страницы заслонка в истории остаётся
if (typeof window !== 'undefined' && typeof window.history?.pushState === 'function' && !inTelegram()) watch()
