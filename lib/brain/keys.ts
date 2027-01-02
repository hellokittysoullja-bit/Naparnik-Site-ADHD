import { aimFits, type Aim, type Ask, type Heard, type Word } from './heard'
import { isReal } from './real'
import { isWeak, near, same, stem } from './text'

/**
 * Точный поиск по ключам (31.12, второй круг). У карточки и у факта, на которые есть один верный ответ, стоят ключи:
 * какие слова обязаны быть во фразе и какой это вопрос.
 *
 *     кто: первый + космонавт*|космос*; когда: гагарин + полет*|космос*
 *
 * «+» — нужны все, «|» — любое из, «*» — начало слова, «-слово» — не должно быть ни одного из, «;» — другой способ
 * спросить. До двоеточия: тип вопроса («!» после него — вопрос обязан прозвучать), «про кого» («ты», «я-тебя», «любой»),
 * «точка» — только не вопрос, «вопрос» — только вопрос, число — сколько чужих слов простительно. Без числа подходит,
 * только если покрыты ВСЕ смысловые слова человека: в «первая женщина-космонавт» есть «женщина», которой в ключах
 * Гагарина нет, — значит, спросили не о нём. Честное «не знаю» дешевле уверенного чужого ответа.
 *
 * Ключей тысячи, а телефон слабый: разбираются только те, чьи первые три буквы встретились во фразе
 */
export type Item = { raw: string; stem: string; head: boolean; /** «#» — любое число */ number?: true; /** только это слово, без других окончаний */ only?: boolean; /** имя или название: «Обломов» — «обломова», «Обломову», но не дальше */ name?: boolean }
type Pattern = { ask: readonly Ask[]; /** вопрос обязан прозвучать */ loud: boolean; aim: Aim | 'любой' | null; /** вопрос это, не вопрос или всё равно */ asks: boolean | null; /** сколько чужих слов простительно */ spare: number; groups: Item[][]; ban: Item[]; no: boolean }
export type KeyRow = { keys?: string; near?: readonly string[]; /** слова ключей брать как написаны: «учи» — не «учиться» */ exact?: boolean; /** имена и названия: у них чужое окончание не мешает */ by?: readonly string[] }
export type Keys = { rows: readonly KeyRow[]; index: Map<string, number[]>; read: Map<number, { patterns: Pattern[]; near: Item[]; exact: boolean }> }

const AIMS = new Set<string>(['ты', 'я', 'ты-меня', 'я-тебя', 'себя', 'любой'])
const FORMS = new Set(['точка', 'вопрос'])
const ASKS = new Set<string>(['кто', 'что', 'где', 'куда', 'откуда', 'когда', 'сколько', 'почему', 'как', 'какой', 'можно', 'если'])
const HEAD = 3

export const item = (raw: string, exact = false, names?: ReadonlySet<string>): Item => {
  const t = raw.trim().toLowerCase().replaceAll('ё', 'е').replace(/(\p{L})\1{2,}/gu, '$1')
  if (t === '#') return { raw: t, stem: t, head: false, number: true }
  if (names?.has(t) && t.length >= 5) return { raw: t, stem: t.replace(/[аеиоуыэюяьй]$/u, ''), head: true, name: true }
  return t.endsWith('*') ? { raw: t, stem: t.slice(0, -1), head: true } : exact ? { raw: t, stem: t, head: false, only: true } : { raw: t, stem: same(stem(t)), head: false }
}
const NUMBER = /^(?:\d+(?:[.,:]\d+)?|од(?:ин|на)|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|двадцать|тридцать|сорок|полтора|пару|сто|тысяч\p{L}*)$/u
/** опечатка: слова нет в словаре, а от ключа оно в одной букве. «Начать» — не «нажать» с ошибкой */
const slip = (key: string, part: string, w: Word) => near(key, part, 1) && !isReal(w.raw)
/** «уголь» и «угол», «мель» и «мел»: разница в одном мягком знаке — разные слова */
const soft = (a: string, b: string) => a !== b && a.replace(/ь$/u, '') === b.replace(/ь$/u, '')
export const hits = (it: Item, w: Word): boolean =>
  !it.head && soft(it.raw, w.raw) ? false :
  it.number ? NUMBER.test(w.raw) :
  it.name ? (w.raw.startsWith(it.stem) && w.raw.length <= it.stem.length + 3) || (it.stem.length >= 6 && w.raw.length >= 5 && !w.soft && Math.abs(w.raw.length - it.stem.length) <= 3 && slip(it.stem, w.raw.slice(0, it.stem.length), w)) :
  it.only ? it.stem === w.raw || (it.stem.length >= 6 && w.raw.length >= 5 && !w.soft && slip(it.stem, w.raw, w)) : it.head ? w.raw.startsWith(it.stem) || (it.stem.length >= 6 && w.raw.length >= it.stem.length && slip(it.stem, w.raw.slice(0, it.stem.length), w)) : it.stem === w.stem || it.stem === w.raw || (it.stem.length >= 6 && w.stem.length >= 5 && !w.soft && slip(it.stem, w.stem, w))

