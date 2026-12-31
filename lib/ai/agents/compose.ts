import { FRAMES_HOME } from './frames-home'
import { FRAMES_LIFE } from './frames-life'
import { isFiller, normalize } from './breakdown-match'
import { NOUN_CLASSES, NOUN_ENDINGS, NOUN_WORDS } from './nouns-pack'
import { lemmas } from './russian-words'
import { VERB_FORMS_PACK } from './verbs-pack'
import { timeIn } from '@/lib/when'

/**
 * Конструктор планов (31.12, владелец: «чтобы база научилась составлять сами слова: помыть, или помыть собаку, или помыть кошку вечером»).
 * База знает готовые дела; здесь план складывается из действия и предмета: рамки «действие × класс предмета» написаны руками
 * (frames-home.ts, frames-life.ts), предметы с падежами — nouns-pack.ts, формы глаголов — verbs-pack.ts. «Помыть хомяка» и «Помыть кошку» —
 * разные рамки, потому что это разные дела.
 *
 * Чужой план хуже простого, поэтому конструктор молчит (null), если хоть одно важное слово ему незнакомо: предмет, действие, прилагательное у
 * слова с несколькими значениями («карта», «машина»), второе действие, отрицание. Уточнения (когда, где, для кого, какой) плана не меняют.
 */
export type Composed = { steps: string[]; minutes: number[]; verb: string; noun: string }

// ───────────────────────────── предметы ─────────────────────────────
type Word = { show: string; ends: readonly string[] | null }
type Noun = { words: Word[]; gender: 'm' | 'f' | 'n' | 'p'; classes: string[]; name: string }
/** слово фразы, прочитанное предметом: какие это предметы (одинаковое слово бывает разным) и в каких падежах стоит */
type Found = { nouns: Noun[]; mask: number; to: number }

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const ALL = 0xfff
let nouns: { byFirst: Map<string, Noun[]>; ends: (readonly string[])[] } | undefined
function dictionary() {
  if (nouns) return nouns
  const classes = NOUN_CLASSES.split(' ')
  const ends = NOUN_ENDINGS.split('|').map((e) => e.split(','))
  const byFirst = new Map<string, Noun[]>()
  for (const row of NOUN_WORDS.split(';')) {
    const at = row.lastIndexOf(':')
    const tail = row.slice(at + 1)
    const words = row.slice(0, at).split(' ').map((w): Word => {
      const t = w.indexOf('~')
      return t < 0 ? { show: w, ends: null } : { show: w.slice(0, t), ends: ends[parseInt(w.slice(t + 1), 36)] }
    })
    const gender = tail[0].toLowerCase() as Noun['gender']
    const noun: Noun = { words, gender, classes: tail.slice(2).split(',').map((c) => classes[parseInt(c, 36)]), name: '' }
    noun.name = plain(formOf(noun, gender === 'p' ? 6 : 0) ?? row.slice(0, at))
    const key = plain(words[0].show)
    const same = byFirst.get(key)
    if (same) same.push(noun)
    else byFirst.set(key, [noun])
  }
  return (nouns = { byFirst, ends })
}

