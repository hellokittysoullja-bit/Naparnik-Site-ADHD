import { useEffect, useState } from 'react'
import type { Care } from '@/lib/care-lines'
import { whenIdle } from '@/lib/idle'
import { lazyCode } from '@/lib/lazy-part'

type Check = (text: string) => Care | null
const quiet: Check = () => null
let check: Check | null = null
const load = lazyCode(async () => {
  check ??= (await import('@/lib/care')).careOf
  return check
})

/**
 * Проверка беды (lib/care.ts) для лёгких экранов, где слов кота по делу нет: тест СДВГ. Правила весят 30 КБ, поэтому едут
 * отдельно и в простое. На экранах, где пишут о делах, правила приходят раньше и целиком: lib/words.ts
 */
export function useCareCheck(): Check {
  const [ready, setReady] = useState(check !== null)
  useEffect(() => {
    if (check) return
    let here = true
    const get = () => void load().then(() => here && setReady(true), () => {})
    whenIdle(get)
    window.addEventListener('online', get)
    return () => {
      here = false
      window.removeEventListener('online', get)
    }
  }, [])
  return ready && check ? check : quiet
}
