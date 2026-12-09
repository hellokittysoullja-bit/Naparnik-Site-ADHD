import { CONSENT_EVENT, hasCookieConsent } from './cookie-consent'
import { CORE, syncable } from './tg-cloud'
import { vaultPrint } from './vault/print'

/**
 * Копия памяти в сейф на сервере (lib/vault/store.ts) и возврат её на пустое устройство. Тот же порядок, что у облака
 * Telegram (lib/tg-webapp-runtime.ts §5): сначала решить, не вернуть ли память, и только потом сверять — иначе пустое
 * устройство стёрло бы копию. В мини-аппе Telegram сейф не нужен: там своё облако.
 *
 * Включается после согласия на cookie (сейф узнаёт хозяина по cookie `nmem`, решение 16.11 о cookie — как у `nid`).
 */
const RESTORED = 'naparnik:vaultRestored'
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
      if (k && syncable(k) && k !== 'naparnik:cookies') {
        const v = ls.getItem(k)
        if (v !== null) out[k] = v
      }
    }
  } catch {
    return null
  }
  return out
}

async function call<T>(init?: RequestInit, all = false): Promise<T | null> {
  const res = await fetch(`/api/vault${all ? '?all=1' : ''}`, { credentials: 'same-origin', cache: 'no-store', ...init })
  if (res.status === 404) throw new Error('off')
  if (!res.ok) return null
  return res.status === 204 ? ({} as T) : ((await res.json()) as T)
}

/** что отправить: изменённое и новое — пачками не больше BATCH знаков; пропавшее — удалить */
export function plan(local: Record<string, string>, remote: Remote): { batches: Record<string, string>[]; del: string[] } {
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
  return { batches, del: Object.keys(remote).filter((k) => !(k in local)) }
}

/** вернуть ли память: в сейфе человек уже жил, а на этом устройстве — нет */
export const shouldRestoreFrom = (local: Record<string, string>, remote: Remote) => CORE.some((k) => k in remote) && !CORE.some((k) => k in local)

let started = false

export function startVault() {
  if (started || document.documentElement.hasAttribute('data-tg')) return
  if (!hasCookieConsent()) {
    window.addEventListener(CONSENT_EVENT, () => startVault(), { once: true })
    return
  }
  started = true
  void run()
}

async function run() {
  let remote: Remote
  try {
    const got = await call<{ k: Remote }>()
    if (!got) return
    remote = got.k
    const local = localMemory()
    if (!local) return
    let once = false
    try {
      once = window.sessionStorage.getItem(RESTORED) === '1'
    } catch {
      once = true
    }
    if (!once && shouldRestoreFrom(local, remote)) {
      const back = await call<{ v: Remote }>(undefined, true)
      if (!back) return
      let wrote = 0
      for (const [k, v] of Object.entries(back.v)) {
        if (k in local || !syncable(k)) continue
        try {
          window.localStorage.setItem(k, v)
          wrote++
        } catch {
          // место кончилось: сверку не запускаем, иначе неполная память стёрла бы копию
          return
        }
      }
      if (wrote > 0) {
        try {
          window.sessionStorage.setItem(RESTORED, '1')
        } catch {
          /* перезагрузка всё равно одна: память уже не пуста */
        }
        // экраны прочитали пустую память — открываем заново, уже со своей (вернувшийся — сразу Дом)
        const here = window.location.pathname
        const home = 'naparnik:starts' in back.v || 'naparnik:onboarding' in back.v
        window.location.replace(home && (here === '/' || here === '/app/start') ? '/app' : window.location.href)
        return
      }
    }
  } catch {
    return // сейф выключен или сеть: сайт работает как раньше
  }

  let busy = false
  let again = false
  let timer = 0
  const sync = async () => {
    if (busy) {
      again = true
      return
    }
    busy = true
    try {
      const local = localMemory()
      if (!local) return
      const { batches, del } = plan(local, remote)
      if (batches.length === 0 && del.length === 0) return
      for (let i = 0; i < Math.max(1, batches.length); i++) {
        const body = JSON.stringify({ set: batches[i] ?? {}, del: i === 0 ? del : [] })
        const ok = await call(
          { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < 60_000 },
        )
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
    timer = window.setTimeout(sync, 2000)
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
