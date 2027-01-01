import { isPast } from '@/lib/infinitive'
import { isReal } from './real'
import { isWeak, near, plain, same, stem, told, tokens, words } from './text'

/**
 * Поиск по карточкам «вопрос → ответ» без нейросети (31.12). Карточка узнаётся по нескольким приметам сразу: сколько
 * слов человека есть в её живых формулировках, насколько похожа самая близкая формулировка, какие буквосочетания
 * совпали («вспыльчивость» и «вспылил»), есть ли слово в самом ответе. Редкое слово («выгорание») весит больше
 * частого («как»), опечатка в длинном слове исправляется, порядок слов не важен.
 *
 * Веса подобраны замером «оставь одну» (research/39-cat-brain/README.md): из карточки убирается одна формулировка, и по
 * ней ищется карточка. Меняешь формулу — перемерь.
 */
export type Card = {
  id: string
  /** живые формулировки: так это пишут люди */
  ask: readonly string[]
  /** ответы; несколько — чтобы не повторяться */
  say: readonly string[]
  /** «почему?», «зачем?», «подробнее» */
  why?: string
  /** «не помогло», «давай другое» */
  other?: readonly string[]
  /** «а дальше?» */
  next?: string
  /** маленький шаг, который можно начать кнопкой */
  step?: string
  minutes?: number
  /** про что карточка: своя подсказка нужна только внутри такого дела («к делу: звонок») */
  about?: readonly string[]
  /** слово, без которого карточка не подходит, как бы ни совпало остальное */
  must?: readonly string[]
  /** точный поиск: какие слова обязаны быть и какой это вопрос (keys.ts) */
  keys?: string
  /** слова, которые могут стоять рядом с ключами и смысла не меняют */
  near?: readonly string[]
  /** тот же вопрос в чате бота и в мини-аппе: там другие кнопки */
  bot?: readonly string[]
  tg?: readonly string[]
  /** раздел файла: про приложение, болтовня, общие знания, подсказка внутри дела. Нет — знания о СДВГ и делах */
  part?: 'app' | 'chat' | 'fact' | 'aside'
}

/** мелкое слово, вопросительное слово, слово, которого нет ни в одной карточке */
const SMALL = 0.3
const WEAK = 0.6
const ALIEN = 1.9
/** доли примет: слова карточки, ближайшая формулировка, буквосочетания */
const BAG = 0.43
const PHRASE = 0.29
const LETTERS = 0.28
/** слово только в ответе карточки, не в вопросах */
const IN_ANSWER = 0.3
/** карточка говорит о сделанном ровно обратное */
const REVERSED = 0.5

type Row = { card: Card; phrases: { stems: string[]; sum: number }[]; /** в скольких формулировках слово есть */ count: Map<string, number>; must: { stems: Set<string>; heads: string[] } | null; /** прошедшее время в формулировках: 1 — сделано, 2 — «не сделано», 3 — бывает и так и так */ past: Map<string, number> }
export type Shelf = {
  rows: Row[]
  weight: Map<string, number>
  byWord: Map<string, number[]>
  long: string[]
  read: Map<string, string>
  /** буквосочетание → в каких формулировках (номер карточки, номер формулировки) и с каким весом */
  letters: Map<string, { row: number[]; phrase: number[]; w: number[]; idf: number }>
}

const isSmall = (s: string) => s.charCodeAt(0) === 183

function trigrams(text: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const w of words(text)) {
    const x = `^${w}$`
    for (let i = 0; i + 3 <= x.length; i++) {
      const k = x.slice(i, i + 3)
      out.set(k, (out.get(k) ?? 0) + 1)
    }
  }
  return out
}

/**
 * «Сдал экзамен» и «не сдал экзамен» похожи почти целиком, а сказано обратное: на победу кот отвечал «обидно, столько
 * нервов ушло». Поэтому для прошедшего времени «не» решает всё
 */
function facts(text: string, into = new Map<string, number>()): Map<string, number> {
  const list = words(plain(text))
  list.forEach((w, i) => {
    if (w.length < 4 || !isPast(w)) return
    const s = same(stem(w))
    const not = list[i - 1] === 'не' || (list[i - 2] === 'не' && !isPast(list[i - 1]))
    into.set(s, (into.get(s) ?? 0) | (not ? 2 : 1))
  })
  return into
}