/** форма предмета: 0–5 — единственное (и р д в т п), 6–11 — множественное; нет такой — null */
function formOf(noun: Noun, form: number): string | null {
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
function maskOf(word: Word, w: string): number {
  if (!word.ends) return plain(word.show) === w ? ALL : 0
  const stem = plain(word.show)
  if (!w.startsWith(stem)) return 0
  const rest = w.slice(stem.length)
  let mask = 0
  for (let i = 0; i < 12; i++) if (word.ends[i] !== '-' && plain(word.ends[i]) === rest) mask |= 1 << i
  return mask
}

/** предмет, который начинается с этого слова фразы; длинное название важнее («стиральная машина» — не «машина») */
function nounAt(ws: readonly string[], from: number): Found | null {
  const { byFirst } = dictionary()
  const w = ws[from]
  let best: Found | null = null
  for (let cut = w.length; cut > 0; cut--) {
    for (const noun of byFirst.get(w.slice(0, cut)) ?? []) {
      const n = noun.words.length
      if (best && n < best.to - from) continue
      let mask = ALL
      for (let k = 0; k < n && mask; k++) mask &= from + k < ws.length ? maskOf(noun.words[k], ws[from + k]) : 0
      if (!mask) continue
      if (!best || n > best.to - from) best = { nouns: [noun], mask, to: from + n }
      else {
        best.nouns.push(noun)
        best.mask |= mask
      }
    }
  }
  return best
}

// ───────────────────────────── рамки ─────────────────────────────
type Row = { classes: Set<string>; not: Set<string>; words: Set<string>; steps?: string; go?: string }
type Block = { head: string; text: string; rows?: Row[] }
/** одно написание действия: слова, предлоги, которыми оно управляет предметом (пусто — без предлога), рамки */
type Act = { words: string[]; preps: readonly string[]; block: Block; both: boolean }
/** у этих действий предмет бывает и с предлогом, и без: «позвонить маме», «позвонить в банк» */
const WITH: Readonly<Record<string, readonly string[]>> = {
  сходить: ['в', 'во', 'на', 'к', 'ко'], позвонить: ['в', 'во', 'на'], написать: ['в', 'во'], отправить: ['в', 'во'], 'подать': ['на'], отвезти: ['к'], проверить: [], записать: [],
}
let acts: { byWord: Map<string, Act[]>; heads: Map<string, Block[]>; forms: Map<string, string[]>; weak: Set<string> } | undefined
function actions() {
  if (acts) return acts
  const byWord = new Map<string, Act[]>()
  const heads = new Map<string, Block[]>()
  for (const text of [FRAMES_HOME, FRAMES_LIFE]) {
    for (const part of text.split('\n= ').slice(1)) {
      const nl = part.indexOf('\n')
      const names = [...part.slice(0, nl).matchAll(/([^,(]+)(?:\(([^)]*)\))?,?/g)].map((m) => ({ name: plain(m[1]).trim(), preps: (m[2] ?? '').split(',').map((p) => p.trim()).filter(Boolean) })).filter((x) => x.name)
      const block: Block = { head: names[0].name, text: part.slice(nl + 1) }
      for (const { name, preps } of names) {
        const words = name.split(' ')
        const act = { words, preps: preps.length ? preps : (WITH[block.head] ?? preps), block, both: !preps.length && block.head in WITH }
        const same = byWord.get(words[0])
        if (same) same.push(act)
        else byWord.set(words[0], [act])
        const own = heads.get(name)
        if (own) own.push(block)
        else heads.set(name, [block])
      }
    }
  }
  const forms = new Map<string, string[]>()
  const weak = new Set<string>()
  for (const row of VERB_FORMS_PACK.split(';')) {
    const [verb, n, tails] = row.split(':')
    const stem = verb.slice(0, Number(n))
    for (const t of tails.split(',')) {
      const f = stem + t.replace('!', '')
      if (t.startsWith('!')) weak.add(f)
      const same = forms.get(f)
      if (same) same.push(verb)
      else forms.set(f, [verb])
    }
  }
  return (acts = { byWord, heads, forms, weak })
}

/** слово рамки «=яблоки» — в том числе, в каком записано; в словаре предмет один */
function namesOf(text: string): string[] {
  const ws = plain(text).split(' ')
  const at = nounAt(ws, 0)
  return at && at.to === ws.length ? at.nouns.map((n) => n.name) : [`? ${text}`]
}
const rowsOf = (block: Block): Row[] =>
  (block.rows ??= block.text.split('\n').filter((l) => l && l !== '`').map((line) => {
    const go = line.indexOf(' > ')
    const colon = line.indexOf(': ')
    const isGo = go > 0 && (colon < 0 || go < colon)
    const who = line.slice(0, isGo ? go : colon)
    const row: Row = { classes: new Set(), not: new Set(), words: new Set() }
    for (const t of who.split(',').map((x) => x.trim()).filter(Boolean)) {
      if (t.startsWith('=')) namesOf(t.slice(1)).forEach((n) => row.words.add(n))
      else if (t.startsWith('-')) namesOf(t.slice(1)).forEach((n) => row.not.add(n))
      else row.classes.add(t)
    }
    if (isGo) row.go = plain(line.slice(go + 3).trim())
    else row.steps = line.slice(colon + 2)
    return row
  }))

/** рамка действия под предмет: сверху вниз, первая подходящая; «> глагол» — рамка другого действия под тот же предмет */
function frameFor(block: Block, noun: Noun, deep = 0): { row: Row; noun: Noun } | null {
  for (const row of rowsOf(block)) {
    if (row.not.has(noun.name)) continue
    if (!row.words.has(noun.name) && !noun.classes.some((c) => row.classes.has(c))) continue
    if (!row.go) return { row, noun }
    if (deep > 3) return null
    for (const next of actions().heads.get(row.go) ?? []) {
      const got = next === block ? null : frameFor(next, noun, deep + 1)
      if (got) return got
    }
    return null
  }
  return null
}

// ───────────────────────────── слова фразы ─────────────────────────────
const set = (s: string) => new Set(s.trim().split(/\s+/))
const PREPS = set('в во на к ко с со у за из от до по о об обо про для без под подо над при через между ради вместо после перед передо около кроме насчет из-за изо против возле среди')
/** не меняют, что делать: чей, который, сколько, как */
const LIGHT = set(`мой моя мое мои моего моей моему мою моим моих моими свой свое своя свои своего своей своему свою своим своих своими наш наша наше наши нашего нашей нашу наших нашим твой твоя твою
  его ее их этот эта это эти этого этой эту этих этим тот та те того той ту тех весь вся всю всех всего всей каждый каждую каждое сам сама сами себе себя мне нам тебе вам ему ей им
  один одна одно одну одного два две три четыре пять шесть семь восемь девять десять пару пара несколько много немного чуть-чуть побольше еще сразу срочно наконец обязательно быстро нормально спокойно
  красиво тщательно хорошо хорошенько полностью целиком самому самой вместе вдвоем бы же ли уже тоже также опять снова заново потом сначала сперва позже пожалуйста надо нужно необходимо хочу хочется
  пора можно должен должна давно скорее поскорее сейчас сегодня завтра послезавтра дома там тут здесь где-нибудь что-нибудь какой-нибудь какую-нибудь какие-нибудь какое-нибудь хоть только именно просто
  шт штук штуки раз раза кг килограмм килограмма кило литр литра литров грамм нового новую новый новое новые новых`)
/** мера перед предметом: «пачку масла», «бутылку воды», «набор отвёрток» */
const MEASURE = /^(?:пачк|бутылк|бутылоч|коробк|коробоч|банк|баночк|пакет|пакетик|кус|кусоч|упаковк|десят|мешок|мешоч|порци|набор|комплект|стакан|пузыр|пузыреч|рулон|тюбик|блок|ящик|кучу|гору|партию|пар)[а-я]{0,3}$/
/** глаголы, за которыми стоит само дело: «пойти купить», «успеть сдать», «не забыть позвонить», «сесть написать» */
const LEADS = set(`пойти сходить съездить поехать дойти доехать зайти заехать заскочить сбегать прийти приехать приступить взяться приняться сесть садиться засесть встать успеть начать начинать закончить заканчивать завершить
  продолжить продолжать попробовать пробовать попытаться пытаться постараться собраться собираться решиться решить забыть заставить хотеть мочь смочь помочь выйти отправиться взять договориться попросить научиться
  учиться напомнить придумать планировать`)
/** дальше — причина, условие или рассказ: дела там нет */
const CLAUSE = set('чтобы чтоб потому поэтому пока если когда который которая которое которые которую которого что как где куда зачем почему сколько иначе ибо ведь хотя но зато поскольку раз якобы словно будто а')
/** слова с несколькими значениями: с незнакомым прилагательным или родительным рядом — это уже другой предмет */
const RISKY = set('машина карта карточка права лист щетка доска плита ручка коробка замок ключ ключи крышка лента стекло батарея трубка свеча форма номер панель система кран язык пластинка блок касса печать модель сетка рама стойка')
const ADJ = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ую|юю|ого|его|ому|ему|ым|им|ых|их|ыми|ими|ою|ею)$/
const isAdj = (w: string) => ADJ.test(w) && [...lemmas(w)].some((l) => /(?:ый|ий|ой)$/.test(l))
/** прилагательные, с которыми слово остаётся собой */
const SAME = /^(?:стар|нов|грязн|чист|больш|маленьк|красн|син|бел|черн|зелен|желт|розов|сер|голуб|любим|зимн|летн|осенн|весенн|мокр|сух|дорог|дешев|хорош|плох|красив|тепл|холодн|кухонн|детск|мужск|женск|важн|срочн|последн|перв|втор|втор|следующ|цел|полн|пуст|свеж|мятый|мят|рабоч|домашн|кожан|деревян|железн|пластиков|стеклян|бумажн|нужн|ненужн|лишн|сломан|разбит|порван|потерян)/

