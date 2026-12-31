import { ALL_TEMPLATES } from '@/lib/templates'
import { ALIAS_CODES, FORMS, FORMS_LEAD, MINUTES, NOWHERE, PLANS, PLAN_CODES, SIZES, WORDS } from './base-pack'
import { END_PLAN, END_STEP, phrase, RADIX, unpackWords, value } from './pack'

/**
 * Готовые планы, синонимы и формы глаголов в памяти (31.12): одна строка с номерами слов и таблицы чисел вместо сотен тысяч
 * отдельных строк. План, название и минуты собираются, когда их спросили. Данные — base-pack.ts (собирает scripts/build-base.mjs из
 * читаемых исходников), как лежат — pack.ts. Дела по порядку: планы базы, шаблоны «Дел», названия без своего плана
 */
const [ONE, TWO] = SIZES
const DICT: string[] = []
unpackWords(WORDS, DICT)

/** номера слов подряд, пока не кончится фраза; возвращает место после неё */
function readCodes(from: string, at: number, into: number[]): number {
  for (;;) {
    const c = from.charCodeAt(at++)
    if (c === END_STEP || c !== c) return at
    const v = value(c)
    if (v < ONE) into.push(v)
    else if (v < ONE + TWO) into.push(ONE + (v - ONE) * RADIX + value(from.charCodeAt(at++)))
    else {
      const w = ONE + TWO * RADIX + (v - ONE - TWO) * RADIX * RADIX + value(from.charCodeAt(at)) * RADIX + value(from.charCodeAt(at + 1))
      into.push(w)
      at += 2
    }
  }
}
const spell = (ids: readonly number[]) => phrase(ids.map((i) => DICT[i]))
export const wordAt = (id: number): string => DICT[id]
export const WORD_COUNT = DICT.length

/** где начинается каждый план */
const planAt = new Uint32Array(PLANS)
for (let i = 0, at = 0; i < PLANS; i++) {
  planAt[i] = at
  at = PLAN_CODES.indexOf('!', at) + 1
}
export const TEMPLATES_FROM = PLANS
export const NOWHERE_FROM = PLANS + ALL_TEMPLATES.length
/** дел с планом: база и шаблоны */
export const DEALS = NOWHERE_FROM

export type BasePlan = { title: string; steps: string[]; minutes: number[] }
const ids: number[] = []
/** план базы целиком */
export function basePlan(i: number): BasePlan {
  ids.length = 0
  let at = readCodes(PLAN_CODES, planAt[i], ids)
  const plan: BasePlan = { title: spell(ids), steps: [], minutes: [] }
  while (PLAN_CODES.charCodeAt(at) !== END_PLAN) {
    ids.length = 0
    at = readCodes(PLAN_CODES, at, ids)
    plan.steps.push(spell(ids))
    plan.minutes.push(MINUTES[value(PLAN_CODES.charCodeAt(at++))])
  }
  return plan
}
/** каждый шаг каждого плана по порядку: номера слов и минуты; строки не собираются */
export function eachStep(tell: (plan: number, words: readonly number[], minutes: number) => void): void {
  for (let i = 0; i < PLANS; i++) {
    ids.length = 0
    let at = readCodes(PLAN_CODES, planAt[i], ids)
    while (PLAN_CODES.charCodeAt(at) !== END_PLAN) {
      ids.length = 0
      at = readCodes(PLAN_CODES, at, ids)
      tell(i, ids, MINUTES[value(PLAN_CODES.charCodeAt(at++))])
    }
  }
}

/**
 * Записи, по которым ищут: названия планов, шаблоны, потом синонимы — в том же порядке, в каком их перебирал прежний поиск:
 * при одинаковых словах побеждает первая. У синонима — своё дело
 */
const deal: number[] = []
const nameAt: number[] = []
for (let i = 0; i < PLANS; i++) {
  deal.push(i)
  nameAt.push(planAt[i])
}
for (let i = 0; i < ALL_TEMPLATES.length; i++) {
  deal.push(TEMPLATES_FROM + i)
  nameAt.push(-1)
}
export const MAIN = deal.length
for (let at = 0; at < ALIAS_CODES.length; ) {
  const [x, y, z] = [0, 1, 2].map((k) => value(ALIAS_CODES.charCodeAt(at + k)))
  const of = (x * RADIX + y) * RADIX + z
  at += 3
  while (ALIAS_CODES.charCodeAt(at) !== END_PLAN) {
    deal.push(of)
    nameAt.push(at)
    at = ALIAS_CODES.indexOf(' ', at) + 1
  }
  at++
}
export const ENTRIES = deal.length
/** чей это план: номер дела; от NOWHERE_FROM — плана нет, есть только название */
export const dealOf = (entry: number): number => deal[entry]
/** номера слов записи; false — у шаблона номеров нет, его название лежит обычной строкой */
export function entryCodes(entry: number, into: number[]): boolean {
  if (nameAt[entry] < 0) return false
  readCodes(entry < PLANS ? PLAN_CODES : ALIAS_CODES, nameAt[entry], into)
  return true
}
/** как запись написана в базе */
export function entryTitle(entry: number): string {
  if (nameAt[entry] < 0) return ALL_TEMPLATES[entry - TEMPLATES_FROM].title
  ids.length = 0
  entryCodes(entry, ids)
  return spell(ids)
}
/** название дела, к которому ведёт запись */
export const dealTitle = (of: number): string => (of < NOWHERE_FROM ? entryTitle(of) : NOWHERE[of - NOWHERE_FROM])

/** форма глагола → он сам: «помою» → «помыть»; разворачивается с первого вопроса */
function formsOf(packed: string): Map<string, string> {
  const out = new Map<string, string>()
  const group: string[] = []
  for (const g of packed.split('!')) {
    group.length = 0
    unpackWords(g, group)
    for (let i = 1; i < group.length; i++) out.set(group[i], group[0])
  }
  return out
}
let forms: Map<string, string> | null = null
let lead: Map<string, string> | null = null
export const infinitiveOf = (form: string): string | undefined => (forms ??= formsOf(FORMS)).get(form)
/** то же для слов, которые бывают и не глаголом («пила», «стой»): спрашивать только про первое слово фразы */
export const infinitiveOfLead = (form: string): string | undefined => (lead ??= formsOf(FORMS_LEAD)).get(form)