function parse(text: string, exact: boolean, names?: ReadonlySet<string>): Pattern[] {
  return text
    .split(';')
    .filter((x) => x.trim())
    .map((one): Pattern => {
      const cut = one.indexOf(':')
      const marks = cut < 0 ? [] : one.slice(0, cut).trim().split(/[\s|]+/)
      const loud = marks.some((m) => m.endsWith('!'))
      const clean = marks.map((m) => m.replace('!', ''))
      const bad = clean.find((m) => !AIMS.has(m) && !ASKS.has(m) && !FORMS.has(m) && !/^\d{1,2}$/.test(m))
      if (bad) throw new Error(`в ключах «${one}» непонятно «${bad}» до двоеточия`)
      const parts = one.slice(cut + 1).split('+').map((g) => g.trim()).filter(Boolean)
      const groups = parts.filter((g) => !g.startsWith('-')).map((g) => g.split('|').filter((x) => x.trim()).map((x) => item(x, exact, names)))
      const ban = parts.filter((g) => g.startsWith('-')).flatMap((g) => g.slice(1).split('|').filter((x) => x.trim()).map((x) => item(x, exact)))
      if (!groups.length) throw new Error(`в ключах «${one}» нет ни одного слова`)
      return { ask: clean.filter((m) => ASKS.has(m)) as Ask[], loud, aim: (clean.find((m) => AIMS.has(m)) as Aim | 'любой' | undefined) ?? null, asks: clean.includes('точка') ? false : clean.includes('вопрос') ? true : null, spare: Number(clean.find((m) => /^\d{1,2}$/.test(m)) ?? 0), groups, ban, no: groups.some((g) => g.some((it) => it.stem === 'не' || it.stem === 'нет')) }
    })
}

/** первые буквы слов, без которых ряд точно не подойдёт: у каждого способа спросить — самая длинная группа без выбора */
function heads(text: string): string[] {
  const out: string[] = []
  for (const one of text.split(';')) {
    const groups = one.slice(one.indexOf(':') + 1).split('+').filter((g) => g.trim() && !g.trim().startsWith('-'))
    let best: string[] = []
    let worth = -Infinity
    for (const g of groups) {
      const items = g.split('|').map((x) => x.trim())
      const w = Math.min(...items.map((x) => x.length)) * 4 - items.length
      if (w > worth) {
        worth = w
        best = items
      }
    }
    for (const x of best) if (x) out.push(x.toLowerCase().replaceAll('ё', 'е').replace('*', '').slice(0, HEAD))
  }
  return out
}

/** `by` — слова, по которым ряд узнаётся; без них они берутся из самих ключей */
export function keysOf(rows: readonly KeyRow[]): Keys {
  const index = new Map<string, number[]>()
  rows.forEach((r, i) => {
    if (!r.keys) return
    for (const h of new Set(r.by?.map((x) => x.slice(0, HEAD)) ?? heads(r.keys))) {
      const had = index.get(h)
      if (had) had.push(i)
      else index.set(h, [i])
    }
  })
  return { rows, index, read: new Map() }
}

