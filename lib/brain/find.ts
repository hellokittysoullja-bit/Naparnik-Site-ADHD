import { gist, isWeak, near, plain, same, stem, words, isEmpty } from './text'

/**
 * Поиск по карточкам «вопрос → ответ» без нейросети (31.12). Карточка узнаётся по словам: сколько слов человека она
 * объясняет и сколько слов её живой формулировки нашлось во фразе. Редкое слово («выгорание») весит больше частого
 * («как»), опечатка в длинном слове исправляется, порядок слов не важен. Ни одного слова по теме — карточки нет: кот
 * лучше переспросит, чем ответит мимо.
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
  /** тот же вопрос в чате бота и в мини-аппе: там другие кнопки */
  bot?: readonly string[]
  tg?: readonly string[]
  /** раздел файла: про приложение, болтовня, общие знания, подсказка внутри дела. Нет — знания о СДВГ и делах */
  part?: 'app' | 'chat' | 'fact' | 'aside'
}

type Phrase = { stems: string[]; sum: number }
type Row = { card: Card; phrases: Phrase[]; bag: Set<string>; must: Set<string> | null }
export type Shelf = { rows: Row[]; weight: Map<string, number>; byWord: Map<string, number[]>; long: string[] }

/** Вопросительное слово и «сделать» весят мало; слово, которого нет ни в одной карточке, — как редкое */
const WEAK_WEIGHT = 0.35

export function shelfOf(cards: readonly Card[]): Shelf {
  const df = new Map<string, number>()
  const parsed = cards.map((card) => {
    const phrases = card.ask.map((a) => gist(a))
    const bag = new Set(phrases.flat())
    for (const s of bag) df.set(s, (df.get(s) ?? 0) + 1)
    return { card, phrases, bag }
  })
  const n = Math.max(cards.length, 40)
  const weight = new Map<string, number>()
  for (const [s, k] of df) weight.set(s, isWeak(s) ? WEAK_WEIGHT : Math.min(3.2, 0.7 + Math.log(n / k) * 0.62))
  const byWord = new Map<string, number[]>()
  const rows = parsed.map(({ card, phrases, bag }, i): Row => {
    for (const s of bag) {
      const list = byWord.get(s)
      if (list) list.push(i)
      else byWord.set(s, [i])
    }
    return {
      card,
      bag,
      must: card.must ? new Set(card.must.map((w) => same(stem(plain(w))))) : null,
      phrases: phrases.filter((p) => p.length).map((stems) => ({ stems, sum: stems.reduce((a, s) => a + weight.get(s)!, 0) })),
    }
  })
  return { rows, weight, byWord, long: [...weight.keys()].filter((s) => s.length >= 4) }
}

/** Слова фразы, понятные этой полке: незнакомое длинное слово с одной ошибкой читается как знакомое */
export function readAs(shelf: Shelf, text: string): string[] {
  const out: string[] = []
  for (const w of words(text)) {
    if (isEmpty(w)) continue
    let s = same(stem(w))
    if (!shelf.weight.has(s) && w.length >= 5 && !/\d/.test(w)) {
      const raw = stem(w)
      const max = raw.length >= 8 ? 2 : 1
      const hit = shelf.long.find((k) => k[0] === raw[0] && near(k, raw, max) && Math.min(k.length, raw.length) >= 4) ?? shelf.long.find((k) => near(k, raw, 1) && raw.length >= 5)
      if (hit) s = hit
    }
    if (!out.includes(s)) out.push(s)
  }
  return out
}

export type Found = { card: Card; score: number; /** сколько веса правда совпало */ mass: number }

function scoreRow(row: Row, q: string[], shelf: Shelf, whole: number): Found | null {
  if (row.must && !q.some((s) => row.must!.has(s))) return null
  const w = (s: string) => shelf.weight.get(s) ?? 2.2
  let inBag = 0
  for (const s of q) if (row.bag.has(s)) inBag += w(s)
  if (!inBag) return null
  let best = 0
  let mass = 0
  for (const p of row.phrases) {
    let m = 0
    for (const s of p.stems) if (q.includes(s)) m += w(s)
    if (!m) continue
    const cp = m / p.sum
    const cq = m / whole
    // точная формулировка — около единицы; короткая фраза внутри длинного сообщения — чуть меньше
    const s = (cp * cp * (0.6 + 0.4 * cq) + (2 * cp * cq) / (cp + cq)) / 2
    if (s > best) best = s
    if (m > mass) mass = m
  }
  return { card: row.card, score: best * 0.72 + (inBag / whole) * 0.28, mass }
}

/** Лучшие карточки: сначала целая фраза, потом каждая её часть («весь день лежу. как встать?» — ответ на вопрос) */
export function find(shelf: Shelf, text: string, keep: (c: Card) => boolean = () => true): Found[] {
  const clauses = plain(text).split(/[.!?;\n]+|,\s+(?:но|а|и|потому что|поэтому|как|что|почему|зачем)\s+/u).map((c) => c.trim()).filter((c) => c.length > 3)
  const parts = clauses.length > 1 ? [text, ...clauses] : [text]
  const best = new Map<Card, Found>()
  parts.forEach((part, k) => {
    const q = readAs(shelf, part)
    if (!q.length) return
    const whole = q.reduce((a, s) => a + (shelf.weight.get(s) ?? 2.2), 0)
    const seen = new Set<number>()
    for (const s of q) if (!isWeak(s) || q.length <= 2) for (const i of shelf.byWord.get(s) ?? []) seen.add(i)
    for (const i of seen) {
      const row = shelf.rows[i]
      if (!keep(row.card)) continue
      const f = scoreRow(row, q, shelf, whole)
      if (!f) continue
      // кусок фразы слабее целой: рядом могло стоять то, что меняет смысл
      if (k) f.score *= /\?/.test(text) ? 0.93 : 0.88
      const had = best.get(row.card)
      if (!had || had.score < f.score) best.set(row.card, f)
    }
  })
  return [...best.values()].sort((a, b) => b.score - a.score || b.mass - a.mass)
}
