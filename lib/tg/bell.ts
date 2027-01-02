import { newUser, reschedule, tick, withChatLock, type Deps } from './bot'
import type { Bell } from './clock'
import { Notebook } from './notebook'
import { callBack } from './pause'
import type { Call } from './store'

/**
 * Прозвенел свой будильник (lib/tg/clock.ts), и кому-то пора написать. Звонок — только повод: кому писать, решает память, поэтому
 * лишний или опоздавший никого не потревожит. null — письмо не открылось: просто смотрим, кому пора.
 */
export async function answerBell(d: Deps, bell: Bell | null): Promise<number> {
  const { store } = d
  if (!(store instanceof Notebook)) return 0
  await store.heard()
  if (bell?.k === 'pause') {
    if (await store.pauseDropped(bell.id)) return 0
    // письмо могут доставить и дважды: позвали — значит, снято
    await store.dropPause(bell.id)
    await callBack(d, { chat: bell.c, app: bell.app })
    return 1
  }
  if (bell?.k === 'ring' && bell.c && bell.p?.length) await bringBack(d, store, bell.c, bell.p, bell.z)
  const sent = await tick(d)
  // «через месяц» будильник берёт по частям, а память могли вернуть из копии
  await store.rearm(bell?.at)
  return sent
}

/** В письме обещание, о котором память не знает: запись о нём пропала. Человек его ждёт, поэтому возвращаем */
async function bringBack(d: Deps, store: Notebook, chat: number, calls: Call[], tz?: number): Promise<void> {
  await withChatLock(d, chat, async () => {
    const lost = await store.lost(chat, calls)
    if (!lost.length) return
    const u = (await store.getUser(chat)) ?? { ...newUser(chat, d.now()), ...(tz === undefined ? {} : { tz }) }
    // номер за это время мог достаться другому обещанию
    for (const c of lost) {
      u.lastCall = Math.max((u.lastCall ?? 0) + 1, c.id)
      u.promised = [...(u.promised ?? []), { ...c, id: u.lastCall }]
    }
    await reschedule(d, u)
  })
}

/** чей звонок не дошёл совсем: столько опоздания — точно не «сейчас как раз звонит» */
const MISSED = 3 * 60_000
const SWEEP = 10 * 60_000
let swept = 0
/** Человек написал боту, а чьё-то напоминание так и не ушло: отправляем заодно. Не чаще раза в 10 минут */
export async function catchUp(d: Deps): Promise<number> {
  const now = d.now()
  if (!(d.store instanceof Notebook) || now - swept < SWEEP) return 0
  swept = now
  return tick(d, 20, MISSED)
}