/** тип вопроса карточки и тип вопроса человека — об одном: «какой» подходит ко всему, «где» и «куда» рядом */
const ALSO: Readonly<Partial<Record<Ask, readonly Ask[]>>> = { какой: ['что', 'кто'], что: ['кто'], кто: ['что'], как: ['что', 'можно'], где: ['куда', 'откуда'], почему: ['откуда'] }
function askFits(p: Pattern, h: Heard): boolean {
  if (!p.ask.length) return true
  if (!h.ask) return !p.loud
  return h.ask === 'какой' || p.ask.some((a) => a === h.ask || ALSO[a]?.includes(h.ask!))
}

/** без пометки карточка — про мир: «сколько ты весишь» к киту не относится */
function aimOk(want: Aim | 'любой' | null, got: Aim): boolean {
  if (want === 'любой') return true
  if (want === null) return got !== 'ты' && got !== 'ты-меня' && got !== 'я-тебя'
  if (want === 'я') return got === 'я' || got === 'себя' || got === ''
  if (want === 'ты') return got === 'ты' || got === 'ты-меня'
  return aimFits(want, got) && want === got
}

export type Hit = { row: number; /** сколько групп сошлось */ groups: number; /** слова человека, которых в ключах нет */ left: string[]; /** совпал и тип вопроса */ exact: boolean }

/**
 * Ряд, чьи ключи покрывают фразу. `loose` — внутри дела и после совета: одно лишнее слово простительно, о чём речь,
 * уже известно
 */
export function match(keys: Keys, h: Heard, keep: (row: number) => boolean = () => true, loose = 0): Hit | null {
  if (!h.list.length || h.list.length > 18) return null
  const seen = new Set<number>()
  for (const w of h.list) {
    for (const i of keys.index.get(w.raw.slice(0, HEAD)) ?? []) seen.add(i)
    if (w.stem.slice(0, HEAD) !== w.raw.slice(0, HEAD)) for (const i of keys.index.get(w.stem.slice(0, HEAD)) ?? []) seen.add(i)
  }
  let best: (Hit & { worth: number }) | null = null
  for (const i of seen) {
    if (!keep(i)) continue
    let row = keys.read.get(i)
    if (!row) keys.read.set(i, (row = { patterns: parse(keys.rows[i].keys!, keys.rows[i].exact === true, keys.rows[i].by ? new Set(keys.rows[i].by) : undefined), near: (keys.rows[i].near ?? []).map((x) => item(x)), exact: keys.rows[i].exact === true }))
    for (const p of row.patterns) {
      if (!askFits(p, h) || !aimOk(p.aim, h.aim) || (h.not && !p.no && !p.spare) || (p.asks !== null && p.asks !== h.asks)) continue
      if (p.ban.length && h.list.some((w) => p.ban.some((it) => hits(it, w)))) continue
      if (!p.groups.every((g) => h.list.some((w) => g.some((it) => hits(it, w))))) continue
      // «спать хочу» — о себе, «он уже спать хочет» — нет: разговор про человека на третьего не переносим
      const other = row.exact && h.third >= 0 ? h.list[h.third] : null
      if (other && !p.groups.some((g) => g.some((it) => hits(it, other))) && !row.near.some((it) => hits(it, other))) continue
      const left = h.list.filter((w) => !w.soft && !p.groups.some((g) => g.some((it) => hits(it, w))) && !row.near.some((it) => hits(it, w)))
      const heavy = left.filter((w) => !isWeak(w.stem))
      if (heavy.length > Math.max(loose, p.spare)) continue
      const exact = h.ask !== null && p.ask.includes(h.ask)
      // «Война миров» и «Война и мир»: у обоих слова одного корня, точнее тот, чьи слова совпали целиком
      const whole = p.groups.filter((g) => h.list.some((w) => g.some((it) => it.raw === w.raw))).length
      const worth = p.groups.length * 2 + (exact ? 1 : 0) + (p.aim ? 1 : 0) + whole * 0.1 - left.length - heavy.length
      if (!best || worth > best.worth) best = { row: i, groups: p.groups.length, left: left.map((w) => w.raw), exact, worth }
    }
  }
  return best
}
