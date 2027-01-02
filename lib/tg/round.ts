import { bellNow, bellOf, type Bell } from './clock'
import type { Notebook } from './notebook'
import { ownBook } from './open'

/** с этим письмом справляется одна память; не открылось (прежний ключ) — обойдём всех, вдруг кому-то пора */
export const isRound = (bell: Bell | null) => !bell || bell.k === 'round' || bell.k === 'test'

/** Плановый обход: будильник жив, звонок заведён каждому, никто не ждёт просроченного. true — кому-то пора написать */
export async function round(book: Notebook, now: number): Promise<boolean> {
  await book.heard()
  await book.rearm(now)
  return (await book.due(now, 1)).length > 0
}

/** Прозвенел свой будильник. false — не вышло прямо сейчас (канал молчит): письмо придёт ещё раз */
export async function ringing(message: unknown, site: string): Promise<boolean> {
  try {
    return await answer(message, site)
  } catch (e) {
    console.error('[tg] звонок', e instanceof Error ? e.message : e)
    return false
  }
}

/** Бота с его базой планов грузим, только если кому-то пора написать: 96 обходов в день не должны стоить процессорного времени */
async function answer(message: unknown, site: string): Promise<boolean> {
  const book = ownBook()
  // память не своя или закрыта насовсем: звать некого
  if (!book || (await book.open())) return true
  const bell = bellOf(message)
  if (!isRound(bell) || (await round(book, bellNow(bell)()))) {
    const [{ answerBell }, { callingDeps }] = await Promise.all([import('./bell'), import('./calling')])
    const deps = await callingDeps(site, bellNow(bell))
    if (!deps.keeps) return false
    await answerBell(deps, bell)
  }
  await book.settle()
  return true
}
