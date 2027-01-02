/**
 * Telegram на iPhone: сервис-воркера там нет, и каждый запуск ждал сервер (01.01). Страницы экранов держит обычный кэш браузера:
 * у «своих» без воркера метка naparnik_home=2 (lib/memory.ts), по ней сервер отдаёт страницы с долгим сроком (next.config.ts), и
 * запуск не спрашивает сеть вовсе. Свежесть — здесь: после каждого запуска открытая страница сверяется с сервером, а раз в
 * полдня и при новой версии — все экраны вместе с их кодом и тем, что он подгрузит потом (то же делает public/sw.js)
 */
const KEY = 'np-kept'
const HALF_DAY = 12 * 3_600_000

const inHtml = (html: string) => [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
const inCode = (code: string, from: string) => [...code.matchAll(/static\/chunks\/[\w.~-]+\.(?:js|css)/g)].map(([file]) => from.replace(/static\/chunks\/[^?]+/, file))

/** Код страницы со всем, что он подгрузит: прочитанное до конца остаётся в кэше браузера на год — адрес меняется вместе с файлом */
async function keepCode(own: string[], seen: Set<string>): Promise<void> {
  for (let round = own.filter((u) => !seen.has(u)); round.length; ) {
    round.forEach((u) => seen.add(u))
    const next: string[] = []
    for (const url of round) {
      const res = await fetch(url, { priority: 'low' })
      const text = await res.text()
      if (res.ok && /\.js(?:\?|$)/.test(url)) next.push(...inCode(text, url))
    }
    round = [...new Set(next)].filter((u) => !seen.has(u))
  }
}

const read = (): Record<string, number> => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return kept && typeof kept === 'object' ? (kept as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** Сохранить экраны; true — на сервере уже другая версия, чем открыта сейчас */
export async function keepPagesHere(here: string, paths: string[]): Promise<boolean> {
  const mine = new Set([...document.querySelectorAll('script[src], link[href]')].map((el) => el.getAttribute('src') ?? el.getAttribute('href')))
  const kept = read()
  const seen = new Set<string>()
  let changed = false
  for (const path of [here, ...paths.filter((p) => p !== here)]) {
    const old = !(Date.now() - (kept[path] ?? 0) < HALF_DAY)
    if (path !== here && !changed && !old) continue
    const res = await fetch(path, { cache: 'no-cache', redirect: 'manual', priority: 'low' })
    if (!res.ok || res.type !== 'basic') continue
    const own = inHtml(await res.text())
    if (path === here) changed = own.some((u) => !mine.has(u))
    else if (!changed && !old) continue
    if (changed || old) await keepCode(own, seen)
    kept[path] = Date.now()
    try {
      localStorage.setItem(KEY, JSON.stringify(kept))
    } catch {
      /* места нет — в следующий раз сверим заново */
    }
  }
  return changed
}