export function shelfOf(cards: readonly Card[]): Shelf {
  const df = new Map<string, number>()
  const byWord = new Map<string, number[]>()
  const raw = cards.map((card, i) => {
    const phrases = card.ask.map(tokens).filter((p) => p.length)
    const count = new Map<string, number>()
    for (const p of phrases) for (const s of p) count.set(s, (count.get(s) ?? 0) + 1)
    for (const s of count.keys()) df.set(s, (df.get(s) ?? 0) + 1)
    for (const t of [...card.say, card.why, ...(card.other ?? []), card.next, card.step])
      if (t) for (const s of tokens(t.replace(/[*{}]/g, ''))) if (!isSmall(s) && !count.has(s)) count.set(s, IN_ANSWER)
    for (const s of count.keys()) {
      if (isSmall(s)) continue
      const list = byWord.get(s)
      if (list) list.push(i)
      else byWord.set(s, [i])
    }
    const past = new Map<string, number>()
    for (const a of card.ask) facts(a, past)
    return { card, phrases, count, past, must: card.must ? { stems: new Set(card.must.filter((w) => !w.endsWith('*')).map((w) => same(stem(plain(w))))), heads: card.must.filter((w) => w.endsWith('*')).map((w) => plain(w.slice(0, -1))) } : null }
  })
  const n = Math.max(cards.length, 40)
  const weight = new Map<string, number>()
  for (const [s, k] of df) weight.set(s, isSmall(s) ? SMALL : isWeak(s) ? WEAK : Math.min(3.2, 0.7 + Math.log(n / k) * 0.55))
  const rows = raw.map((r): Row => ({ ...r, phrases: r.phrases.map((stems) => ({ stems, sum: stems.reduce((a, s) => a + weight.get(s)!, 0) })) }))

  const letters: Shelf['letters'] = new Map()
  const all = cards.flatMap((card, i) => card.ask.map((a, j) => ({ i, j, g: trigrams(a) })))
  for (const p of all) for (const k of p.g.keys()) {
    const had = letters.get(k)
    if (had) had.idf++
    else letters.set(k, { row: [], phrase: [], w: [], idf: 1 })
  }
  for (const l of letters.values()) l.idf = Math.log(1 + all.length / l.idf)
  for (const p of all) {
    let norm = 0
    for (const [k, c] of p.g) norm += letters.get(k)!.idf ** 2 * c
    norm = Math.sqrt(norm) || 1
    for (const [k, c] of p.g) {
      const l = letters.get(k)!
      // сочетание, которое есть почти везде («не», «ть$»), ничего не различает
      if (l.idf < 1.6) continue
      l.row.push(p.i)
      l.phrase.push(p.j)
      l.w.push((l.idf * Math.sqrt(c)) / norm)
    }
  }
  return { rows, weight, byWord, long: [...weight.keys()].filter((s) => !isSmall(s) && s.length >= 4), read: new Map(), letters }
}

/** незнакомое длинное слово с одной ошибкой или с другим хвостом читается как знакомое; настоящее слово за опечатку не принимаем */
function known(shelf: Shelf, s: string, raw: string): string {
  if (isSmall(s) || shelf.weight.has(s) || s.length < 4 || /\d/.test(s)) return s
  const had = shelf.read.get(s)
  if (had) return had
  let best = s
  let long = 0
  for (const v of shelf.long) {
    let i = 0
    while (i < v.length && i < s.length && v[i] === s[i]) i++
    // хвост может быть другим, а начало обязано совпасть почти целиком: «прилежащий» — не «прилечь»
    const least = Math.min(v.length, s.length)
    if (i >= 5 && i > long && i >= least - (least >= 7 ? 1 : 0) && i >= 0.6 * Math.max(v.length, s.length)) {
      best = v
      long = i
    }
  }
  if (best === s && s.length >= 5 && !isReal(raw)) best = shelf.long.find((v) => near(v, s, s.length >= 8 ? 2 : 1)) ?? s
  if (shelf.read.size > 5000) shelf.read.clear()
  shelf.read.set(s, best)
  return best
}

