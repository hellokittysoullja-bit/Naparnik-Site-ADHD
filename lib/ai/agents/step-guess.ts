import { BASE, FIRST, LENGTH, PAIRS, STEMS, WEIGHTS } from './step-words'

/**
 * Минуты шага, которого в базе нет: логарифм складывается из весов его слов (research/30-estimate/steps, 02.01). Раньше минуты брались у
 * девяти похожих шагов: «Взять телефон и разблокировать экран» получал 75, «Подтвердить перевод» — 12
 */
const SIGNS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter((c) => !'\\`$\'"'.includes(c)).join('')
const N = SIGNS.length
const weight = (c: string) => (SIGNS.indexOf(c) - 44) * 0.08
const two = (s: string, i: number) => SIGNS.indexOf(s[i]) * N + SIGNS.indexOf(s[i + 1])

type Table = { id: Map<string, number>; first: Map<number, number>; pairs: Map<number, number> }
let table: Table | null = null
function read(): Table {
  const id = new Map<string, number>()
  let last = ''
  for (const m of STEMS.matchAll(/(\d)(\D*)/g)) {
    last = last.slice(0, +m[1]) + m[2]
    id.set(last, id.size)
  }
  const first = new Map<number, number>()
  for (let i = 0; i < FIRST.length; i += 3) first.set(two(FIRST, i), weight(FIRST[i + 2]))
  const pairs = new Map<number, number>()
  for (let i = 0; i < PAIRS.length; i += 5) pairs.set(two(PAIRS, i) * 8192 + two(PAIRS, i + 2), weight(PAIRS[i + 4]))
  return { id, first, pairs }
}

/** основы слов шага (stepTokens) → минуты */
export function guess(tokens: readonly string[]): number {
  const t = (table ??= read())
  const ids = tokens.map((w) => t.id.get(w))
  let sum = BASE + (LENGTH * Math.min(tokens.length, 8)) / 8
  for (const i of ids) if (i !== undefined) sum += weight(WEIGHTS[i])
  const verb = ids[0]
  if (verb !== undefined) {
    sum += t.first.get(verb) ?? 0
    for (const i of ids.slice(1, 4)) if (i !== undefined) sum += t.pairs.get(verb * 8192 + i) ?? 0
  }
  return Math.exp(sum)
}
