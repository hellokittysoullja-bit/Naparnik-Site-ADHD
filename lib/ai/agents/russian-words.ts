import { RU_RULES, RU_WORDS } from './russian-words-data'

/**
 * Настоящее ли это русское слово и чья это форма (29.12). Поиск дел (breakdown-match.ts) исправляет опечатки, и слово,
 * которого нет в названиях дел, становилось соседним: «сделать тест» → «Сделать тесто». Слово из словаря написано
 * правильно, поэтому меняется только на другую форму себя самого («кредиты» → «кредит»), а не на чужое слово.
 * Словарь — 140 тысяч основ с правилами окончаний (scripts/build-russian-words.mjs); живёт на сервере, разбирается один раз,
 * при первом незнакомом слове.
 */
type Rule = { flag: string; strip: string; cond: RegExp | null }
let words: Map<string, string> | null = null
let rules: Map<string, Rule[]> | null = null
let longest = 0

function load() {
  words = new Map()
  for (const line of RU_WORDS.split('\n')) {
    const c = line.indexOf(':')
    const flags = line.slice(0, c)
    let prev = ''
    for (const m of line.slice(c + 1).matchAll(/([0-9A-Z])([а-я-]*)/g)) words.set((prev = prev.slice(0, parseInt(m[1], 36)) + m[2]), flags)
  }
  rules = new Map()
  for (const r of RU_RULES.split('|')) {
    const [flag, add, strip, cond] = r.split(' ')
    longest = Math.max(longest, add.length)
    rules.set(add, [...(rules.get(add) ?? []), { flag, strip, cond: cond ? new RegExp(`${cond}$`) : null }])
  }
}

/** начальные формы слова: «теста» → тест, тесто; не слово («сдклать») — пусто */
export function lemmas(word: string): Set<string> {
  if (!words) load()
  const w = word.toLowerCase().replace(/ё/g, 'е')
  const out = new Set<string>()
  if (words!.has(w)) out.add(w)
  for (let k = 0; k <= Math.min(longest, w.length - 1); k++)
    for (const r of rules!.get(w.slice(w.length - k)) ?? []) {
      const base = w.slice(0, w.length - k) + r.strip
      if (words!.get(base)?.includes(r.flag) && (!r.cond || r.cond.test(base))) out.add(base)
    }
  return out
}
