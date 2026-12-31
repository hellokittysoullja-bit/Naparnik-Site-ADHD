import { SENSE } from './sense-pack'

/**
 * О чём фраза — по смыслу, а не по словам (31.12). Поиск по словам (find.ts) узнавал нужный ответ, но не решался его дать:
 * «я пишу дела ручкой на руке, это норм?» ни одного слова с карточкой не делит. Здесь очень маленькая модель: каждое слово —
 * сумма строк таблицы (само слово, его начала, тройки букв — поэтому опечатка и другое окончание ей не мешают), соседи слова
 * поправляют его смысл, фраза — взвешенная сумма слов, а карточка — точка в том же пространстве. Училась она у большой модели
 * и на живых вопросах (research/39-cat-brain/sense/README.md), в телефоне весит меньше картинки и отвечает за миллисекунду.
 * Сети не просит: один и тот же код в телефоне, на сервере и в боте.
 */

const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
/** сколько примет у слова и сколько слов читаем: столько же, сколько при обучении */
const TRAITS = 18
const LONGEST = 32

const hash = (s: string): number => {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0
  return x
}

/** Слова фразы: строчные, «е» вместо «ё», любое число — «#» */
export const saidWords = (text: string): string[] =>
  (text.toLowerCase().replace(/ё/g, 'е').match(/[а-яa-z]+|\d+/g) ?? []).slice(0, LONGEST).map((t) => (/^\d/.test(t) ? '#' : t))

function traits(w: string): number[] {
  const out = [hash(`w${w}`)]
  for (const n of [4, 5, 6, 8]) if (w.length > n) out.push(hash(`p${w.slice(0, n)}`))
  const b = `<${w}>`
  for (let i = 0; i < b.length - 2; i++) out.push(hash(`g${b.slice(i, i + 3)}`))
  return out.slice(0, TRAITS)
}

type Model = {
  v: number
  d: number
  h: number
  table: Int8Array
  gate: Float32Array
  scale: Float32Array
  l1: Float32Array
  b1: Float32Array
  l2: Float32Array
  b2: Float32Array
  /** карточки, за ними «это дело» и «ничего из этого» */
  cards: Float32Array
  bias: Float32Array
  sharp: number
  row: Map<number, number>
  count: number
}

let ready: Model | null = null
function model(): Model {
  if (ready) return ready
  const code = new Uint8Array(128)
  for (let i = 0; i < 64; i++) code[ABC.charCodeAt(i)] = i
  const { v, d, h, bits } = SENSE
  const per = Math.floor(6 / bits)
  const top = (1 << bits) - 1
  const table = new Int8Array(v * d)
  for (let i = 0, k = 0; i < SENSE.table.length; i++) {
    const c = code[SENSE.table.charCodeAt(i)]
    for (let j = per - 1; j >= 0 && k < table.length; j--) table[k++] = 2 * ((c >> (j * bits)) & top) - top
  }
  /** шесть бит на число, у каждой строки (или столбца) свой размах */
  const grid = (text: string, scale: readonly number[], wide: number, byRow: boolean) => {
    const out = new Float32Array(text.length)
    for (let i = 0; i < text.length; i++) out[i] = ((2 * code[text.charCodeAt(i)] - 63) / 63) * scale[byRow ? Math.floor(i / wide) : i % wide]
    return out
  }
  const cards = grid(SENSE.cards, SENSE.cardScale, d, false)
  const count = cards.length / d
  for (let c = 0; c < count; c++) {
    let n = 0
    for (let j = 0; j < d; j++) n += cards[c * d + j] ** 2
    n = Math.sqrt(n) || 1
    for (let j = 0; j < d; j++) cards[c * d + j] /= n
  }
  const row = new Map<number, number>()
  for (let i = 0; i < SENSE.ids.length; i += 5) row.set([0, 1, 2, 3, 4].reduce((a, k) => a * 64 + code[SENSE.ids.charCodeAt(i + k)], 0), i / 5)
  ready = {
    v, d, h, table, count, row, cards,
    gate: grid(SENSE.gate, [SENSE.gateScale], v, true),
    scale: Float32Array.from(SENSE.scale, (x) => x / top),
    l1: grid(SENSE.l1, SENSE.l1Scale, 3 * d, true),
    b1: Float32Array.from(SENSE.b1),
    l2: grid(SENSE.l2, SENSE.l2Scale, h, true),
    b2: Float32Array.from(SENSE.b2),
    bias: Float32Array.from(SENSE.bias),
    sharp: SENSE.sharp,
  }
  return ready
}

