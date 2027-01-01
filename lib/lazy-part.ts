import { createElement, useEffect, useState, type ComponentType } from 'react'
import { afterCat, whenIdle } from './idle'

/**
 * Часть экрана, которая грузится отдельно: листы, карточки итога, напоминание. Отличие от next/dynamic (29.12, №11, 63):
 * сети нет — это не ошибка всего экрана. Раньше сессия, законченная без интернета, вместо итога открывала «Ой. Я споткнулся».
 * Теперь части качаются заранее, в простое (`warm`); не успели — на их месте пусто, а как только сеть ответит, они встанут.
 */
const parts = new Set<() => Promise<unknown>>()

const FIRST_MS = 1000
const LAST_MS = 30_000
/**
 * Качать, пока не выйдет (30.12). Одного события `online` мало: телефон шлёт его раньше, чем сеть правда отвечает, а если она всё
 * время «есть», но кусок не доехал, оно не придёт вовсе — карточка итога и словарь не появлялись до перезагрузки. Пробуем сразу,
 * потом через 1, 2, 4… 30 секунд; сеть вернулась или на экран снова смотрят — счёт заново. Возвращает «перестать»
 */
export function keepTrying(load: () => Promise<boolean>, done?: () => void): () => void {
  let pause = FIRST_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let busy = false
  let over = false
  const stop = () => {
    over = true
    clearTimeout(timer)
    window.removeEventListener('online', now)
    document.removeEventListener('visibilitychange', seen)
  }
  const go = async () => {
    clearTimeout(timer)
    if (busy || over) return
    busy = true
    const ok = await load().catch(() => false)
    busy = false
    if (over) return
    if (ok) {
      stop()
      done?.()
      return
    }
    timer = setTimeout(go, pause)
    pause = Math.min(pause * 2, LAST_MS)
  }
  // попытка, начатая ещё без сети, сорвётся уже после этого события: следующая — через секунду, а не через полминуты
  function now() {
    pause = FIRST_MS
    void go()
  }
  function seen() {
    if (document.visibilityState === 'visible') now()
  }
  window.addEventListener('online', now)
  document.addEventListener('visibilitychange', seen)
  void go()
  return stop
}

/** Кусок кода, а не часть экрана (файл календаря, письмо бота о паузе): качается вместе с остальными, зовётся как прежде */
export function lazyCode<T>(get: () => Promise<T>): () => Promise<T> {
  parts.add(get)
  return get
}

export function lazyPart<P extends object>(get: () => Promise<ComponentType<P>>) {
  let got: ComponentType<P> | null = null
  /** true — часть на месте. Неудача не запоминается: следующая попытка качает заново */
  const load = async () => {
    try {
      got ??= await get()
      return true
    } catch {
      return false
    }
  }
  parts.add(load)
  function Part(props: P) {
    const [, redraw] = useState(got !== null)
    useEffect(() => (got ? undefined : keepTrying(load, () => redraw(true))), [])
    return got ? createElement(got, props) : null
  }
  return Object.assign(Part, { load, ready: () => got !== null })
}

/** Качать после кота и пока не выйдет: то, что понадобится потом. Возвращает «перестать» */
export function inIdle(load: () => Promise<boolean>): () => void {
  let stop = () => {}
  let over = false
  whenIdle(async () => {
    await afterCat()
    if (!over) stop = keepTrying(load)
  })
  return () => {
    over = true
    stop()
  }
}

const TOUCH = ['pointerdown', 'keydown', 'focusin'] as const
/** Следом за котом, а коснулся человек экрана раньше — сразу: сейчас он будет писать. Возвращает «перестать» */
export function atTouch(load: () => Promise<boolean>): () => void {
  let stop = () => {}
  let begun = false
  const deaf = () => TOUCH.forEach((e) => window.removeEventListener(e, go, true))
  function go() {
    if (begun) return
    begun = true
    deaf()
    stop = keepTrying(load)
  }
  TOUCH.forEach((e) => window.addEventListener(e, go, true))
  void afterCat().then(go)
  return () => {
    begun = true
    deaf()
    stop()
  }
}
const loaded = (load: () => Promise<unknown>) => load().then((ok) => ok !== false, () => false)
/** Скачать все части открытого экрана заранее: когда сеть пропадёт, качать их будет поздно */
export const warm = (): (() => void) => inIdle(async () => (await Promise.all([...parts].map(loaded))).every(Boolean))
