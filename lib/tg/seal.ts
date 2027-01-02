import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib'

/**
 * Шифр памяти бота: файл в канале (lib/tg/notebook.ts) и письма будильника (lib/tg/clock.ts) читает только сам сайт.
 * AES-256-GCM: подделанное или обрезанное не откроется вовсе.
 *
 * Ключ не хранится рядом с файлом (этого требуют и правила Telegram для ботов): он выводится из TG_STORE_KEY, а если его нет —
 * из токена бота, который и так лежит только в Vercel. Поэтому для памяти не нужен ещё один секрет. Токен сменили — старый
 * кладут в TELEGRAM_BOT_TOKEN_PREV: файл откроется им и при первой же записи закроется новым.
 */
const MAGIC = Buffer.from('NPK1')
const IV = 12
const TAG = 16
const HEAD = MAGIC.length + 4

type Key = { id: Buffer; key: Buffer }
const derive = (secret: string): Key => {
  const key = Buffer.from(hkdfSync('sha256', secret, 'naparnik-tg', 'memory-v1', 32))
  return { id: createHash('sha256').update(key).digest().subarray(0, 4), key }
}
/** первым — ключ, которым закрываем; остальными только открываем */
const keys = () => [process.env.TG_STORE_KEY, process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_BOT_TOKEN_PREV].flatMap((s) => (s?.trim() ? derive(s.trim()) : []))

export function seal(data: unknown): Buffer {
  const own = keys()[0]
  if (!own) throw new Error('нет ключа: ни TG_STORE_KEY, ни TELEGRAM_BOT_TOKEN')
  const head = Buffer.concat([MAGIC, own.id])
  const iv = randomBytes(IV)
  const c = createCipheriv('aes-256-gcm', own.key, iv)
  c.setAAD(head)
  const text = brotliCompressSync(JSON.stringify(data), { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
  const body = Buffer.concat([c.update(text), c.final()])
  return Buffer.concat([head, iv, c.getAuthTag(), body])
}

/** foreign — это вообще не наш файл; locked — наш, но закрыт другим ключом; broken — испорчен */
export type Opened<T> = { ok: true; data: T } | { ok: false; why: 'foreign' | 'locked' | 'broken' }

export function unseal<T>(raw: Buffer): Opened<T> {
  if (raw.length < HEAD + IV + TAG || !raw.subarray(0, MAGIC.length).equals(MAGIC)) return { ok: false, why: 'foreign' }
  const head = raw.subarray(0, HEAD)
  const own = keys().find((k) => k.id.equals(head.subarray(MAGIC.length)))
  if (!own) return { ok: false, why: 'locked' }
  try {
    const d = createDecipheriv('aes-256-gcm', own.key, raw.subarray(HEAD, HEAD + IV))
    d.setAAD(head)
    d.setAuthTag(raw.subarray(HEAD + IV, HEAD + IV + TAG))
    const text = Buffer.concat([d.update(raw.subarray(HEAD + IV + TAG)), d.final()])
    return { ok: true, data: JSON.parse(brotliDecompressSync(text).toString()) as T }
  } catch {
    return { ok: false, why: 'broken' }
  }
}

/** то же строкой: письмо будильника */
export const sealText = (data: unknown) => seal(data).toString('base64url')
export const unsealText = <T>(text: string): T | null => {
  const r = unseal<T>(Buffer.from(text, 'base64url'))
  return r.ok ? r.data : null
}
