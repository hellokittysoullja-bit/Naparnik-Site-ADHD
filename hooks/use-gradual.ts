import { startTransition, useCallback, useEffect, useRef, useState } from 'react'

/**
 * Длинный список — по частям: сколько помещается на экран, сразу, остальное следом, между кадрами (31.12). На вид то же
 * самое — хвост списка ниже экрана, — а открывается быстрее: у того, кто с нами полгода, «Дела» рисовали все карточки разом,
 * и на слабом телефоне экран на полсекунды замирал. startTransition: касание всегда важнее следующей части.
 *
 * `count` — сколько строк рисовать сейчас. `filling()` — true, пока список дорисовывается: строке, которая появилась так, не
 * нужно въезжать, она не новая.
 */
export function useGradual(total: number, first = 10, step = 6): { count: number; filling: () => boolean } {
  const [count, setCount] = useState(first)
  const full = useRef(false)
  useEffect(() => {
    if (count >= total) {
      // список дорисован: дальше новое (реплика, положенное дело) встаёт сразу, а не следующей частью
      if (total > 0) {
        full.current = true
        setCount(Infinity)
      }
      return
    }
    const t = window.setTimeout(() => startTransition(() => setCount((n) => n + step)), 0)
    return () => window.clearTimeout(t)
  }, [count, total, step])
  const filling = useCallback(() => !full.current, [])
  return { count: Math.min(count, total), filling }
}
