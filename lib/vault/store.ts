import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { vaultPrint } from './print'

export { vaultPrint }

/**
 * Сейф памяти на сервере (09.12, владелец: «чтобы кот никогда не забывал»). Память кота живёт на устройстве
 * (localStorage, ключи naparnik:*), а Safari стирает её у сайта, который не открывали 7 дней, и браузер может вытеснить
 * её сам. Сейф держит копию тех же ключей у нас (Upstash Redis) и возвращает её на устройство (lib/vault-sync.ts).
 *
 *  - Хозяин сейфа — cookie `__Host-nmem` (httpOnly, Secure, только этот домен, 400 дней, продлевается при каждой записи).
 *    Её ставит сервер, поэтому правило Safari «7 дней для данных, записанных скриптом» её не трогает; префикс `__Host-`
 *    не даёт соседнему поддомену подсунуть свою (проверка 09.12: иначе чужой сейф = кража памяти или подсаженные
 *    «факты»). Аккаунта нет: другой браузер — другой сейф.
 *  - Значения сжаты и зашифрованы (AES-256-GCM, метка 16 байт, ключ свой у каждого сейфа — HMAC секрета по его ID,
 *    имя ключа памяти — в AAD: значение нельзя переложить под другое имя). Утечка базы без секрета ничего не раскрывает.
 *  - Проверка потолков и запись — одна команда Redis (Lua): параллельные запросы не обходят 4 МБ и 120 ключей.
 */
const SECURE = process.env.NODE_ENV === 'production'
// __Host- браузер принимает только по https: на локальном http — обычное имя
export const VAULT_COOKIE = SECURE ? '__Host-nmem' : 'nmem'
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

export type VaultValues = { values: Record<string, string>; broken: number }

export interface VaultStore {
  /** имя ключа → отпечаток */
  prints(id: string): Promise<Record<string, string>>
  /** значения (расшифрованные) и сколько не расшифровалось: клиент при broken > 0 ничего не трогает */
  values(id: string): Promise<VaultValues>
  /** запись с проверкой потолков; превышение — VaultError(413) */
  write(id: string, set: Record<string, string>, del: readonly string[]): Promise<void>
}

export class VaultError extends Error {
  constructor(public status: number) {
    super(`vault ${status}`)
  }
}

/** Форма записи: имена из нашего пространства, размер одного значения */
export function checkShape(set: Record<string, string>, del: readonly string[]): void {
  for (const [k, v] of Object.entries(set)) if (!NAME.test(k) || typeof v !== 'string' || v.length > VALUE_MAX) throw new VaultError(400)
  for (const k of del) if (!NAME.test(k)) throw new VaultError(400)
}

/** Потолки сейфа после записи (для хранилища без атомарной проверки и для тестов) */
export function checkWrite(prints: Record<string, string>, set: Record<string, string>, del: readonly string[]): void {
  checkShape(set, del)
  const next = { ...prints }
  for (const k of del) delete next[k]
  for (const [k, v] of Object.entries(set)) next[k] = vaultPrint(v)
  if (Object.keys(next).length > KEYS_MAX) throw new VaultError(413)
  if (Object.values(next).reduce((n, p) => n + printLen(p), 0) > VAULT_MAX) throw new VaultError(413)
}

function keyFor(secret: string, id: string): Buffer {
  return createHmac('sha256', secret).update(`vault:${id}`).digest()
}

