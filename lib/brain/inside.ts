import { isInfinitive } from '@/lib/infinitive'
import { heard, type Heard, type Word } from './heard'
import { INSIDE } from './inside.generated'
import { hits, item, type Item } from './keys'
import { isNew, pointer, stepAt, stepWords } from './reply'
import { gist, isWeak, plain, same, stem, words } from './text'
import type { Talk } from './thread'
import type { Reply } from './types'
import { lazy } from '@/lib/quick'

/**
 * Посреди дела спрашивают о деле (31.12, второй круг): «а губка старая, такой можно?», «паспорт понадобится?», «а если не
 * дозвонюсь?». Судья прочитал тридцать разговоров: на такие вопросы кот отвечал «учту, держимся за шаг» и ни разу не
 * попал. Теперь это вопросы, и на них отвечают: content/cat/vnutri/*.md, виды дел × что спрашивают.
 *
 * Строка подходит, если вопрос о том же («нужен», «где», «сколько стоит») и сошлись все её слова; сколько чужих слов
 * простительно — столько же, сколько сошлось. Не подошла ни одна — честное «не знаю» этого вида дел: кто знает ответ
 */
type Slot = 'нужен' | 'можно' | 'какой' | 'что' | 'нет' | 'как' | 'провал' | 'мешает' | 'где' | 'когда' | 'сколько' | 'долго' | 'стоит' | 'зачем' | 'кто' | 'любой'
type Row = { slots: readonly Slot[]; groups: Item[][]; ban: Item[]; text: string }
type Kind = { name: string; words: Item[]; near: Item[]; themes: string[]; /** как называется само дело, если человек назвал только беду */ deed: string; dunno: string[]; raw: string[]; rows: Row[] | null }

const items = (s: string, exact = false): Item[] => s.split('|').map((x) => item(x, exact))
let kinds: Kind[] | null = null
function book(): Kind[] {
  if (kinds) return kinds
  kinds = []
  for (const line of INSIDE) {
    const rest = line.slice(1)
    const last = kinds.at(-1)
    if (line[0] === '#') kinds.push({ name: rest, words: [], near: [], themes: [], deed: '', dunno: [], raw: [], rows: null })
    else if (line[0] === 'w') last!.words.push(...(rest ? items(rest, true) : []))
    else if (line[0] === 'n') last!.near.push(...items(rest))
    else if (line[0] === 't') last!.themes.push(...rest.split(/[\s,|]+/))
    else if (line[0] === 'd') last!.deed = rest
    else if (line[0] === '?') last!.dunno.push(rest)
    else last!.raw.push(rest)
  }
  return kinds
}
const rowsOf = (g: Kind): Row[] =>
  (g.rows ??= g.raw.map((x): Row => {
    const cut = x.indexOf('=')
    const [slots, ...keys] = x.slice(0, cut).split(' ')
    const parts = keys.join(' ').split('+').map((y) => y.trim()).filter(Boolean)
    return { slots: slots.split('|') as Slot[], groups: parts.filter((y) => y[0] !== '-').map((y) => items(y)), ban: parts.filter((y) => y[0] === '-').flatMap((y) => items(y.slice(1))), text: x.slice(cut + 1) }
  }))

