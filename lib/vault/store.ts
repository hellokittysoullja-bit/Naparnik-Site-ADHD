import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { vaultPrint } from './print'

export { vaultPrint }

/**
 * Сейф памяти на сервере (09.12, владелец: «чтобы кот никогда не забывал»). Память кота живёт на устройстве
 * (localStorage, ключи naparnik:*), а Safari стирает её у сайта, который не открывали 7 дней, и браузер может вытеснить
 * её сам. Сейф держит копию тех же ключей у нас (Upstash Redis) и возвращает её, когда устройство пустое.
 *
 *  - Хозяин сейфа — cookie `nmem` (httpOnly, 400 дней, продлевается при каждой записи). Его ставит сервер, поэтому
 *    правило Safari «7 дней для данных, записанных скриптом» его не трогает. Аккаунта нет: другой браузер — другой сейф.
 *  - Значения зашифрованы (AES-256-GCM, ключ свой у каждого сейфа — HMAC секрета по его ID): утечка базы без секрета
 *    сервера ничего не раскрывает. Сервер содержимое не разбирает и коту на сервере не показывает — это копия.
 *  - «Забудь всё» стирает ключи на устройстве, следующая сверка стирает их и здесь.
 */
export const VAULT_COOKIE = 'nmem'
export const VAULT_TTL_S = 400 * 24 * 3600
export const NAME = /^naparnik:[A-Za-z0-9:_-]{1,48}$/
// архив переписки в худшем случае ~460 тыс. знаков (1000 реплик по 400): сжатие (deflate, русский текст ×3–4) держит
// одну запись в Redis заметно ниже 1 МБ — потолка запроса Upstash
export const VALUE_MAX = 600_000
export const VAULT_MAX = 4 * 1024 * 1024
export const KEYS_MAX = 120

export const isVaultId = (v: string | undefined): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{32}$/.test(v)
export const newVaultId = () => randomBytes(24).toString('base64url')

const printLen = (p: string) => Number(p.split('.').pop()) || 0

export interface VaultStore {
  /** имя ключа → отпечаток */
  prints(id: string): Promise<Record<string, string>>
  /** имя ключа → значение (расшифрованное) */
  values(id: string): Promise<Record<string, string>>
  write(id: string, set: Record<string, string>, del: readonly string[]): Promise<void>
}

export class VaultError extends Error {
  constructor(public status: number) {
    super(`vault ${status}`)
  }
}

/** Проверка записи до хранилища: имена из нашего пространства, размеры, общий потолок сейфа */
export function checkWrite(prints: Record<string, string>, set: Record<string, string>, del: readonly string[]): void {
  for (const [k, v] of Object.entries(set)) if (!NAME.test(k) || typeof v !== 'string' || v.length > VALUE_MAX) throw new VaultError(400)
  for (const k of del) if (!NAME.test(k)) throw new VaultError(400)
  const next = { ...prints }
  for (const k of del) delete next[k]
  for (const [k, v] of Object.entries(set)) next[k] = vaultPrint(v)
  if (Object.keys(next).length > KEYS_MAX) throw new VaultError(413)
  if (Object.values(next).reduce((n, p) => n + printLen(p), 0) > VAULT_MAX) throw new VaultError(413)
}

function keyFor(secret: string, id: string): Buffer {
  return createHmac('sha256', secret).update(`vault:${id}`).digest()
}