type Tok = { w: string; raw: string; kind: '' | 'time' | 'light' | 'num' | 'adj' | 'prep' }
function tokens(text: string): Tok[] {
  const times = timeIn(text)
  return [...text.matchAll(/[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*/gu)].map((m): Tok => {
    const w = plain(m[0])
    const at = m.index
    const kind = times.some((t) => at >= t.from && at < t.to) ? 'time' : LIGHT.has(w) || (isFiller(w) && !PREPS.has(w) && w !== 'и') ? 'light' : /^\d/.test(w) ? 'num' : PREPS.has(w) ? 'prep' : ''
    return { w, raw: m[0], kind }
  })
}

/** что стоит рядом с действием: предмет с предлогом или без; незнакомое слово на месте предмета — unknown */
type Group = { prep: string | null; found: Found | null; from: number; to: number; odd: boolean; part?: boolean }
function groupsIn(toks: readonly Tok[], ws: readonly string[], from: number, to: number): Group[] {
  const out: Group[] = []
  let prep: string | null = null
  let odd = false
  let start = from
  for (let i = from; i < to; ) {
    const t = toks[i]
    if (t.w === 'и' || t.kind === 'time' || t.kind === 'light' || t.kind === 'num') {
      i++
      continue
    }
    const found = nounAt(ws, i)
    if (t.kind === 'prep' && !(found && found.to > i + 1)) {
      prep = t.w
      start = i
      odd = false
      i++
      continue
    }
    // мера: «пачку масла» — предмет в родительном сразу за ней
    if (MEASURE.test(t.w) && i + 1 < to) {
      let j = i + 1
      while (j < to && (isAdj(ws[j]) && !nounAt(ws, j))) j++
      const next = j < to ? nounAt(ws, j) : null
      if (next && next.mask & ((1 << 1) | (1 << 7)) && !(found && found.to > i + 1)) {
        out.push({ prep, found: next, from: i, to: next.to, odd: false, part: true })
        prep = null
        i = next.to
        continue
      }
    }
    if (found) {
      out.push({ prep, found, from: prep ? start : i, to: Math.min(found.to, to), odd })
      prep = null
      odd = false
      i = found.to
      continue
    }
    if (isAdj(t.w)) {
      if (!SAME.test(t.w)) odd = true
      i++
      continue
    }
    out.push({ prep, found: null, from: i, to: i + 1, odd })
    prep = null
    odd = false
    i++
  }
  return out
}

/** падежи по порядку: какой форме верить, если слово читается несколькими */
const ORDER: Record<string, readonly number[]> = {
  '': [3, 9, 7, 1, 0, 6, 2, 8, 4, 10, 5, 11],
  к: [2, 8], ко: [2, 8], по: [2, 8, 3, 9, 5, 11], с: [4, 10, 1, 7], со: [4, 10, 1, 7], в: [3, 9, 5, 11], во: [3, 9, 5, 11], на: [3, 9, 5, 11],
  у: [1, 7], от: [1, 7], для: [1, 7], из: [1, 7], за: [4, 10, 3, 9], о: [5, 11], об: [5, 11], перед: [4, 10], про: [3, 9], до: [1, 7],
}
/** единственное или множественное сказал человек */
const pluralOf = (g: Group): boolean => {
  const mask = g.found!.mask
  // «купить хлеба», «пачку масла»: часть чего-то, а не несколько
  if (mask & (1 << 1) && (g.part || (!g.prep && g.found!.nouns.some((n) => n.classes.some((c) => PART_OF.has(c)) && !/^яйц/.test(n.name))))) return false
  return ((ORDER[g.prep ?? ''] ?? ORDER['']).find((f) => mask & (1 << f)) ?? (mask & 0x3f ? 0 : 6)) > 5
}
const PART_OF = new Set(['продукт', 'мясо', 'алкоголь', 'корм', 'химия', 'суп', 'каша'])

// ───────────────────────────── вставка слов ─────────────────────────────
const CASE: Record<string, number> = { и: 0, р: 1, д: 2, в: 3, т: 4, п: 5 }
const PRONOUN: Record<string, readonly [string, string, string, string]> = {
  он: ['он', 'она', 'оно', 'они'], его: ['его', 'её', 'его', 'их'], ему: ['ему', 'ей', 'ему', 'им'], им: ['им', 'ей', 'им', 'ими'],
  него: ['него', 'неё', 'него', 'них'], нему: ['нему', 'ней', 'нему', 'ним'], ним: ['ним', 'ней', 'ним', 'ними'], нём: ['нём', 'ней', 'нём', 'них'],
}
const UPPER = /(?<![\p{L}-])(?:мфц|узи|мрт|кт|экг|ээг|фгдс|лор|лфк|егэ|огэ|снилс|инн|осаго|каско|дмс|омс|внж|рвп|птс|эцп|ип|ооо|гаи|гибдд|жкх|жэк|тсж|сфр|фссп|вк|сдэк|вб|пвз|свч|тв|мдф|дз|впн|упд|ттн|тз|кп|пдд|обж|вкр|ндфл|егрн|бти|нко|усн|днс|пк)(?![\p{L}-])/giu
const NAMES = /(?<![\p{L}-])(?:москв|питер|турци|египет|египт|спотифай|нетфликс|яндекс|гугл|озон|вайлдберри|алиэкспресс|авито|икеа|икеи|икею|леруа|ашан|пятерочк|пятёрочк|магнит|перекрест|перекрёст|дикси|вкусвилл|сбер|тинькоф|госуслуг|инстаграм|телеграм|ютуб|есенин|пушкин|гогол|эйфел)/giu
/** как слово стоит в плане: имена и сокращения — как их пишут */
function shown(text: string, noun: Noun): string {
  const t = noun.classes.includes('имя') ? text.charAt(0).toUpperCase() + text.slice(1) : text
  return t.replace(UPPER, (m) => m.toUpperCase()).replace(NAMES, (m) => m.charAt(0).toUpperCase() + m.slice(1))
}
/** «на почту», «в банк», «к терапевту»: на — у этих слов */
const ON = /^(?:почта|рынок|ярмарка|каток|пляж|стадион|дача|дачу|выставка|концерт|экскурсия|рыбалка|охота|море|озеро|река|речка|набережная|фестиваль|матч|спектакль|балет|опера|стендап|пикник|шашлыки|батуты|аттракционы|кладбище|могила|могилка|йога|тренировка|пробежка|футбол|волейбол|баскетбол|теннис|бокс|танцы|пилатес|растяжка|стретчинг|кроссфит|фитнес|лыжи|плавание|курсы|секция|урок|работа|вокзал|служба|квест|хоккей|коньки|ролики|самбо|айкидо|карате|дзюдо|бадминтон|зумба|фермерский рынок|заправка|могила|маникюр|педикюр|стрижка|массаж|мастер-класс|день рождения|свадьба|вечеринка|корпоратив|праздник|участок|конный спорт|верховая езда|аквааэробика|скалодром|ипподром|склад)/
const TO_WHOM = new Set(['врач', 'ветеринар', 'родные', 'друг', 'коллега', 'имя', 'специалист', 'ребёнок', 'попутчик'])
function whereTo(noun: Noun, plural: boolean, group: Group): string {
  const form = (c: number) => shown(formOf(noun, c + (plural ? 6 : 0)) ?? noun.name, noun)
  if (noun.classes.some((c) => TO_WHOM.has(c)) && !/ка$|клиник/.test(noun.name)) return `${/^(?:вс|вр|мн|дв|зд|лб|льв)/.test(noun.name) && noun.name.startsWith('вс') ? 'ко' : 'к'} ${form(2)}`
  const prep = group.prep === 'в' || group.prep === 'на' || group.prep === 'во' ? group.prep : ON.test(noun.name) ? 'на' : 'в'
  return `${prep} ${form(3)}`
}

function fill(steps: string, noun: Noun, plural: boolean, group: Group): { steps: string[]; minutes: number[] } | null {
  const g = plural || noun.gender === 'p' ? 3 : noun.gender === 'f' ? 1 : noun.gender === 'n' ? 2 : 0
  let whole = true
  const put = (name: string): string => {
    if (name.includes('|')) return name.split('|')[g] ?? ''
    if (name in PRONOUN) return PRONOUN[name][g]
    if (name === 'куда') return whereTo(noun, g === 3, group)
    const f = formOf(noun, CASE[name] + (g === 3 ? 6 : 0))
    if (f === null) whole = false
    return shown(f ?? '', noun)
  }
  const out = { steps: [] as string[], minutes: [] as number[] }
  for (const s of steps.split(';')) {
    const m = s.trim().match(/^(.*?) (\d+)$/)
    if (!m) return null
    const text = m[1].replace(/\{([^}]+)\}/g, (_, n: string) => put(n))
    out.steps.push(text.charAt(0).toUpperCase() + text.slice(1))
    out.minutes.push(Number(m[2]))
  }
  return whole ? out : null
}

