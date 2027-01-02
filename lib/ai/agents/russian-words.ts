import { RU_CLASSES, RU_RULES, RU_WORDS } from './russian-words-data'
import { value } from './pack'

/**
 * Настоящее ли это русское слово и чья это форма (29.12). Поиск дел (breakdown-match.ts) исправляет опечатки, и слово,
 * которого нет в названиях дел, становилось соседним: «сделать тест» → «Сделать тесто». Слово из словаря написано
 * правильно, поэтому меняется только на другую форму себя самого («кредиты» → «кредит»), а не на чужое слово.
 * Словарь — 140 тысяч основ с правилами окончаний (scripts/build-russian-words.mjs). Основы лежат одной строкой по алфавиту
 * (scripts/pack-russian-words.mjs), и слово ищется прямо в ней: списка на 140 тысяч строк в памяти нет (31.12)
 */
type Rule = { flag: string; strip: string; cond: string; test?: RegExp }
let rules: Map<string, Rule[]> | null = null
let longest = 0
let blocks: Uint32Array
/** по первым двум буквам — с какого блока искать */
let doors: Uint16Array
let classes: string[]

const ASC = 'abcdefghijklmnopqrstuvwxyz{|}~_='
const CLASS = '0123456789#$%&()*+,./:;<>?[]^'
const HEAD = '!'
/** знак словаря → что он значит: 1 — буква, 0 — номер набора флагов */
const LETTER = new Uint8Array(128)
for (const c of `${ASC}-`) LETTER[c.charCodeAt(0)] = 1

function load() {
  const at: number[] = []
  for (let i = RU_WORDS.indexOf(HEAD); i >= 0; i = RU_WORDS.indexOf(HEAD, i + 1)) at.push(i)
  blocks = Uint32Array.from(at)
  doors = new Uint16Array(1 << 14).fill(blocks.length)
  for (let b = at.length - 1; b >= 0; b--) doors[pair(RU_WORDS.charCodeAt(at[b] + 2), RU_WORDS.charCodeAt(at[b] + 3))] = b
  for (let k = doors.length - 2; k >= 0; k--) doors[k] = Math.min(doors[k], doors[k + 1])
  classes = RU_CLASSES.split(' ')
  rules = new Map()
  for (const r of RU_RULES.split('|')) {
    const [flag, add, strip, cond] = r.split(' ')
    longest = Math.max(longest, add.length)
    const list = rules.get(add)
    if (list) list.push({ flag, strip, cond })
    else rules.set(add, [{ flag, strip, cond }])
  }
}

/** второй знак — буква или, у слова из одной буквы, что угодно после неё: для порядка это «раньше любой буквы» */
const pair = (a: number, b: number) => (a << 7) | (LETTER[b] === 1 ? b : 0)

const q = new Uint8Array(64)
/** буквы слова знаками словаря; -1 — в нём есть то, чего в словаре не бывает */
function encode(word: string): number {
  if (word.length > q.length) return -1
  for (let i = 0; i < word.length; i++) {
    const c = word.charCodeAt(i)
    if (c >= 0x430 && c <= 0x44f) q[i] = ASC.charCodeAt(c - 0x430)
    else if (c === 45) q[i] = c
    else return -1
  }
  return word.length
}

/** флаги слова из словаря; нет такого — undefined. Пустая строка — слово есть, но не меняется */
function flagsOf(word: string): string | undefined {
  const n = encode(word)
  if (n < 1) return undefined
  // блок, который начинается не позже слова
  const here = pair(q[0], n > 1 ? q[1] : 0)
  let lo = Math.max(0, doors[here] - 1)
  let hi = Math.min(blocks.length - 1, doors[here + 1])
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    let at = blocks[mid] + 2
    let k = 0
    let d = 0
    for (;;) {
      const c = RU_WORDS.charCodeAt(at++)
      const letter = LETTER[c] === 1
      if (!letter || k === n) {
        // первое слово блока кончилось раньше нашего или вместе с ним — блок подходит
        d = letter ? 1 : 0
        break
      }
      d = c - q[k++]
      if (d) break
    }
    if (d <= 0) lo = mid
    else hi = mid - 1
  }
  let at = blocks[lo] + 1
  const end = lo + 1 < blocks.length ? blocks[lo + 1] : RU_WORDS.length
  /** сколько первых букв прежнего слова совпало с нашим */
  let same = 0
  while (at < end) {
    let len = RU_WORDS.charCodeAt(at++) - 65
    let k = Math.min(len, same)
    let going = k === len
    let c = RU_WORDS.charCodeAt(at)
    while (LETTER[c] === 1) {
      if (going && len < n && c === q[len]) k++
      else going = false
      len++
      c = RU_WORDS.charCodeAt(++at)
    }
    same = k
    let set = CLASS.indexOf(RU_WORDS[at++])
    if (set >= 22) set = 22 + (set - 22) * 91 + value(RU_WORDS.charCodeAt(at++))
    if (k === n && len === n) return classes[set]
  }
  return undefined
}

const known = new Map<string, Set<string>>()
/** начальные формы слова: «теста» → тест, тесто; не слово («сдклать») — пусто */
export function lemmas(word: string): ReadonlySet<string> {
  const w = word.toLowerCase().replace(/ё/g, 'е')
  const ready = known.get(w)
  if (ready) return ready
  if (!rules) load()
  const out = new Set<string>()
  if (flagsOf(w) !== undefined) out.add(w)
  for (let k = 0; k <= Math.min(longest, w.length - 1); k++) {
    const tail = rules!.get(w.slice(w.length - k))
    if (!tail) continue
    const body = w.slice(0, w.length - k)
    // у правил одного окончания основа часто одна и та же: спрашиваем словарь о ней один раз, и только если правило к ней подходит
    let base = ''
    let flags: string | undefined
    for (const r of tail) {
      if (r.cond && !(r.test ??= new RegExp(`${r.cond}$`)).test(body + r.strip)) continue
      if (base !== body + r.strip) flags = flagsOf((base = body + r.strip))
      if (flags?.includes(r.flag)) out.add(base)
    }
  }
  if (known.size > 8000) known.clear()
  known.set(w, out)
  return out
}

/** Есть ли такое слово хоть в какой-то форме: то же, что lemmas(w).size > 0, но до первой найденной и ничего не запоминая — для тысяч
 *  написаний слова с опиской (02.01) */
export function isForm(w: string): boolean {
  const ready = known.get(w)
  if (ready) return ready.size > 0
  if (!rules) load()
  if (flagsOf(w) !== undefined) return true
  for (let k = 0; k <= Math.min(longest, w.length - 1); k++) {
    const tail = rules!.get(w.slice(w.length - k))
    if (!tail) continue
    const body = w.slice(0, w.length - k)
    let base = ''
    let flags: string | undefined
    for (const r of tail) {
      if (r.cond && !(r.test ??= new RegExp(`${r.cond}$`)).test(body + r.strip)) continue
      if (base !== body + r.strip) flags = flagsOf((base = body + r.strip))
      if (flags?.includes(r.flag)) return true
    }
  }
  return false
}
