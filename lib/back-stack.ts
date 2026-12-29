import { useEffect, useRef } from 'react'

/**
 * Что закрывает «назад» раньше, чем уводит с экрана (29.12): открытый лист, форма правки, поле «Мысль». Верхнее
 * закрывается первым, как по Esc. Слушает кнопка «Назад» Telegram (lib/tg-webapp-runtime.ts).
 */
const stack: { close: () => void }[] = []
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())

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