const r = (s: string) => lazy(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'u')
const NEED = r('нуж(?:ен|на|но|ны)|надо|обязательн\\p{L}*|понадоб\\p{L}*|потреб\\p{L}*|пригод\\p{L}*|необходим\\p{L}*|брать|взять|требу\\p{L}*|спрос(?:ит|ят)|просят')
const CAN = r('можно|нельзя|льзя|подойд\\p{L}*|пойд[её]т|годи\\p{L}*|сойд[её]т|разреш\\p{L}*|прокатит|хватит|без|реально|ничего\\s+(?:страшного|если)|норм\\p{L}*|считается')
const LACK = r('нет|нету|кончил\\p{L}*|закончил\\p{L}*|без|сломал\\p{L}*|сломан\\p{L}*|потерял\\p{L}*|порвал\\p{L}*|порван\\p{L}*|пропал\\p{L}*|отключил\\p{L}*|просроч\\p{L}*|забыл\\p{L}*|не\\s+(?:работа\\p{L}*|наш[её]?л\\p{L}*|включ\\p{L}*|хвата\\p{L}*|хватит|крут\\p{L}*|открыва\\p{L}*|груз\\p{L}*|вижу|могу\\s+найти)')
const FAIL = r('если|вдруг|боюсь|не\\s+(?:получ\\p{L}*|выйд\\p{L}*|выход\\p{L}*|успе\\p{L}*|возьм\\p{L}*|помог\\p{L}*|сработа\\p{L}*|понрав\\p{L}*|бер[её]т|бер[уё]т|отвеча\\p{L}*|дозвон\\p{L}*|пуст\\p{L}*|прим\\p{L}*)|отказ\\p{L}*|откаж\\p{L}*')
const LONG = r('долго|быстро|(?:сколько|скока)\\s+(?:это\\s+|она\\s+|он\\s+|оно\\s+|они\\s+|мне\\s+|вообще\\s+|примерно\\s+|по\\s+времени\\s*)*(?:займ\\p{L}*|врем\\p{L}*|ждать|дела\\p{L}*|минут|часов|дней|уйд\\p{L}*|готов\\p{L}*|сохн\\p{L}*|вар\\p{L}*|жар\\p{L}*|печ\\p{L}*|идет|ид[её]т|стир\\p{L}*|действ\\p{L}*|длит\\p{L}*|надо|нужно)')
const PRICE = r('сто(?:ит|ить|ят)|цен[аыу]|поч[её]м|дорог\\p{L}*|дешев\\p{L}*|дешёв\\p{L}*|бюджет\\p{L}*|рубл\\p{L}*|руб|деньг\\p{L}*|денег|тыщ\\p{L}*|тысяч\\p{L}*|бесплатн\\p{L}*|плат\\p{L}*')
const OFTEN = r('часто|сколько\\s+раз|раз\\s+в|каждый\\s+день|через\\s+сколько|пора')
const BAD = r('не\\s+\\p{L}+|никак|бесит|достал\\p{L}*|надоел\\p{L}*|воня\\p{L}*|пахн\\p{L}*|мерзк\\p{L}*|противн\\p{L}*|страшн\\p{L}*|страшно|сложн\\p{L}*|тяжел\\p{L}*|тяжко|лень|скучн\\p{L}*|скучно|больно|мешает|неохота|стыдно|бред|жесть|ужас')
const WITH = r('чем|что')

/** о чём спросили: вопрос бывает сразу двумя («чем мыть» — и как, и какой) */
export function slotsOf(h: Heard): Set<Slot> {
  const { p } = h
  const out = new Set<Slot>()
  if (h.ask === 'где' || h.ask === 'куда' || h.ask === 'откуда') out.add('где')
  if (h.ask === 'когда') out.add('когда').add('долго')
  if (h.ask === 'сколько') out.add('сколько')
  if (h.ask === 'почему') out.add('зачем').add('мешает')
  if (h.ask === 'как') out.add('как')
  if (h.ask === 'какой') out.add('какой')
  if (h.ask === 'что') out.add('что').add('какой')
  if (h.ask === 'кто') out.add('кто')
  if (h.ask === 'можно') out.add('можно').add('нужен')
  if (h.ask === 'если') out.add('провал').add('можно')
  if (WITH.test(p) && h.ask) out.add('какой')
  if (NEED.test(p)) out.add('нужен')
  if (CAN.test(p)) out.add('можно')
  if (LACK.test(p)) out.add('нет')
  if (FAIL.test(p)) out.add('провал')
  if (LONG.test(p)) out.add('долго')
  if (PRICE.test(p)) out.add('стоит')
  if (OFTEN.test(p)) out.add('когда')
  if (!h.asks || BAD.test(p)) out.add('мешает')
  // «а губка старая?», «лук обязательно?»: вопрос без вопросительного слова
  if (h.asks && !h.ask) out.add('нужен').add('можно')
  return out
}