// ───────────────────────────── действие без глагола ─────────────────────────────
/** «мытьё посуды», «запись к врачу», «поход в банк» */
const NOUN_ACTS: Readonly<Record<string, string>> = Object.fromEntries(
  `мытье:помыть помывка:помыть стирка:постирать глажка:погладить уборка:убрать чистка:почистить покупка:купить покупки:купить заказ:заказать выбор:выбрать продажа:продать поиск:найти поиски:найти изучение:изучить
  написание:написать чтение:прочитать просмотр:посмотреть прослушивание:послушать печать:распечатать распечатка:распечатать оформление:оформить получение:получить продление:продлить восстановление:восстановить замена:заменить
  смена:сменить подача:подать отправка:отправить подписание:подписать проверка:проверить согласование:согласовать редактура:отредактировать правка:отредактировать визит:сходить поздравление:поздравить помощь:помочь установка:установить
  обновление:обновить удаление:удалить настройка:настроить подключение:подключить отключение:отключить бронь:забронировать бронирование:забронировать отмена:отменить возврат:вернуть рисование:нарисовать сборка:собрать
  разборка:разобрать разбор:разобрать починка:починить готовка:приготовить приготовление:приготовить варка:сварить жарка:пожарить кормежка:покормить кормление:покормить прогулка:погулять выгул:погулять полив:полить поливка:полить
  пересадка:пересадить посадка:посадить покраска:покрасить поклейка:поклеить упаковка:упаковать съемка:снять монтаж:смонтировать публикация:выложить планирование:спланировать заполнение:заполнить подсчет:посчитать расчет:посчитать
  сравнение:сравнить закрытие:закрыть открытие:открыть сдача:сдать пересдача:пересдать вынос:вынести утилизация:выбросить вызов:вызвать аренда:арендовать составление:составить заточка:заточить чинка:починить ремонт:починить
  организация:организовать проведение:провести создание:создать разработка:разработать подготовка:подготовить украшение:украсить накопление:накопить обсуждение:обсудить заучивание:выучить повторение:повторить доставка:забрать`
    .trim().split(/\s+/).map((p) => p.split(':') as [string, string]),
)
/** слово без действия: что с этим обычно делают. Нет класса в списке — не угадываем («машина», «мама», «платье») */
const USUAL: readonly (readonly [string, string])[] = `врач:записаться ветеринар:записаться процедура:записаться обследование:пройти анализы:сдать лечение:пройти прививка:пройти пвз:забрать показания:передать
  работа_письм:написать диплом:написать экзамен:подготовиться задание:сделать предмет:сделать конспект:сделать наизусть:выучить рабдок:написать заявление:написать договор:оформить контент:сделать дизайн:сделать
  встреча:подготовиться упражнение:сделать спорт:сходить место:сходить организация:сходить магазин:сходить кладбище:сходить свидание:подготовиться событие:организовать поездка:спланировать переезд:спланировать ремонт:спланировать
  подарок:купить букет:купить досугбилет:купить билет:купить тур:купить ночлег:забронировать столик:забронировать такси:заказать удостоверение:оформить справка:оформить пособие:оформить страховка:оформить банкпродукт:оформить
  дело_ип:оформить платёж:оплатить долг:вернуть возврат:вернуть почтовое:забрать мусор:вынести пятно:убрать вредители:вывести улица:убрать постель:застелить помещение:убрать рабместо:разобрать хранилище:разобрать
  посуда:помыть сковорода:помыть пол:помыть окно:помыть мягмеб:почистить ковёр:почистить копия:сделать бюджет:посчитать план:написать файлы:разобрать бумаги:разобрать животуход:сделать шашлык:приготовить суп:приготовить каша:приготовить
  салат:приготовить мясное:приготовить паста:приготовить выпечка:приготовить сковородное:приготовить гарнир:приготовить еда:приготовить заготовка:приготовить продукт:купить овощ:купить фрукт:купить мясо:купить алкоголь:купить
  корм:купить химия:купить хозтовар:купить канцтовар:купить медиа:посмотреть аудио:послушать курс:пройти книга:прочитать навык:заняться вакансия:найти недвижимость:найти пароль:сменить`
  .trim().split(/\s+/).map((p) => p.split(':') as [string, string])