/** Слова фразы, понятные этой полке */
export const readAs = (shelf: Shelf, text: string): string[] => [...new Set([...told(text)].map(([s, raw]) => known(shelf, s, raw)))]

export type Found = {
  card: Card
  score: number
  /** сколько веса правда совпало с вопросами карточки */
  mass: number
  /** подошла вся фраза, а не один её кусок */
  whole: boolean
}

function lettersOf(shelf: Shelf, text: string): Map<number, number> {
  const g = trigrams(text)
  let norm = 0
  for (const [k, c] of g) norm += (shelf.letters.get(k)?.idf ?? 6) ** 2 * c
  norm = Math.sqrt(norm) || 1
  const sums = new Map<number, number>()
  for (const [k, c] of g) {
    const l = shelf.letters.get(k)
    if (!l) continue
    const v = (l.idf * Math.sqrt(c)) / norm
    for (let i = 0; i < l.row.length; i++) {
      const key = l.row[i] * 256 + l.phrase[i]
      sums.set(key, (sums.get(key) ?? 0) + v * l.w[i])
    }
  }
  const best = new Map<number, number>()
  for (const [key, v] of sums) {
    const row = Math.floor(key / 256)
    if (v > (best.get(row) ?? 0)) best.set(row, v)
  }
  return best
}

/** Карточка говорит обратное: «взяли на работу» — и карточка «не взяли на работу» */
export function against(text: string): (row: { past: Map<string, number> }) => boolean {
  const said = [...facts(text)]
  return (row) => said.some(([s, how]) => row.past.has(s) && !(row.past.get(s)! & how))
}

/** Лучшие карточки: сначала целая фраза, потом каждая её часть («весь день лежу. как встать?» — ответ на вопрос) */
export function find(shelf: Shelf, text: string, keep: (c: Card) => boolean = () => true): Found[] {
  const clauses = plain(text)
    .split(/[.!?;\n]+|,\s+|\s+(?:но|а|потому что|поэтому)\s+/u)
    .map((c) => c.trim())
    .filter((c) => words(c).length > 1)
  const parts = clauses.length > 1 ? [text, ...clauses] : [text]
  const best = new Map<Card, Found>()
  const other = against(text)
  let full = 0
  parts.forEach((part, k) => {
    const q = new Set(readAs(shelf, part))
    if (!q.size) return
    const w = (s: string) => shelf.weight.get(s) ?? (isSmall(s) ? SMALL : ALIEN)
    let whole = 0
    for (const s of q) whole += w(s)
    if (!k) full = whole
    const near = lettersOf(shelf, part)
    const said = words(plain(part))
    const seen = new Set<number>()
    for (const s of q) for (const i of shelf.byWord.get(s) ?? []) seen.add(i)
    for (const [i, v] of near) if (v > 0.3) seen.add(i)
    for (const i of seen) {
      const row = shelf.rows[i]
      if (!keep(row.card)) continue
      if (row.must) {
        let has = false
        for (const s of q) if (row.must.stems.has(s)) has = true
        if (!has && !row.must.heads.some((head) => said.some((word) => word.startsWith(head)))) continue
      }
      let bag = 0
      let mass = 0
      for (const s of q) {
        const c = row.count.get(s)
        if (!c) continue
        bag += w(s) * Math.min(1, (c / (c + 0.8)) * 1.8)
        if (c >= 1) mass += w(s)
      }
      let like = 0
      for (const p of row.phrases) {
        let m = 0
        for (const s of p.stems) if (q.has(s)) m += w(s)
        const f = (2 * m) / (p.sum + whole)
        if (f > like) like = f
      }
      let score = BAG * Math.min(1, bag / whole) + PHRASE * like + LETTERS * (near.get(i) ?? 0)
      // часть фразы слабее целой: рядом могло стоять то, что меняет смысл; огрызок («это плохо?») — слабее вдвойне
      if (k) score *= 0.66 + 0.26 * Math.min(1, whole / (0.6 * full))
      if (other(row)) score *= REVERSED
      const had = best.get(row.card)
      if (!had || had.score < score) best.set(row.card, { card: row.card, score, mass, whole: !k })
    }
  })
  return [...best.values()].sort((a, b) => b.score - a.score || b.mass - a.mass)
}