/** слова самого вопроса: в ответе их искать незачем */
const ASKING = /^(?:наконец|знаю|знать|пис|напис|говор|сказ|нуж|надо|понадоб|потреб|пригод|обязат|необход|подойд|пойдет|годи|сойдет|можно|нельзя|хватит|стоит|взять|брать|сдела|дела|быть|будет|будут|вдруг|если|получ|выйд|выход|лучш|точн|реальн|норм|правильн|вообще|потом|сначала|конкретн|кажд|например|займет|уйдет|времен|долго|ждать|ничего|что-то|какой-то|какие-то|чтоб|тоже|опять|снова|там|тут|туда|сюда|его|ее|их|ему|ей|им|она|они|оно|это|эту|этот|эта|эти|мне|меня|свой|свою|мой|моя|мои|мою|купить|бывает|говорят|сказали|кстати|типа|прям|уже|пока|дома)/u

const heavy = (list: readonly Word[]) => list.filter((w) => !w.soft && !ASKING.test(w.raw) && !/^\d/.test(w.raw))
const weigh = (list: readonly Word[]) => list.reduce((n, w) => n + (isWeak(w.stem) ? 0.4 : 1), 0)
const told = (w: Word, list: readonly Item[]) => list.some((it) => hits(it, w))

/** каждой группе — своё слово: «лук» не бывает сразу и «лук», и «картошка» */
function covers(groups: readonly Item[][], list: readonly Word[], from = 0, taken: readonly Word[] = []): readonly Word[] | null {
  if (from === groups.length) return taken
  for (const w of list) {
    const all = !taken.includes(w) && told(w, groups[from]) ? covers(groups, list, from + 1, [...taken, w]) : null
    if (all) return all
  }
  return null
}

type Pick = { text: string; worth: number; left: number; groups: number; kind: string; row: number }

/** виды дел, о которых речь: по названию дела, по фразе, с которой всё началось, по теме совета */
function aboutKinds(k: Talk): { kind: Kind; weight: number }[] {
  const { t } = k
  const title = words(plain(t.deal?.title ?? '')).map(asWord)
  const about = words(plain(`${t.about} ${t.topic}`)).map(asWord)
  const theme = t.card?.id.split('-')[0] ?? t.theme
  const out: { kind: Kind; weight: number }[] = []
  for (const kind of book()) {
    // «после беды» читают только тогда, когда она случилась (after.ts)
    if (kind.name.startsWith('после ')) continue
    // общее — только если у самого дела своего ответа нет; вид дела, названный мимоходом, — тоже
    if (kind.name === 'любое') out.push({ kind, weight: -1.5 })
    // «написать реферат» — это реферат, а не письмо: предмет важнее глагола
    else if (title.some((w) => told(w, kind.words))) out.push({ kind, weight: title.some((w) => told(w, kind.words) && !isInfinitive(w.raw)) ? 1 : 0.5 })
    else if (about.some((w) => told(w, kind.words))) out.push({ kind, weight: 0.8 })
    else if (theme && !t.deal && kind.themes.includes(theme)) out.push({ kind, weight: 0.8 })
    else if (k.h.list.some((w) => !w.soft && told(w, kind.words))) out.push({ kind, weight: -2 })
  }
  return out
}
const asWord = (raw: string): Word => ({ raw, stem: same(stem(raw)), soft: false })

const used = (k: Talk, kind: string, row: number) => `in-${kind}-${row}` in k.t.said

