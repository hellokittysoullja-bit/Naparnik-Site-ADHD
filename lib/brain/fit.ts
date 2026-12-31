import { readAs, type Card, type Shelf } from './find'
import { aimFits, heard, type Aim, type Ask, type Heard } from './heard'
import { isWeak } from './text'

/**
 * О том ли карточка (31.12, второй круг). Поиск складывает похожесть, а здесь спрашивают три вещи: не осталось ли у
 * человека слова, которого карточка не знает; нет ли у самой близкой формулировки слова, которого человек не говорил
 * («женщина»-космонавт); тот ли это вопрос и про того ли («ты умнее меня» и «я умнее тебя»). Без этого «откуда берётся
 * радуга» попадало в «откуда берётся оценка времени»: слов похожих два, а смысл один и чужой.
 */
export type Fit = {
  /** слова человека, которых в вопросах карточки нет */
  left: string[]
  /** доля смысла вопроса, которую карточка покрыла: от 0 до 1 */
  cover: number
  /** слова самой близкой формулировки, которых человек не говорил */
  extra: string[]
  /** насколько близка самая близкая формулировка, 0…1 */
  like: number
  ask: boolean
  aim: boolean
  not: boolean
}
type Phrase = { heavy: string[]; all: string[]; ask: Ask | null; aim: Aim; not: boolean }
const read = new WeakMap<Card, Phrase[]>()
const phrases = (shelf: Shelf, card: Card): Phrase[] => {
  const had = read.get(card)
  if (had) return had
  const out = card.ask.map((a): Phrase => {
    const h = heard(a)
    const all = [...new Set(h.list.map((w) => w.stem))]
    return { all, heavy: [...new Set(h.list.filter((w) => !w.soft && !isWeak(w.stem)).map((w) => w.stem))], ask: h.ask, aim: h.aim, not: h.not }
  })
  read.set(card, out)
  return out
}

const PAIRS: Readonly<Partial<Record<Ask, readonly Ask[]>>> = {
  кто: ['что', 'какой'],
  что: ['кто', 'какой', 'как', 'если'],
  какой: ['что', 'кто', 'где', 'когда', 'сколько', 'как'],
  где: ['куда', 'откуда', 'какой', 'как'],
  куда: ['где', 'какой'],
  откуда: ['где', 'почему', 'какой', 'как'],
  когда: ['какой', 'сколько'],
  сколько: ['какой', 'когда'],
  почему: ['откуда', 'что'],
  как: ['что', 'какой', 'можно', 'где', 'если', 'откуда'],
  можно: ['как', 'если', 'что'],
  если: ['можно', 'как', 'что'],
}
const overlap = (all: readonly string[], h: Heard) => {
  const mine = new Set(h.list.map((w) => w.stem))
  const both = all.filter((s) => mine.has(s)).length
  return all.length + mine.size ? (2 * both) / (all.length + mine.size) : 1
}
const askFits = (a: Ask | null, b: Ask | null) => !a || !b || a === b || (PAIRS[a]?.includes(b) ?? false)

export function fitOf(shelf: Shelf, card: Card, h: Heard): Fit {
  const mine = h.list.filter((w) => !w.soft)
  const w = (s: string) => (isWeak(s) ? 0.6 : (shelf.weight.get(s) ?? 1.9))
  const stems = mine.map((x) => readAs(shelf, x.raw)[0] ?? x.stem)
  const row = phrases(shelf, card)
  const known = new Set(row.flatMap((p) => p.all))
  let all = 0
  let got = 0
  const left: string[] = []
  stems.forEach((s, i) => {
    all += w(s)
    if (known.has(s) || known.has(mine[i].stem)) got += w(s)
    else if (!isWeak(s)) left.push(mine[i].raw)
  })
  const mineSet = new Set([...stems, ...h.list.map((x) => x.stem)])
  let best = { like: -1, extra: [] as string[], ask: false, aim: false, not: false }
  for (const p of row) {
    let m = 0
    let sum = 0
    for (const s of p.heavy) {
      sum += w(s)
      if (mineSet.has(s)) m += w(s)
    }
    const ask = askFits(h.ask, p.ask)
    const aim = aimFits(p.aim, h.aim)
    const not = p.not === h.not
    // «ты тут?», «как работает если то»: весомых слов нет ни там, ни там, сравнивать можно только все слова подряд
    const flat = sum + all > 0 ? (2 * m) / (sum + all) : overlap(p.all, h)
    const like = flat * (ask ? 1 : 0.7) * (aim ? 1 : 0.7) * (not ? 1 : 0.85)
    if (like > best.like) best = { like, extra: p.heavy.filter((s) => !mineSet.has(s)), ask, aim, not }
  }
  return { left, cover: all ? got / all : 1, ...best }
}

