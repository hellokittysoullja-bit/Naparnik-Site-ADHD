import { startsWithVerb } from './infinitive'

/**
 * «Добавь в дела купить лампочку и поменять резину» (01.01): просьба записать, а не начать и не объяснить. Возвращает то,
 * что просят положить, словами человека; делит на дела тот же разбор, что и «Вывали всё» (lib/brain/put.ts).
 */
const ASK = '(?:добавь(?:те)?|запиши(?:те)?|закинь|внеси|занеси|положи|поставь|впиши|запланируй)'
const SOFT = '(?:мне|себе|пожалуйста|плиз|пж|ещё|еще|туда|сразу|это)'
const LIST = '(?:мои\\s+)?(?:дела|делам|списо?к[а-яё]*(?:\\s+дел)?|задачи|туду|todo)'
const START = `^(?:(?:а|и|ну|кот[а-яё]*|слушай|${SOFT})[\\s,]+)*`

/** «добавь в дела …», «закинь в список: …», «добавь дело позвонить маме» */
const FIRST = new RegExp(`${START}${ASK}(?:\\s+${SOFT})*\\s+(?:(?:в|во|к)\\s+${LIST}|(?:новое\\s+|новую\\s+)?(?:дело|задачу))(?:\\s+${SOFT})*[\\s:,.\\-–—]+(.+)$`, 'iu')
/** «в дела добавь …» */
const THERE = new RegExp(`${START}(?:в|во)\\s+${LIST}\\s+${ASK}(?:\\s+${SOFT})*[\\s:,\\-–—]+(.+)$`, 'iu')
/** «купить корм, запиши в дела» */
const LAST = new RegExp(`^(.+?)[\\s,.:\\-–—]+${ASK}(?:\\s+${SOFT})*\\s+(?:в|во)\\s+${LIST}(?:\\s+${SOFT})*[.!]*$`, 'iu')
/** «запиши: купить хлеб» — дело с глагола, без слова «дела» */
const BARE = new RegExp(`${START}${ASK}(?:\\s+${SOFT})*[\\s:,\\-–—]+(.+)$`, 'iu')

/** «запиши: завтра к зубному в 10» — диктуют */
const DICTATED = new RegExp(`${START}${ASK}(?:\\s+${SOFT})*\\s*:\\s*(.+)$`, 'iu')

export function putIn(said: string): string | null {
  const text = said.trim()
  if (text.length > 600 || /\?\s*$/.test(text)) return null
  const named = (FIRST.exec(text) ?? THERE.exec(text) ?? LAST.exec(text) ?? DICTATED.exec(text))?.[1]?.trim()
  if (named) return /\p{L}{2}/u.test(named) ? named : null
  const bare = BARE.exec(text)?.[1]?.trim()
  return bare && startsWithVerb(bare) ? bare : null
}