export function seal(secret: string, id: string, name: string, plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyFor(secret, id), iv, { authTagLength: 16 })
  c.setAAD(Buffer.from(name, 'utf8'))
  const body = Buffer.concat([c.update(deflateRawSync(Buffer.from(plain, 'utf8'))), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`
}

export function open(secret: string, id: string, name: string, sealed: string): string | null {
  try {
    if (!sealed.startsWith('v1.')) return null
    const raw = Buffer.from(sealed.slice(3), 'base64')
    if (raw.length < 28) return null
    const d = createDecipheriv('aes-256-gcm', keyFor(secret, id), raw.subarray(0, 12), { authTagLength: 16 })
    d.setAAD(Buffer.from(name, 'utf8'))
    d.setAuthTag(raw.subarray(12, 28))
    return inflateRawSync(Buffer.concat([d.update(raw.subarray(28)), d.final()]), { maxOutputLength: VALUE_MAX * 4 }).toString('utf8')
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

/**
 * Атомарная запись (Lua, одна команда): удалить del, посчитать, что будет после set, и только если потолки не
 * превышены — записать значения и отпечатки и продлить срок. ARGV: maxBytes, maxKeys, ttl, nDel, del…, затем тройки
 * (имя, запечатанное значение, отпечаток). Ответ: 1 — записано, 0 — превышение (ничего не изменено).
 */
export const WRITE_LUA = `
local maxBytes, maxKeys, ttl, nDel = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4])
local prints = {}
local flat = redis.call('HGETALL', KEYS[2])
for i = 1, #flat, 2 do prints[flat[i]] = flat[i + 1] end
for i = 1, nDel do prints[ARGV[4 + i]] = nil end
local i = 5 + nDel
while i <= #ARGV do prints[ARGV[i]] = ARGV[i + 2]; i = i + 3 end
local n, bytes = 0, 0
for _, p in pairs(prints) do
  n = n + 1
  bytes = bytes + (tonumber(string.match(p, '%.(%d+)$')) or 0)
end
if n > maxKeys or bytes > maxBytes then return 0 end
for j = 1, nDel do
  redis.call('HDEL', KEYS[1], ARGV[4 + j])
  redis.call('HDEL', KEYS[2], ARGV[4 + j])
end
i = 5 + nDel
while i <= #ARGV do
  redis.call('HSET', KEYS[1], ARGV[i], ARGV[i + 1])
  redis.call('HSET', KEYS[2], ARGV[i], ARGV[i + 2])
  i = i + 3
end
redis.call('EXPIRE', KEYS[1], ttl)
redis.call('EXPIRE', KEYS[2], ttl)
return 1`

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
    const values: Record<string, string> = {}
    let broken = 0
    for (const [k, v] of Object.entries(sealed)) {
      const plain = open(this.secret, id, k, v)
      if (plain === null) broken++
      else values[k] = plain
    }
    return { values, broken }
  }
  async write(id: string, set: Record<string, string>, del: readonly string[]) {
    checkShape(set, del)
    const triples = Object.entries(set).flatMap(([k, v]) => [k, seal(this.secret, id, k, v), vaultPrint(v)])
    const ok = await this.cmd<number>('EVAL', WRITE_LUA, 2, V(id), P(id), VAULT_MAX, KEYS_MAX, VAULT_TTL_S, del.length, ...del, ...triples)
    if (ok !== 1) throw new VaultError(413)
  }
}

/** Для тестов и локального запуска без Redis: в одном процессе запись и так атомарна */
export class MemoryVault implements VaultStore {
  private data = new Map<string, Map<string, string>>()
  async prints(id: string) {
    return Object.fromEntries([...(this.data.get(id) ?? new Map<string, string>())].map(([k, v]) => [k, vaultPrint(v)]))
  }
  async values(id: string) {
    return { values: Object.fromEntries(this.data.get(id) ?? new Map<string, string>()), broken: 0 }
  }
  async write(id: string, set: Record<string, string>, del: readonly string[]) {
    checkWrite(await this.prints(id), set, del)
    const m = this.data.get(id) ?? new Map<string, string>()
    for (const k of del) m.delete(k)
    for (const [k, v] of Object.entries(set)) m.set(k, v)
    this.data.set(id, m)
  }
}

const local = new MemoryVault()

/**
 * Сейф включается владельцем: NEXT_PUBLIC_MEMORY_VAULT=on в Vercel (тексты политики и «Где лежат твои дела» меняются
 * вместе с ней — lib/vault/enabled.ts). Нужны Redis (свой VAULT_REDIS_URL/VAULT_REDIS_TOKEN — отдельная база, чтобы
 * сейф не делил место с ботом; иначе общий Upstash бота) и VAULT_SECRET ≥ 32 символов. Секрет — только свой: тихая
 * подмена ключа (например, с запасного) сделала бы старые копии нечитаемыми. Чего-то нет — сейфа нет.
 */
export function getVault(): VaultStore | null {
  if (process.env.NEXT_PUBLIC_MEMORY_VAULT !== 'on') return null
  const secret = process.env.VAULT_SECRET
  const url = process.env.VAULT_REDIS_URL ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.VAULT_REDIS_TOKEN ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
  if (url && token && secret && secret.length >= 32) return new RedisVault(redisCmd(url, token), secret)
  if (!SECURE) return local
  return null
}
