import { vaultRoutes } from '@/lib/vault/routes'
import { getVault } from '@/lib/vault/store'

/** Сейф памяти на сервере — lib/vault/routes.ts, lib/vault/store.ts */
export const dynamic = 'force-dynamic'

export const { GET, POST } = vaultRoutes(getVault)