/**
 * «как обновить аватарку», «сколько стоит подписка на яндекс», «удалить бородавку»: глагол как у приложения, а предмет чужой.
 * Карточке о приложении, которую подсказал один смысл, верим, только когда все слова человека — из словаря таких карточек
 */
const appWords = new WeakMap<Shelf, ReadonlySet<string>>()
export function aboutApp(shelf: Shelf, card: Card, h: Heard): boolean {
  let all = appWords.get(shelf)
  if (!all) appWords.set(shelf, (all = new Set(shelf.rows.filter((r) => r.card.part === 'app').flatMap((r) => phrases(shelf, r.card).flatMap((p) => p.all)))))
  const own = all
  const alien = h.list.filter((w) => !w.soft && !isWeak(w.stem) && !own.has(w.stem) && !own.has(readAs(shelf, w.raw)[0] ?? w.stem))
  return alien.length === 0 && fitOf(shelf, card, h).left.length <= 1
}

/** «…, а …», «… но …»: куски длинной фразы, каждый — со своим смыслом */
export function clauses(said: string): Heard[] {
  const list = said.split(/[,.;!\n]+|\s(?:а|но|и|потому\s+что|хотя)\s/iu).map((x) => x.trim()).filter((x) => x.split(/\s+/).length > 1)
  return list.length > 1 ? list.map((x) => heard(x)) : []
}

/**
 * Верить ли карточке. Справочнику и болтовне — только когда сошлось всё: чужой факт хуже «не знаю». Советам о внимании и
 * чувствах на длинный рассказ верим мягче: «весь день пролежала, стыдно перед мужем» несёт много своих слов, а совет верный
 */
export function trusted(card: Card, x: Fit, h: Heard, score: number): boolean {
  if (score >= 0.985 && x.aim) return true
  if (!x.aim && x.like < 0.95) return false
  const heavy = h.list.filter((w) => !w.soft && !isWeak(w.stem)).length
  switch (card.part) {
    case 'fact':
      return x.ask && x.left.length === 0 && (x.extra.length === 0 || x.like >= 0.82)
    case 'chat':
      return heavy <= 2 ? x.left.length === 0 && (x.extra.length === 0 || x.like >= 0.7) : x.cover >= 0.6 && x.like >= 0.55 && x.extra.length <= 1
    case 'app':
      // у вопросов о приложении есть ключи (keys.ts), а по похожести верим почти дословным: «удалить себя из чатов» — не
      // «удалить чат», «поменять место работы» — не «поменять дела местами»
      return score >= 0.93 && x.ask && x.left.length === 0 && x.extra.length === 0
    default:
      // рассказ о себе из восьми слов и длиннее: своих слов много, а беда та же
      if (h.list.length >= 8) return x.like >= 0.28 || x.cover >= 0.5
      if (heavy <= 2) return x.like >= 0.6 && x.left.length === 0 && x.extra.length <= 1
      if (heavy <= 4) return x.like >= 0.5 && x.cover >= 0.45 && x.extra.length <= 2
      return x.like >= 0.28 || x.cover >= 0.5
  }
}
