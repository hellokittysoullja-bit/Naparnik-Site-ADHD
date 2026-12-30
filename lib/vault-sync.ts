import { CONSENT_EVENT, hasCookieConsent } from './cookie-consent'
import { CORE, syncable } from './tg-cloud'
import { vaultPrint } from './vault/print'

/**
 * Копия памяти в сейф на сервере (lib/vault/store.ts) и возврат её на устройство. В мини-аппе Telegram сейф не нужен:
 * там своё облако (lib/tg-webapp-runtime.ts §5).
 *
 * Главное правило — копия на сервере не теряется никогда по ошибке (проверка 09.12 нашла два пути потери):
 *  - удалять ключи в сейфе можно, только если ЭТО устройство уже сверилось с ним (метка LINKED). После стирания Safari
 *    метки нет: сначала всё, чего нет на устройстве, возвращается из сейфа (слияние), и только потом идёт сверка;
 *  - возврат не прошёл целиком (сеть, не расшифровалось, кончилось место) — ничего не сверяем, сейф не трогаем.
 *
 * Новый сейф заводится после согласия на cookie (решение 16.11, как у `nid`). Уже существующий сейф — сам знак
 * прошлого согласия: Safari стирает и отметку согласия, и память, а возврат обязан сработать и без неё.
 */
const RESTORED = 'naparnik:vaultRestored'
/** метка «это устройство сверено с сейфом»: без неё сверка не удаляет ничего в сейфе */
export const LINKED = 'naparnik:vaultLinked'
// пачка — в БАЙТАХ: кириллица в UTF-8 вдвое длиннее, а сервер принимает тело до 1,2 МБ
const BATCH = 700_000
const VALUE_MAX = 600_000
// одно значение идёт отдельной пачкой; тело запроса сервер принимает до 1,2 МБ — с запасом на JSON
const ONE_MAX = 1_150_000
const bytes = (s: string) => new TextEncoder().encode(s).length

type Remote = Record<string, string>

function localMemory(): Record<string, string> | null {
  const out: Record<string, string> = {}
  try {
    const ls = window.localStorage
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i)
      if (k && syncable(k) && k !== LINKED) {
        const v = ls.getItem(k)
        if (v !== null) out[k] = v
      }
    }
  } catch {
    return null
  }
  return out
}

const isLinked = () => {
  try {
    return window.localStorage.getItem(LINKED) === '1'
  } catch {
    return false
  }
}

async function call<T>(init?: RequestInit, all = false): Promise<T | null> {
  // срок: молчащая сеть иначе остановила бы очередь копий до перезагрузки (lib/post.ts)
  const res = await fetch(`/api/vault${all ? '?all=1' : ''}`, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(20_000), ...init })
  if (res.status === 404) throw new Error('off')
  if (!res.ok) return null
  return res.status === 204 ? ({} as T) : ((await res.json()) as T)
}

/** что отправить: изменённое и новое — пачками не больше BATCH байт; пропавшее — удалить, только если устройство сверено */
export function plan(
  local: Record<string, string>,
  remote: Remote,
  linked = true,
  refused?: ReadonlyMap<string, string>,
): { batches: Record<string, string>[]; del: string[] } {
  const batches: Record<string, string>[] = []
  let cur: Record<string, string> = {}
  let size = 0
  for (const [k, v] of Object.entries(local).sort((a, b) => a[1].length - b[1].length)) {
    const print = vaultPrint(v)
    if (remote[k] === print || refused?.get(k) === print) continue
    const n = bytes(v) + k.length + 8
    // слишком длинное значение сервер не примет никогда (и пачкой больше его тела) — не слать вовсе
    if (v.length > VALUE_MAX || n > ONE_MAX) continue
    if (size + n > BATCH && size > 0) {
      batches.push(cur)
      cur = {}
      size = 0
    }
    cur[k] = v
    size += n
  }
  if (size > 0) batches.push(cur)
  return { batches, del: linked ? Object.keys(remote).filter((k) => !(k in local)) : [] }
}

/** вернуть ли память целиком (с перезагрузкой): в сейфе человек уже жил, а на этом устройстве — нет */
export const shouldRestoreFrom = (local: Record<string, string>, remote: Remote) => CORE.some((k) => k in remote) && !CORE.some((k) => k in local)

/**
 * Слияние с сейфом для несверенного устройства: что вернуть на устройство (ключи, которых на нём нет). null — возврат
 * не целый (не расшифровалось или пришло не всё, что лежит в сейфе): тогда ничего не трогаем.
 */
export function mergeFrom(local: Record<string, string>, remote: Remote, back: { v: Remote; broken: number }): Remote | null {
  if (back.broken > 0 || Object.keys(remote).some((k) => !(k in back.v))) return null
  const out: Remote = {}
  for (const [k, v] of Object.entries(back.v)) {
    if (!syncable(k) || k === LINKED) continue
    if (!(k in local)) out[k] = v
    else if (APPEND_ONLY.has(k)) {
      // ключ уже записан на стёртом устройстве до возврата (человек сразу нажал «Разломать»): список не заменяет
      // накопленный в сейфе, а дополняет его (ревью 09.12)
      const joined = union(v, local[k])
      if (joined !== null && joined !== local[k]) out[k] = joined
    }
  }
  return out
}

/**
 * Складываются только журналы, из которых человек ничего не удаляет: старты, находки, записи «забудь». Факты, навыки,
 * переписку, дела человек правит и забывает — сложение вернуло бы то, что он стёр в окне до возврата (ревью 09.12,
 * раунд 2: «забудь всё» до возврата → факты из сейфа воскресали). У них решает устройство, как раньше.
 */
