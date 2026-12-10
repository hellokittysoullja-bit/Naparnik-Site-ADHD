'use client'

import { useEffect } from 'react'

/**
 * Сейф памяти на сервере (lib/vault-sync.ts): подключается после загрузки страницы, в простое. Если сейф выключен
 * (NEXT_PUBLIC_MEMORY_VAULT), первый же запрос получает 404 и всё останавливается.
 */
export function MemoryVault() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_MEMORY_VAULT !== 'on') return
    const go = () => void import('@/lib/vault-sync').then((m) => m.startVault())
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number }).requestIdleCallback
    if (idle) idle(go, { timeout: 3000 })
    else window.setTimeout(go, 1500)
  }, [])
  return null
}