// ───────────────────────────── сборка ─────────────────────────────
type Verb = { act: Act; from: number; to: number; weak: boolean }
/** все действия, которыми читается слово на этом месте (длинное написание важнее: «навести порядок») */
function actsAt(ws: readonly string[], i: number): Verb[] {
  const { byWord, forms, weak } = actions()
  const out: Verb[] = []
  const w = ws[i]
  for (const v of byWord.has(w) ? [w, ...(forms.get(w) ?? [])] : (forms.get(w) ?? [])) {
    for (const act of byWord.get(v) ?? []) {
      const n = act.words.length
      let ok = i + n <= ws.length
      for (let k = 1; k < n && ok; k++) ok = act.words[k] === ws[i + k]
      if (ok) out.push({ act, from: i, to: i + n, weak: w !== v && weak.has(w) })
    }
  }
  const long = Math.max(0, ...out.map((v) => v.to - v.from))
  return out.filter((v) => v.to - v.from === long)
}

/** два и больше предметов через «и» или запятую: одинаковая рамка — один план на всех */
function planFor(act: Act, groups: readonly Group[], first: number): Composed | null {
  const g = groups[first]
  const noun = pick(act.block, g)
  if (!noun) return null
  const plural = pluralOf(g) && noun.noun.words.some((w) => !w.ends || w.ends[6] !== '-')
  const one = !plural && noun.noun.words.every((w) => !w.ends || w.ends[0] !== '-')
  const filled = fill(noun.row.steps!, noun.noun, !one, g)
  return filled && { ...filled, verb: act.words.join(' '), noun: noun.noun.name }
}
function pick(block: Block, g: Group): { row: Row; noun: Noun } | null {
  let best: { row: Row; noun: Noun; at: number } | null = null
  // одно слово — несколько предметов («карта», «брови»): какой подходит действию, скажет рамка, стоящая выше
  for (const noun of g.found!.nouns) {
    const got = frameFor(block, noun)
    if (!got) continue
    const at = rowsOf(block).findIndex((r) => !r.not.has(noun.name) && (r.words.has(noun.name) || noun.classes.some((c) => r.classes.has(c))))
    if (!best || at < best.at) best = { ...got, at }
  }
  return best
}

