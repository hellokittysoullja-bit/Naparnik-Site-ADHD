import { matchVariants, stripInvisible } from '../guards/normalize'
import { isLink, isPhone } from '../guards/output'
import { FACT_CATEGORIES, FACT_LIMITS, type FactCategory } from '../memory/facts'
import { factRejection } from '../memory/write-guard'
import type { MemoryInput } from './catalog'

/**
 * Проверка вызова инструмента на телефоне. Правила те же, что у схем сервера (catalog.ts): тексты проверяет одна и та же
 * функция, а форму — код ниже вместо схемы, потому что ради пяти маленьких форм на телефон ехала вся библиотека схем (34 КБ,
 * 31.12). Что оба отвечают одинаково, сверяет tests/unit/tool-device.test.ts.
 */
const MARKUP = /<\/?[a-z]|```|~~~/i
/** Почему строку аргумента брать нельзя: без разметки, ссылок и номеров — теми же правилами, что у ответа кота */
export const TEXT_RULES: readonly (readonly [ok: (s: string) => boolean, why: string])[] = [
  // невидимые символы в аргументе — признак контрабанды: такой вызов отклоняется целиком
  [(s) => stripInvisible(s) === s, 'невидимые символы не допускаются'],
  [(s) => !MARKUP.test(s) && !matchVariants(s).some(isLink), 'ссылки и разметка не допускаются'],
  [(s) => !matchVariants(s).some(isPhone), 'номера не допускаются'],
]
export const LIMITS = { task: 200, step: 160, when: 40, query: 120 } as const
export const REF = /^\d{1,2}$/
export const DAY = /^\d{4}-\d{2}-\d{2}$/
export const MEMORY_OPS = ['add', 'replace', 'forget', 'forgetAll'] as const
/** Длительность из трёх: модель может сказать 20 — человек получит ближайшую */
export const nearestMinutes = (m: number) => [15, 25, 45].reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) ? b : a))

/**
 * Ответ устройства, если оно отказалось исполнять вызов. Сервер узнаёт его в истории и передаёт модели свой текст отказа, а
 * не обычный ответ инструмента — иначе модель считала бы, что запомнила
 */
export const TOOL_REFUSED = 'Не сохранил.'
/** Ответ устройства, когда вызов исполнен: его же модель видит с сервера (catalog.ts, clientResult) */
export const TOOL_DONE = {
  savePlan: 'План сохранён. Обещай написать первым, только если напоминания в Telegram подключены.',
  memory: 'Готово, память обновлена.',
  recall: 'Поиск по прошлым разговорам выполнен.',
  startFocus: 'Кнопка «Начинаю» показана в чате.',
} as const

/**
 * Приведение входа инструмента до проверки (Hermes: coercion): модели часто заполняют необязательные поля пустой строкой
 * или null («ref": "", "until": null) — по схеме такой вызов негоден, и честное «Запомнил» человек не увидел бы (живой прогон
 * 12.11). Пустое на верхнем уровне = поля нет. Схему для модели это не меняет.
 */
export function coerceToolInput(v: unknown): unknown {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== ''))
}

type Fields = Record<string, unknown>
const NO = Symbol('негодно')
const fields = (v: unknown): Fields | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fields) : null)
const text = (v: unknown, max: number): string | typeof NO => {
  const s = typeof v === 'string' ? v.trim() : ''
  // длина — в знаках, а не в половинках смайлика: так же считает схема
  return s.length > 0 && [...s].length <= max && TEXT_RULES.every(([ok]) => ok(s)) ? s : NO
}
const fact = (v: unknown) => {
  const s = text(v, FACT_LIMITS.text)
  return s !== NO && factRejection(s) === null ? s : NO
}
const maybe = <T>(v: unknown, read: (v: unknown) => T | typeof NO) => (v === undefined ? undefined : read(v))
const like = (rule: RegExp) => (v: unknown) => (typeof v === 'string' && rule.test(v) ? v : NO)
/** Собрать аргументы: хоть одно поле негодно — негоден весь вызов; пустых полей в ответе нет */
function take<T>(from: Fields): T | null {
  const all = Object.entries(from)
  return all.some(([, v]) => v === NO) ? null : (Object.fromEntries(all.filter(([, v]) => v !== undefined)) as T)
}

export const readTool = {
  savePlan(input: unknown) {
    const v = fields(input)
    return v && take<{ task: string; firstStep: string; startTime?: string }>({ task: text(v.task, LIMITS.task), firstStep: text(v.firstStep, LIMITS.step), startTime: maybe(v.startTime, (x) => text(x, LIMITS.when)) })
  },
  memory(input: unknown) {
    const v = fields(input)
    if (!v || !MEMORY_OPS.some((op) => op === v.op)) return null
    const m = take<MemoryInput>({
      op: v.op,
      category: maybe(v.category, (x) => (FACT_CATEGORIES.includes(x as FactCategory) ? x : NO)),
      ref: maybe(v.ref, like(REF)),
      text: maybe(v.text, fact),
      evidence: maybe(v.evidence, (x) => text(x, FACT_LIMITS.evidence)),
      until: maybe(v.until, like(DAY)),
    })
    return m && fullMemory(m) === null ? m : null
  },
  recall(input: unknown) {
    const v = fields(input)
    return v && take<{ query: string }>({ query: text(v.query, LIMITS.query) })
  },
  startFocus(input: unknown) {
    const v = fields(input)
    return v && take<{ firstStep: string; minutes?: number }>({ firstStep: text(v.firstStep, LIMITS.step), minutes: maybe(v.minutes, (x) => (typeof x === 'number' && Number.isFinite(x) ? nearestMinutes(x) : NO)) })
  },
  /** прежний инструмент (до 12.11): старые разговоры на устройствах хранят его вызовы, их чип показываем как раньше */
  rememberFact(input: unknown) {
    const v = fields(input)
    return v && take<{ fact: string }>({ fact: fact(v.fact) })
  },
}

/** Чего не хватает операции над памятью; null — всё на месте */
export function fullMemory(m: { op: string; category?: string; text?: string; ref?: string }): string | null {
  if (m.op === 'add' && !(m.category && m.text)) return 'add: нужны category и text'
  if (m.op === 'replace' && !(m.ref && m.text)) return 'replace: нужны ref и text'
  if (m.op === 'forget' && !m.ref) return 'forget: нужен ref'
  return null
}