const APPEND_ONLY = new Set(['naparnik:starts', 'naparnik:finds', 'naparnik:forgotten'])

/** два списка одного ключа: сначала сейф, потом новое с устройства, без повторов (по id, если он есть у всех) */
export function union(older: string, newer: string): string | null {
  let a: unknown, b: unknown
  try {
    a = JSON.parse(older)
    b = JSON.parse(newer)
  } catch {
    return null
  }
  if (!Array.isArray(a) || !Array.isArray(b)) return null
  const all = [...a, ...b]
  const byId = all.every((x) => typeof x === 'object' && x !== null && typeof (x as { id?: unknown }).id === 'string')
  const key = (x: unknown) => (byId ? (x as { id: string }).id : JSON.stringify(x))
  const seen = new Set(b.map(key))
  const kept = a.filter((x) => !seen.has(key(x)))
  return kept.length === 0 ? newer : JSON.stringify([...kept, ...b])
}

let started = false
let writable = false

export function startVault() {
  if (started || document.documentElement.hasAttribute('data-tg')) return
  started = true
  void run()
}

function markLinked() {
  try {
    window.localStorage.setItem(LINKED, '1')
  } catch {
    /* без метки сверка просто не удаляет — безопасно */
  }
}

async function run() {
  let remote: Remote
  try {
    const got = await call<{ k: Remote }>()
    if (!got) return
    remote = got.k
    const exists = Object.keys(remote).length > 0
    // писать можно после согласия или если сейф уже есть (согласие было, Safari стёр и его отметку)
    writable = exists || hasCookieConsent()
    if (!writable) {
      window.addEventListener(
        CONSENT_EVENT,
        () => {
          writable = true
          markLinked() // сейфа ещё нет: удалять в нём нечего, устройство и есть вся память
          void sync()
        },
        { once: true },
      )
    }
    const local = localMemory()
    if (!local) return
    if (!isLinked()) {
      if (exists) {
        const back = await call<{ v: Remote; broken: number }>(undefined, true)
        if (!back) return
        const merge = mergeFrom(local, remote, back)
        if (!merge) return // не целиком — сейф не трогаем, попробуем при следующем заходе
        for (const [k, v] of Object.entries(merge)) {
          try {
            window.localStorage.setItem(k, v)
          } catch {
            return // место кончилось: без метки сверка ничего в сейфе не удалит
          }
        }
        markLinked()
        let once = false
        try {
          once = window.sessionStorage.getItem(RESTORED) === '1'
          window.sessionStorage.setItem(RESTORED, '1')
        } catch {
          once = true
        }
        if (Object.keys(merge).length > 0 && !once) {
          // экраны прочитали память без вернувшегося — открываем заново, уже со своей (вернувшийся — сразу Дом)
          const here = window.location.pathname
          const home = shouldRestoreFrom(local, remote) && ('naparnik:starts' in merge || 'naparnik:onboarding' in merge)
          window.location.replace(home && (here === '/' || here === '/app/start') ? '/app' : window.location.href)
          return
        }
      } else if (writable) {
        markLinked()
      }
    }
  } catch {
    return // сейф выключен или сеть: сайт работает как раньше
  }
  startSyncing(remote)
}

let sync: () => Promise<void> = async () => {}

function startSyncing(remote: Remote) {
  // отказ сервера: 400/413 при тех же значениях повторять бессмысленно — запоминаем отпечаток и не шлём, пока значение
  // не изменится; 429, 5xx и сеть — пауза растёт от 40 с до 10 мин (ревью 09.12: слали ту же пачку каждые 20 с)
  const refused = new Map<string, string>()
  let pauseUntil = 0
  let fails = 0
  const backOff = () => {
    fails++
    pauseUntil = Date.now() + Math.min(600_000, 20_000 * 2 ** fails)
  }
  let busy = false
  let again = false
  let timer = 0
  sync = async () => {
    if (!writable || Date.now() < pauseUntil) return
    if (busy) {
      again = true
      return
    }
    busy = true
    try {
      const local = localMemory()
      if (!local) return
      const { batches, del } = plan(local, remote, isLinked(), refused)
      if (batches.length === 0 && del.length === 0) return
      for (let i = 0; i < Math.max(1, batches.length); i++) {
        const body = JSON.stringify({ set: batches[i] ?? {}, del: i === 0 ? del : [] })
        const res = await fetch('/api/vault', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body,
          keepalive: body.length < 60_000,
        })
        if (res.status === 404) {
          writable = false // сейф выключили на сервере
          return
        }
        if (!res.ok) {
          // 413 от общего потолка сейфа (4 МБ, 120 ключей) — не про эти значения: метим, только если в пачке одно значение
          const sent = Object.entries(batches[i] ?? {})
          if (res.status === 400 || (res.status === 413 && sent.length === 1)) for (const [k, v] of sent) refused.set(k, vaultPrint(v))
          backOff()
          return
        }
        fails = 0
        for (const [k, v] of Object.entries(batches[i] ?? {})) remote[k] = vaultPrint(v)
        if (i === 0) for (const k of del) delete remote[k]
      }
    } catch {
      backOff() // сеть: следующая сверка попробует снова, но не сразу
    } finally {
      busy = false
      if (again) {
        again = false
        void sync()
      }
    }
  }
  const soon = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void sync(), 2000)
  }
  window.addEventListener('naparnik:memory', soon)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      window.clearTimeout(timer)
      void sync()
    }
  })
  // часть экранов пишет мимо lib/memory.ts — раз в 20 с сверяем; отпечатки не дают слать неизменившееся
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void sync()
  }, 20_000)
  void sync()
}
