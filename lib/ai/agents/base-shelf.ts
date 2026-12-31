import { isFiller, IS_VERB, normalize, type Entry, type Shelf } from './breakdown-match'
import { dealOf, ENTRIES, entryCodes, entryTitle, NOWHERE_FROM, WORD_COUNT, wordAt } from './base-store'

/**
 * Указатель упакованной базы (31.12): 23 тысячи названий и синонимов без единой собранной строки. У каждой записи — номера её
 * слов, записи с одним набором слов — цепочкой; нужная находится за одно обращение, название собирается только у найденной.
 * Отвечает так же, как прежний список (shelfOf в breakdown-match.ts): первая запись с этими словами, иначе единственное дело с
 * этим набором слов
 */
const vocab: string[] = []
const idOf = new Map<string, number>()
/** слово словаря базы → слова названий: обычно одно, у «веб-сайт» — два, у «срочно» — ни одного */
const pieces: (number | number[] | undefined)[] = new Array(WORD_COUNT)
function idsIn(text: string): number[] {
  const list: number[] = []
  for (const w of normalize(text).split(' ')) {
    if (!w || isFiller(w)) continue
    let id = idOf.get(w)
    if (id === undefined) {
      idOf.set(w, (id = vocab.length))
      vocab.push(w)
    }
    list.push(id)
  }
  return list
}
function piecesOf(word: number): number | number[] {
  const ready = pieces[word]
  if (ready !== undefined) return ready
  const list = idsIn(wordAt(word))
  return (pieces[word] = list.length === 1 ? list[0] : list)
}

/** слова записи e — flat[from[e]] и дальше, их len[e] */
const from = new Uint32Array(ENTRIES)
const len = new Uint8Array(ENTRIES)
let flat = new Uint16Array(ENTRIES * 4)
let used = 0
const codes: number[] = []
function lay(e: number) {
  if (used + 64 > flat.length) {
    const more = new Uint16Array(flat.length * 2)
    more.set(flat)
    flat = more
  }
  from[e] = used
  codes.length = 0
  // шаблоны «Дел» в упаковку не входят: их названия — обычные строки
  if (!entryCodes(e, codes)) for (const x of idsIn(entryTitle(e))) flat[used++] = x
  for (const c of codes) {
    const p = piecesOf(c)
    if (typeof p === 'number') flat[used++] = p
    else for (const x of p) flat[used++] = x
  }
  len[e] = used - from[e]
}
const verbs = new Set<string>()
for (let e = 0; e < ENTRIES; e++) {
  if (dealOf(e) >= NOWHERE_FROM) continue
  lay(e)
  const first = len[e] ? vocab[flat[from[e]]] : ''
  if (IS_VERB.test(first)) verbs.add(first)
}
/** слова, по которым ищут. У названий без своего плана есть синонимы, но поиск их не знает: только имена (sameWords) */
const searched = vocab.slice()
for (let e = 0; e < ENTRIES; e++) if (dealOf(e) >= NOWHERE_FROM) lay(e)

const SLOTS = 1 << 16
const sorted = new Uint16Array(64)
/** номера слов по возрастанию — в sorted: один и тот же набор слов в любом порядке даёт одно и то же */
function sortInto(ids: ArrayLike<number>, a: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = ids[a + i]
    let k = i
    for (; k > 0 && sorted[k - 1] > x; k--) sorted[k] = sorted[k - 1]
    sorted[k] = x
  }
}
function slotOf(n: number): number {
  let h = 0x811c9dc5
  for (let k = 0; k < n; k++) h = Math.imul(h ^ sorted[k], 0x01000193) ^ (h >>> 13)
  return (h ^ (h >>> 16)) & (SLOTS - 1)
}
/** первая запись цепочки + 1; дальше — next. С конца: так записи цепочки идут по порядку базы */
const heads = new Uint16Array(SLOTS)
const next = new Uint16Array(ENTRIES)
for (let e = ENTRIES - 1; e >= 0; e--) {
  sortInto(flat, from[e], len[e])
  const slot = slotOf(len[e])
  next[e] = heads[slot]
  heads[slot] = e + 1
}

const mine = new Uint16Array(64)
/** записи с тем же набором слов, по порядку базы */
function bagOf(ids: readonly number[]): number[] {
  const n = ids.length
  sortInto(ids, 0, n)
  mine.set(sorted)
  const out: number[] = []
  for (let e = heads[slotOf(n)]; e; e = next[e - 1]) {
    if (len[e - 1] !== n) continue
    sortInto(flat, from[e - 1], n)
    let same = true
    for (let k = 0; same && k < n; k++) same = sorted[k] === mine[k]
    if (same) out.push(e - 1)
  }
  return out
}
const sameOrder = (e: number, ids: ArrayLike<number>, a: number) => {
  for (let k = 0; k < len[e]; k++) if (flat[from[e] + k] !== ids[a + k]) return false
  return true
}
function idsOf(ws: readonly string[]): number[] | null {
  if (ws.length > 64) return null
  const out: number[] = []
  for (const w of ws) {
    const id = idOf.get(w)
    if (id === undefined) return null
    out.push(id)
  }
  return out
}

/** номер записи с этими словами; -1 — нет или таких дел несколько и они разные */
function entryOf(ws: readonly string[]): number {
  const ids = idsOf(ws)
  if (!ids) return -1
  const bag = bagOf(ids).filter((e) => dealOf(e) < NOWHERE_FROM)
  for (const e of bag) if (sameOrder(e, ids, 0)) return e
  // те же слова в другом порядке: повтор названия (первое победило) не считается вторым делом
  const own = bag.filter((e, i) => !bag.slice(0, i).some((x) => sameOrder(x, flat, from[e])))
  return own.length && own.every((e) => dealOf(e) === dealOf(own[0])) ? own[0] : -1
}

const made = new Map<number, Entry<unknown>>()
/** полка для поиска; `plan` — план дела по его номеру: на каждый вопрос один и тот же, по нему поиск узнаёт, что дело одно */
export const baseShelf = <T>(plan: (deal: number) => T): Shelf<T> => ({
  lookup(ws) {
    const e = entryOf(ws)
    if (e < 0) return null
    let entry = made.get(e) as Entry<T> | undefined
    if (!entry) made.set(e, (entry = { title: entryTitle(e), value: plan(dealOf(e)), ws: Array.from(flat.subarray(from[e], from[e] + len[e]), (id) => vocab[id]) }))
    return entry
  },
  vocab: searched,
  has: (w) => (idOf.get(w) ?? searched.length) < searched.length,
  verbs,
})

/** записи с теми же словами в любом порядке: названия дел, за ними синонимы */
export function sameWords(text: string): number[] {
  const ids = idsOf(normalize(text).split(' ').filter((w) => w && !isFiller(w)))
  return ids ? bagOf(ids) : []
}
