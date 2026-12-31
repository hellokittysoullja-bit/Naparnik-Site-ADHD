import type { Ask, Memo, Reply, Turn } from '@/lib/brain/types'
import { dealDone, getDeals } from '@/lib/deals'
import { peekStarts, todayKey, type MemoryContext } from '@/lib/memory'
import { askPocket, POCKET_URL } from '@/lib/pocket-base'
import { post } from '@/lib/post'

/**
 * Разговор с котом, когда нейросети нет (31.12, владелец: «чтобы даже без интернета и нейросети отвечал максимально
 * правильно»). Понимает и знает всё мозг из lib/brain. Живёт он в телефоне, в одном потоке с базой планов
 * (lib/pocket-base.worker.ts): экрану ничего не весит, а отвечает сразу. Базы на телефоне ещё нет — тот же мозг на сервере
 * (app/api/talk), без моделей и без денег. Не ответили оба — экран берёт простые ответы (lib/talk.ts)
 */
/** проснуться на слабом телефоне: развернуть базу и собрать полки */
const WAKE_MS = 6000
/** столько телефон отвечает один, потом заодно спрашиваем и сервер */
const HEAD_START_MS = 700

const onPhone = (ask: Ask): Promise<Reply | null> =>
  POCKET_URL && typeof Worker !== 'undefined' ? askPocket('/api/talk', ask, WAKE_MS).then((t) => (t?.said ?? null) as Reply | null) : Promise.resolve(null)
/** кто ответил первым; никто — null */
const first = (asked: Promise<Reply | null>[]) =>
  new Promise<Reply | null>((go) => {
    let left = asked.length
    for (const a of asked) void a.then((reply) => (reply ? go(reply) : --left || go(null)))
  })

export async function askCat(ask: Ask): Promise<Reply | null> {
  const phone = onPhone(ask)
  const soon = await Promise.race([phone, new Promise<null>((go) => setTimeout(go, HEAD_START_MS, null))])
  return soon ?? first([phone, post<Reply>('/api/talk', ask, { ms: 5000 })])
}
/** Разбудить заранее: человек начал писать, а отвечать, похоже, коту самому */
export const wakeCat = () => void onPhone({ said: '', turns: [], now: 0, tz: 0 })

/**
 * Нейросеть только что не ответила — значит, и следующую реплику она не возьмёт: ждать её каждый раз — это «думает» на
 * секунды перед тем же ответом. Пять минут кот отвечает сам и сразу, потом снова спрашивает её. Метка живёт до закрытия вкладки
 */
const ALONE_MS = 5 * 60_000
const ALONE_KEY = 'naparnik:alone'
let since = 0
export function leftAlone(now = Date.now()): void {
  since = now
  try {
    sessionStorage.setItem(ALONE_KEY, String(now))
  } catch {
    // закрытое хранилище: помним, пока открыт экран
  }
}
export function isAlone(now = Date.now()): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (!since) {
    try {
      since = Number(sessionStorage.getItem(ALONE_KEY)) || 0
    } catch {
      return false
    }
  }
  return now >= since && now - since < ALONE_MS
}

const NAMED = /^Зовут (\p{L}[\p{L}-]*)/u
/** Что кот знает о человеке — для мозга: только то, что уже лежит на устройстве */
export function memoOf(m: MemoryContext | null): Memo {
  const starts = peekStarts()
  const today = starts.filter((s) => s.date === todayKey())
  const facts = (m?.facts ?? []).map((f) => f.text)
  const named = facts.map((f) => NAMED.exec(f)?.[1]).findLast(Boolean)
  return {
    name: named ?? null,
    cat: m?.companionName ?? null,
    plan: m?.plan ?? null,
    deals: getDeals()
      .slice(0, 30)
      .map((d) => {
        const open = d.steps.filter((s) => !s.done)
        return { title: d.title, next: open[0]?.text ?? null, left: open.length, done: dealDone(d), made: d.steps.length - open.length, steps: open.slice(0, 20).map(({ text, minutes }) => ({ text, ...(minutes ? { minutes } : {}) })) }
      }),
    startsTotal: starts.length,
    startsToday: today.length,
    minutesToday: today.reduce((sum, s) => sum + (s.minutes || 0), 0),
    blocker: m?.profile?.blocker ?? null,
    motive: m?.profile?.motive ?? null,
    facts: facts.filter((f) => !NAMED.test(f)),
  }
}

/** последние реплики разговора, как их видит мозг */
const TURNS = 24
export const askOf = (said: string, turns: readonly Turn[], memo: Memo, where: Ask['where']): Ask => ({
  said,
  turns: turns.filter((t) => t.text.trim()).slice(-TURNS),
  now: Date.now(),
  tz: -new Date().getTimezoneOffset(),
  memo,
  where,
})