export function composed(task: string): Composed | null {
  if (task.length > 120 || /[?]/.test(task)) return null
  const colon = task.match(/^[^:\d]{2,24}:\s+(.+)$/u)
  if (colon) return composed(colon[1])
  let toks = tokens(task)
  // причина и условие — не дело: «помыть кошку, а то пахнет», «позвонить маме, пока не забыла»
  const first = toks.findIndex((t) => actsAt([t.w], 0).length > 0)
  const cut = toks.findIndex((t, i) => i > 0 && i > first && CLAUSE.has(t.w) && t.kind !== 'time')
  if (cut > 0) toks = toks.slice(0, cut)
  if (!toks.length || toks.length > 14) return null
  const ws = toks.map((t) => t.w)

  const found: Verb[][] = []
  for (let i = 0; i < ws.length; i++) {
    if (toks[i].kind === 'time' || toks[i].kind === 'prep') continue
    const vs = actsAt(ws, i)
    if (!vs.length) continue
    // «заказ», «перевод», «уборка» — предмет, если рядом настоящий глагол
    found.push(vs)
    i = vs[0].to - 1
  }
  let strong = found.filter((vs) => vs.some((v) => !v.weak))
  if (!strong.length) strong = found.slice(0, 1).filter((vs) => vs[0].from === firstWord(toks))
  // «пойти купить», «успеть сдать»: дело — последний глагол
  while (strong.length > 1 && LEADS.has(infinitive(ws[strong[0][0].from]))) strong = strong.slice(1)
  if (strong.length > 1) return null
  if (strong.length === 1) {
    const at = strong[0][0].from
    if (ws.slice(Math.max(0, at - 1), at).includes('не') && !/^забы/.test(ws[at])) return null
    return withVerb(toks, ws, strong[0])
  }
  // чужой глагол (его в рамках нет) — не наше дело
  if (ws.some((w, i) => !toks[i].kind && /(?:ть|ти|чь)(?:ся|сь)?$/.test(w) && w.length > 3 && !nounAt(ws, i))) return null
  return withoutVerb(toks, ws)
}
const firstWord = (toks: readonly Tok[]) => toks.findIndex((t) => t.kind !== 'light' && t.kind !== 'time' && t.kind !== 'num')
const infinitive = (w: string) => (LEADS.has(w) ? w : (actions().forms.get(w)?.find((v) => LEADS.has(v)) ?? w))

