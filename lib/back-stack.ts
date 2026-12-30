import { useEffect, useRef } from 'react'
import { inTelegram } from './tg-webapp'

/**
 * «Назад» на всём сайте (29.12, №56): что закрыть раньше, чем уйти с экрана (открытый лист, форма правки, помощь), и есть ли
 * куда уходить (`canGoBack`). Верхнее закрывается первым, как по Esc. Слушают двое:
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

/** За этой записью истории есть экран этого же сайта: «назад» вернёт на него, а не выбросит с сайта */
export const canGoBack = (): boolean => (here?.mark.i ?? 0) > 0
/** своя кнопка «Назад»: на экран, откуда пришли; открыли по ссылке и позади ничего нашего нет — запасной путь */
export function goBack(otherwise: () => void): void {
  if (canGoBack()) window.history.back()
  else otherwise()
}

/** следить за тем, есть ли что закрывать и куда уходить (видимость кнопки «Назад» Telegram) */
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

// ——— История ———
/**
 * i — сколько экранов сайта лежит под этой записью: живёт в самой записи, поэтому «назад», «вперёд» и обновление страницы его
 * не теряют; guard — эта запись сама заслонка; base — запись под заслонкой с тем же номером
 */
type Mark = { i?: number; guard?: string; base?: string }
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
  if (!from?.mark.guard || here.mark.base !== from.mark.guard) return changed()
  // сняли заслонку: экран и адрес те же, роутеру и экранам знать об этом незачем
  e.stopImmediatePropagation()
  if (!stack.length) return window.history.back()
  // пока заслонка лежала сверху, адрес мог измениться (ответ в знакомстве): запись под ней становится такой же
  window.history.replaceState({ ...from.state, [MARK]: { i: from.mark.i } }, '', from.href)
  closeTop()
  // закрылось не всё (второй лист, следующий вопрос мастера) — заслонка нужна снова
  setTimeout(arm, 50)
}

function watch() {
  const h = window.history
  here = read()
  const push = h.pushState.bind(h)
  const replace = h.replaceState.bind(h)
  const data = (s: unknown) => (s && typeof s === 'object' ? (s as object) : {})
  h.pushState = (s: unknown, t: string, u?: string | URL | null) => {
    push(MARK in data(s) ? s : { ...data(s), [MARK]: { i: (here?.mark.i ?? 0) + 1 } }, t, u)
    here = read()
    changed()
  }
  h.replaceState = (s: unknown, t: string, u?: string | URL | null) => {
    // адрес того же экрана поменялся — заслонка остаётся заслонкой; на месте записи другой экран — уже нет
    const same = !u || new URL(u, window.location.href).pathname === window.location.pathname
    replace(MARK in data(s) || !here ? s : { ...data(s), [MARK]: same ? here.mark : { i: here.mark.i } }, t, u)
    here = read()
  }
  // слушатель стоит с начала <head>, раньше роутера (lib/back-boot.ts), — здесь только его работа
  ;(window as unknown as { __back?: typeof onPop }).__back = onPop
}

/** что-то открыто, а заслонки сверху нет — кладём. В Telegram она не нужна: его кнопка сама спрашивает closeTop() */
function arm() {
  if (!stack.length || !here || here.mark.guard || inTelegram()) return
  const id = `${Date.now()}`
  const i = here.mark.i
  try {
    window.history.replaceState({ ...here.state, [MARK]: { i, base: id } }, '')
    window.history.pushState({ [MARK]: { i, guard: id } }, '')
  } catch {
    /* Safari не даёт больше 100 записей за 30 с: «назад» уйдёт с экрана, как раньше */
  }
}

// с первой же загрузки, а не с первого листа: после обновления страницы заслонка в истории остаётся
if (typeof window !== 'undefined' && typeof window.history?.pushState === 'function') watch()