function best(k: Talk, spare: number, again = false, among = aboutKinds(k)): Pick | null {
  const { h, t } = k
  if (!h.list.length || h.list.length > 16) return null
  const slots = slotsOf(h)
  const own = new Set(gist(`${t.deal ? `${t.deal.title} ${stepAt(t.deal, t.at).text}` : ''} ${t.about}`))
  const rest = heavy(h.list)
  let out: Pick | null = null
  for (const { kind, weight } of among) {
    // вид дела назван только в самой фразе: это слово и слова строки — разные, иначе «готово, уф» станет ужином
    const alone = weight <= -2
    rowsOf(kind).forEach((row, i) => {
      const exact = row.slots.some((s) => slots.has(s))
      if (!exact && !row.slots.includes('любой')) return
      if (row.ban.some((it) => h.list.some((w) => hits(it, w)))) return
      const taken = covers(row.groups, h.list)
      if (!taken || (alone && !covers([...row.groups, kind.words], h.list))) return
      const left = weigh(rest.filter((w) => !row.groups.some((g) => told(w, g)) && !told(w, kind.near) && !told(w, kind.words) && !own.has(w.stem)))
      // строка без слов — ответ «по умолчанию»: только если в вопросе не осталось ничего своего
      if (left > Math.min(spare, row.groups.length)) return
      // «больничный как взять»: «больничный» говорит о вопросе больше, чем «взять»
      const worth = taken.reduce((n, w) => n + (ASKING.test(w.raw) || w.soft ? 1.5 : 2), 0) + weight + (exact ? 0.3 : 0) - left
      if (out && worth <= out.worth) return
      if (used(k, kind.name, i) !== again) return
      out = { text: row.text, worth, left, groups: row.groups.length, kind: kind.name, row: i }
    })
  }
  return out
}

/** «Проверим на маленьком: {шаг}»: шага ещё нет — нет и предложения о нём, а не «на маленьком: самое маленькое» */
function withStep(text: string, step: string): string {
  if (step || !text.includes('{шаг}')) return text.replace('{шаг}', step)
  return text.replace(/(?:^|(?<=[.!?]\s))[^.!?]*\{шаг\}[^.!?]*[.!?]?\s*/gu, '').trim() || 'Начни с *самого маленького* куска. С какого, скажи мне, выберем вместе.'
}

/** Ответ на вопрос посреди дела. `spare` — сколько чужих слов простительно: 0 — только если понятно всё */
export function inside(k: Talk, spare: number, bare = true, least = 0): Reply | null {
  const hit = best(k, spare) ?? best(k, spare, true)
  if (!hit || (!bare && !hit.groups) || (least && (hit.kind === 'любое' || hit.groups + 1 < least))) return null
  const { t } = k
  const key = `in-${hit.kind}-${hit.row}`
  const again = key in t.said
  t.said[key] = 1
  const step = t.deal ? stepWords(stepAt(t.deal, t.at).text) : ''
  const named = hit.text.includes('{шаг}')
  const text = (again ? 'Ответ прежний. ' : '') + withStep(hit.text, step).replace(/\{(\/?[^{}]+)\}/gu, '$1')
  if (named) t.pointed = t.turn
  return { text: text + (named || again ? '' : pointer(k, text)), kind: 'step', key }
}

const named = (names: readonly string[]) => names.flatMap((name, i) => book().filter((x) => x.name === name).map((kind) => ({ kind, weight: -i * 0.4 })))

/** Ответ со страниц «после …»: что случилось, уже известно, поэтому лишнее слово-другое простительно */
export function fromBook(k: Talk, names: readonly string[], repeat = true): { text: string; key: string } | null {
  const among = named(names)
  const hit = best(k, 2, false, among) ?? (repeat ? best(k, 2, true, among) : null)
  if (!hit || !hit.groups) return null
  const key = `in-${hit.kind}-${hit.row}`
  const again = key in k.t.said
  k.t.said[key] = 1
  return { text: (again ? 'Скажу *то же самое*: ' : '') + (again ? hit.text.replace(/\*/g, '') : hit.text), key }
}