function withVerb(toks: readonly Tok[], ws: readonly string[], verbs: readonly Verb[]): Composed | null {
  const { from, to } = verbs[0]
  let groups = groupsIn(toks, ws, to, ws.length)
  // «словарные слова учить», «окна помыть»: предмет раньше действия
  if (!groups.some((g) => g.found && (!g.prep || verbs.some((v) => v.act.preps.includes(g.prep!))))) groups = [...groupsIn(toks, ws, 0, from), ...groups]
  for (const { act } of verbs) {
    const at = objectOf(act, groups)
    if (at < 0) continue
    if (doubtful(groups, at, ws)) return null
    const plan = planFor(act, groups, at)
    if (plan) return plan
  }
  return null
}

/** какой из предметов — тот, с которым делают: без предлога (не «кому» и не «чем») или с предлогом, который ставит действие */
function objectOf(act: Act, groups: readonly Group[]): number {
  if (act.preps.length) {
    const at = groups.findIndex((g) => g.prep && act.preps.includes(g.prep))
    // «написать маме в телеграм»: сначала тот, кому, — без предлога
    if (at >= 0 && !(act.both && groups.slice(0, at).some((g) => !g.prep))) return groups[at].found ? at : -1
    if (!act.both) return -1
  }
  const direct = groups.map((g, i) => [g, i] as const).filter(([g]) => !g.prep)
  if (!direct.length || !direct[0][0].found) return -1
  // «купить маме цветы»: маме — кому, цветы — что
  const OBJECT = 0b001011001011
  const what = direct.find(([g]) => g.found && g.found.mask & OBJECT)
  if (what) {
    // между действием и предметом — только «кому»; незнакомое слово раньше предмета — не угадываем
    return direct.slice(0, direct.indexOf(what)).every(([g]) => g.found) ? what[1] : -1
  }
  return direct[0][1]
}

