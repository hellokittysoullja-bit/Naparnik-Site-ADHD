import type { Deps } from './bot'
import { openStore } from './open'
import { isGone, sign, tgCall } from './telegram'

/**
 * Бот заблокирован: запись остаётся, напоминания снимаются. «Тишина» (quiet), а не «стоп»: разблокирует и напишет —
 * touch() её снимет и напоминания вернутся сами, а «стоп» человек ставил бы только сам
 */
async function goneUser(chat: number) {
  const { store } = await openStore()
  const u = await store.getUser(chat)
  if (!u || u.quiet) return
  u.quiet = true
  await store.saveUser(u)
  await store.schedule(chat, null)
}

/**
 * Чем бот пишет первым: память, Telegram и подпись ссылок. Кота и базы планов здесь нет: напоминанию они не нужны, а
 * будильник звонит часто, и каждый холодный запуск сервера платил бы за них процессорным временем. Для разговора — deps.ts
 */
export async function callingDeps(site: string, now: () => number = () => Date.now()): Promise<Deps> {
  const { store, persistent } = await openStore()
  return {
    store,
    send: async (method, body) => {
      const r = await tgCall(method, body)
      // человек заблокировал бота или удалил аккаунт: напоминания снимаем, чтобы не стучаться впустую каждый день
      if (isGone(r) && typeof body.chat_id === 'number') await goneUser(body.chat_id).catch(() => {})
      return r.ok ? (r.result ?? true) : null
    },
    now,
    site,
    sign,
    breakdown: async () => ({ steps: [], fallback: true }),
    keeps: persistent,
  }
}