/**
 * Ответ на совет: «маме не скажу», «а если не смогу отдать», «записал, 84 тысячи» (vnutri/06-posle-soveta.md). Страница
 * своя у каждой темы (строка «темы:» — карточки), общая — последней. `own` — только страница темы
 */
export function onAdvice(k: Talk, own = false): { text: string; key: string } | null {
  const { card, deal } = k.t
  if (!card && !k.t.about) return null
  // «идти на свидание?»: тему выдаёт и слово, с которого всё началось («слова:» страницы)
  const about = words(plain(`${deal ? deal.title : ''} ${k.t.about} ${k.t.topic}`)).map(asWord)
  const byCard = (x: Kind) => card !== null && x.themes.some((id) => (id.endsWith('*') ? card.id.startsWith(id.slice(0, -1)) : id === card.id))
  const after = book().filter((x) => x.name.startsWith('после '))
  const mine = [...after.filter(byCard), ...after.filter((x) => !byCard(x) && about.some((w) => told(w, x.words)))].map((x) => x.name)
  const pages = own ? mine : [...mine, 'после совета']
  if (!pages.length) return null
  // «помнишь, было страшно? четыре часа проболтали!»: ответ коту — в последней фразе, начало — рассказ
  const parts = k.said.match(/[^.?!\n]+[.?!]*/gu) ?? []
  for (const said of parts.length > 1 ? [k.said, ...parts.reverse()] : [k.said]) {
    const p = plain(said)
    // «не знаю почему»: это ответ «не знаю», а не вопрос
    const bare = /^(?:(?:да|ну|сам|сама|я|и|а)\s+)*не\s+(?:знаю|пойму|понимаю)\s+(?:почему|отчего|зачем|с\s+чего|из-?\s?за\s+чего|что\s+со\s+мной|что\s+это)$/u.test(p) ? 'никак не знаю' : ''
    const hit = fromBook(bare ? { ...k, said: bare, p: bare, h: heard(bare) } : said === k.said ? k : { ...k, said, p, h: heard(p) }, pages, false)
    if (hit) return { ...hit, text: withStep(hit.text, card?.step && isNew(k, card.step) ? stepWords(card.step) : '') }
  }
  return null
}

/** «не знаю» этих страниц, которого ещё не было */
export function idleOf(k: Talk, names: readonly string[]): string | null {
  const lines = named(names).flatMap((x) => x.kind.dunno)
  return lines.find((x) => isNew(k, x)) ?? lines[0] ?? null
}

/** Ничего не подошло: кто знает ответ в делах этого вида */
export function dunno(k: Talk): string | null {
  const near = aboutKinds(k).filter((x) => x.weight > -2 && x.kind.dunno.length).sort((a, b) => b.weight - a.weight)
  for (const { kind } of near) {
    const line = kind.dunno.find((x) => isNew(k, x))
    if (line) return line
  }
  return null
}

const NEEDS = r('надо|нужн\\p{L}*|нужен|пора|никак|не\\s+(?:могу|хочет|хочу|дает|да[её]т)|гор[аыу]|завал\\p{L}*|куч[аиу]|полн\\p{L}*|накоп\\p{L}*|скоп\\p{L}*|бардак|срач|помоги|взяться|разгрести|вис[яи]т|осталось|боюсь|сда[тв]\\p{L}*|скоро|завтра|через|заставить|заблок\\p{L}*|потерял\\p{L}*|просроч\\p{L}*')
/** Беда названа, а дело нет: «мне нужна справка для работы», «сын не хочет делать математику» */
export function deedOf(k: Talk): string | null {
  if (k.h.asks || !NEEDS.test(k.p)) return null
  const hit = book().find((g) => g.deed && k.h.list.some((w) => told(w, g.words)))
  return hit?.deed ?? null
}
