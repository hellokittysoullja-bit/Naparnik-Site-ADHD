/** Включён ли сейф памяти на сервере (lib/vault/store.ts) — для текстов, которые должны говорить правду о хранении */
export const memoryVaultOn = () => process.env.NEXT_PUBLIC_MEMORY_VAULT === 'on'
