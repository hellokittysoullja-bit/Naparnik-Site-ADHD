import { createElement, useEffect, useState, type ComponentType } from 'react'
import { whenIdle } from './idle'

/**
 * Часть экрана, которая грузится отдельно: листы, карточки итога, напоминание. Отличие от next/dynamic (29.12, №11, 63):
 * сети нет — это не ошибка всего экрана. Раньше сессия, законченная без интернета, вместо итога открывала «Ой. Я споткнулся».
 * Теперь части качаются заранее, в простое (`warm`); не успели — на их месте пусто, а как только сеть вернётся, они встанут.
 */
const parts = new Set<() => Promise<unknown>>()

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
    useEffect(() => {
      if (got) return
      let here = true
      const again = () => void load().then((ok) => here && redraw(ok))
      again()
      window.addEventListener('online', again)
      return () => {
        here = false
        window.removeEventListener('online', again)
      }
    }, [])
    return got ? createElement(got, props) : null
  }
  return Object.assign(Part, { load })
}

/** Скачать все части открытого экрана заранее: когда сеть пропадёт, качать их будет поздно */
export const warm = (): void => whenIdle(() => parts.forEach((load) => void load().catch(() => {})))
