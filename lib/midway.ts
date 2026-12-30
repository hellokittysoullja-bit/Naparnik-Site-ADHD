/**
 * Когда кот подаёт голос по ходу сессии (30.12). Это поддержка, чтобы легче досидеть, и она обязана быть правдой:
 * раньше на половине и ближе к концу звучало то же «Четверть пути позади», а за минуту реплик набегало пять.
 * Чем короче сессия, тем реже: минута — без слов, до десяти минут — только половина.
 */
export type Midway = 'quarter' | 'middle' | 'late'

const ORDER: readonly Midway[] = ['quarter', 'middle', 'late']
const AT: Record<Midway, number> = { quarter: 0.25, middle: 0.5, late: 0.85 }

/** о чём кот скажет за сессию такой длины */
export function midwayOf(minutes: number): readonly Midway[] {
  return minutes < 2 ? [] : minutes < 10 ? ['middle'] : ORDER
}

/** последняя пройденная веха; ни одной — null */
export function reached(minutes: number, progress: number): Midway | null {
  return midwayOf(minutes).findLast((m) => progress >= AT[m]) ?? null
}

/** «+5» отодвигает время назад: сказав «половина», кот не возвращается к «четверти» */
export const isAhead = (m: Midway, said: Midway | null) => !said || ORDER.indexOf(m) > ORDER.indexOf(said)