export function seal(secret: string, id: string, plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyFor(secret, id), iv)
  const body = Buffer.concat([c.update(deflateRawSync(Buffer.from(plain, 'utf8'))), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`
}

export function open(secret: string, id: string, sealed: string): string | null {
  try {
    if (!sealed.startsWith('v1.')) return null
    const raw = Buffer.from(sealed.slice(3), 'base64')
    const d = createDecipheriv('aes-256-gcm', keyFor(secret, id), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    return inflateRawSync(Buffer.concat([d.update(raw.subarray(28)), d.final()])).toString('utf8')
  } catch {
    return null
  }
}

const V = (id: string) => `vault:${id}:v`
const P = (id: string) => `vault:${id}:p`

type Cmd = <T>(...args: (string | number)[]) => Promise<T | null>

export function redisCmd(url: string, token: string): Cmd {
  return async <T,>(...args: (string | number)[]) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(args) })
    const json = (await res.json()) as { result?: T; error?: string }
    if (json.error) throw new Error(`redis: ${json.error}`)
    return json.result ?? null
  }
}

/** Плоский ответ HGETALL [k1, v1, k2, v2…] → объект */
const pairs = (flat: string[] | null): Record<string, string> => {
  const out: Record<string, string> = {}
  for (let i = 0; flat && i + 1 < flat.length; i += 2) out[flat[i]] = flat[i + 1]
  return out
}

export class RedisVault implements VaultStore {
  constructor(
    private cmd: Cmd,
    private secret: string,
  ) {}
  async prints(id: string) {
    return pairs(await this.cmd<string[]>('HGETALL', P(id)))
  }
  async values(id: string) {
    const sealed = pairs(await this.cmd<string[]>('HGETALL', V(id)))
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(sealed)) {
      const plain = open(this.secret, id, v)
      if (plain !== null) out[k] = plain
    }
    return out
  }
  async write(id: string, set: Record<string, string>, del: readonly string[]) {
    const entries = Object.entries(set)
    if (del.length) {
      await this.cmd('HDEL', V(id), ...del)
      await this.cmd('HDEL', P(id), ...del)
    }
    if (entries.length) {
      // значения раньше отпечатков: оборванная запись оставит старый отпечаток, и следующая сверка допишет значение
      // по одному значению на запрос: каждый запрос к Upstash меньше его потолка
      for (const [k, v] of entries) await this.cmd('HSET', V(id), k, seal(this.secret, id, v))
      await this.cmd('HSET', P(id), ...entries.flatMap(([k, v]) => [k, vaultPrint(v)]))
    }
    await this.cmd('EXPIRE', V(id), VAULT_TTL_S)
    await this.cmd('EXPIRE', P(id), VAULT_TTL_S)
  }
}

/** Для тестов и локального запуска с MEMORY_VAULT=on без Redis */
export class MemoryVault implements VaultStore {
  private data = new Map<string, Map<string, string>>()
  async prints(id: string) {
    return Object.fromEntries([...(this.data.get(id) ?? new Map<string, string>())].map(([k, v]) => [k, vaultPrint(v)]))
  }
  async values(id: string) {
    return Object.fromEntries(this.data.get(id) ?? new Map<string, string>())
  }
  async write(id: string, set: Record<string, string>, del: readonly string[]) {
    const m = this.data.get(id) ?? new Map<string, string>()
    for (const k of del) m.delete(k)
    for (const [k, v] of Object.entries(set)) m.set(k, v)
    this.data.set(id, m)
  }
}

const local = new MemoryVault()

/**
 * Сейф включается владельцем: переменная NEXT_PUBLIC_MEMORY_VAULT=on в Vercel (тексты политики и «Где лежат твои дела» меняются
 * вместе с ней — lib/vault/enabled.ts). Нужны Upstash (уже подключён для бота) и секрет ≥ 32 символов (VAULT_SECRET,
 * иначе VISIT_SECRET). Чего-то нет — сейфа нет, сайт работает как раньше (память только на устройстве).
 */
export function getVault(): VaultStore | null {
  if (process.env.NEXT_PUBLIC_MEMORY_VAULT !== 'on') return null
  const secret = process.env.VAULT_SECRET ?? process.env.VISIT_SECRET
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
  if (url && token && secret && secret.length >= 32) return new RedisVault(redisCmd(url, token), secret)
  if (process.env.NODE_ENV !== 'production') return local
  return null
}
