/**
 * Где у бота память и какой будильник его будит, решается одними переменными окружения. Это единственное место, которое их читает.
 *
 * Upstash (Redis и QStash), если он подключён, главнее: он рассчитан на тысячи людей. Нет его — своя память: закрытый канал
 * в Telegram (lib/tg/notebook.ts) и будильник хостинга (lib/tg/clock.ts). Ей нужен один номер канала, TG_STORE_CHAT_ID.
 */
export function redisEnv(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? { url, token } : null
}

/**
 * Номер канала, каким бы его ни вписали: «-1001234567890», без минуса, без «-100» или ссылкой на любую запись канала
 * (t.me/c/1234567890/5). null — не вписан или это не номер
 */
export function storeChat(raw = process.env.TG_STORE_CHAT_ID): number | null {
  const s = (raw ?? '').trim().replace(/^["'«]+|["'»]+$/g, '').replace(/[\u2010-\u2015\u2212]/g, '-')
  const digits = /^(?:https?:\/\/)?t\.me\/c\/(\d+)(?:\/.*)?$/i.exec(s)?.[1] ?? /^-?\d{5,20}$/.exec(s)?.[0]
  if (!digits) return null
  const id = Number(digits.startsWith('-') ? digits : /^100\d{10,}$/.test(digits) ? `-${digits}` : `-100${digits}`)
  return Number.isSafeInteger(id) ? id : null
}

/** пробная сборка (превью ветки) людей не трогает: память одна, и пишет в неё только боевой сайт */
const trial = () => Boolean(process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production')
/** канал, в котором лежит память; null — память не своя или её нет */
export const ownChat = (): number | null => (redisEnv() || trial() ? null : storeChat())
/** память в своём канале: тогда и будильник свой, с точностью до минуты */
export const ownStore = (): boolean => ownChat() !== null
