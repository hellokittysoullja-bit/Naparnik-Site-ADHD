import { NOUN_CLASSES, NOUN_ENDINGS, NOUN_WORDS, NOUN_WORDS_LIVE } from './nouns-pack'

/**
 * Словарь предметов конструктора (compose.ts). Предметов тридцать тысяч, а во фразе их два-три: раньше при первой фразе раскрывались все,
 * это занимало заметную часть запуска и 14 МБ памяти телефона. Теперь запоминается только, где чьи строки лежат (по первым двум буквам
 * основы), а сам предмет раскрывается, когда до него дошло дело (01.01). Ответы те же: сверка со словарём целиком — tests/unit/stores.test.ts
 */
/** flat — начало слова строчными и без «ё»; masks — окончание → в каких падежах оно стоит: искать перебором двенадцати окончаний было дольше всего */
export type Word = { show: string; flat: string; ends: readonly string[] | null; masks: ReadonlyMap<string, number> | null }
export type Noun = { words: Word[]; gender: 'm' | 'f' | 'n' | 'p'; classes: string[]; name: string }

export const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
export const ALL = 0xfff

let endings: string[] | undefined
const tails: { ends: readonly string[]; masks: ReadonlyMap<string, number> }[] = []
/** образец склонения: двенадцать окончаний и то же наоборот, по окончанию */
function tail(n: number) {
  if (tails[n]) return tails[n]
  const ends = (endings ??= NOUN_ENDINGS.split('|'))[n].split(',')
  const masks = new Map<string, number>()
  const mark = (end: string, form: number) => masks.set(end, (masks.get(end) ?? 0) | (1 << form))
  ends.forEach((e, i) => e !== '-' && mark(plain(e), i))
  // «в шкафу» и «о шкафе», «на полу» и «в поле»: у предложного две формы, в словаре — одна
  if (ends[5] === ends[2] && /у$/.test(ends[5])) mark(plain(ends[5]).replace(/у$/, 'е'), 5)
  return (tails[n] = { ends, masks })
}

/** форма предмета: 0–5 — единственное (и р д в т п), 6–11 — множественное; нет такой — null */
export function formOf(noun: Noun, form: number): string | null {
  const out: string[] = []
  for (const w of noun.words) {
    if (!w.ends) out.push(w.show)
    else {
      const e = w.ends[form]
      if (e === '-') return null
      out.push(w.show + e)
    }
  }
  return out.join(' ')
}

/** в каких формах слово фразы — это слово предмета */
export function maskOf(word: Word, w: string): number {
  if (!word.masks) return word.flat === w ? ALL : 0
  return w.startsWith(word.flat) ? (word.masks.get(w.slice(word.flat.length)) ?? 0) : 0
}

/** строки второго захода (слова живых фраз) стоят за первыми; место строки — одно число на оба списка */
const BORDER = NOUN_WORDS.length + 1
const low = (c: number) => (c === 0x401 || c === 0x451 ? 0x435 : (c > 0x40f && c < 0x430) || (c > 64 && c < 91) ? c + 32 : c)
/** «~», пробел и «:» — конец основы */
const isEnd = (c: number) => c === 126 || c === 32 || c === 58
/** основа → места её строк */
type Shelf = Map<string, number[]>
let shelves: Map<number, number[] | Shelf> | undefined
function shelve(): Map<number, number[] | Shelf> {
  const out = new Map<number, number[]>()
  for (const [pack, base] of [[NOUN_WORDS, 0], [NOUN_WORDS_LIVE, BORDER]] as const)
    for (let at = 0; at < pack.length; ) {
      const a = low(pack.charCodeAt(at))
      const b = isEnd(a) ? 0 : low(pack.charCodeAt(at + 1))
      const key = isEnd(a) ? 0 : a * 65536 + (isEnd(b) ? 0 : b)
      const same = out.get(key)
      if (same) same.push(base + at)
      else out.set(key, [base + at])
      const end = pack.indexOf(';', at)
      at = end < 0 ? pack.length : end + 1
    }
  return out
}
const packOf = (at: number): [string, number] => (at < BORDER ? [NOUN_WORDS, at] : [NOUN_WORDS_LIVE, at - BORDER])
function shelf(key: number): Shelf | undefined {
  const s = (shelves ??= shelve()).get(key)
  if (!s || s instanceof Map) return s
  const out: Shelf = new Map()
  for (const at of s) {
    const [pack, from] = packOf(at)
    let to = from
    while (!isEnd(pack.charCodeAt(to))) to++
    const stem = plain(pack.slice(from, to))
    const same = out.get(stem)
    if (same) same.push(at)
    else out.set(stem, [at])
  }
  shelves!.set(key, out)
  return out
}

