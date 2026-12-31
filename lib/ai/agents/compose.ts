import { FRAMES_ANY } from './frames-any'
import { FRAMES_HOME } from './frames-home'
import { FRAMES_LIFE } from './frames-life'
import { FRAMES_MORE } from './frames-more'
import { isFiller } from './breakdown-match'
import { NOUN_CLASSES, NOUN_ENDINGS, NOUN_WORDS } from './nouns-pack'
import { lemmas } from './russian-words'
import { VERB_FORMS_PACK } from './verbs-pack'
import { isPast } from '@/lib/infinitive'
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
/** say — то же дело прямыми словами («проводку бы поставить вечером» → «поставить проводку»): по ним ищут план базы и опасное */
export type Composed = { steps: string[]; minutes: number[]; verb: string; noun: string; say?: string } & Core
/**
 * core — то же дело короче, от полных слов к голым: «сварить яйца для салата» → «сварить яйца». Есть такое в базе — её план точнее рамки.
 * Отбрасывается только то, что дела не меняет (`aside`): «слив в мойке» — не «слив», «мастер по ногтям» — не «мастер».
 * rest — второе дело фразы, оно идёт шагом после плана первого
 */
type Core = { core?: string[]; rest?: { steps: string[]; minutes: number[] } }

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
  for (let cut = w.length; cut >= 0; cut--) {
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
type Row = { classes: Set<string>; not: Set<string>; words: Set<string>; any?: '*' | '-' | 'both'; steps?: string; go?: string }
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
  for (const text of [FRAMES_HOME, FRAMES_LIFE, FRAMES_ANY, FRAMES_MORE]) {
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
      if (t === '*' || t === '-') row.any = row.any ? 'both' : t
      else if (t.startsWith('=')) namesOf(t.slice(1)).forEach((n) => row.words.add(n))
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

/** рамка «что угодно» («*») или «без предмета» («-») */
const anyRow = (block: Block, how: '*' | '-'): Row | undefined => rowsOf(block).find((r) => r.any === how || r.any === 'both')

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
const MEASURE = /^(?:пачк|бутылк|бутылоч|коробк|коробоч|банк|баночк|пакет|пакетик|кус|кусоч|упаковк|десят|мешок|мешоч|порци|набор|комплект|стакан|пузыр|пузыреч|рулон|тюбик|блок|ящик|кучу|гору|партию|пар|половин|остат)[а-я]{0,3}$/
/** глаголы, за которыми стоит само дело: «пойти купить», «успеть сдать», «не забыть позвонить», «сесть написать» */
const LEADS = set(`пойти сходить съездить поехать дойти доехать зайти заехать заскочить сбегать прийти приехать приступить взяться приняться сесть садиться засесть встать успеть начать начинать закончить заканчивать завершить
  продолжить продолжать попробовать пробовать попытаться пытаться постараться собраться собираться решиться решить забыть заставить хотеть мочь смочь помочь выйти отправиться взять договориться попросить научиться
  учиться напомнить придумать планировать`)
/** дальше — причина, условие или рассказ: дела там нет */
const CLAUSE = set('да но хотя зато чтобы чтоб потому поэтому пока если когда который которая которое которые которую которого что как где куда зачем почему сколько иначе ибо ведь хотя но зато поскольку раз якобы словно будто а')
/** слова с несколькими значениями: с незнакомым прилагательным или родительным рядом — это уже другой предмет */
const RISKY = set('машина карта карточка права лист щетка доска плита ручка коробка замок ключ ключи крышка лента стекло батарея трубка свеча форма номер панель система кран язык пластинка блок касса печать модель сетка рама стойка')
const ADJ = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ую|юю|ого|его|ому|ему|ым|им|ых|их|ыми|ими|ою|ею)$/
const isAdj = (w: string) => /^лучш[аегиумйюя]+$/.test(w) || (ADJ.test(w) && [...lemmas(w)].some((l) => /(?:ый|ий|ой)$/.test(l))) || /(?:вш|ющ|ящ|ущ|ащ)(?:ий|ая|ее|ие|ую|его|ей|их|им|ем|ими|ему)(?:ся)?$/.test(w)
/** прилагательные, с которыми слово остаётся собой */
const SAME = /^(?:стар|нов|грязн|чист|больш|маленьк|красн|син|бел|черн|зелен|желт|розов|сер|голуб|любим|зимн|летн|осенн|весенн|мокр|сух|дорог|дешев|хорош|плох|красив|тепл|холодн|кухонн|детск|мужск|женск|важн|срочн|последн|перв|втор|втор|следующ|цел|полн|пуст|свеж|мятый|мят|рабоч|домашн|кожан|деревян|железн|пластиков|стеклян|бумажн|нужн|ненужн|лишн|сломан|разбит|порван|потерян)/

type Tok = { w: string; raw: string; kind: '' | 'time' | 'light' | 'num' | 'prep'; cut: boolean }
/** слова фразы; cut — перед словом стоит знак: дальше уже другое («бумажки на столе, там квитанции») */
function tokens(said: string): Tok[] {
  const text = unmask(said)
  const times = timeIn(text)
  let end = 0
  const out = [...text.matchAll(/\d+[.,]\d+|[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*/gu)].map((m, i): Tok => {
    const w = plain(m[0])
    const at = m.index
    const cut = i > 0 && /[,.;:!()—–]|\s-\s|\n/.test(text.slice(end, at))
    end = at + m[0].length
    const kind = SPAN.test(w) ? 'time' : times.some((t) => at >= t.from && at < t.to) ? 'time' : LIGHT.has(w) || (isFiller(w) && !PREPS.has(w) && w !== 'и') || isHow(w) ? 'light' : /^\d/.test(w) ? 'num' : PREPS.has(w) ? 'prep' : ''
    return { w, raw: m[0], kind, cut }
  })
  for (let i = 1; i < out.length; i++) {
    // «нет ли штрафов» — про штрафы; «5 экземпляров», «пять штук» — сколько, а не что
    if (out[i].w === 'ли' && /^(?:нет|есть)$/.test(out[i - 1].w)) out[i - 1].kind = 'light'
    if (COUNT.test(out[i].w) && (out[i - 1].kind === 'num' || KEEP.has(out[i - 1].w) || out[i + 1]?.kind === 'num')) out[i].kind = 'num'
  }
  return out
}
/** «планка минуту», «погулять часик», «стоматолог втр»: сколько и когда, а не что */
const SPAN = /^(?:минут|минуту|минуты|минутку|минутки|минуток|полминуты|часик|часок|часика|полчаса|полчасика|секунд|секунды|пн|вт|ср|чт|пт|сб|вс|втр|срд|чтв|птн|суб|вск|пон)$/
const RUBLES = /^(?:р|руб|рублей|рубля|тыс|тысяч|тысячи|тыщ|тыщи|косарь|косаря|косарей|к|долларов|баксов|евро)$/
const isMoney = (toks: readonly Tok[], ws: readonly string[], i: number) =>
  /^\d+(?:к|тыс|тыщ|р|руб|рублей)$/.test(ws[i]) || (/^\d{2,}$/.test(ws[i]) && RUBLES.test(ws[i + 1] ?? '')) || (/^\d{3,}$/.test(ws[i]) && (i + 1 === ws.length || toks[i + 1].kind === 'prep' || toks[i + 1].cut || toks[i + 1].kind === 'time'))
const COUNT = /^(?:экземпляр|экз$|штук|шт$|раз$|раза$|порци|мешк|мотк|рулон|листов$|листа$|кило|кг$|литр|метр)/
/** «п0лы», «кв@ртира», латинские буквы в русском слове — те же буквы */
const MASKS: Record<string, string> = { '0': 'о', '@': 'а', '3': 'з', '6': 'б', a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в', A: 'А', C: 'С', E: 'Е', O: 'О', P: 'Р', X: 'Х', Y: 'У', K: 'К', M: 'М', T: 'Т', H: 'Н', B: 'В' }
const unmask = (text: string) =>
  text.replace(/[\p{L}\p{N}@]+/gu, (w) => (/[а-яё]/i.test(w) && /[a-z\d@]/i.test(w) && !/^\d+[а-яё]+$/i.test(w) && !/[а-яё]\d+$/i.test(w) ? w.replace(/[a-zA-Z036@]/g, (c) => MASKS[c] ?? c) : w))

/** что стоит рядом с действием: предмет с предлогом или без; незнакомое слово на месте предмета — found: null */
type Group = { prep: string | null; found: Found | null; from: number; to: number; odd: boolean; part?: boolean; of?: boolean }
function groupsIn(toks: readonly Tok[], ws: readonly string[], from: number, to: number): Group[] {
  const out: Group[] = []
  let prep: string | null = null
  let odd = false
  let start = from
  for (let i = from; i < to; ) {
    const t = toks[i]
    // «отдать Серёге 3к», «скинуть сестре 3000»: число без предмета — деньги
    if (t.kind === 'num' && isMoney(toks, ws, i)) {
      const money = nounAt(['деньги'], 0)
      if (money) out.push({ prep, found: { ...money, mask: STRICT, to: i + 1 }, from: i, to: i + 1, odd: false })
      prep = null
      i++
      continue
    }
    if (t.w === 'и' || t.kind === 'time' || t.kind === 'light' || t.kind === 'num') {
      i++
      continue
    }
    const found = nounAt(ws, i) ?? mendNoun(ws, i)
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
      while (j < to && isAdj(ws[j]) && !nounAt(ws, j)) j++
      const next = j < to ? nounAt(ws, j) : null
      if (next && next.mask & ((1 << 1) | (1 << 7)) && !(found && found.to > i + 1)) {
        out.push({ prep, found: next, from: i, to: next.to, odd: false, part: true })
        prep = null
        i = next.to
        continue
      }
    }
    if (found) {
      // «на складе офиса», «ручка двери»: родительный сразу за словом — чьё оно, а не с чем делают
      const last = out[out.length - 1]
      if (!prep && last && last.to === i && !toks[i].cut && !(found.mask & ~((1 << 1) | (1 << 7))) && (last.prep || !last.found || last.found.mask & (OBJECT | INSTRUMENTAL))) {
        last.to = Math.min(found.to, to)
        i = found.to
        continue
      }
      out.push({ prep, found, from: prep ? start : i, to: Math.min(found.to, to), odd })
      prep = null
      odd = false
      i = found.to
      continue
    }
    // «досудебную претензию», «валютную выручку»: слова нет в словаре, но по окончанию и месту это «какая»
    if (isAdj(t.w) || (ADJ.test(t.w) && t.w.length > 5 && !lemmas(t.w).size && i + 1 < to && !toks[i + 1].cut && nounAt(ws, i + 1))) {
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

/** именительный, винительный или родительный: то, с чем делают. «Маме» и «тряпкой» — кому и чем */
const OBJECT = 0b001011001011
/** винительный и родительный: точно предмет действия */
const STRICT = 0b001010001010
const DATIVE_ONLY = 0b000100000100
const INSTRUMENTAL = 0b010000010000
const HOW = set(`изнутри снаружи внутри сверху снизу вручную вовремя заранее скопом наизусть насухо онлайн назад обратно домой вперед впервые вокруг рядом мимо насовсем навсегда нахуй нафиг наконец-то вдвоем втроем
  вчетвером побыстрее поскорей почаще потише получше никак кое-как как-нибудь чего-нибудь кого-нибудь куда-нибудь там-то вдруг вслух взаймы напрокат насквозь наугад впрок впритык вдоль поперек набело начисто дотла вдребезги чето чо шо хз ли ли-бо че`)
/** «аккуратно», «отдельно», «изнутри» — как, а не что */
const isHow = (w: string) => HOW.has(w) || (/[^аеиоу]о$/.test(w) && w.length > 5 && !nounAt([w], 0) && (lemmas(w.slice(0, -1) + 'ый').size > 0 || lemmas(w.slice(0, -1) + 'ий').size > 0))
/** незнакомое слово похоже на предмет действия, а не на «кому» и «чем» */
function looksObject(w: string): boolean {
  if (/^\d/.test(w) || w.length < 2 || /(?:ть|ти|чь)(?:ся|сь)?$/.test(w) || isHow(w)) return false
  const base = [...lemmas(w)]
  if (base.includes(w)) return !/(?:о|е|у|и)$/.test(w) || w.length > 4
  if (/(?:ами|ями|ом|ем|ой|ей|ам|ям|ах|ях|ому|ему|е)$/.test(w)) return false
  // «вехотку» — что, «другу» — кому: у слов на согласную «у» — дательный
  if (/[ую]$/.test(w)) return !base.length || base.some((l) => /[ая]$/.test(l))
  return true
}
const isGerund = (w: string) => /(?:ав|ив|ев|ыв|вши|вшись|ясь)$/.test(w) && !lemmas(w).size
const DATIVE_LIKE = /(?:е|у|ю|ам|ям|ому|ему|ой|ей)$/
/** остаются в словах человека, хотя плана не меняют: сколько и какой */
const KEEP = set('один одна одно одну два две три четыре пять шесть семь восемь девять десять пару несколько много нового новую новый новое новые новых весь вся всю все всех')
/** предмет словами человека, как написан: «Протереть старый комод», «Собрать соль и реагенты» */
function spoken(toks: readonly Tok[], ws: readonly string[], from: number, to: number): string | null {
  const out: string[] = []
  let head = false
  let solid = 0
  for (let i = from; i < to; i++) {
    const t = toks[i]
    if (t.cut && i > from && (head || out.length)) break
    // «оброс как леший», «пролился кефир», «постучав» — рассказ, а не предмет
    if (!t.kind && t.w !== 'и' && (isPast(t.w) || isGerund(t.w)) && !nounAt(ws, i)) {
      if (head) break
      return null
    }
    if (t.kind === 'time' || t.kind === 'light') {
      if (t.kind === 'time' && out.length) break
      if (KEEP.has(t.w)) out.push(t.raw)
      continue
    }
    if (t.w === 'и') {
      const next = i + 1 < to ? nounAt(ws, i + 1) : null
      if (head && i + 1 < to && (next ? next.mask & OBJECT : looksObject(ws[i + 1])) && !toks[i + 1].kind) {
        out.push(t.raw)
        continue
      }
      break
    }
    if (t.kind === 'prep' || CLAUSE.has(t.w) || (head && t.kind === 'num')) break
    const noun = nounAt(ws, i)
    if (t.kind !== 'num' && (noun || !isAdj(t.w))) {
      const object = noun ? noun.mask & OBJECT : looksObject(t.w)
      if (!head && !object) {
        // «сереге 3к», «маме цветы»: кому — до предмета
        if (noun ? noun.nouns.some(isAlive) : DATIVE_LIKE.test(t.w)) {
          out.length = 0
          i = (noun?.to ?? i + 1) - 1
          continue
        }
        return null
      }
      if (head && !object) break
      // за предметом — только чей он: «стенки аквариума», «кубик Рубика»
      if (head && toks[i - 1].w !== 'и' && !(noun ? noun.mask & STRICT : [...lemmas(t.w)].some((l) => l !== t.w) || /^\p{Lu}/u.test(t.raw))) break
      head = true
      const end = noun ? Math.min(noun.to, to) : i + 1
      for (; i < end; i++) out.push(toks[i].raw)
      i--
      solid = out.length
      continue
    }
    out.push(t.raw)
  }
  // «кусты скошенной травой»: прилагательное без своего слова — уже не предмет
  out.length = solid
  if (!head || out.length > 6 || out.some((w) => /\d\p{L}|\p{L}\d/u.test(w) && !/^\d+\p{L}{1,2}$/u.test(w))) return null
  const text = out.join(' ')
  // «Очки протереть»: заглавная была началом фразы, а не именем
  return /^\p{Lu}[^\p{Lu}]*$/u.test(out[0]) && toks[0].raw === out[0] ? text.charAt(0).toLowerCase() + text.slice(1) : text === text.toUpperCase() && text.length > 5 ? text.toLowerCase() : text
}
const LIVING = new Set(['собака', 'кошка', 'грызун', 'кролик', 'птица', 'рыбки', 'рептилия', 'скот', 'ребёнок', 'родные', 'друг', 'коллега', 'имя', 'врач', 'ветеринар', 'специалист', 'попутчик', 'вредители'])
const isAlive = (n: Noun) => n.classes.some((c) => LIVING.has(c))

/** падежи по порядку: какой форме верить, если слово читается несколькими */
const ORDER: Record<string, readonly number[]> = {
  '': [3, 9, 7, 1, 0, 6, 2, 8, 4, 10, 5, 11],
  к: [2, 8], ко: [2, 8], по: [2, 8, 3, 9, 5, 11], с: [4, 10, 1, 7], со: [4, 10, 1, 7], в: [3, 9, 5, 11], во: [3, 9, 5, 11], на: [3, 9, 5, 11],
  у: [1, 7], от: [1, 7], для: [1, 7], из: [1, 7], за: [4, 10, 3, 9], о: [5, 11], об: [5, 11], перед: [4, 10], про: [3, 9], до: [1, 7],
}
/** единственное или множественное сказал человек */
const pluralOf = (g: Group): boolean => {
  const mask = g.found!.mask
  if (g.of) return !(mask & (1 << 1))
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
const ON = /^(?:детская площадка|площадка|веранда|горка|соревнования|прогулка|подготовка|подготовительн|факультатив|электив|мойка|автомойка|биржа|техосмотр|сто$|то$|азс$|авторынок|барахолка|парковка|почта|рынок|ярмарка|каток|пляж|стадион|дача|дачу|выставка|концерт|экскурсия|рыбалка|охота|море|озеро|река|речка|набережная|фестиваль|матч|спектакль|балет|опера|стендап|пикник|шашлыки|батуты|аттракционы|кладбище|могила|могилка|йога|тренировка|пробежка|футбол|волейбол|баскетбол|теннис|бокс|танцы|пилатес|растяжка|стретчинг|кроссфит|фитнес|лыжи|плавание|курсы|секция|урок|работа|вокзал|служба|квест|хоккей|коньки|ролики|самбо|айкидо|карате|дзюдо|бадминтон|зумба|фермерский рынок|заправка|могила|маникюр|педикюр|стрижка|массаж|мастер-класс|день рождения|свадьба|вечеринка|корпоратив|праздник|участок|конный спорт|верховая езда|аквааэробика|скалодром|ипподром|склад)/
/** спорт, процедуры, занятия и события — «на йогу», «на маникюр», «на встречу»; места — «в салон», «в бассейн» */
const ON_WHAT = new Set(['спорт', 'процедура', 'обследование', 'анализы', 'прививка', 'лечение', 'курс', 'экзамен', 'предмет', 'событие', 'навык', 'встреча', 'соревнование'])
const IN = /^(?:бассейн|зал|спортзал|тренажёр|тренажер|качалк|фитнес-?клуб|фитнес-?зал|клуб|кружок|салон|барбершоп|студи|театр|кино|музей|поход|школа|автошкола|центр|солярий|баня|сауна|спа|парикмахерск|ногтев|стационар|больниц|санатори|лагер|гости|бар|паб|ресторан|кафе|цирк|зоопарк|аквапарк|парк|отпуск|солярий|скейтпарк)/
/** люди, которые в словаре стоят услугой или местом: «к барберу», «к нотариусу» */
const A_PERSON = /^(?:нотариус|судебные приставы|приставы|провайдер|оператор|диспетчер|мастер (?:маникюр|бров)[а-яё]*|барбер|бровист|маникюрша|татуировщик|лешмейкер)$/
const TO_WHOM = new Set(['врач', 'ветеринар', 'родные', 'друг', 'коллега', 'имя', 'специалист', 'ребёнок', 'попутчик'])
function whereTo(noun: Noun, plural: boolean, group: Group): string {
  const form = (c: number) => shown(formOf(noun, c + (plural ? 6 : 0)) ?? noun.name, noun)
  if (A_PERSON.test(noun.name) || (noun.classes.some((c) => TO_WHOM.has(c)) && !/клиника|ветеринарка|помощь$/.test(noun.name))) return `${/^(?:вс|мн)/.test(noun.name) ? 'ко' : 'к'} ${form(2)}`
  const on = !IN.test(noun.name) && (ON.test(noun.name) || noun.classes.some((c) => ON_WHAT.has(c)))
  const prep = group.prep === 'в' || group.prep === 'на' || group.prep === 'во' ? group.prep : on ? 'на' : 'в'
  return `${prep === 'в' && noun.name.startsWith('двор') ? 'во' : prep} ${form(3)}`
}

function fill(steps: string, noun: Noun, plural: boolean, group: Group, also: readonly { noun: Noun; plural: boolean; group: Group }[] = []): { steps: string[]; minutes: number[] } | null {
  const all = [{ noun, plural, group }, ...also]
  const g = also.length || plural || noun.gender === 'p' ? 3 : noun.gender === 'f' ? 1 : noun.gender === 'n' ? 2 : 0
  let whole = true
  const put = (name: string): string => {
    if (name.includes('|')) return name.split('|')[g] ?? ''
    if (name in PRONOUN) return PRONOUN[name][g]
    const own = all.map((x) => {
      const many = x.plural || x.noun.gender === 'p'
      if (name === 'куда') return whereTo(x.noun, many, x.group)
      const f = formOf(x.noun, CASE[name] + (many ? 6 : 0))
      if (f === null) whole = false
      return shown(f ?? '', x.noun)
    })
    return own.length < 2 ? own[0] : `${own.slice(0, -1).join(', ')} и ${own[own.length - 1]}`
  }
  const out = { steps: [] as string[], minutes: [] as number[] }
  for (const s of steps.split(';')) {
    const m = s.trim().match(/^(.*?) (\d+)$/)
    if (!m) return null
    const text = m[1].replace(/\{([^}]+)\}/g, (_, n: string) => put(n))
    // «со стоматологом», «со шкафом», «во Владимир»
    const said = text.replace(/(^|\s)с (?=[сзшж][бвгджзклмнпрстфхцчшщ])/giu, (all, a: string) => `${a}${all.trim() === 'С' ? 'Со' : 'со'} `).replace(/(^|\s)в (?=[вф][бвгджзклмнпрстфхцчшщ])/gu, '$1во ')
    out.steps.push(said.charAt(0).toUpperCase() + said.slice(1))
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
  сравнение:сравнить закрытие:закрыть открытие:открыть сдача:сдать пересдача:пересдать вынос:вынести утилизация:выбросить вызов:вызвать аренда:арендовать составление:составить заточка:заточить прополка:прополоть вакцинация:привить ревью:отревьюить ретушь:отретушировать переплет:переплести чинка:починить ремонт:починить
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
  корм:купить химия:купить хозтовар:купить канцтовар:купить медиа:посмотреть аудио:послушать курс:пройти книга:прочитать навык:заняться вакансия:найти недвижимость:найти пароль:сменить игра:поиграть настолка:поиграть поделка:сделать`
  .trim().split(/\s+/).map((p) => p.split(':') as [string, string])

// ───────────────────────────── опечатки ─────────────────────────────
/** одна ошибка: лишняя, пропущенная, не та буква или две соседние местами */
function near(a: string, b: string): boolean {
  if (a === b) return true
  const [s, l] = a.length <= b.length ? [a, b] : [b, a]
  if (l.length - s.length > 1) return false
  let i = 0
  while (i < s.length && s[i] === l[i]) i++
  if (s.length === l.length) return s.slice(i + 1) === l.slice(i + 1) || (s[i] === l[i + 1] && s[i + 1] === l[i] && s.slice(i + 2) === l.slice(i + 2))
  return s.slice(i) === l.slice(i + 1)
}
let verbList: Map<string, string[]> | undefined
/** «помытся», «пасадить», «забранировать» — действие с одной ошибкой; настоящее слово не трогаем */
function mendVerb(w: string): string | null {
  const { byWord } = actions()
  // «зделать», «здать» — самая частая ошибка
  const sz = /^з[бвгджзклмнпрстфхцчшщ]/.test(w) ? 'с' + w.slice(1) : /^с[бгджз]/.test(w) ? 'з' + w.slice(1) : null
  if (sz && byWord.has(sz)) return sz
  const soft = /тся$/.test(w) ? w.replace(/тся$/, 'ться') : /[аияеуы]т$/.test(w) ? w + 'ь' : null
  if (soft && byWord.has(soft)) return soft
  if (w.length < 6 || !/(?:т|ть|ти|чь|тся|ться|тьс|тс)$/.test(w) || lemmas(w).size) return null
  if (!verbList) {
    verbList = new Map()
    for (const v of byWord.keys()) {
      const same = verbList.get(v[0])
      if (same) same.push(v)
      else verbList.set(v[0], [v])
    }
  }
  const hits = (verbList.get(w[0]) ?? []).filter((v) => near(v, w))
  return hits.length === 1 ? hits[0] : null
}
/** предмет с одной ошибкой: «сабаку», «холодилник». Слово, которое есть в русском словаре, — не ошибка */
const mended = new Map<string, Found | null>()
function mendNoun(ws: readonly string[], at: number): Found | null {
  const w = ws[at]
  if (w.length < 5 || !/^[а-я]+$/.test(w) || lemmas(w).size) return null
  let hit: Found | null | undefined = mended.get(w)
  if (hit === undefined) {
    hit = null
    for (const [stem, list] of dictionary().byFirst) {
      if (stem[0] !== w[0] || stem.length > w.length + 1 || stem.length < 3 || w.length - stem.length > 5) continue
      for (const noun of list) {
        if (noun.words.length > 1) continue
        let mask = 0
        for (let f = 0; f < 12; f++) {
          const form = formOf(noun, f)
          // у короткого слова прощаем только гласную: «отчот» — отчёт, но «ревью» — не «речью»
          if (form && form.length > 4 && (w.length > 5 ? near(plain(form), w) : plain(form).replace(/[аеиоуыэюя]/g, '·') === w.replace(/[аеиоуыэюя]/g, '·'))) mask |= 1 << f
        }
        if (!mask) continue
        if (hit && (hit as Found).nouns[0].name !== noun.name) {
          mended.set(w, null)
          return null
        }
        const was = hit as Found | null
        hit = { nouns: [...(was?.nouns ?? []), noun], mask: (was?.mask ?? 0) | mask, to: 1 }
      }
    }
    if (mended.size > 500) mended.clear()
    mended.set(w, hit)
  }
  return hit && { ...hit, to: at + 1 }
}

// ───────────────────────────── сборка ─────────────────────────────
type Verb = { act: Act; from: number; to: number; weak: boolean }
const SHORT: Record<string, string> = { позв: 'позвонить', напис: 'написать', купит: 'купить', отпр: 'отправить', записатся: 'записаться' }
const GO = set('сгонять сбегать смотаться метнуться слетать скататься дойти заскочить зайти заехать съездить сходить пойти поехать')
/** все действия, которыми читается слово на этом месте (длинное написание важнее: «навести порядок») */
function actsAt(ws: readonly string[], i: number): Verb[] {
  const { byWord, forms, weak } = actions()
  const out: Verb[] = []
  const w = ws[i]
  let verbs = byWord.has(w) ? [w, ...(forms.get(w) ?? [])] : (forms.get(w) ?? (SHORT[w] ? [SHORT[w]] : []))
  if (!verbs.length) {
    const right = mendVerb(w)
    if (right) verbs = [right]
  }
  for (const v of verbs) {
    for (const act of byWord.get(v) ?? []) {
      const n = act.words.length
      let ok = i + n <= ws.length
      for (let k = 1; k < n && ok; k++) ok = act.words[k] === ws[i + k]
      if (ok) out.push({ act, from: i, to: i + n, weak: w !== v && weak.has(w) })
    }
  }
  // «сгонять за посылкой» — то же, что «сходить за»
  if (ws[i + 1] === 'за' && verbs.some((v) => GO.has(v))) {
    const act = byWord.get('сходить')?.find((a) => a.words[1] === 'за')
    if (act && !out.some((v) => v.act === act)) out.push({ act, from: i, to: i + 2, weak: false })
  }
  const long = Math.max(0, ...out.map((v) => v.to - v.from))
  return out.filter((v) => v.to - v.from === long)
}

function planFor(act: Act, groups: readonly Group[], first: number, ws: readonly string[]): Composed | null {
  const g = groups[first]
  const noun = pick(act.block, g)
  if (!noun) return null
  const many = (x: Group, n: Noun) => !(!(pluralOf(x) && n.words.some((w) => !w.ends || w.ends[6] !== '-')) && n.words.every((w) => !w.ends || w.ends[0] !== '-'))
  const also: { noun: Noun; plural: boolean; group: Group }[] = []
  for (let i = first + 1; i < groups.length && also.length < 5; i++) {
    const x = groups[i]
    const p = (!x.prep || x.prep === g.prep) && x.found && cases(x) & cases(g) && (ws[x.from - 1] === 'и' || (!g.prep && x.from === groups[i - 1].to && x.found.mask & OBJECT)) ? pick(act.block, x) : null
    if (!p || p.row !== noun.row || p.noun === noun.noun) break
    also.push({ noun: p.noun, plural: many(x, p.noun), group: x })
  }
  const filled = fill(noun.row.steps!, noun.noun, many(g, noun.noun), g, also)
  const verb = act.words.join(' ')
  return filled && { ...filled, verb, noun: noun.noun.name, core: coresOf(act, groups, g, ws, noun.noun) }
}
const SLANG = /^(?:забабахать|замутить|сварганить|состряпать|запилить|накатать|настрочить|накидать|набросать|забацать|сбацать|намутить|сообразить)$/
/** где это: дома, на кухне, в магазине — дело то же. «В фаре», «в мойке», «с балкона» — уже другое */
const HERE = set('помещение магазин организация недвижимость школа рабместо')
/** подробность, с которой дело остаётся собой: кому, с кем, чем, для чего, к чему, о чём, где дома */
function aside(x: Group, ws: readonly string[]): boolean {
  const is = (classes: ReadonlySet<string>) => !!x.found?.nouns.some((n) => n.classes.some((c) => classes.has(c)))
  if (!x.prep) return forWhom(x, ws) || (!!x.found && !(x.found.mask & OBJECT) && !!(x.found.mask & INSTRUMENTAL))
  if (x.found?.nouns.some(isAlive)) return x.prep !== 'по'
  if (/^(?:для|ради|к|ко|перед|после|до|без|о|об|обо|про|через|вместо|кроме)$/.test(x.prep)) return true
  const there = x.found ? x.found.mask & ((1 << 5) | (1 << 11)) : 0
  if (x.prep === 'на' && x.found && !there) return true
  if (x.prep === 'за' && /^(?:окном|домом|гаражом|забором|городом|дачей)$/.test(ws[x.to - 1])) return true
  return /^(?:в|во|на)$/.test(x.prep) && !!there && is(HERE)
}
/** то же дело короче: все слова → без прилагательных → без подробностей → предмет, как в словаре */
function coresOf(act: Act, groups: readonly Group[], g: Group | null, ws: readonly string[], noun?: Noun): string[] {
  // «забабахать макароны», «накидать смету»: в базе это «сделать»
  const verb = act.words.join(' ')
  const verbs = SLANG.test(verb) ? [verb, 'сделать', 'приготовить', 'сварить', 'составить', 'написать'] : [verb]
  const say = (x: Group, bare: boolean) => {
    const from = bare && x.found ? Math.max(x.from, x.found.to - (x === g && noun ? noun.words.length : x.found.nouns[0].words.length)) : x.from
    return [x.prep && !act.words.includes(x.prep) ? x.prep : '', ...ws.slice(from, x.to).filter((w) => w !== x.prep)].filter(Boolean).join(' ')
  }
  const main = groups.filter((x) => x === g || ws[x.from - 1] === 'и' || !aside(x, ws))
  const all = [groups, main].flatMap((list) => [false, true].flatMap((bare) => verbs.map((v) => [v, ...list.map((x) => say(x, bare))].join(' '))))
  // «фильтр пылесоса» — не «фильтр»: слово за предметом остаётся с ним
  if (g && noun && main.length === 1 && g.to === g.found!.to && !(g.prep && !act.words.includes(g.prep))) all.push(...verbs.map((v) => `${v} ${noun.name}`))
  return [...new Set(all)]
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

/** почему конструктор промолчал — для проверок и доводки (research/27-breakdown/batch13) */
let miss = ''
const no = (why: string) => {
  miss = why
  return null
}

const PAST_OR_THEY = /(?:л|ла|ло|ли)(?:ся|сь)?$|[еиаяую]т(?:ся)?$/
/** «там пролился кефир», «батя просил»: рассказ, а не второе дело */
const told = (w: string) =>
  !actions().byWord.has(w) && PAST_OR_THEY.test(w) && !mendVerb(w) && !(actions().forms.get(w) ?? []).some((v) => v === `${w}ть` || v === `${w.slice(0, -1)}оть`) // «удали», «прополи» — просьба, а не рассказ
/** за этими действиями второе — зачем звонить или о чём просить: дело одно */
const TALK = new Set(['позвонить', 'написать', 'поговорить', 'встретиться', 'ответить', 'сообщить', 'напомнить', 'обзвонить', 'согласовать', 'договориться', 'вызвать', 'пригласить'])
const ASK = set(`спросить узнать уточнить выяснить сказать попросить рассказать обсудить договориться признаться поздравить извиниться напомнить предупредить сообщить проверить отменить перенести вернуть попрощаться поблагодарить
  отпроситься пожаловаться записаться согласовать решить показать предложить`)
/** «научиться плавать», «попросить маму купить хлеб»: второе действие — часть первого */
const TAKES = set('научиться учиться научить попросить напомнить помочь уговорить упросить придумать планировать запланировать учить обучить помогать договориться решить')

/** все слова фразы написаны верно: ни одно не пришлось чинить */
export const spelled = (task: string) => {
  const wish = /(?:^|[^а-яё])бы?(?=[^а-яё]|$)/i.test(task) // «помыл бы дочу» — просьба, и «дочу» здесь не «дача»
  return tokens(task).every((t) => {
    if (t.kind) return true
    // «снят квартиру»: такая форма бывает, но просят не ею — действие с ошибкой
    if (actsAt([t.w], 0).length) return wish || !PAST_OR_THEY.test(t.w) || actions().byWord.has(t.w)
    return nounAt([t.w], 0) !== null || (lemmas(t.w).size > 0 && !mendVerb(t.w))
  })
}

export function composed(task: string): Composed | null {
  if (task.length > 140 || /[?]/.test(task)) return no('длинно или вопрос')
  const colon = task.match(/^[^:\d]{2,24}:\s+(.+)$/u)
  if (colon) return composed(colon[1])
  const toks = tokens(task)
  if (!toks.length || toks.length > 18) return no('пусто или длинно')
  const plan = read(toks)
  if (plan) return plan
  const why = miss
  const again = respell(task, toks)
  return (again && read(tokens(again))) || no(why)
}
const KEYS = Object.fromEntries([..."qwertyuiop[]asdfghjkl;'zxcvbnm,.`"].map((k, i) => [k, [...'йцукенгшщзхъфывапролджэячсмитьбюё'][i]]))
/** «сделатьуроки» — пробел потерялся; «rjhvbnm rjnf» — забыли сменить раскладку */
function respell(task: string, toks: readonly Tok[]): string | null {
  if (!/[а-яё]/i.test(task) && /[a-z]{3}/i.test(task)) {
    const said = [...task.toLowerCase()].map((c) => KEYS[c] ?? c).join('')
    return /[аеиоуыэюя]/.test(said) ? said : null
  }
  for (const t of toks) {
    if (t.kind || t.w.length < 9 || lemmas(t.w).size || !/^[а-я]+$/.test(t.w)) continue
    for (let i = 5; i <= t.w.length - 3; i++) {
      const left = t.w.slice(0, i)
      if (actions().byWord.has(left) && /(?:ть|ти|чь|ся)$/.test(left) && nounAt([t.w.slice(i)], 0)) return task.replace(t.raw, `${left} ${t.w.slice(i)}`)
    }
  }
  return null
}

/** «узнать, когда дадут воду», «выяснить, почему мигает», «уточнить у мастера, во сколько приедет»: дело — получить ответ */
const ASKING = set('узнать выяснить уточнить разузнать спросить поинтересоваться понять проверить посмотреть глянуть')
const QUESTION = set('когда где сколько почему зачем какой какая какое какие какую каким каких кто что чем кому куда откуда можно нужно надо есть нужен нужна нужны скока')
const CHOOSING = set('выбрать решить определиться придумать')
const plain4 = (verb: string, steps: readonly (readonly [string, number])[]): Composed => ({ steps: steps.map(([s]) => s), minutes: steps.map(([, m]) => m), verb, noun: '' })
function asks(ws: readonly string[], toks: readonly Tok[]): Composed | null {
  const at = firstWord(toks)
  if (at < 0) return null
  const verb = [ws[at], ...(actions().forms.get(ws[at]) ?? [])].find((v) => ASKING.has(v) || CHOOSING.has(v))
  if (!verb || told(ws[at])) return null
  // между действием и вопросом — только у кого спросить: «узнать у Оксаны, как прошёл собес»
  let i = at + 1
  if (/^(?:у|в|на|по|с)$/.test(ws[i] ?? '')) i += ws[i + 2] && !QUESTION.has(ws[i + 2]) && !toks[i + 2].cut && !toks[i + 2].kind ? 3 : 2
  const w = ws[i] ?? ''
  const li = ws[i + 1] === 'ли' ? 1 : -1
  const how = w === 'как' || w === 'во' || w === 'до' || w === 'со' || w === 'через' || w === 'на'
  if (!(QUESTION.has(w) || (how && (w === 'как' || /^(?:сколько|скольки|какой|какого|что)$/.test(ws[i + 1] ?? ''))) || li > 0)) return null
  // «посмотреть, что у нас с деньгами», «проверить, что взять» — тоже вопрос, но «проверить, есть ли штрафы» — про штрафы: у него своя рамка
  if (li > 0 && /^(?:нет|есть)$/.test(w)) return null
  if (CHOOSING.has(verb))
    return w === 'что' || w === 'какой' || w === 'какую' || w === 'какие' || w === 'куда' || w === 'где' || how
      ? plain4(verb, [['Записать три варианта, не больше', 2], ['Вычеркнуть тот, что нравится меньше всех', 1], ['Представить каждый из двух завтра утром', 1], ['Взять тот, от которого спокойнее, и больше не сравнивать', 1]])
      : null
  if (verb === 'понять') return null
  return plain4(verb, [['Записать вопрос одной фразой', 1], ['Решить, кто знает точно: сайт, приложение или человек', 1], ['Посмотреть или спросить', 5], ['Записать ответ и что теперь сделать', 1]])
}
/** «не жрать после шести», «перестать ругать себя»: дело — удержаться, и помогает не сила воли, а подготовка */
const KEEP_IN_MIND = /^(?:забы|забудь|пропусти|проспа|опозда|упусти|потеря|проеба|прозева|профука|просра|слить)/
const INNER = /^(?:руга|вини|жалова|дума|пережива|боять|волнова|нервнича|сравнива|злить|обижа|накручива|грузить|стыди|критик|загонять|бесить|зацикл)/
function avoids(ws: readonly string[], toks: readonly Tok[]): Composed | null {
  const at = ws.findIndex((w, i) => toks[i].kind !== 'time' && !(toks[i].kind === 'light' && w !== 'не') && !/^(?:начать|попробовать|постараться|решить)$/.test(w))
  if (at < 0) return null
  const verb = ws[at + 1] ?? ''
  const stop = /^(?:перестать|прекратить|хватит|бросить)$/.test(ws[at])
  if (!stop && ws[at] !== 'не') return null
  if (!/(?:ать|ять|ить|еть|уть|ыть|оть|ти|чь)(?:ся|сь)?$/.test(verb) || KEEP_IN_MIND.test(verb) || nounAt(ws, at + 1)) return null
  if (INNER.test(verb))
    return plain4(stop ? ws[at] : 'не', [['Поймать этот момент и сказать себе «стоп»', 1], ['Записать мысль на листок как есть', 2], ['Написать рядом, что ответить на это другу', 2], ['Сделать одно маленькое дело руками', 3]])
  return plain4(stop ? ws[at] : 'не', [['Записать правило одной строкой и повесить там, где сорвёшься', 1], ['Убрать с глаз то, что тянет', 2], ['Придумать, чем занять руки и голову вместо этого', 2], ['Отметить каждый раз, когда вышло, хотя бы галочкой', 1]])
}

function read(all: readonly Tok[]): Composed | null {
  let toks = all
  const words = all.map((t) => t.w)
  // «не забыть позвонить Рите»: дело — позвонить
  const keep = words.findIndex((w, i) => w === 'не' && /^забы(?:ть|вать|вай|вайте)$|^забудь(?:те)?$/.test(words[i + 1] ?? ''))
  if (keep >= 0 && all.length > keep + 2) return read([...all.slice(0, keep), { ...all[keep + 2], cut: false }, ...all.slice(keep + 3)])
  const answer = asks(words, all) ?? avoids(words, all)
  if (answer) return answer
  // причина и условие — не дело: «помыть кошку, а то пахнет», «позвонить маме, пока не забыла»
  const first = toks.findIndex((t) => !t.kind && actsAt([t.w], 0).length > 0)
  const cut = toks.findIndex((t, i) => i > 0 && i > first && CLAUSE.has(t.w) && t.kind !== 'time')
  if (cut > 0) toks = toks.slice(0, cut)
  if (!toks.length) return no('пусто')
  const ws = toks.map((t) => t.w)

  const found: Verb[][] = []
  for (let i = 0; i < ws.length; i++) {
    if (toks[i].kind === 'time' || toks[i].kind === 'prep') continue
    const vs = actsAt(ws, i)
    if (!vs.length) continue
    found.push(vs)
    i = vs[0].to - 1
  }
  // «заказ», «перевод», «уборка» — предмет, если рядом настоящее действие
  let strong = found.filter((vs) => vs.some((v) => !v.weak && /(?:ть|ти|чь)(?:ся|сь)?$/.test(v.act.words[0])))
  if (!strong.length) strong = found.filter((vs) => vs.some((v) => !v.weak))
  if (!strong.length) strong = found.slice(0, 1).filter((vs) => vs[0].from === firstWord(toks))
  if (strong.length > 1 && strong.some((vs) => !told(ws[vs[0].from]))) strong = strong.filter((vs) => !told(ws[vs[0].from]))
  const word = (vs: readonly Verb[]) => infinitive(ws[vs[0].from])
  // «пойти купить», «успеть сдать»: дело — последний глагол. «Сходить к врачу и купить лекарства» — два дела
  while (strong.length > 1 && LEADS.has(word(strong[0])) && !toks.slice(strong[0][0].to, strong[1][0].from).some((t) => t.w === 'и' || t.cut)) strong = strong.slice(1)
  if (strong.length) {
    const lost = ws.slice(0, strong[0][0].from).find((w, i) => !toks[i].kind && w.length > 5 && /(?:ать|ять|ить|еть|уть)(?:ся|сь)?$/.test(w) && !LEADS.has(w) && !actsAt(ws, i).length && !nounAt(ws, i))
    const seam = lost ? toks.findIndex((x, i) => i > 0 && i <= strong[0][0].from && i > ws.indexOf(lost) && (x.w === 'и' || x.cut)) : -1
    if (seam > 0) {
      // первое дело незнакомо, второе — да: первое идёт шагом, словами человека
      const said = toks.slice(0, seam).map((x) => x.raw).join(' ')
      const rest = seam <= 6 ? read(toks.slice(ws[seam] === 'и' ? seam + 1 : seam).map((x, i) => (i ? x : { ...x, cut: false }))) : null
      return rest ? { ...rest, say: undefined, core: undefined, steps: [said.charAt(0).toUpperCase() + said.slice(1), ...rest.steps], minutes: [10, ...rest.minutes] } : no(`глагол: ${lost}`)
    }
  }
  if (strong.length > 1) {
    const head = strong[0][0].act.block.head
    if (TAKES.has(word(strong[0])) || (TALK.has(head) && ws[strong[0][0].to] !== 'от' && strong.slice(1).every((vs) => ASK.has(verbOf(ws, vs))))) {
      const only = single(toks.slice(0, strong[1][0].from), ws.slice(0, strong[1][0].from), strong[0], TAKES.has(word(strong[0])))
      return only && { ...only, say: undefined }
    }
    return both(toks, ws, strong)
  }
  if (strong.length === 1) return single(toks, ws, strong[0])
  // чужой глагол (его в рамках нет) — не наше дело
  const odd = ws.find((w, i) => !toks[i].kind && /(?:ть|ти|чь)(?:ся|сь)?$/.test(w) && w.length > 3 && !nounAt(ws, i))
  if (odd) return no(`глагол: ${odd}`)
  return withoutVerb(toks, ws)
}
const firstWord = (toks: readonly Tok[]) => toks.findIndex((t) => t.kind !== 'light' && t.kind !== 'time' && t.kind !== 'num')
const verbOf = (ws: readonly string[], vs: readonly Verb[]) => vs[0].act.words[0] ?? ws[vs[0].from]
const infinitive = (w: string) => {
  const list = LEADS.has(w) || TAKES.has(w) ? [w] : (actions().forms.get(w) ?? [])
  return list.find((v) => LEADS.has(v) || TAKES.has(v)) ?? w
}

function single(toks: readonly Tok[], ws: readonly string[], verbs: readonly Verb[], alone = false): Composed | null {
  const at = verbs[0].from
  if (at > 0 && ws[at - 1] === 'не' && !/^забы/.test(ws[at])) return no('отрицание')
  if (ws[at + 1] === 'не' && /^(?:надо|нужно|буду|хочу|стоит|могу)$/.test(ws[at + 2] ?? '')) return no('отрицание')
  if (told(ws[at]) && !ws.includes('бы') && !ws.includes('б')) return no(`уже было: ${ws[at]}`)
  return withVerb(toks, ws, verbs, alone)
}

/** два дела в одной фразе: план первого, а второе — шагом, словами человека («Купить комод и собрать самому») */
function both(toks: readonly Tok[], ws: readonly string[], strong: readonly (readonly Verb[])[]): Composed | null {
  if (strong.length > 3) return no('много действий')
  const [a, b] = strong
  let at = b[0].from
  for (let i = b[0].from; i > a[0].to; i--) {
    if (ws[i] === 'и' || toks[i].cut) {
      at = i
      break
    }
  }
  const left = single(toks.slice(0, at), ws.slice(0, at), a)
  // «постирать и погладить рубашку»: предмет один на двоих
  const shared = left ?? (b[0].from - a[0].to <= 1 ? single([...toks.slice(0, a[0].to), ...toks.slice(b[0].to)], [...ws.slice(0, a[0].to), ...ws.slice(b[0].to)], a) : null)
  if (!shared) return no(`два действия: ${strong.map((v) => ws[v[0].from]).join('+')}: ${miss}`)
  const rest = { steps: [] as string[], minutes: [] as number[] }
  for (let k = 1; k < strong.length; k++) {
    const from = strong[k][0].from
    let to = k + 1 < strong.length ? strong[k + 1][0].from : toks.length
    for (let i = from + 1; i < to; i++) if (toks[i].cut) to = i
    while (to > from + 1 && (ws[to - 1] === 'и' || toks[to - 1].kind === 'light' || toks[to - 1].kind === 'prep' || CLAUSE.has(ws[to - 1]))) to--
    if (to - from > 8) return no('второе дело длинное')
    const verb = strong[k][0].act.words.join(' ')
    const after = toks.slice(strong[k][0].to, to).map((t) => t.raw)
    const own = single(toks.slice(from, to), ws.slice(from, to), strong[k].map((v) => ({ ...v, from: 0, to: v.to - from })))
    rest.steps.push([verb.charAt(0).toUpperCase() + verb.slice(1), ...after].join(' '))
    rest.minutes.push(own ? own.minutes.reduce((n, m) => n + m, 0) : 10)
  }
  return { ...shared, say: undefined, steps: [...shared.steps, ...rest.steps], minutes: [...shared.minutes, ...rest.minutes], rest }
}

/** «купить давление», «помыть отношение»: рукой берут вещь, а не понятие */
const THING = set('купить взять помыть протереть почистить постирать погладить оттереть собрать разобрать упаковать поднять повесить')
const isThing = (verbs: readonly Verb[]) => verbs.some((v) => THING.has(v.act.block.head) || THING.has(v.act.words[0]))
const ABSTRACT = /(?:ани|ени|ост|аци|изм|ств)(?:е|я|ю|и|ь|о|а|у|)$/
/** «проводку бы поставить вечером» → «поставить проводку» */
function straight(act: Act, toks: readonly Tok[], g: Group, from: number): string {
  // прилагательное между действием и предметом тоже важно: «лотерейный билет» — не «билет»
  const own = toks.slice(Math.min(g.from, from), g.to).filter((t) => t.w !== g.prep && t.kind !== 'time' && t.kind !== 'light').map((t) => t.raw)
  return [...act.words, g.prep && !act.words.includes(g.prep) ? g.prep : '', ...own].filter(Boolean).join(' ')
}

/** строка «*» под слова человека или «-», если предмета нет */
function anyPlan(act: Act, words: string | null, living: boolean, core?: string[]): Composed | null {
  const row = (words && anyRow(act.block, '*')) || (words ? undefined : anyRow(act.block, '-'))
  if (!row?.steps) return null
  const says = row.steps.includes('{слова}')
  // «свести баланс стенда»: предмет уже внутри действия, второй в шаги не вставить
  const last = act.words[act.words.length - 1]
  if (says && (!words || living || act.preps.length || (act.words.length > 1 && !PREPS.has(last) && nounAt([last], 0) !== null))) return null
  const steps: string[] = []
  const minutes: number[] = []
  for (const s of row.steps.split(';')) {
    const m = s.trim().match(/^(.*?) (\d+)$/)!
    const text = m[1].replaceAll('{слова}', words ?? '')
    steps.push(text.charAt(0).toUpperCase() + text.slice(1))
    minutes.push(Number(m[2]))
  }
  return { steps, minutes, verb: act.words.join(' '), noun: words ?? '', core }
}

function withVerb(toks: readonly Tok[], ws: readonly string[], said: readonly Verb[], alone: boolean): Composed | null {
  let verbs = said
  const { from, to } = verbs[0]
  // после знака — пояснение, если до него предмет уже назван
  let end = ws.length
  const holds = (gs: readonly Group[]) => gs.some((g) => g.found && !g.prep && g.found.mask & OBJECT)
  const was = holds(groupsIn(toks, ws, 0, from))
  for (let i = to; i < end; i++) if (toks[i].cut && (was || (i > to && holds(groupsIn(toks, ws, to, i))))) end = i
  // «купить молоко, хлеб и яйца»: за знаком — ещё предметы того же рода, а не пояснение
  const kin = (a: Group, b: Group) => !!a.found && !!b.found && a.found.nouns.some((n) => b.found!.nouns.some((m) => n.classes.some((c) => m.classes.includes(c))))
  const listed = end < ws.length && !was ? groupsIn(toks, ws, to, end).find((g) => g.found && !g.prep && g.found.mask & OBJECT) : undefined
  while (listed && end < ws.length) {
    let stop = end + 1
    while (stop < ws.length && !toks[stop].cut) stop++
    const more = groupsIn(toks, ws, end, stop)
    if (!more.length || more.length > 2 || !more.every((g) => !g.prep && !g.odd && g.found && g.found.mask & OBJECT && kin(g, listed))) break
    end = stop
  }
  const after = groupsIn(toks, ws, to, end)
  const near = after.some((g) => g.found && (g.prep ? verbs.some((v) => v.act.preps.includes(g.prep!)) : g.found.mask & STRICT || (from === 0 && g.found.mask & OBJECT)))
  // «словарные слова учить», «окна помыть»: предмет раньше действия
  const comma = toks.slice(0, from).findLastIndex((x) => x.cut)
  const close = near || comma < 1 ? [] : groupsIn(toks, ws, comma, from)
  const before = near ? [] : holds(close) ? close : groupsIn(toks, ws, 0, from)
  const groups = [...before, ...after]
  // «квиз в четверг — собрать команду», «розетка искрит, вызвать электрика»: слова до действия — о чём дело, прямыми словами его не заменить
  const lead = (g: Group) => toks.slice(0, from).some((t, i) => !t.kind && t.w !== 'и' && !(i >= g.from && i < g.to))
  let why = groups.length ? '' : `без предмета: ${ws.slice(from, to).join(' ')}`
  const instead = insteadOf(ws, from, to)
  if (instead) verbs = actsAt([instead], 0).map((v) => ({ ...v, from, to }))
  if (groups.length) {
    // «сходить на концерт Сплина, купить билет»: билет — туда, а не на поезд
    const ticket = ws.some((w) => SHOW.test(w)) ? groups.find((g) => g.found && /^билет(?:ы)?$/.test(g.found.nouns[0].name)) : undefined
    if (ticket) ticket.found = { ...ticket.found!, nouns: nounAt([ticket.found!.nouns[0].name, 'на', 'концерт'], 0)?.nouns ?? ticket.found!.nouns }
    // «вернуть Светке форму» — отдать взятое, а не нести в магазин
    if (verbs.some((v) => v.act.block.head === 'вернуть') && groups.some((g) => !g.prep && forWhom(g, ws)) && !groups.some((g) => g.found?.nouns.some((n) => n.classes.some((c) => OWED.has(c)))))
      verbs = actsAt(['отдать'], 0).map((v) => ({ ...v, from, to }))
    if (verbs.some((v) => v.act.block.head === 'отдать') && groups.some((g) => !g.prep && forWhom(g, ws)) && groups.some((g) => !g.prep && g.found && g.found.mask & OBJECT && g.found.nouns.every((n) => n.classes.some((c) => FILES.has(c)))))
      verbs = actsAt(['отправить'], 0).map((v) => ({ ...v, from, to }))
    const gives = verbs.some((v) => v.act.block.head === 'отдать')
    // «отдать сноуборд на заточку», «сдать куртку в ремонт» — мастерская, а не чужие руки
    const fix = verbs.some((v) => CARRY.has(v.act.words[0])) && ws.some((w, i) => i > 0 && FIXING.test(w) && /^(?:в|на)$/.test(ws[i - 1]))
    // «отдать соседу дрель» — кому, уже решено
    const hand = gives && !fix && !/^(?:по|пере)?дар/.test(ws[from]) && groups.some((g) => !g.prep && forWhom(g, ws)) && groups.some((g) => g.found && !g.prep && g.found.mask & OBJECT && !g.found.nouns.some((n) => isAlive(n) || n.name === 'дела' || n.classes.some((c) => OWED.has(c))))
    const special = fix ? 'отдать в ремонт' : hand ? 'отдать лично' : null
    if (special) {
      const words = spoken(toks, ws, to, end) ?? spoken(toks, ws, 0, from)
      const act = actions().byWord.get('отдать')!.find((a) => a.words.join(' ') === special)
      const plan = act && words ? anyPlan(act, words, false, coresOf(verbs[0].act, groups, null, ws)) : null
      if (plan) return plan
    }
    // «записать клиентку на мелирование»: записывает мастер, а не идёт сам
    if (/^запи(?:сать|шу|ши|шем|шите)$/.test(ws[from]) && groups.some((g) => g.prep && g.found?.nouns.some((n) => n.classes.some((c) => SIGN_UP.has(c)))) && groups.some((g) => !g.prep && !(g.found && g.found.nouns.some((n) => n.classes.some((c) => MINE.has(c)))))) return no(`кого записать: ${ws.slice(to).join(' ')}`)
    for (const v of verbs) {
      let { act } = v
      const at = objectOf(act, groups, to, ws)
      if (at < 0) {
        const g = groups.find((x) => !x.found)
        why ||= g ? `предмет: ${ws.slice(g.from, g.to).join(' ')}` : `место предмета: ${ws.slice(from, to).join(' ')}`
        continue
      }
      if (doubtful(groups, at)) return no(`неясно: ${ws.slice(groups[at].from, groups[at].to).join(' ')}`)
      // «обработать руки и стол»: второй предмет другого рода — своим шагом в конце
      const next = groups[at + 1]
      if (next && alsoThing(groups[at], next, ws, act) && pick(act.block, groups[at])?.row !== pick(act.block, next)?.row) {
        const one = groups.filter((x) => x !== next)
        const plan = planFor(act, one, at, ws)
        if (!plan) continue
        const own = planFor(act, [{ ...next, prep: groups[at].prep }], 0, ws)
        const said = [act.words.join(' '), ...toks.slice(next.from, next.to).map((x) => x.raw)].join(' ')
        const rest = { steps: [said.charAt(0).toUpperCase() + said.slice(1)], minutes: [own ? own.minutes.reduce((n, m) => n + m, 0) : 10] }
        return { ...plan, steps: [...plan.steps, ...rest.steps], minutes: [...plan.minutes, ...rest.minutes], rest }
      }
      const is = (classes: ReadonlySet<string>) => groups[at].found!.nouns.some((n) => n.classes.some((c) => classes.has(c)))
      // «сходить за хлебом» — купить, «сходить за посылкой» — забрать
      if (act.words[act.words.length - 1] === 'за' && is(SHOP)) act = actions().byWord.get('купить')![0]
      const plan = planFor(act, groups, at, ws)
      if (plan) return groups.length === 1 && !lead(groups[at]) ? { ...plan, say: straight(act, toks, groups[at], groups[at].from >= to ? to : 0) } : plan
      why = `рамка: ${act.words.join(' ')} + ${groups[at].found!.nouns.map((n) => n.classes.join('/')).join('|')}`
    }
  }
  // класса нет — действие само по себе: предмет словами человека
  // «подстричься», «пожаловаться» предмета в винительном не берут
  const closed = /(?:ся|сь)$/.test(ws[from]) && !verbs.some((v) => PREPS.has(v.act.words[v.act.words.length - 1]))
  const own = closed ? null : (spoken(toks, ws, to, end) ?? spoken(toks, ws, 0, from))
  const words = own && isThing(verbs) && ABSTRACT.test(own.split(' ').slice(-1)[0].toLowerCase()) ? null : own
  const living = groups.some((g) => !g.prep && g.found?.nouns.some(isAlive) && g.found.mask & OBJECT)
  const direct = !closed && groups.some((g) => !g.prep)
  // «засолить шкаф», «распечатать суп»: слова знакомые, а пара — нет
  const food = groups.map((g) => (!g.prep && g.found && g.found.mask & OBJECT ? g.found.nouns.some((n) => n.classes.some((c) => FOOD.has(c))) : null))
  if ((food.includes(false) && SALT.test(ws[from])) || (food.includes(true) && ON_PAPER.test(ws[from]))) return no('несовместимо')
  for (const { act } of verbs) {
    const core = coresOf(act, groups, null, ws)
    const plan = anyPlan(act, words ?? (act.preps.length && groups.some((g) => g.prep && act.preps.includes(g.prep)) ? 'это' : null), living, core) ?? (!direct || alone ? anyPlan(act, null, false, core) : null)
    if (plan) return words && groups.length === 1 && !groups[0].prep && !lead(groups[0]) ? { ...plan, say: `${act.words.join(' ')} ${words}` } : plan
  }
  return no(why || 'нет рамки')
}

const FOOD = set('продукт овощ фрукт мясо выпечка еда суп салат мясное быстрое каша гарнир паста сковородное заготовка')
const SALT = /^(?:за|по|под)?(?:сол[иею]|марин|кваси|квашу)/
const ON_PAPER = /^(?:рас|на|от)?(?:печат|скан)|^(?:скача|загрузи|опублик|переимен|запост)/
const FILES = set('файлы медиа аудио дизайн код контент')
const SHOW = /^(?:концерт|спектакл|театр|кино$|цирк|балет|мюзикл|матч|фестивал|выставк|музе[йея]|зоопарк|аквапарк|стендап|экскурси)/
/** слова рядом меняют само действие: «ящик не задвигается, посмотреть» — чинить, «поставить телефон на зарядку» — зарядить, «занести в таблицу» — внести */
function insteadOf(ws: readonly string[], from: number, to: number): string | null {
  const after = (prep: RegExp, what: RegExp) => ws.some((w, i) => i > 0 && what.test(w) && (prep.test(ws[i - 1]) || prep.test(ws[i - 2] ?? '')))
  const verb = ws.slice(from, to).join(' ')
  if (/^(?:посмотреть|глянуть|поглядеть|проверить|осмотреть|чекнуть|взглянуть)$/.test(verb) && ws.some((w, i) => BROKEN.test(w) || (ws[i - 1] === 'не' && WORKS.test(w)))) return 'починить'
  if (/^(?:поставить|ставить|воткнуть|кинуть)$/.test(verb) && after(/^на$/, /^зарядку$/)) return 'зарядить'
  if (/^(?:занести|заносить|забить|записать|добавить|вбить)$/.test(verb) && after(/^(?:в|во)$/, /^(?:каталог|таблиц[уы]|баз[уы]|реестр|журнал|эксель|excel|1с|црм|срм|crm)$/)) return 'внести'
  return null
}
const BROKEN = /^(?:барахл|глючит|скрип(?:ит|ят)|стуч(?:ит|ат)|сломал|сломан|заедает|заедают|заклинил|искрит|подтекает|протекает|течет|дребезжит|отвалил|шатается|шатаются|болтается|глохнет|троит|дымит|воняет|отошл[аои]|треснул)/
const WORKS = /^(?:работает|включается|выключается|задвигается|выдвигается|открывается|закрывается|греет|крутится|заводится|заряжается|морозит|сливает|горит|печатает|ловит|держит|крутит|отжимает|набирает|показывает)$/
const OWED = set('долг деньги платёж показания')
const SIGN_UP = set('процедура врач ветеринар школа курс спорт обследование')
const MINE = set('ребёнок родные собака кошка грызун кролик птица имя друг')
const CARRY = set('отдать сдать отнести отвезти вернуть нести везти отдавать сдавать')
const FIXING = /^(?:ремонт|починку|заточку|чистку|проявку|реставрацию|настройку|перетяжку|переделку|диагностику|полировку|перешив|замену)$/
const SHOP = set('продукт овощ фрукт мясо корм химия хозтовар алкоголь лекарство канцтовар косметика выпечка')
/** какой из предметов — тот, с которым делают: без предлога (не «кому» и не «чем») или с предлогом, который ставит действие */
/** «Светке», «маме» — кому, а не что */
const forWhom = (g: Group, ws: readonly string[]) => (g.found ? !(g.found.mask & OBJECT) && !!(g.found.mask & DATIVE_ONLY) && g.found.nouns.some(isAlive) : DATIVE_LIKE.test(ws[g.from]) && !looksObject(ws[g.from]))
function objectOf(act: Act, groups: readonly Group[], to: number, ws: readonly string[]): number {
  // «сходить за лекарствами для соседа»: предмет — слово сразу за «за»
  if (act.words.length > 1 && PREPS.has(act.words[act.words.length - 1])) return groups.findIndex((g) => g.found && !g.prep && ws1(g, to))
  if (act.preps.length) {
    const at = groups.findIndex((g) => g.prep && act.preps.includes(g.prep))
    // «написать маме в телеграм»: сначала тот, кому, — без предлога
    if (at >= 0 && !(act.both && groups.slice(0, at).some((g) => !g.prep))) return groups[at].found ? at : -1
    if (!act.both) return -1
  }
  const direct = groups.map((g, i) => [g, i] as const).filter(([g]) => !g.prep)
  // «насыпать курам зерна»: чья еда — важнее, чем сама еда
  if (FEED.has(act.words[0])) {
    const fed = direct.find(([g]) => g.found?.nouns.some((n) => n.classes.some((c) => PETS.has(c))))
    if (fed) return fed[1]
  }
  if (!direct.length || (!direct[0][0].found && !forWhom(direct[0][0], ws))) return -1
  // «купить маме цветы»: маме — кому, цветы — что
  const things = direct.filter(([g]) => g.found && g.found.mask & OBJECT)
  const isStudy = (g: Group) => g.found!.nouns.every((n) => n.classes.some((c) => STUDY.has(c)))
  const what = things.length > 1 && isStudy(things[0][0]) ? (things.find(([g]) => !isStudy(g)) ?? things[0]) : things[0]
  if (what) {
    // между действием и предметом — только «кому»; незнакомое слово раньше предмета — не угадываем
    return direct.slice(0, direct.indexOf(what)).every(([g]) => g.found || forWhom(g, ws)) ? what[1] : -1
  }
  // «помыть шваброй», «скинуть сестре 3000» — это чем и кому; «позвонить маме» — сам предмет действия
  if (direct.length > 1 && direct.some(([g]) => !g.found)) return -1
  if (!direct[0][0].found) return -1
  const { mask } = direct[0][0].found
  const verb = act.words[0]
  return (mask & DATIVE_ONLY && (WHO.has(verb) || WHO.has(act.block.head))) || (mask & INSTRUMENTAL && WITH_WHAT.has(verb)) ? direct[0][1] : -1
}
const ws1 = (g: Group, to: number) => g.from <= to + 1 && g.to > to
/** действие, у которого предмет стоит в дательном: кому */
const WHO = set(`позвонить написать помочь ответить сказать напомнить признаться рассказать объяснить сообщить насыпать дать налить показать отказать научиться посвятить доложить показаться
  подсыпать намекнуть пообещать отчитаться отписаться отзвониться`)
const FEED = set('насыпать дать налить подсыпать сыпать')
const PETS = set('собака кошка грызун кролик птица рыбки рептилия скот')
const WITH_WHAT = set('заняться заниматься пользоваться управлять поделиться обменяться гордиться увлечься намазаться помазаться накормить')

const cases = (g: Group) => (g.found!.mask | (g.found!.mask >> 6)) & 0x3f
/** через «и» — ещё один предмет, и он другого рода: одна рамка про оба не скажет */
const alsoThing = (g: Group, next: Group, ws: readonly string[], act?: Act) =>
  !!next.found && ws[next.from - 1] === 'и' && (g.prep === next.prep ? !!(cases(next) & cases(g)) : !!next.prep && !!act?.preps.includes(next.prep)) && !next.found.nouns.some((n) => n.classes.some((c) => g.found!.nouns.some((m) => m.classes.includes(c))))
/** рядом с предметом слово, которое меняет, что это: «карта памяти для дрона», «машина времени» */
function doubtful(groups: readonly Group[], at: number): boolean {
  const g = groups[at]
  const name = g.found!.nouns[0].name
  if (RISKY.has(name) && g.odd) return true
  const next = groups[at + 1]
  // незнакомое слово сразу за предметом без предлога: «ручка кресла» — о чём речь, не ясно
  if (next && !next.prep && !next.found && next.from === g.to && RISKY.has(name)) return true
  return false
}

function withoutVerb(toks: readonly Tok[], ws: readonly string[]): Composed | null {
  const start = firstWord(toks)
  if (start < 0) return no('без слов')
  const act = NOUN_ACTS[ws[start]]
  if (act && start + 1 < ws.length) {
    const verbs = actsAt([act], 0)
    const groups = groupsIn(toks, ws, start + 1, ws.length)
    for (const { act: a } of verbs) {
      // «запись к врачу» управляет предлогом, «мытьё посуды» — родительным
      const at = a.preps.length ? objectOf(a, groups, start + 1, ws) : groups.findIndex((g) => !g.prep)
      if (at !== 0 || !groups[at].found || doubtful(groups, at) || (groups[1] && alsoThing(groups[0], groups[1], ws))) continue
      // «мытьё посуды» — одной посуды, а не «посуды» во множественном
      groups[at].of = !groups[at].prep
      const plan = planFor(a, groups, at, ws)
      if (plan) return plan
    }
  }
  const groups = groupsIn(toks, ws, 0, ws.length)
  const g = groups[0]
  if (!g?.found) return no(`без глагола, предмет: ${g ? ws.slice(g.from, g.to).join(' ') : ''}`)
  const is = (x: Group, classes: ReadonlySet<string>) => !!x.found?.nouns.some((n) => n.classes.some((c) => classes.has(c)))
  // «туалетной бумаги нет», «порошок кончился»: купить
  const gone = groups[1]
  if (gone && !gone.prep && gone.from === g.to && !g.prep && is(g, SHOP) && GONE.test(ws[gone.from])) {
    for (const { act: a } of actsAt(['купить'], 0)) {
      const plan = planFor(a, groups, 0, ws)
      if (plan) return plan
    }
  }
  // «физика формулы на шпору», «алгебра самостоялка по корням»: предмет и тема. Есть само задание — дело в нём, нет — в предмете
  if (!g.prep && is(g, STUDY) && groups.length > 1) {
    const work = groups.find((x) => !x.prep && is(x, STUDY_WORK)) ?? g
    const noun = work.found!.nouns.find((n) => n.classes.some((c) => STUDY_WORK.has(c) || STUDY.has(c)))!
    for (const v of noun.classes.some((c) => STUDY_WORK.has(c)) ? USUAL.filter(([c]) => noun.classes.includes(c)).map(([, x]) => x) : ['заняться']) {
      for (const { act: a } of actsAt([v], 0)) {
        const got = frameFor(a.block, noun)
        const filled = got && fill(got.row.steps!, noun, pluralOf(work), work)
        if (filled) return { ...filled, verb: v, noun: noun.name }
      }
    }
  }
  if (doubtful(groups, 0) || (groups[1] && alsoThing(g, groups[1], ws))) return no(`неясно: ${g.found.nouns[0].name}`)
  // второй предмет без предлога — «военка конспект», «хлеб молоко»: что из них дело, не ясно
  if (groups.slice(1).some((x) => !x.prep && !(x.found && x.found.mask & 0b10000010))) return no(`без глагола, два предмета: ${groups.map((x) => ws.slice(x.from, x.to).join(' ')).join(' + ')}`)
  const way = g.prep === 'к' || g.prep === 'ко' || g.prep === 'в' || g.prep === 'во' || g.prep === 'на' ? ['сходить'] : g.prep === 'за' ? (g.found.nouns.some((n) => n.classes.some((c) => SHOP.has(c))) ? ['купить'] : ['забрать', 'купить']) : g.prep ? [] : null
  const hasTime = toks.some((t) => t.kind === 'time')
  for (const noun of g.found.nouns) {
    const usually = USUAL.filter(([c]) => noun.classes.includes(c)).map(([, v]) => v)
    // «хлеб», «яйца» одним словом — список покупок, а не готовка
    const usual = way ?? (groups.length === 1 && noun.classes.includes('продукт') ? ['купить', ...usually] : usually)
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
  return no(`без глагола, класс: ${g.found.nouns.map((n) => n.classes.join('/')).join('|')}`)
}

const GONE = /^(?:нет|нету|кончил(?:ся|ась|ось|ись)|закончил(?:ся|ась|ось|ись)|заканчива(?:ется|ются)|кончается|кончаются)$/
const STUDY = set('предмет навык')
const STUDY_WORK = set('работа_письм задание конспект экзамен наизусть рабдок')

/** для проверок: все предметы и рамки как есть */
const NOTHING = set('это этот эту эти то все всё его ее её их чтото чтонибудь коечто что-то что-нибудь кое-что чего-нибудь чего-то куда-нибудь куда-то кому-нибудь кому-то что ли')
/**
 * «помыть», «надо купить завтра», «сдать бы это»: действие названо, а предмет — нет. Первым — само действие, за ним названия того
 * же действия с тем же управлением («вымыть» → «помыть»). Предмет есть, действие уже случилось («купил») или незнакомо — null
 */
export function bareAction(task: string): string[] | null {
  const all = tokens(task)
  const toks = all.filter((t) => t.kind !== 'time' && t.kind !== 'light' && !NOTHING.has(t.w))
  const ws = toks.map((t) => t.w)
  const found = ws.length ? actsAt(ws, 0).filter((v) => !v.weak) : []
  if (!found.length || found[0].to !== ws.length || (told(ws[0]) && !all.some((t) => t.w === 'бы' || t.w === 'б'))) return null
  const names = found.map((v) => v.act.words.join(' '))
  for (const { act } of found) {
    const head = actions().byWord.get(act.block.head.split(' ')[0])?.find((a) => a.block === act.block && a.words.join(' ') === act.block.head)
    if (head && head.preps.join() === act.preps.join()) names.push(act.block.head)
  }
  return [...new Set(names)]
}

export const INSIDE = {
  dictionary, actions, rowsOf, frameFor, formOf, fill, whereTo, isAlive, nounAt,
  why(task: string): string {
    miss = ''
    return composed(task) ? '' : miss
  },
}
