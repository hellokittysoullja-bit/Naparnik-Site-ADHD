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
  const res = await fetch(`/api/vault${all ? '?all=1' : ''}`, { credentials: 'same-origin', cache: 'no-store', ...init })
  if (res.status === 404) throw new Error('off')
  if (!res.ok) return null
  return res.status === 204 ? ({} as T) : ((await res.json()) as T)
}

/** что отправить: изменённое и новое — пачками не больше BATCH байт; пропавшее — удалить, только если устройство сверено */
export function plan(local: Record<string, string>, remote: Remote, linked = true): { batches: Record<string, string>[]; del: string[] } {
  const batches: Record<string, string>[] = []
  let cur: Record<string, string> = {}
  let size = 0
  for (const [k, v] of Object.entries(local).sort((a, b) => a[1].length - b[1].length)) {
    if (remote[k] === vaultPrint(v)) continue
    if (v.length > VALUE_MAX) continue
    const n = bytes(v) + k.length + 8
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
  return Object.fromEntries(Object.entries(back.v).filter(([k]) => !(k in local) && syncable(k) && k !== LINKED))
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
  let busy = false
  let again = false
  let timer = 0
  sync = async () => {
    if (!writable) return
    if (busy) {
      again = true
      return
    }
    busy = true
    try {
      const local = localMemory()
      if (!local) return
      const { batches, del } = plan(local, remote, isLinked())
      if (batches.length === 0 && del.length === 0) return
      for (let i = 0; i < Math.max(1, batches.length); i++) {
        const body = JSON.stringify({ set: batches[i] ?? {}, del: i === 0 ? del : [] })
        const ok = await call({ method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < 60_000 })
        if (!ok) return
        for (const [k, v] of Object.entries(batches[i] ?? {})) remote[k] = vaultPrint(v)
        if (i === 0) for (const k of del) delete remote[k]
      }
    } catch {
      /* следующая сверка попробует снова */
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