/** рядом с предметом слово, которое меняет, что это: «карта памяти для дрона», «машина времени» */
function doubtful(groups: readonly Group[], at: number, ws: readonly string[]): boolean {
  const g = groups[at]
  const name = g.found!.nouns[0].name
  if (RISKY.has(name) && g.odd) return true
  const next = groups[at + 1]
  // незнакомое слово сразу за предметом без предлога: «ручка кресла» — о чём речь, не ясно
  if (next && !next.prep && !next.found && next.from === g.to && RISKY.has(name)) return true
  // ещё один предмет через «и», запятую — другое дело
  if (next && !next.prep && next.found && ws[next.from - 1] === 'и' && next.found.mask & g.found!.mask) return true
  return false
}

function withoutVerb(toks: readonly Tok[], ws: readonly string[]): Composed | null {
  const start = firstWord(toks)
  if (start < 0) return null
  const act = NOUN_ACTS[ws[start]]
  if (act && start + 1 < ws.length) {
    const verbs = actsAt([act], 0)
    const groups = groupsIn(toks, ws, start + 1, ws.length)
    for (const { act: a } of verbs) {
      // «запись к врачу» управляет предлогом, «мытьё посуды» — родительным
      const at = a.preps.length ? objectOf(a, groups) : groups.findIndex((g) => !g.prep)
      if (at !== 0 || !groups[at].found || doubtful(groups, at, ws)) continue
      const plan = planFor(a, groups, at)
      if (plan) return plan
    }
  }
  const groups = groupsIn(toks, ws, 0, ws.length)
  const g = groups[0]
  if (!g?.found || doubtful(groups, 0, ws)) return null
  // второй предмет без предлога — «военка конспект», «хлеб молоко»: что из них дело, не ясно
  if (groups.slice(1).some((x) => !x.prep && !(x.found && x.found.mask & 0b10000010))) return null
  const way = g.prep === 'к' || g.prep === 'ко' || g.prep === 'в' || g.prep === 'во' || g.prep === 'на' ? ['сходить'] : g.prep === 'за' ? ['забрать', 'купить'] : g.prep ? [] : null
  const hasTime = toks.some((t) => t.kind === 'time')
  for (const noun of g.found.nouns) {
    const usual = way ?? USUAL.filter(([c]) => noun.classes.includes(c)).map(([, v]) => v)
    for (const v of usual) {
      const does = hasTime && v === 'записаться' ? 'сходить' : v
      for (const { act: a } of actsAt([does], 0)) {
        const got = frameFor(a.block, noun)
        if (!got) continue
        const plural = pluralOf(g)
        const filled = fill(got.row.steps!, noun, plural, g)
        if (filled) return { ...filled, verb: does, noun: noun.name }
      }
    }
  }
  return null
}

/** для проверок: все предметы и рамки как есть */
export const INSIDE = { dictionary, actions, rowsOf, frameFor, formOf, fill }