const made = new Map<number, Noun>()
let classes: string[] | undefined
function nounFrom(at: number): Noun {
  const was = made.get(at)
  if (was) return was
  const [pack, from] = packOf(at)
  const end = pack.indexOf(';', from)
  const row = pack.slice(from, end < 0 ? pack.length : end)
  const colon = row.lastIndexOf(':')
  const info = row.slice(colon + 1)
  classes ??= NOUN_CLASSES.split(' ')
  const words = row.slice(0, colon).split(' ').map((w): Word => {
    const t = w.indexOf('~')
    if (t < 0) return { show: w, flat: plain(w), ends: null, masks: null }
    return { show: w.slice(0, t), flat: plain(w.slice(0, t)), ...tail(parseInt(w.slice(t + 1), 36)) }
  })
  const gender = info[0].toLowerCase() as Noun['gender']
  const noun: Noun = { words, gender, classes: info.slice(2).split(',').map((c) => classes![parseInt(c, 36)]), name: '' }
  noun.name = plain(formOf(noun, gender === 'p' ? 6 : 0) ?? row.slice(0, colon))
  made.set(at, noun)
  return noun
}

/** предметы, чьё первое слово — это слово: сначала те, у кого основа длиннее; mask — в каких падежах */
export type Start = { noun: Noun; mask: number }
const starts = [new Map<string, readonly Start[]>(), new Map<string, readonly Start[]>()]
export function startsWith(w: string, wide: boolean): readonly Start[] {
  const memo = starts[wide ? 1 : 0]
  const was = memo.get(w)
  if (was) return was
  const out: Start[] = []
  const add = (rows: readonly number[] | undefined) => {
    for (const at of rows ?? []) {
      if (!wide && at >= BORDER) break
      const noun = nounFrom(at)
      const mask = maskOf(noun.words[0], w)
      if (mask) out.push({ noun, mask })
    }
  }
  const a = w.charCodeAt(0)
  if (w.length > 1) {
    const own = shelf(a * 65536 + w.charCodeAt(1))
    if (own) for (let cut = w.length; cut > 1; cut--) add(own.get(w.slice(0, cut)))
  }
  if (w) add(shelf(a * 65536)?.get(w[0]))
  add(shelf(0)?.get(''))
  if (memo.size > 3000) memo.clear()
  memo.set(w, out)
  return out
}

/** основа → как склоняются предметы из одного этого слова; −1 — никак */
const alone = new Map<number, ReadonlyMap<string, readonly number[]>>()
function aloneOn(key: number): ReadonlyMap<string, readonly number[]> {
  const was = alone.get(key)
  if (was) return was
  const out = new Map<string, readonly number[]>()
  for (const [stem, rows] of shelf(key) ?? []) {
    const kinds = new Set<number>()
    for (const at of rows) {
      const [pack, from] = packOf(at)
      let to = from + stem.length
      let kind = -1
      if (pack.charCodeAt(to) === 126) {
        const start = ++to
        while (!isEnd(pack.charCodeAt(to))) to++
        kind = parseInt(pack.slice(start, to), 36)
      }
      // дальше пробел — предмет из нескольких слов
      if (pack.charCodeAt(to) === 58) kinds.add(kind)
    }
    if (kinds.size) out.set(stem, [...kinds])
  }
  alone.set(key, out)
  return out
}
/** Есть ли предмет из одного этого слова, хоть среди слов живых фраз. То же, что найти его через startsWith, но сами предметы не раскрываются:
 *  у слова с опиской так перебирают тысячу написаний, и почти все — не слова (02.01) */
export function isNoun(w: string): boolean {
  const on = (key: number, stem: string) => {
    for (const kind of aloneOn(key).get(stem) ?? []) if (kind < 0 ? stem === w : tail(kind).masks.has(w.slice(stem.length))) return true
    return false
  }
  const a = w.charCodeAt(0)
  for (let cut = w.length; cut > 1; cut--) if (on(a * 65536 + w.charCodeAt(1), w.slice(0, cut))) return true
  return (w !== '' && on(a * 65536, w[0])) || on(0, '')
}

/** все предметы на эту букву, чья основа подходит, — в порядке словаря: для слова с ошибкой */
export function nounsOn(letter: string, wide: boolean, fits: (stem: string) => boolean): Noun[] {
  const found: number[][] = []
  const code = letter.charCodeAt(0)
  for (const key of (shelves ??= shelve()).keys()) {
    if (Math.floor(key / 65536) !== code) continue
    for (const [stem, rows] of shelf(key)!) if ((wide || rows[0] < BORDER) && fits(stem)) found.push(rows)
  }
  found.sort((x, y) => x[0] - y[0])
  return found.flatMap((rows) => rows.filter((at) => wide || at < BORDER).map(nounFrom))
}