/** слово → [смысл, вес]; слова повторяются, поэтому помним */
const seen = new Map<string, { at: Float32Array; gate: number }>()
function wordOf(m: Model, w: string) {
  const had = seen.get(w)
  if (had) return had
  const { d, v, table } = m
  const at = new Float32Array(d)
  let gate = 0
  for (const x of traits(w)) {
    // две строки на примету: совпадение хэшей почти не мешает
    for (const r of [x & (v - 1), (Math.imul(x, 2654435761) >>> 0 >>> 7) & (v - 1)]) {
      gate += m.gate[r]
      for (let j = 0, k = r * d; j < d; j++, k++) at[j] += table[k]
    }
  }
  let mean = 0
  for (let j = 0; j < d; j++) mean += at[j] *= m.scale[j]
  mean /= d
  let dev = 0
  for (let j = 0; j < d; j++) dev += (at[j] - mean) ** 2
  dev = Math.sqrt(dev / d + 1e-5)
  for (let j = 0; j < d; j++) at[j] = (at[j] - mean) / dev
  const out = { at, gate }
  if (seen.size > 4000) seen.clear()
  seen.set(w, out)
  return out
}

/** Смысл фразы: точка на сфере */
export function meaning(text: string): Float32Array | null {
  const m = model()
  const { d, h } = m
  const list = saidWords(text).map((w) => wordOf(m, w))
  if (!list.length) return null
  const sum = new Float32Array(d)
  const hid = new Float32Array(h)
  list.forEach(({ at, gate }, i) => {
    const near = [list[i - 1]?.at, at, list[i + 1]?.at]
    for (let r = 0; r < h; r++) {
      let x = m.b1[r]
      for (let s = 0; s < 3; s++) {
        const side = near[s]
        if (side) for (let j = 0, k = (r * 3 + s) * d; j < d; j++, k++) x += m.l1[k] * side[j]
      }
      hid[r] = x > 0 ? x : 0
    }
    const weight = Math.log1p(Math.exp(gate + 0.54))
    for (let j = 0; j < d; j++) {
      let x = at[j] + m.b2[j]
      for (let r = 0, k = j * h; r < h; r++, k++) if (hid[r]) x += m.l2[k] * hid[r]
      sum[j] += x * weight
    }
  })
  let n = 0
  for (let j = 0; j < d; j++) n += sum[j] ** 2
  n = Math.sqrt(n) || 1
  for (let j = 0; j < d; j++) sum[j] /= n
  return sum
}

export type Sensed = {
  /** близость к карточке. Карточку, добавленную после обучения, модель узнаёт по её же вопросам */
  of: (card: { id: string; ask: readonly string[] }) => number
  /** похоже на дело, а не на вопрос или разговор */
  deal: number
}
const idHash = (id: string) => hash(id) % 1073741824
const numbers = new Map<string, number>()
const fresh = new Map<string, Float32Array>()
/** середина нескольких фраз */
function middle(list: readonly string[], d: number): Float32Array {
  const out = new Float32Array(d)
  for (const a of list) meaning(a)?.forEach((x, j) => (out[j] += x))
  const n = Math.hypot(...out) || 1
  return out.map((x) => x / n)
}

/** Насколько фраза близка каждой карточке. Числа сравнимы между собой, но не вероятности: решает fuse.ts */
export function sense(text: string): Sensed | null {
  const m = model()
  const at = meaning(text)
  if (!at) return null
  const { d } = m
  const score = (c: number) => {
    let x = 0
    for (let j = 0, k = c * d; j < d; j++, k++) x += m.cards[k] * at[j]
    return x * m.sharp + m.bias[c]
  }
  return {
    of: (card) => {
      let c = numbers.get(card.id)
      if (c === undefined) numbers.set(card.id, (c = m.row.get(idHash(card.id)) ?? -1))
      if (c >= 0) return score(c)
      let mid = fresh.get(card.id)
      if (!mid) fresh.set(card.id, (mid = middle(card.ask, d)))
      let x = 0
      for (let j = 0; j < d; j++) x += mid[j] * at[j]
      return x * m.sharp
    },
    deal: score(m.count - 2),
  }
}
