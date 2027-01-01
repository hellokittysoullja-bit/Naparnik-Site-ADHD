import { KINDS_LIVE } from './frames-live'
import { FRAME_FILES, framesOf } from './frame-store'
import { DETAILS_NEW, KINDS_NEW, SAME_ACTS } from './frames-new'
import { FRAME_BANS } from './frame-bans'
import { CHANGES, DETAILS, KINDS, PLAIN_ADJ, SHIFT_ADJ } from './frame-details'
import { GROUPS } from './frame-groups'
import { isFiller } from './breakdown-match'
import { NOUN_CLASSES, NOUN_ENDINGS, NOUN_WORDS, NOUN_WORDS_LIVE } from './nouns-pack'
import { bareQuestion, questionPlan } from './questions'
import { lemmas } from './russian-words'
import { trimmed } from './trim'
import { VERB_FORMS_LIVE, VERB_FORMS_PACK } from './verbs-pack'
import { isInfinitive, isPast } from '@/lib/infinitive'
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
/** loose — план дала строка «любой предмет» (* или ?) или действие само по себе, а место осталось незнакомым («переехать в Краснодар»): точнее может оказаться строка со словами из живых фраз (knownPlan) */
/** bare — рамки плана нет, но дело может стоять в базе готовым (core): «умыться и почистить зубы». booked — уже назначено: «стоматолог в среду» */
export type Composed = { steps: string[]; minutes: number[]; verb: string; noun: string; say?: string; bare?: true; booked?: true; /** при слове стоит незнакомое прилагательное, которое может менять дело */ unsure?: true; loose?: true; /** строка про весь род предмета, а не про него самого */ kind?: true } & Core
/**
 * core — то же дело короче, от полных слов к голым: «сварить яйца для салата» → «сварить яйца». Есть такое в базе — её план точнее рамки.
 * Отбрасывается только то, что дела не меняет (`aside`): «слив в мойке» — не «слив», «мастер по ногтям» — не «мастер».
 * rest — остальные дела фразы шагами, словами человека: before — без чего первое не начать («позвонить сантехнику»), after — что потом
 */
type Core = { core?: string[]; rest?: Rest; extras?: Extra[] }

/**
 * Второй заход (01.01): планы и слова из живых фраз людей (frames-rows-e.ts, research/27-breakdown/live-01-01). Первый раз фраза
 * читается без них, поэтому всё, что база понимала раньше, она понимает так же слово в слово; плана нет — читаем ещё раз, уже с ними
 * (knownPlan в breakdown-base.ts). Словари у заходов свои
 */
let wide = false
export function widely<T>(read: () => T): T {
  const was = wide
  wide = true
  try {
    return read()
  } finally {
    wide = was
  }
}
const pass = () => (wide ? 1 : 0)
type Own = { step: string; minutes: number; does: readonly string[]; what: readonly string[] }
export type Rest = { before: readonly Own[]; after: readonly Own[] }
/** второе дело, которое в плане первого названо другими словами: «вымыть морозилку» — «протереть внутреннюю поверхность» */
const ALREADY: Readonly<Record<string, RegExp>> = {
  вымыть: /^(?:протереть|помыть|промыть) (?:внутр|полк|стен)/, помыть: /^(?:протереть|помыть|промыть) (?:внутр|полк|стен)/, выпотрошить: /внутренност/, потрошить: /внутренност/,
  вызвать: /^(?:позвонить|вызвать|найти (?:номер|служб|мастер|сантехник|электрик))/,
}
const WASHED = /^(?:помыть|вымыть|протереть|промыть|почистить)(?= |$)/
/** план первого дела вместе с остальными. То, что в нём уже есть («выбросить старое»), вторым шагом не повторяется */
export function withRest<P extends { steps: readonly string[]; minutes?: readonly number[] }>(plan: P, rest: Rest): P {
  const has = (o: Own) =>
    plan.steps.some((s) => {
      const said = plain(s.replace(/«[^»]*»/g, ''))
      return ALREADY[plain(o.step.split(' ')[0])]?.test(said) || ((said.match(/[а-я]+(?:ть|ти|чь)(?=[^а-я]|$)/g) ?? []).some((v) => o.does.includes(v)) && (!o.what.length || o.what.some((w) => said.includes(w))))
    })
  const [before, after] = [rest.before, rest.after].map((list) => list.filter((o) => !has(o)))
  // «разморозить морозилку и помыть полки»: моют, пока она не включена
  const off = after.length > 0 && after.every((o) => WASHED.test(plain(o.step))) && /^(?:Включить|Подключить) /.test(plan.steps[plan.steps.length - 1]) ? 1 : 0
  // «оформить пенсию, сходить в СФР с трудовой»: идут, когда бумаги собраны, — перед «Подать заявление»
  const there = before.length === 1 && GOES.test(before[0].step) ? plan.steps.findIndex((s, i) => i > 0 && /^(?:Подать|Сдать|Отнести|Отдать|Прийти|Подойти) /.test(s)) : -1
  const put = <T,>(first: readonly T[], own: readonly T[], last: readonly T[]) =>
    there > 0 ? [...own.slice(0, there), ...first, ...own.slice(there), ...last] : [...first, ...own.slice(0, own.length - off), ...last, ...own.slice(own.length - off)]
  return {
    ...plan,
    steps: put(before.map((o) => o.step), plan.steps, after.map((o) => o.step)),
    ...(plan.minutes ? { minutes: put(before.map((o) => o.minutes), plan.minutes, after.map((o) => o.minutes)) } : {}),
  }
}
const GOES = /^(?:Сходить|Съездить|Зайти|Заехать|Поехать|Пойти) (?:в|во|на|к|ко) /
/** подробность словами человека: raw — как сказано, stem — по чему узнать её в шаге, food — то же кушанье в винительном */
export type Extra = { raw: string; stem: string; food?: string; apart?: true }
const COOKS = /^(?:Тушить|Варить|Жарить|Запекать|Готовить|Накрыть|Посолить|Выпекать|Поставить|Довести|Обжарить|Прогреть)(?= |$)/
/** «капуста с сосисками», «картошка с грибами»: второе кушанье — своим шагом, перед тем как всё дойдёт */
function withFood(plan: { steps: readonly string[]; minutes?: readonly number[] }, extras: readonly Extra[]): { steps: string[]; minutes: number[] | null } {
  const steps = [...plan.steps]
  const minutes = plan.minutes ? [...plan.minutes] : null
  const more = extras.filter((x) => x.food && !steps.some((s) => plain(s).includes(x.stem)))
  // «пюре с котлетами»: котлеты жарят отдельно, пока варится пюре
  const meat = more.filter((x) => x.apart).map((x) => x.food!)
  if (meat.length) {
    steps.splice(steps.length - 1, 0, `Пожарить или разогреть ${meat.join(' и ')}`)
    minutes?.splice(minutes.length - 1, 0, 12)
  }
  const food = more.filter((x) => !x.apart).map((x) => x.food!)
  if (!food.length) return { steps, minutes }
  let at = steps.length - 1
  for (let i = steps.length - 1; i > 0; i--)
    if (COOKS.test(steps[i])) {
      at = i
      break
    }
  steps.splice(at, 0, `Добавить ${food.join(' и ')}`)
  minutes?.splice(at, 0, 2)
  return { steps, minutes }
}
/** готовый план базы написан без подробностей фразы: «на водном камне», «с грибами». Подробность встаёт в тот шаг, где само дело, еда — своим шагом */
export function withExtras<P extends { steps: readonly string[]; minutes?: readonly number[] }>(plan: P, made: { verb: string; noun: string; extras?: readonly Extra[] }, core: string): P {
  const own = (made.extras ?? []).filter((x) => !plain(core).includes(x.stem) && !plan.steps.some((s) => plain(s).includes(x.stem))).slice(0, 2)
  if (!own.length) return plan
  const { steps, minutes } = withFood(plan, own)
  const said = own.filter((x) => !x.food).map((x) => x.raw).join(' ')
  const stem = stemOf(plain(made.noun.split(' ')[0]))
  const verb = made.verb.split(' ')[0]
  const blocks = new Set((actions().byWord.get(verb) ?? []).map((a) => a.block))
  if (said && said.length <= 40 && stem) {
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i]
      if (s.length + said.length > 90 || !(actions().byWord.get(plain(s.split(' ')[0])) ?? []).some((a) => blocks.has(a.block))) continue
      const m = plain(s).match(new RegExp(`(?<=^[а-я-]+ (?:[а-я-]+ )?)${stem}[а-я-]*(?= и | с |,|$)`))
      if (!m) continue
      const end = m.index! + m[0].length
      steps[i] = `${s.slice(0, end)} ${said}${s.slice(end)}`
      break
    }
  }
  return { ...plan, steps, ...(minutes ? { minutes } : {}) }
}

/** план «Помыть кота» для «помыть кошку» и «привить питомца» для «прививки собаке»: в шагах — слово человека, в том же падеже */
const PET_WORD = /(?:^|[^а-я])(?:кот|кош|кис|соба|псу?|пес|щен|питом|крол|хомя|крыс|попуг)/
const HIS: Readonly<Record<string, string>> = { его: 'её', ему: 'ей', него: 'неё', нему: 'ней', ним: 'ней', нем: 'ней' }
const HERS: Readonly<Record<string, string>> = { ее: 'его', нее: 'него', ней: 'ним' }
const GENITIVE_AFTER = new Set(['у', 'от', 'для', 'без', 'до', 'из', 'с', 'около', 'возле', 'после', 'против', 'вокруг', 'вместо'])
export function petWords<P extends { steps: readonly string[] }>(task: string, plan: P): P {
  if (!PET_WORD.test(plain(task)) || !plan.steps.some((s) => PET_WORD.test(plain(s)))) return plan
  const ws = plain(task).match(/[а-я-]+/g) ?? []
  const pets = (n: Noun) => n.classes.some((c) => PETS.has(c))
  const said = ws.map((w) => nounAt([w], 0)?.nouns.find(pets)).filter((n): n is Noun => !!n)
  const mine = said[0]
  if (!mine || said.length > 1 || mine.name === 'питомец' || mine.words.length > 1) return plan
  const kind = mine.classes.find((c) => PETS.has(c))
  const steps: string[] = []
  for (const s of plan.steps) {
    let seen: Noun | null = null
    let bad = false
    let prev = ''
    const next = s.replace(/[а-яё-]+/giu, (raw) => {
      const w = plain(raw)
      const before = prev
      prev = w
      if (seen && seen.gender !== mine.gender && !bad) {
        const swap = (seen.gender === 'f' ? HERS : HIS)[w]
        if (swap) return swap
        if (/^он[а]?$/.test(w)) bad = true
        // другой предмет того же рода: «взять полотенце и положить на него» — это уже не о питомце
        const other = nounAt([w], 0)
        const kin = other?.nouns.some((n) => !pets(n) && (n.gender === seen!.gender || (n.gender === 'n' && seen!.gender === 'm')))
        if (kin) seen = null
      }
      const found = nounAt([w], 0)
      const theirs = found?.nouns.find((n) => n.words.length === 1 && (n.name === 'питомец' || n.classes.includes(kind!)))
      if (!found || !theirs || theirs === mine) return raw
      const many = !!(found.mask >> 6) && !(found.mask & 0x3f)
      const m = many ? found.mask >> 6 : found.mask & 0x3f
      // «шерсть кота» и «у кота» — родительный, «погладить кота» — винительный
      const verb = INFINITIVE.test(before) && (actions().byWord.has(before) || !nounAt([before], 0))
      const genitive = GENITIVE_AFTER.has(before) || (before !== '' && !verb && !PREPS.has(before) && !/^(?:и|или|нового?|[а-я]+[ое])$/.test(before))
      const at = m & (1 << 1) && m & (1 << 3) ? (genitive ? 1 : 3) : [0, 1, 2, 3, 4, 5].find((i) => m & (1 << i))
      const form = at === undefined ? null : formOf(mine, at + (many ? 6 : 0))
      if (!form || isAdj(before)) {
        bad = true
        return raw
      }
      seen = theirs
      return /^[А-ЯЁ]/.test(raw) ? form.charAt(0).toUpperCase() + form.slice(1) : form
    })
    // «чтобы он расслабился»: слово сказуемого пришлось бы менять тоже — такой план остаётся как есть
    if (bad) return plan
    steps.push(next)
  }
  return { ...plan, steps }
}

/** «англ 20 минут», «рисовать полчаса», «убраться за 15 минут»: сколько — сказал сам человек */
const HOURS: Readonly<Record<string, number>> = { полчаса: 30, полчасика: 30, 'пол часа': 30, час: 60, часик: 60, часок: 60, 'полтора часа': 90, 'два часа': 120, '2 часа': 120, 'три часа': 180, '3 часа': 180, '1 час': 60, 'один час': 60 }
const TENS: Readonly<Record<string, number>> = { пять: 5, десять: 10, пятнадцать: 15, двадцать: 20, 'двадцать пять': 25, тридцать: 30, сорок: 40, 'сорок пять': 45, пятьдесят: 50 }
const SPENT = new RegExp(`(?:^|[^а-яё-])(${Object.keys(HOURS).join('|')}|(?:(\\d{1,3})|(${Object.keys(TENS).sort((a, b) => b.length - a.length).join('|')}))\\s?(?:минут(?:ку|ок|ы|у)?|мин))(?![а-яё])`)
const NOT_SPENT = /(?:^|[^а-яё])(?:через|в|во|до|после|к|около|назад|кажды[ей]|каждую|раз в|спустя|с|со|осталось|опозда\S*)\s*$/
const named = (n: number) =>
  n === 30 ? 'полчаса' : n === 60 ? 'час' : n === 90 ? 'полтора часа' : n === 120 ? 'два часа' : n === 180 ? 'три часа' : `${n} ${n % 10 === 1 && n !== 11 ? 'минуту' : n % 10 > 1 && n % 10 < 5 && (n < 10 || n > 20) ? 'минуты' : 'минут'}`
/** «презентация за вечер», «разобрать гараж за выходные»: срок больше трёх часов таймером не меряют, но план обязан в него влезть (01.01):
 *  «написать курсач за ночь» отвечало шагом «собрать литературу» на 21 час */
const WITHIN: readonly (readonly [RegExp, number])[] = [
  [/(?:^|[^а-яё-])(?:за (?:одну |эту |всю )?ночь|к утру|до утра)(?![а-яё])/, 420],
  [/(?:^|[^а-яё-])за (?:один |этот )?вечер(?![а-яё])/, 240],
  [/(?:^|[^а-яё-])за (?:один |этот )?день(?![а-яё])(?! до)/, 540],
  [/(?:^|[^а-яё-])за (?:эти |одни )?выходные(?![а-яё])/, 900],
]
/** сохнет, стынет, растёт — от срока быстрее не станет */
const OWN_PACE = /(?:высох|застыт|застыв|насто(?:ять|ится)|остыт|мариноват|пропита|подойти тест|врач|клиник)/i
const even = (m: number) => (m < 10 ? Math.max(1, Math.round(m)) : m < 60 ? Math.round(m / 5) * 5 : Math.round(m / 15) * 15)
function within<P extends { steps: readonly string[]; minutes?: readonly number[] }>(said: string, plan: P): P {
  const limit = WITHIN.find(([re]) => re.test(said))?.[1]
  const all = plan.minutes?.reduce((sum, x) => sum + x, 0) ?? 0
  if (!limit || all <= limit || plan.steps.some((s) => OWN_PACE.test(s))) return plan
  return { ...plan, minutes: plan.minutes!.map((x) => even((x * limit) / all)) }
}
export function timeBox<P extends { steps: readonly string[]; minutes?: readonly number[] }>(task: string, full: P): P {
  const said = plain(task)
  const plan = within(said, full)
  const m = said.match(SPENT)
  if (!m || !plan.minutes?.length || NOT_SPENT.test(said.slice(0, m.index! + 1)) || /^\s*(?:назад|до |дня|ночи|утра)/.test(said.slice(m.index! + m[0].length))) return plan
  const n = m[2] ? Number(m[2]) : m[3] ? TENS[m[3]] : HOURS[m[1]]
  if (!n || n < 3 || n > 180) return plan
  const words = said.match(/[а-я-]+/g) ?? []
  const verb = words.find((w) => actions().byWord.has(w) || actions().forms.has(w)) ?? composed(task)?.verb
  const head = verb && mainAct(actions().byWord.get(verb) ?? actions().byWord.get(actions().forms.get(verb)![0]))?.block.head
  if (verb && !/^(?:уход|учёба|сад)$/.test(kindOf(head ?? '')) && !LONG_ONES.test(verb)) return plan
  const most = Math.max(...plan.minutes)
  if (most > 240 && !(verb && LONG_ONES.test(verb))) return plan
  const all = plan.minutes.reduce((sum, x) => sum + x, 0)
  const steps = [...plan.steps]
  // один шаг и есть всё дело — столько он и длится; шагов много — уложиться в срок всем вместе
  const main = most * 2 >= all
  const at = main ? plan.minutes.indexOf(most) : 0
  const minutes = plan.minutes.map((x, i) => (main ? (i === at ? n : x) : all > n ? Math.max(1, Math.round((x * n) / all)) : x))
  const clock = steps.findIndex((s) => /(?:таймер|будильник)/i.test(s))
  if (clock >= 0) steps[clock] = steps[clock].replace(/(таймер|будильник)( на)? (?:\d+|[а-я]+(?:надцать|дцать|сять)|пять|полчаса|час|нужное время)(?: минут[ыу]?)?/i, `$1 на ${named(n)}`)
  else {
    steps.splice(at, 0, `Поставить таймер на ${named(n)}`)
    minutes.splice(at, 0, 1)
  }
  return { ...plan, steps, minutes }
}
/** их меряют временем: «читать полчаса», «гулять час» */
const LONG_ONES = /^(?:по|про)?(?:чит|рис|писа|игра|гуля|заня|заним|трен|медит|танц|лежа|спа|отдох|учи|зубри|убира|убра|вяз|шить|лепи|пе[тв]ь|петь|вспомин|слуша|смотре|мечта|раст[яи]|бега|плава|ката|ходи|прыга|кача|молча|дыша|разб[ои]р|реш)/

// ───────────────────────────── предметы ─────────────────────────────
/** flat — начало слова строчными и без «ё»; masks — окончание → в каких падежах оно стоит: искать перебором двенадцати окончаний было две трети всего времени поиска */
type Word = { show: string; flat: string; ends: readonly string[] | null; masks: ReadonlyMap<string, number> | null }
type Noun = { words: Word[]; gender: 'm' | 'f' | 'n' | 'p'; classes: string[]; name: string }
/** слово фразы, прочитанное предметом: какие это предметы (одинаковое слово бывает разным) и в каких падежах стоит */
/** spare — главное слово составного названия, у которого своих строк мало: «соседи сверху» → «соседи». Идёт в дело, когда у самого
 *  названия строки нет */
type Found = { nouns: Noun[]; mask: number; to: number; spare?: Noun[] }

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const ALL = 0xfff
type Nouns = { byFirst: Map<string, Noun[]>; ends: (readonly string[])[] }
let tails: { ends: readonly string[]; masks: ReadonlyMap<string, number> }[] | undefined
function endings() {
  return (tails ??= NOUN_ENDINGS.split('|').map((row) => {
    const ends = row.split(',')
    const masks = new Map<string, number>()
    const mark = (end: string, form: number) => masks.set(end, (masks.get(end) ?? 0) | (1 << form))
    ends.forEach((e, i) => e !== '-' && mark(plain(e), i))
    // «в шкафу» и «о шкафе», «на полу» и «в поле»: у предложного две формы, в словаре — одна
    if (ends[5] === ends[2] && /у$/.test(ends[5])) mark(plain(ends[5]).replace(/у$/, 'е'), 5)
    return { ends, masks }
  }))
}
const nouns: Nouns[] = []
function dictionary(): Nouns {
  if (nouns[pass()]) return nouns[pass()]
  const classes = NOUN_CLASSES.split(' ')
  const forms = endings()
  const ends = forms.map((e) => e.ends)
  // второй заход знает те же слова и ещё свои
  const byFirst = new Map<string, Noun[]>(wide && nouns[0] ? [...nouns[0].byFirst].map(([k, v]): [string, Noun[]] => [k, [...v]]) : [])
  for (const row of (!wide ? NOUN_WORDS : nouns[0] ? NOUN_WORDS_LIVE : `${NOUN_WORDS};${NOUN_WORDS_LIVE}`).split(';')) {
    const at = row.lastIndexOf(':')
    const tail = row.slice(at + 1)
    const words = row.slice(0, at).split(' ').map((w): Word => {
      const t = w.indexOf('~')
      if (t < 0) return { show: w, flat: plain(w), ends: null, masks: null }
      return { show: w.slice(0, t), flat: plain(w.slice(0, t)), ...forms[parseInt(w.slice(t + 1), 36)] }
    })
    const gender = tail[0].toLowerCase() as Noun['gender']
    const noun: Noun = { words, gender, classes: tail.slice(2).split(',').map((c) => classes[parseInt(c, 36)]), name: '' }
    noun.name = plain(formOf(noun, gender === 'p' ? 6 : 0) ?? row.slice(0, at))
    const key = words[0].flat
    const same = byFirst.get(key)
    if (same) same.push(noun)
    else byFirst.set(key, [noun])
  }
  return (nouns[pass()] = { byFirst, ends })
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
  if (!word.masks) return word.flat === w ? ALL : 0
  return w.startsWith(word.flat) ? (word.masks.get(w.slice(word.flat.length)) ?? 0) : 0
}

/** предмет, который начинается с этого слова фразы; длинное название важнее («стиральная машина» — не «машина») */
/**
 * «маму в больницу» — предмет своей строки («отвезти | маму в больницу»), а для «поехать с мамой в больницу» это два слова: с кем и куда.
 * Не нашёлся план с таким предметом целиком — фраза читается ещё раз, по частям (parted)
 */
let parted = false
let couldPart = false
const hasPrep = (noun: Noun) => noun.words.length > 2 && (inPlace(noun) || noun.classes.every((c) => c === 'узкое')) && noun.words.some((w, k) => k > 0 && PREPS.has(w.flat))
/** «лампочка в коридоре», «окно на кухне»: хвост — только место, сам предмет от него не меняется */
const SPOT = /^(?:коридоре|кухне|ванной|ванне|комнате|спальне|зале|прихожей|балконе|туалете|подъезде|дворе|даче|доме|квартире|гараже|работе|офисе|гостиной|детской|лоджии|лестнице|подвале|двери|стене|потолке)$/
const inPlace = (noun: Noun) => noun.words.length > 2 && /^(?:в|во|на)$/.test(noun.words[noun.words.length - 2].flat) && SPOT.test(noun.words[noun.words.length - 1].flat)
function nounAt(ws: readonly string[], from: number): Found | null {
  const { byFirst } = dictionary()
  const w = ws[from]
  // искали слово, а его нет (findIndex дал −1): предмета там тоже нет
  if (w === undefined) return null
  let best: Found | null = null
  for (let cut = w.length; cut >= 0; cut--) {
    for (const noun of byFirst.get(w.slice(0, cut)) ?? []) {
      const n = noun.words.length
      if ((best && n < best.to - from) || (parted && hasPrep(noun))) continue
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
  // «помыть старый холодильник»: в словаре он — мусор на вынос, но это тот же холодильник
  if (best && best.to - from > 1 && isPlainAdj(w)) {
    const bare = nounAt(ws, from + 1)
    if (bare?.to === best.to) return { nouns: [...best.nouns, ...bare.nouns.filter((n) => !best.nouns.includes(n))], mask: best.mask, to: best.to }
  }
  if (best && best.to - from > 2 && best.nouns.some(hasPrep)) couldPart = true
  if (best && best.to - from > 1 && best.nouns.every((n) => n.classes.every((c) => c === 'узкое'))) {
    const head = nounAt(ws.slice(0, best.to - 1), from)
    if (head && head.mask & best.mask) best.spare = head.spare && head.nouns.every((n) => n.classes.every((c) => c === 'узкое')) ? [...head.nouns, ...head.spare] : head.nouns
  }
  return best
}

// ───────────────────────────── рамки ─────────────────────────────
/** отбор предметов: слова, классы и группы (их классы и слова — отдельно: точное важнее общего), кроме каких слов и классов */
type Sel = { words: Set<string>; classes: Set<string>; wide: { words: Set<string>; classes: Set<string> }; not: Set<string>; out: Set<string>; stems: string[]; any?: '*' | '-' | 'both' | '?' }
/** near — строка годится, только если рядом стоит такое слово: «=уши + @питомец», «=бельё + из =стиралка»; preps — с каким предлогом */
type Row = Sel & { near?: Sel & { preps: Set<string> | null }; steps?: string; go?: string; who: string; head: string }
type Block = { head: string; read: () => string; rows?: Row[] }
/** одно написание действия: слова, предлоги, которыми оно управляет предметом (пусто — без предлога), рамки */
/** fix — строка из файла исправлений (plans/fix.txt): планы там для отдельных предметов, главным блоком глагола она не бывает */
type Act = { words: string[]; preps: readonly string[]; block: Block; both: boolean; rank?: number; fix?: true }
/** главный блок глагола: первый не из исправлений */
const mainAct = (list: readonly Act[] | undefined): Act | undefined => list?.find((a) => !a.fix) ?? list?.[0]
/** у этих действий предмет бывает и с предлогом, и без: «позвонить маме», «позвонить в банк» */
const WITH: Readonly<Record<string, readonly string[]>> = {
  сходить: ['в', 'во', 'на', 'к', 'ко', 'по', 'до'], позвонить: ['в', 'во', 'на'], написать: ['в', 'во'], отправить: ['в', 'во'], 'подать': ['на'], отвезти: ['к'], проверить: [], записать: [],
}
const TWIN_PREP: Readonly<Record<string, readonly string[]>> = { в: ['во'], к: ['ко'], с: ['со'], о: ['об', 'обо'], из: ['изо'], под: ['подо'], над: ['надо'], перед: ['передо'] }
/** «помоги с деньгами», «обними меня», «поиграй со мной» — просьба к коту, а не дело «помочь», «обнять»: во втором заходе так глаголы не узнаём */
const TO_CAT = /^(?:помоги|обними|спой|поиграй|расскажи|посоветуй|объясни|подскажи|скажи|покажи|научи|поговори|поддержи|напомни|ответь|дай|послушай|пожалей|похвали|погладь|придумай|пожелай|поздравь|успокой|рассмеши|развесели|пообщайся|поболтай|посиди|побудь)(?:те)?$/
type Acts = { byWord: Map<string, Act[]>; heads: Map<string, Block[]>; forms: Map<string, string[]>; weak: Set<string> }
const acts: Acts[] = []
type Head = { names: { name: string; preps: string[] }[]; read: () => string }
const headsOf: Head[][] = []
/** заголовки одного файла рамок: «= глагол (предлог, предлог), синоним»; разбираются один раз на оба захода */
const fileHeads = (file: number): Head[] =>
  (headsOf[file] ??= framesOf(file).map(({ head, read }) => ({
    names: [...head.matchAll(/([^,(]+)(?:\(([^)]*)\))?,?/g)].map((m) => ({ name: plain(m[1]).trim(), preps: (m[2] ?? '').split(',').map((p) => p.trim()).filter(Boolean) })).filter((x) => x.name),
    read,
  })))
function actions(): Acts {
  if (acts[pass()]) return acts[pass()]
  const byWord = new Map<string, Act[]>()
  const heads = new Map<string, Block[]>()
  // первый файл — исправления (plans/fix.txt): его строки раньше всех и в обоих заходах; последний — строки из живых фраз, их видит только второй
  for (let file = 0; file < FRAME_FILES - (wide ? 0 : 1); file++) {
    for (const { names, read } of fileHeads(file)) {
      const block: Block = { head: names[0].name, read }
      for (const { name, preps: led } of names) {
        const words = name.split(' ')
        // «подготовиться ко встрече», «узнать об отце»: второе написание того же предлога
        const preps = wide || !file ? [...led, ...led.flatMap((p) => (TWIN_PREP[p] ?? []).filter((x) => !led.includes(x)))] : led
        const act: Act = { words, preps: preps.length ? preps : (WITH[block.head] ?? preps), block, both: !preps.length && block.head in WITH, ...(file ? {} : { fix: true as const }), ...(file === FRAME_FILES - 1 ? { rank: names.findIndex((x) => x.name === name) + 1 } : {}) }
        const same = byWord.get(words[0])
        if (same) same.push(act)
        else byWord.set(words[0], [act])
        const own = heads.get(name)
        if (own) own.push(block)
        else heads.set(name, [block])
      }
    }
  }
  // «поговорить с другом»: строка, которая с этого глагола и начинается, точнее той, где он стоит в хвосте («помириться, мириться, поговорить»)
  if (wide) for (const list of byWord.values()) list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
  // «отзвониться» — это «позвонить»: те же рамки под другим словом
  for (const line of SAME_ACTS.split('\n')) {
    const colon = line.indexOf(': ')
    if (colon < 0) continue
    const base = plain(line.slice(0, colon))
    const known = (byWord.get(base.split(' ')[0]) ?? []).filter((a) => a.words.join(' ') === base)
    for (const name of line.slice(colon + 2).split(',').map((x) => plain(x).trim())) {
      const words = name.split(' ')
      byWord.set(words[0], [...(byWord.get(words[0]) ?? []), ...known.map((a) => ({ ...a, words }))])
      heads.set(name, [...(heads.get(name) ?? []), ...(heads.get(base) ?? [])])
    }
  }
  const forms = new Map<string, string[]>()
  const weak = new Set<string>()
  for (const row of (wide ? `${VERB_FORMS_PACK};${VERB_FORMS_LIVE}` : VERB_FORMS_PACK).split(';')) {
    const [verb, n, tails] = row.split(':')
    const stem = verb.slice(0, Number(n))
    for (const t of tails.split(',')) {
      const f = stem + t.replace('!', '')
      if (wide && TO_CAT.test(f)) continue
      if (t.startsWith('!')) weak.add(f)
      const same = forms.get(f)
      if (same) same.push(verb)
      else forms.set(f, [verb])
    }
  }
  return (acts[pass()] = { byWord, heads, forms, weak })
}

/** слово рамки «=яблоки» — в том числе, в каком записано; в словаре предмет один */
function namesOf(text: string): string[] {
  const ws = plain(text).split(' ')
  const at = nounAt(ws, 0)
  // «=ёлочные игрушки» — ровно они: «разобрать игрушки с малышом» получало план про осколки и гирлянды
  const own = at && at.to === ws.length ? at.nouns.filter((n) => n.words.length === ws.length) : []
  return own.length ? own.map((n) => n.name) : [`? ${text}`]
}
let groupsNamed: Map<string, Sel> | undefined
/** группа предметов по имени (frame-groups.ts); нет такой — класс с этим именем */
function groupNamed(name: string): Sel {
  if (!groupsNamed) {
    groupsNamed = new Map()
    for (const line of GROUPS.split('\n')) {
      const colon = line.indexOf(': ')
      if (colon > 0) groupsNamed.set(line.slice(0, colon), select(line.slice(colon + 2)))
    }
  }
  return groupsNamed.get(name) ?? select(name)
}
/** «класс, =слово, -слово, @группа, -@группа, основа*, ?, *, -» */
function select(text: string): Sel {
  const sel: Sel = { words: new Set(), classes: new Set(), wide: { words: new Set(), classes: new Set() }, not: new Set(), out: new Set(), stems: [] }
  for (const t of text.split(',').map((x) => x.trim()).filter(Boolean)) {
    if (t === '*' || t === '-') sel.any = sel.any ? 'both' : t
    else if (t === '?') sel.any = '?'
    else if (t.startsWith('@')) {
      const g = groupNamed(t.slice(1))
      for (const from of [g, g.wide]) {
        from.classes.forEach((c) => sel.wide.classes.add(c))
        from.words.forEach((w) => sel.wide.words.add(w))
      }
    } else if (t.startsWith('-@')) {
      const g = groupNamed(t.slice(2))
      for (const from of [g, g.wide]) {
        from.classes.forEach((c) => sel.out.add(c))
        from.words.forEach((w) => sel.not.add(w))
      }
    } else if (t.startsWith('=')) namesOf(t.slice(1)).forEach((n) => sel.words.add(n))
    else if (t.startsWith('-')) namesOf(t.slice(1)).forEach((n) => sel.not.add(n))
    else if (t.endsWith('*')) sel.stems.push(plain(t.slice(0, -1)))
    else sel.classes.add(t)
  }
  return sel
}
/** by — каким отбором смотреть: словом, классом или группой; null — любым */
function suits(sel: Sel, noun: Noun, by: By | null = null): boolean {
  if (sel.not.has(noun.name)) return false
  if ((!by || by === 'word') && sel.words.has(noun.name)) return true
  if (by === 'word' || noun.classes.some((c) => sel.out.has(c))) return false
  return ((!by || by === 'class') && noun.classes.some((c) => sel.classes.has(c))) || ((!by || by === 'group') && (sel.any === '*' || sel.wide.words.has(noun.name) || noun.classes.some((c) => sel.wide.classes.has(c))))
}
/** строка взяла предмет только потому, что берёт любой */
const byAny = (row: Row, noun: Noun) => row.any === '*' && !row.near && !suits({ ...row, any: undefined }, noun)
const rowsOf = (block: Block): Row[] =>
  (block.rows ??= block.read().split('\n').map((line) => {
    const go = line.indexOf(' > ')
    const colon = line.indexOf(': ')
    const isGo = go > 0 && (colon < 0 || go < colon)
    const who = line.slice(0, isGo ? go : colon)
    const [own, beside] = who.split(' + ')
    const row: Row = { ...select(own), who, head: block.head }
    if (beside) {
      const first = beside.slice(0, beside.indexOf(' '))
      const preps = first && first.split('|').every((p) => PREPS.has(p) || /^[тдр]$/.test(p)) ? new Set(first.split('|')) : null
      row.near = { ...detailSel(preps ? beside.slice(first.length + 1) : beside), preps }
    }
    if (isGo) row.go = plain(line.slice(go + 3).trim())
    else row.steps = line.slice(colon + 2)
    return row
  }))

/** предметы только из строк frames-rows-e.ts (класс «узкое»): планы для них написаны поимённо, и общей строке («*») такой предмет незнаком */
const narrow = (f: Found) => f.nouns.every((n) => n.classes.every((c) => c === 'узкое'))
let bans: Map<string, Sel> | undefined
/** пара «действие × предмет», на которой план чужой (frame-bans.ts) */
function banned(head: string, noun: Noun): boolean {
  if (!bans) {
    bans = new Map()
    for (const line of FRAME_BANS.split('\n')) {
      const colon = line.indexOf(': ')
      if (colon > 0) bans.set(plain(line.slice(0, colon)), select(line.slice(colon + 2)))
    }
  }
  const sel = bans.get(head)
  return !!sel && suits(sel, noun)
}

/** то же для одного из глаголов действия: «погасить/оплатить: =свет» */
const forbidden = (act: Act, noun: Noun) => banned(act.block.head, noun) || banned(`${act.words.join(' ')}/${act.block.head}`, noun)

/** строка рамки под предмет и то, что стояло рядом, если строка его ждала */
type Fit = { row: Row; noun: Noun; by?: Group; second?: Noun }
/** слово рядом, которого ждёт строка: «уши + @питомец» */
function beside(near: NonNullable<Row['near']>, groups: readonly Group[]): { by: Group; second?: Noun } | null {
  for (const x of groups) {
    // «съездить на дачу полить цветы»: тема без предлога подходит любая, а сказанный предлог спорить с строкой не может
    if (near.preps && !((x.topic || x.hint) && !x.prep) && !near.preps.has(prepOf(x)) && !(near.preps.has('т') && !x.found && prepOf(x) === 'д' && /[ое]й$/.test(x.word))) continue
    const second = x.found?.nouns.find((n) => suits(near, n))
    if (second || near.any === '*' || near.stems.some((s) => x.word.startsWith(s) || x.found?.nouns.some((n) => n.words.length > 1 && n.name.split(' ').some((w) => w.startsWith(s))))) return { by: x, second }
  }
  return null
}
/**
 * рамка действия под предмет: сверху вниз, первая подходящая; «> глагол» — рамка другого действия под тот же предмет. by — чем строка
 * должна узнать предмет: соседним словом («уши + @питомец»), самим словом («=квитанция»), классом, группой. Точное важнее общего, даже
 * если строки записаны в разных файлах
 */
type By = 'near' | 'word' | 'class' | 'group'
const BY: readonly By[] = ['near', 'word', 'class', 'group']
/** «обход территории»: сначала строка про всё название, и только потом — про одно главное слово («обход»: в больнице) */
type Part = 'целиком' | 'главное' | 'любое'
const BY_PART: readonly (readonly [By, Part])[] = [['near', 'целиком'], ['word', 'целиком'], ['near', 'главное'], ['word', 'главное'], ['class', 'любое'], ['group', 'любое']]
const BY_ANY: readonly (readonly [By, Part])[] = BY.map((by) => [by, 'любое'])
function frameFor(block: Block, noun: Noun, near: readonly Group[] = [], by: By | null = null, deep = 0): Fit | null {
  if (banned(block.head, noun)) return null
  if (!by) {
    for (const how of BY) {
      const got = frameFor(block, noun, near, how, deep)
      if (got) return got
    }
    return null
  }
  for (const row of rowsOf(block)) {
    if ((row.any === '*' || row.any === 'both') && !row.near) continue
    if (!!row.near !== (by === 'near') || !suits(row, noun, row.near ? null : by)) continue
    const side = row.near && beside(row.near, near)
    if (row.near && !side) continue
    if (!row.go) return { row, noun, ...side }
    if (deep > 3) return null
    for (const how of BY)
      for (const next of actions().heads.get(row.go) ?? []) {
        const got = next === block ? null : frameFor(next, noun, near, how, deep + 1)
        if (got) return got
      }
    return null
  }
  return null
}

/** строка «что угодно» («*»), «незнакомое слово» («?») или «без предмета» («-») */
const anyRow = (block: Block, how: '*' | '-' | '?', near: readonly Group[]): Row | undefined =>
  rowsOf(block).find((r) => !(how === '*' && near.some((g) => !g.prep && g.found && g.found.mask & OBJECT && g.found.nouns.every((n) => r.not.has(n.name) || n.classes.some((c) => r.out.has(c))))) && (r.any === how || (r.any === 'both' && how !== '?') || (r.any === '*' && how === '?')) && (!r.near || beside(r.near, near)))

// ───────────────────────────── слова фразы ─────────────────────────────
const set = (s: string) => new Set(s.trim().split(/\s+/))
const PREPS = set('в во на к ко с со у за из от до по о об обо про для без под подо над при через между ради вместо после перед передо около кроме насчет из-за из-под изо против возле среди')
/** не меняют, что делать: чей, который, сколько, как */
const LIGHT = set(`твое твои твоего твоей твоему твоим твоих твоими ваш ваша ваше ваши вашего вашей вашему вашу вашим ваших вашими нашему нашими этими теми тем одними одних нескольких нескольким несколькими любой любая любое любые любого любую любым любых любому они оно она он одной одному одним одном них нее него ними туда сюда оттуда отсюда туда-сюда мой моя мое мои моего моей моему мою моим моих моими свой свое своя свои своего своей своему свою своим своих своими наш наша наше наши нашего нашей нашу наших нашим твой твоя твою
  его ее их этот эта это эти этого этой эту этих этим тот та те того той ту тех весь вся всю всех всем всеми всего всей каждый каждую каждое сам сама сами себе себя мне нам тебе вам ему ей им
  один одна одно одну одного два две три четыре пять шесть семь восемь девять десять пару пара несколько много немного чуть-чуть побольше еще сразу срочно наконец обязательно быстро нормально спокойно
  красиво тщательно хорошо хорошенько полностью целиком самому самой вместе вдвоем бы же ли уже тоже также опять снова заново потом сначала сперва позже пожалуйста надо нужно необходимо хочу хочется
  пора можно должен должна давно скорее поскорее сейчас сегодня завтра послезавтра дома там тут здесь где-нибудь что-нибудь какой-нибудь какую-нибудь какие-нибудь какое-нибудь хоть только именно просто
  шт штук штуки раз раза кг килограмм килограмма кило литр литра литров грамм нового новую новый новое новые новых`)
/** мера перед предметом: «пачку масла», «бутылку воды», «набор отвёрток» */
const MEASURE = /^(?:пачк|бутылк|бутылоч|коробк|коробоч|банк|баночк|пакет|пакетик|кус|кусоч|упаковк|десят|мешок|мешоч|порци|набор|комплект|стакан|пузыр|пузыреч|рулон|тюбик|блок|ящик|кучу|гору|партию|пар|половин|остат|ведр|ведерк|таз|тазик|кастрюл|корзин|тарелк|миск|сетк|горст|кадушк|бидон|литр|килограмм)(?:[аеиоуыяюь]|ой|ок|ек|ки|ка|ко|ков|ков|ку|ке|ов|ами|ями|ков)?$/
/** сколько, после предмета: «наквасить капусты кадушку», «купить картошки мешок» */
const VESSEL = /^(?:кадушк|бочк|ведр|ведерк|таз|тазик|кастрюл|противен|банк|баночк|мешок|мешоч|пакет|ящик|коробк|бидон|термос|миск|тарелк|литр|бутыл|корзин)[а-я]{0,4}$/
/** глаголы, за которыми стоит само дело: «пойти купить», «успеть сдать», «не забыть позвонить», «сесть написать» */
const LEADS = set(`пойти сходить съездить поехать дойти доехать зайти заехать заскочить сбегать прийти приехать приступить взяться приняться сесть садиться засесть встать успеть начать начинать закончить заканчивать завершить
  продолжить продолжать попробовать пробовать попытаться пытаться постараться собраться собираться решиться решить забыть заставить хотеть мочь смочь помочь выйти отправиться взять договориться попросить научиться
  учиться напомнить придумать планировать`)
/** дальше — причина, условие или рассказ: дела там нет */
const CLAUSE = set('никогда ничего никто откуда мол типа царствие да но хотя зато чтобы чтоб потому поэтому пока если когда который которая которое которые которую которого что как где куда зачем почему сколько иначе ибо ведь хотя но зато поскольку раз якобы словно будто а')
/** слова с несколькими значениями: с незнакомым прилагательным или родительным рядом — это уже другой предмет */
/** у этого предмета прилагательное — половина названия: без него дело уже другое */
export const touchy = (w: string): boolean => [...lemmas(w)].some((l) => RISKY.has(l) || SPREAD.has(l))
const RISKY = set('машина карта карточка права лист щетка доска плита ручка коробка замок ключ ключи крышка лента стекло батарея трубка свеча форма номер панель система кран язык пластинка блок касса печать модель сетка рама стойка')
const ADJ = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ую|юю|ого|его|ому|ему|ым|им|ых|их|ыми|ими|ою|ею)$/
/** «конкурентный анализ», «банковская гарантия», «налоговая нагрузка»: с незнакомым прилагательным это может быть совсем другое дело — план строим, но точным не называем */
const SPREAD = set('анализ план база программа тест группа лагерь пакет связь канал труба средство стоимость счёт счет совет камера станция сеть показатель запись бумага материал аппарат знак пост масло вода гарантия нагрузка осмотр налёт налет система карта форма модель лист отчёт отчет акт заявка проверка работа школа курс проект экран стол ключ узел цепь ток груз состав корпус орган сбор фонд комплекс центр пункт режим уровень пояс мост ремень диск блок привод насос вал клапан датчик цикл период')
const WHOSE = /^(?:мам|пап|бабушк|дедушк|сестрёнк|сестренк|дочк|жен|мужн|тет|дяд|тещ|кошк|соседк|друг|брат|дед|сын)(?:ин|ов|ев)(?:а|у|о|ы|ой|ым|ых|ыми|ому|ого|ый|ая|ую|ое|ые)?$/
/** «собачьи миски», «кошачий лоток» */
const ANIMALS = /^(?:собач|кошач|птич|кролич|хомяч|мышин|лошадин|козл?ин|заяч|телеч|овеч|коров|кур|рыб)(?:ий|ья|ье|ьи|ью|ьего|ьей|ьему|ьим|ьих|ьими|ьем)$/
const isAdj = (w: string) => WHOSE.test(w) || /^лучш[аегиумйюя]+$/.test(w) || (ADJ.test(w) && [...lemmas(w)].some((l) => /(?:ый|ий|ой)$/.test(l))) || ANIMALS.test(w) || /(?:вш|ющ|ящ|ущ|ащ)(?:ий|ая|ее|ие|ую|его|ей|их|им|ем|ими|ему)(?:ся)?$/.test(w)
const ADJ_END = '(?:еньк|оват|юсеньк|ущ)?(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ую|юю|ого|его|ому|ему|ым|им|ых|их|ыми|ими|ом|ем|ою|ею|ей|ья|ье|ьи|ьего|ьей|ью)?(?:ся)?$'
const stemsOf = (list: string) => new RegExp(`^(?:${list.trim().split(/\s+/).join('|')})${ADJ_END}`)
const PLAIN = stemsOf(PLAIN_ADJ)
const SHIFT = stemsOf(SHIFT_ADJ)
/** «старый», «мамин», «оторвавшийся», «wordpress»: с таким словом предмет остаётся собой */
const isPlainAdj = (w: string) => /^[a-z][a-z0-9-]*$/.test(w) || BEFORE_NOUN.test(w) || WHOSE.test(w) || PLAIN.test(w) || /[аяиеоы]вш(?:ий|ая|ее|ие|ую|его|ей|их|им|ем|ими|ему)(?:ся)?$/.test(w)

/** «свежей воды», «о втором гражданстве», «книжному клубу»: слово читается и предметом («книжный» — магазин), но за ним стоит то, какое оно */
function adjAt(toks: readonly Tok[], ws: readonly string[], i: number, to: number): boolean {
  const w = ws[i]
  if (i + 1 >= to || toks[i + 1].cut || toks[i + 1].kind) return false
  const next = nounAt(ws, i + 1)
  if (!next) return false
  if (/^[a-z][a-z0-9-]*$/.test(w) || BEFORE_NOUN.test(w)) return !nounAt(ws, i) || nounAt(ws, i)!.to === i + 1
  if (!(ADJ.test(w) || /(?:[ое]м|ей)$/.test(w)) || ![...lemmas(w)].some((l) => /(?:ый|ий|ой)$/.test(l))) return false
  const own = nounAt(ws, i)
  if (!own) return true
  const c = (f: Found) => (f.mask | (f.mask >> 6)) & 0x3f
  return own.to === i + 1 && own.nouns.every((n) => /(?:ый|ий|ой|ая|ое|ее)$/.test(n.name)) && !!(c(own) & c(next))
}

/** «турбо дрожжи», «тв приставка», «гель лак»: слово не склоняется и говорит, какой предмет */
const BEFORE_NOUN = /^(?:тв|турбо|био|эко|мини|макси|супер|смарт|онлайн|веб|фото|видео|аудио|арт|пуш|гель|лед|нано|фитнес|спа|рок|поп|айти|ит|сео|смм|пвх|дсп|мдф|смс|вип|вай-фай|вайфай|блютуз|интернет|ланч|демо|промо|авто|мото|вело|макс|плюс|про)$/

type Tok = { w: string; raw: string; kind: '' | 'time' | 'light' | 'num' | 'prep'; cut: boolean }
/** «помыцца», «записатса»: пишут как слышат */
const soft = (w: string) => (/[а-я]{2,}(?:тц|дц|ц|т)ц[ао]$|[а-я]{3,}[аяиеуоы]тса$/.test(w) && !nounAt([w], 0) ? w.replace(/(?:[тдц]?ц[ао]|тса)$/, 'ться') : w)
/** слова фразы; cut — перед словом стоит знак: дальше уже другое («бумажки на столе, там квитанции») */
function tokens(said: string): Tok[] {
  const text = unmask(said)
  const times = timeIn(text)
  let end = 0
  const out = [...text.matchAll(/\d+[.,]\d+|[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*/gu)].map((m, i): Tok => {
    const w = soft(plain(m[0]))
    const at = m.index
    const cut = i > 0 && /[,.;:!()—–]|\s-\s|\n/.test(text.slice(end, at))
    end = at + m[0].length
    const kind = SPAN.test(w) ? 'time' : times.some((t) => at >= t.from && at < t.to) ? 'time' : LIGHT.has(w) || (isFiller(w) && !PREPS.has(w) && w !== 'и') || isHow(w) ? 'light' : /^\d/.test(w) || NUMBER.test(w) ? 'num' : PREPS.has(w) ? 'prep' : ''
    return { w, raw: i ? m[0].replace(MINE_SAID, 'сво$1') : m[0], kind, cut }
  })
  // «пройтись герметиком вокруг ванны», «грядки вдоль забора»: предлог, а не «как»
  for (let i = 0; i + 1 < out.length; i++) {
    if (!AROUND.test(out[i].w) || out[i + 1].cut) continue
    const words = out.slice(i + 1, i + 5).map((t) => t.w)
    const at = words.findIndex((_, k) => !!nounAt(words, k))
    if (at >= 0 && words.slice(0, at).every((w) => isAdj(w) || LIGHT.has(w))) out[i].kind = 'prep'
  }
  for (let i = 1; i < out.length; i++) {
    // «нет ли штрафов» — про штрафы; «5 экземпляров», «пять штук» — сколько, а не что
    if (out[i].w === 'ли' && /^(?:нет|есть)$/.test(out[i - 1].w)) out[i - 1].kind = 'light'
    // «с 8 мартом», «8 марта»: когда
    if (MONTH.test(out[i].w) && !nounAt([out[i].w], 0)) out[i].kind = 'time'
    if (/^\d/.test(out[i - 1].w) && ROOM.test(out[i].w)) {
      out[i - 1].kind = 'num'
      out[i].kind = ''
      if (out[i - 2]?.kind === 'time' && PREPS.has(out[i - 2].w)) out[i - 2].kind = 'prep'
    }
    // «с Ниной Петровной», «Аркадию Семенычу»: отчество — часть имени
    if (PATRONYM.test(out[i].w) && !out[i].cut && nounAt([out[i - 1].w], 0)?.nouns.some(isAlive)) out[i].kind = 'light'
    // «купить цветы просто так»
    if (out[i].w === 'так' && out[i - 1].w === 'просто') out[i].kind = 'light'
    if (COUNT.test(out[i].w) && (out[i - 1].kind === 'num' || KEEP.has(out[i - 1].w) || out[i + 1]?.kind === 'num')) out[i].kind = 'num'
  }
  // «мне уже неделю нужно помыть кошку», «третий месяц не могу разобрать шкаф»: сколько это висит, а не что делать
  const deed = out.findIndex((t) => !t.kind && (actions().byWord.has(t.w) || actions().forms.has(t.w)))
  for (let i = 0; i < out.length; i++) {
    if (!AGO.test(out[i].w) || !(i < deed ? i === 0 || SINCE.test(out[i - 1].w) || out[i - 1].kind === 'light' || out[i - 1].kind === 'num' : i > 0 && /^(?:уже|вот)$/.test(out[i - 1].w))) continue
    out[i].kind = 'time'
    for (let k = i - 1; k >= 0 && SINCE.test(out[k].w); k--) out[k].kind = 'time'
  }
  // «вернуться на работу», «выйти в отпуск», «пойти на вечер»: кроме этих слов во фразе ничего нет — значит, они не «когда», а «куда»
  if (wide && deed >= 0 && out.every((t, i) => i === deed || t.kind === 'time' || t.kind === 'light'))
    for (let i = deed + 1; i + 1 < out.length; i++) {
      if (!PREPS.has(out[i].w) || out[i].kind !== 'time' || !nounAt([out[i + 1].w], 0)) continue
      out[i].kind = 'prep'
      out[i + 1].kind = ''
    }
  return out
}
const AROUND = /^(?:вокруг|вдоль|поверх|внутри|посреди|напротив)$/
const PATRONYM = /^[а-я]{3,}(?:(?:ович|евич|ьич|[а-я]ыч)(?:а|у|ем|е|и)?|(?:овн|евн|ичн)(?:а|ы|е|у|ой|ою))$/
const AGO = /^(?:недел[юияь]|недель|месяц|месяца|месяцев|полгода|год|года|лет|день|дня|дней|сутки|суток|вечность|вечно)$/
const SINCE = /^(?:уже|вот|цел(?:ую|ый|ое|ых)|всю|весь|котор(?:ую|ый|ое)|как(?:ой|ую)|втор(?:ую|ой)|треть?(?:ю|ий)|четверт(?:ую|ый)|пят(?:ую|ый)|шест(?:ую|ой)|сот(?:ую|ый)|сто|две|два|три|четыре|пять|шесть|семь|восемь|девять|десять|полтора|полторы|пару|пол|несколько)$/
/** «уложить мою группу» → шаг «Уложить свою группу» */
const MINE_SAID = /^мо(й|я|е|ё|и|ю|его|ему|им|ем|ём|ей|их|ими)$/i
const ROOM = /^(?:класс|групп|смен[ауые]|этаж|подъезд|курс|корпус|кабинет|школ|сад|больниц|поликлиник|роддом|квартир|отделени|окн|терминал|страниц|глав|параграф|част|уровен|раздел)/
/** «планка минуту», «погулять часик», «стоматолог втр»: сколько и когда, а не что */
const SPAN = /^(?:мин|сек|час|часа|часов|часам|минут|минуту|минуты|минутку|минутки|минуток|полминуты|часик|часок|часика|полчаса|полчасика|секунд|секунды|пн|вт|ср|чт|пт|сб|вс|втр|срд|чтв|птн|суб|вск|пон)$/
const NUMBER = /^(?:одиннадцат|двенадцат|тринадцат|четырнадцат|пятнадцат|шестнадцат|семнадцат|восемнадцат|девятнадцат|двадцат|тридцат|сорока?$|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто|сто$|ста$|двести|триста|десяток|десятка|полтора|полторы|дюжин)[а-я]{0,4}$/
const MONTH = /^(?:январ|феврал|март|апрел|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]{0,3}$|^ма[йяюе]$/
/** «10 тысяч шагов», «20 тысяч подписчиков» — не деньги */
const THINGS_BY_THOUSAND = /^(?:шаг|подписчик|просмотр|лайк|слов|знак|символ|человек|километр|метр|раз$|штук|экземпляр|читател|зрител|букв)/
const RUBLES = /^(?:р|руб|рублей|рубля|тыс|тысяч|тысячи|тыщ|тыщи|косарь|косаря|косарей|к|долларов|баксов|евро)$/
const isMoney = (toks: readonly Tok[], ws: readonly string[], i: number) =>
  /^\d+(?:к|тыс|тыщ|р|руб|рублей)$/.test(ws[i]) || (/^\d{2,}$/.test(ws[i]) && RUBLES.test(ws[i + 1] ?? '') && !THINGS_BY_THOUSAND.test(ws[i + 2] ?? '')) || (/^\d{3,}$/.test(ws[i]) && (i + 1 === ws.length || toks[i + 1].kind === 'prep' || toks[i + 1].cut || toks[i + 1].kind === 'time'))
const COUNT = /^(?:экземпляр|экз$|штук|шт$|раз$|раза$|порци|мешк|мотк|рулон|листов$|листа$|кило|кг$|литр|метр)/
/** «п0лы», «кв@ртира», латинские буквы в русском слове — те же буквы */
const MASKS: Record<string, string> = { '0': 'о', '@': 'а', '3': 'з', '6': 'б', a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в', A: 'А', C: 'С', E: 'Е', O: 'О', P: 'Р', X: 'Х', Y: 'У', K: 'К', M: 'М', T: 'Т', H: 'Н', B: 'В' }
const unmask = (text: string) =>
  text.replace(/[\p{L}\p{N}@]+/gu, (w) => (/[а-яё]/i.test(w) && /[a-z\d@]/i.test(w) && !/^\d+[а-яё]+$/i.test(w) && !/[а-яё]\d+$/i.test(w) ? w.replace(/[a-zA-Z036@]/g, (c) => MASKS[c] ?? c) : w))

/**
 * что стоит рядом с действием: предмет с предлогом или без; незнакомое слово на месте предмета — found: null. word — само слово, adj —
 * прилагательные при нём, odd — среди них есть незнакомое, kin — «чьё» сразу за словом («фильтр пылесоса»: пылесос)
 */
type Group = { raw?: string; said?: string; prep: string | null; found: Found | null; from: number; to: number; odd: boolean; word: string; adj: string[]; kin: Group[]; gen?: boolean; cap?: boolean; part?: boolean; of?: boolean; topic?: boolean; hint?: boolean; counted?: 'after' | 'before' }
const SAME_PREP: Readonly<Record<string, string>> = { во: 'в', ко: 'к', со: 'с', об: 'о', обо: 'о', изо: 'из', надо: 'над', подо: 'под', передо: 'перед' }
/** предлог подробности; без предлога — «д» (кому), «т» (чем), «р» (чьё), пусто — сам предмет действия */
const prepOf = (x: Group): string => {
  if (x.prep) return SAME_PREP[x.prep] ?? x.prep
  if (x.gen) return 'р'
  if (!x.found) return looksObject(x.word) ? '' : /(?:[ое]м|[аяы]ми|ью|[иы]м)$/.test(x.word) ? 'т' : DATIVE_LIKE.test(x.word) ? 'д' : ''
  const { mask } = x.found
  if (mask && !(mask & ~((1 << 5) | (1 << 11)))) return 'д'
  if (toWhom(x.found)) return 'д'
  return mask & OBJECT ? '' : mask & DATIVE_ONLY && x.found.nouns.some(isAlive) ? 'д' : mask & INSTRUMENTAL ? 'т' : mask & DATIVE_ONLY ? 'д' : ''
}
/** «младшей», «крёстной»: форма дательного совпала с родительным, а именительного и винительного нет — кому */
const toWhom = (f: Found) => !!(f.mask & DATIVE_ONLY) && !(f.mask & 0b001001001001) && f.nouns.some(isAlive)
const NAMED = /^(?:папк|раздел|чат|групп|канал|файл|приложени|програм|кафе|сайт|клуб|деревн|посел|улиц)/
function groupsIn(toks: readonly Tok[], ws: readonly string[], from: number, to: number): Group[] {
  const out: Group[] = []
  let prep: string | null = null
  let adj: string[] = []
  let start = from
  const push = (g: Pick<Group, 'found' | 'from' | 'to' | 'word'> & Partial<Group>) => {
    const counted = toks[g.from - 1]?.kind === 'num' && !toks[g.from].cut ? 'after' : toks[g.to]?.kind === 'num' && !toks[g.to].cut ? 'before' : undefined
    out.push({ prep, adj, odd: adj.some((w) => !isPlainAdj(w)), kin: [], counted, cap: /^\p{Lu}\p{Ll}/u.test(toks[g.to - 1].raw) && g.to > 1, ...(g.from > 0 && /^\p{Lu}\p{Ll}/u.test(toks[g.from].raw) ? { said: toks.slice(g.from, g.to).map((t) => t.raw).join(' ') } : {}), ...g })
    prep = null
    adj = []
  }
  for (let i = from; i < to; ) {
    const t = toks[i]
    // «отдать Серёге 3к», «скинуть сестре 3000»: число без предмета — деньги
    if (t.kind === 'num' && isMoney(toks, ws, i)) {
      const money = nounAt(['деньги'], 0)
      if (money) push({ found: { ...money, mask: STRICT, to: i + 1 }, from: i, to: i + 1, word: t.w })
      i++
      continue
    }
    if (t.w === 'и' || t.kind === 'time' || t.kind === 'light' || t.kind === 'num') {
      i++
      continue
    }
    const like = !t.kind && adjAt(toks, ws, i, to)
    const found = like ? null : (nounAt(ws, i) ?? mendNoun(ws, i))
    if (t.kind === 'prep' && !(found && found.to > i + 1)) {
      prep = t.w
      start = i
      adj = []
      i++
      continue
    }
    // мера: «пачку масла» — предмет в родительном сразу за ней
    if (MEASURE.test(t.w) && i + 1 < to) {
      let j = i + 1
      while (j < to && isAdj(ws[j]) && !nounAt(ws, j)) j++
      const next = j < to ? nounAt(ws, j) : null
      if (next && next.mask & ((1 << 1) | (1 << 7)) && !(found && found.to > i + 1)) {
        push({ found: next, from: i, to: next.to, word: ws[j], part: true })
        i = next.to
        continue
      }
    }
    // «заквасить капусты трёхлитровую банку»: какая банка — тоже «сколько»
    const jar = adj.length === 1 && VESSEL.test(t.w) ? { from: i - 1, to: i + 1, how: adj[0] } : !adj.length && found && found.to === i + 2 && VESSEL.test(ws[i + 1]) ? { from: i, to: i + 2, how: t.w } : null
    if (jar && !prep && out.length && out[out.length - 1].to === jar.from && !toks[jar.from].cut && /литров|больш|маленьк|полн|цел|огромн|здоров/.test(jar.how) && out[out.length - 1].found?.nouns.some((n) => n.classes.some((c) => FOOD.has(c)))) {
      adj = []
      i = jar.to
      continue
    }
    if (!prep && !adj.length && out.length && out[out.length - 1].to === i && !t.cut && VESSEL.test(t.w) && out[out.length - 1].found?.nouns.some((n) => n.classes.some((c) => FOOD.has(c) || c === 'стройка')) && (!(out[out.length - 1].found!.mask & 0b1000001001) || out[out.length - 1].found!.mask & 0b10)) {
      i++
      continue
    }
    const last = out[out.length - 1]
    // «сохранить фото в папке Дипломы», «в чате Соседи»: за таким словом стоит название
    if (!prep && last?.prep && last.to === i && !t.cut && NAMED.test(last.word) && (!found || found.mask & 0b1000001) && out.some((g) => !g.prep && g.found)) {
      last.to = found ? Math.min(found.to, to) : i + 1
      i = last.to
      continue
    }
    if (found) {
      // «на складе офиса», «ручка двери»: родительный сразу за словом — чьё оно, а не с чем делают
      // у живого винительный — это родительный: «машину брата» — чью; «записать на стрижку сына» — кого
      // «позвонить маме Егора»: звонят маме, а не Егору
      const kins = !!last && !last.prep && !!last.found && toWhom(last.found) && last.found.nouns.some((n) => n.classes.includes('родные')) && found.nouns.some((n) => n.classes.includes('имя'))
      const owns = kins || (last && !last.prep && last.found && !last.found.nouns.some(isAlive) && found.nouns.some(isAlive)) ? (1 << 3) | (1 << 9) : 0
      // «конспект биографии»: у слов на -ия родительный совпал с дательным, но вещам ничего не «дают»
      const text = last?.found?.nouns.every((n) => n.classes.some((c) => TEXTUAL.has(c))) ? (1 << 3) | (1 << 6) | (1 << 9) | (found.nouns.some(isAlive) ? 0 : (1 << 2) | (1 << 5)) : 0
      const both = !!last?.found && isFood(last.found) && isFood(found) && (last.found.mask & ((1 << 1) | (1 << 7))) !== 0
      if (!prep && !both && last && last.to === i - adj.length && !toks[last.to].cut && found.mask & ((1 << 1) | (1 << 7)) && !(found.mask & ~((1 << 1) | (1 << 7) | owns | text)) && (kins || last.prep || !last.found || last.found.mask & (OBJECT | INSTRUMENTAL))) {
        last.kin.push({ prep: null, gen: true, found, from: i, to: Math.min(found.to, to), odd: adj.some((w) => !isPlainAdj(w)), word: t.w, adj, kin: [] })
        last.to = Math.min(found.to, to)
        adj = []
        i = found.to
        continue
      }
      push({ found, from: prep ? start : i, to: Math.min(found.to, to), word: t.w })
      i = found.to
      continue
    }
    // «досудебную претензию», «валютную выручку»: слова нет в словаре, но по окончанию и месту это «какая»
    // «батарейки мизинчиковые»: то же слово после предмета
    const later = !!last?.found && last.to === i && !prep && !t.cut && t.w.length > 7 && !lemmas(t.w).size && /(?:ов|ев|н|ск|чат|ист|лив)(?:ый|ий|ая|яя|ое|ее|ые|ие|ую|юю)$/.test(t.w)
    if (like || later || isAdj(t.w) || (ADJ.test(t.w) && t.w.length > 5 && !lemmas(t.w).size && i + 1 < to && !toks[i + 1].cut && !!nounAt(ws, i + 1) && (!/[ое]й$/.test(t.w) || !(nounAt(ws, i + 1)!.mask & 0b1001)))) {
      // «лоток кошачий», «люстру новую»: слово раньше своего «какой»
      const alone = i + 1 >= to || toks[i + 1].cut || (toks[i + 1].kind !== '' && toks[i + 1].kind !== 'light') || ws[i + 1] === 'и' || isStory(ws[i + 1])
      if (alone && !adj.length && last && last.to === i && !t.cut && last.found && !last.kin.length) {
        const own = nounAt([t.w, ...ws.slice(last.found.to - (last.found.nouns[0]?.words.length ?? 1), last.found.to)], 0)
        if (own && own.to > 1) last.found = { ...own, to: i + 1 }
        else {
          last.adj.push(t.w)
          last.odd ||= !isPlainAdj(t.w)
        }
        last.to = i + 1
        i++
        continue
      }
      if (like) {
        adj.push(t.w)
        i++
        continue
      }
      // «отнести вкусненькое», «выпить успокоительное»: «какой» без предмета — само слово и есть предмет, и мы его не знаем
      if (alone && !isPlainAdj(t.w)) push({ found: null, from: prep ? start : i, to: i + 1, word: t.w })
      else adj.push(t.w)
      i++
      continue
    }
    // «табель посещаемости», «парсер цен»: слова нет в словаре, но стоит оно сразу за предметом и в родительном
    if (!prep && last && last.to === i - adj.length && !toks[last.to].cut && (last.found || last.prep) && /(?:ы|и|а|я|ов|ев|ей|ний|ого|его)$/.test(t.w) && [...lemmas(t.w)].some((l) => l !== t.w) && !isStory(t.w)) {
      last.kin.push({ prep: null, gen: true, found: null, from: i, to: i + 1, odd: false, word: t.w, adj, kin: [] })
      last.to = i + 1
      adj = []
      i++
      continue
    }
    push({ found: null, from: prep ? start : i, to: i + 1, word: t.w })
    i++
  }
  for (const g of out) g.raw = toks.slice(g.from, g.to).filter((t) => t.kind !== 'time').map((t) => t.raw).join(' ')
  return out
}

/** именительный, винительный или родительный: то, с чем делают. «Маме» и «тряпкой» — кому и чем */
const isFood = (f: Found) => f.nouns.every((n) => n.classes.some((c) => FOOD.has(c)))
/** «слова песни», «тема урока», «план статьи»: за этими словами родительный — о чём они */
const TEXTUAL = set('наизусть инфа код рабдок план контент файлы конспект работа_письм рисунок дизайн')
const OBJECT = 0b001011001011
/** винительный и родительный: точно предмет действия */
const STRICT = 0b001010001010
const DATIVE_ONLY = 0b000100000100
const INSTRUMENTAL = 0b010000010000
const HOW = set(`повыше пониже побольше поменьше подальше поближе подешевле подороже получше похуже подлиннее покороче потеплее попроще поуже пошире изнутри снаружи внутри сверху снизу вручную вовремя заранее скопом наизусть насухо онлайн назад обратно домой вперед впервые вокруг рядом мимо насовсем навсегда нахуй нафиг наконец-то вдвоем втроем
  вчетвером побыстрее поскорей почаще потише получше никак кое-как как-нибудь чего-нибудь кого-нибудь куда-нибудь там-то вдруг вслух взаймы напрокат насквозь наугад впрок впритык вдоль поперек набело начисто дотла вдребезги натощак всухую вживую заживо понемногу потихоньку помаленьку по-быстрому по-тихому по-человечески по-хорошему по-новой чето чо шо хз ли ли-бо че`)
/** «аккуратно», «отдельно», «изнутри» — как, а не что */
const isHow = (w: string) => HOW.has(w) || /^по-[а-я]{3,}(?:[сц]ки|ому|ему)$/.test(w) || (/^по[а-я]{3,}(?:ее|ей|ше|же|че|ле)$/.test(w) && lemmas(w.slice(2)).size > 0 && !nounAt([w], 0)) || (/[^аеиоу]о$/.test(w) && w.length > 4 && !nounAt([w], 0) && (lemmas(w.slice(0, -1) + 'ый').size > 0 || lemmas(w.slice(0, -1) + 'ой').size > 0 || lemmas(w.slice(0, -1) + 'ий').size > 0))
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
const INFINITIVE = /(?:ть|ти|чь)(?:ся|сь)?$/
/** «лежит», «истекает», «хожу», «обещала»: рассказ о деле, а не его часть */
const isStory = (w: string) => !INFINITIVE.test(w) && !nounAt([w], 0) && !isAdj(w) && !PREPS.has(w) && w.length > 2 && (isPast(w) || IRREGULAR.test(w) || isShort(w) || /[еиуюая]тся$/.test(w) || BROKEN.test(w) || WORKS.test(w) || [...lemmas(w)].some((l) => INFINITIVE.test(l)))
/** «оброс», «засох», «принёс»: прошедшее без «л» */
const IRREGULAR = /^(?:об|о|за|вы|от|под|пере|при|у|про|с|на|по|до|раз|рас|из|ис|вз){0,3}(?:рос|нес|вез|лез|мерз|сох|мок|кис|тух|дох|пух|гиб|чез|слеп|вык|дрог|тек|жег|лег|мог|пек|сек)(?:л[аио])?$/
/** «экран разбит», «дома накурено», «ножка сломана»: краткое причастие — рассказ, почему */
const SHORT_PAST = /(?:[аяеё]н|[аияеоу]т|ован|еван)[аоы]?$/
const isShort = (w: string) => SHORT_PAST.test(w) && w.length > 5 && !nounAt([w], 0) && [...lemmas(w)].some((l) => /(?:нный|тый)$/.test(l) || INFINITIVE.test(l)) && !lemmas(w).has(w)
const isGerund = (w: string) => /(?:ав|ив|ев|ыв|вши|вшись|ясь)$/.test(w) && !lemmas(w).size
const DATIVE_LIKE = /(?:е|у|ю|ам|ям|ому|ему|ой|ей)$/
/** остаются в словах человека, хотя плана не меняют: сколько и какой */
const KEEP = set('один одна одно одну два две три четыре пять шесть семь восемь девять десять пару несколько много нового новую новый новое новые новых весь вся всю все всех')
/** предмет словами человека и где он стоит во фразе: [from, to) */
type Said = { text: string; from: number; to: number }
/** предмет словами человека, как написан: «Протереть старый комод», «Собрать соль и реагенты» */
function spokenAt(toks: readonly Tok[], ws: readonly string[], from: number, to: number): Said | null {
  const out: { raw: string; i: number; noun?: Found; adj?: true }[] = []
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
      if (KEEP.has(t.w)) out.push({ raw: t.raw, i })
      continue
    }
    if (t.w === 'и') {
      const next = i + 1 < to ? nounAt(ws, i + 1) : null
      if (head && i + 1 < to && (next ? next.mask & OBJECT : looksObject(ws[i + 1])) && !toks[i + 1].kind) {
        out.push({ raw: t.raw, i })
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
      const own = !head || toks[i - 1].w === 'и'
      if (!own && !(noun ? noun.mask & STRICT : [...lemmas(t.w)].some((l) => l !== t.w) || /^\p{Lu}/u.test(t.raw))) break
      head = true
      const end = noun ? Math.min(noun.to, to) : i + 1
      out.push({ raw: toks.slice(i, end).map((x) => x.raw).join(' '), i, noun: own ? (noun ?? undefined) : undefined })
      i = end - 1
      solid = out.length
      continue
    }
    out.push({ raw: t.raw, i, adj: t.kind === 'num' ? undefined : true })
  }
  // «кусты скошенной травой»: прилагательное без своего слова — уже не предмет
  out.length = solid
  if (!head || out.length > 6 || out.some(({ raw: w }) => /\d\p{L}|\p{L}\d/u.test(w) && !/^\d+\p{L}{1,2}$/u.test(w))) return null
  const last = out[out.length - 1]
  const said = { from: out[0].i, to: Math.max(last.noun?.to ?? 0, last.i + last.raw.split(' ').length) }
  const text = asObject(out, ws)
  // «Очки протереть»: заглавная была началом фразы, а не именем
  return { ...said, text: /^\p{Lu}[^\p{Lu}]*$/u.test(out[0].raw) && out[0].i === 0 ? text.charAt(0).toLowerCase() + text.slice(1) : text === text.toUpperCase() && text.length > 5 ? text.toLowerCase() : text }
}
/** «азбука», «скринов» → «азбуку», «скрины»: в шаге предмет стоит после действия. «5 писем» и «купить молока» — как сказано */
function asObject(out: readonly { raw: string; i: number; noun?: Found; adj?: true }[], ws: readonly string[]): string {
  const counted = out.some((w) => /^\d/.test(w.raw) || KEEP.has(plain(w.raw)))
  const words = out.map((w) => w.raw)
  out.forEach((w, k) => {
    const mask = w.noun?.mask ?? (/^[а-яё]+[ая]$/.test(w.raw) && !w.adj && k === out.findIndex((x) => !x.adj) && lemmas(ws[w.i]).has(ws[w.i]) ? 1 : 0)
    if (!mask || mask & ((1 << 3) | (1 << 9)) || counted) return
    const many = !(mask & 0x3f)
    const noun = w.noun?.nouns[0]
    if (noun && mask & 0b10 && noun.classes.some((c) => PART_OF.has(c))) return
    const form = noun ? formOf(noun, many ? 9 : 3) : w.raw.replace(/а$/, 'у').replace(/я$/, 'ю')
    if (!form || (noun && noun.words.length !== w.raw.split(' ').length)) return
    words[k] = form
    for (let j = k - 1; j >= 0 && out[j].adj; j--)
      words[j] = many ? words[j].replace(/ых$/, 'ые').replace(/их$/, 'ие') : words[j].replace(/ая$/, 'ую').replace(/яя$/, 'юю')
  })
  return words.join(' ')
}
const LIVING = new Set(['собака', 'зверь', 'кошка', 'грызун', 'кролик', 'птица', 'рыбки', 'рептилия', 'скот', 'ребёнок', 'родные', 'друг', 'коллега', 'имя', 'врач', 'ветеринар', 'специалист', 'попутчик', 'вредители'])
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
  // «мытьё посуды» — родительный, «стрижка сыну» — дательный
  if (g.of) return !(mask & 0b110)
  // «купить хлеба», «пачку масла»: часть чего-то, а не несколько
  if (mask & (1 << 1) && (g.part || (!g.prep && g.found!.nouns.some((n) => MASS.test(n.name) || (n.classes.some((c) => PART_OF.has(c)) && !/^яйц/.test(n.name)))))) return false
  return ((ORDER[g.prep ?? ''] ?? ORDER['']).find((f) => mask & (1 << f)) ?? (mask & 0x3f ? 0 : 6)) > 5
}
const MASS = /^(?:картошк|морков|свекл|свёкл|капуст|редиск|клубник|малин|смородин|петрушк|черник|голубик|брусник|клюкв|земляник|кукуруз|фасол|зелен)/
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
  return t.replace(/ на зиму$/, '').replace(UPPER, (m) => m.toUpperCase()).replace(NAMES, (m) => m.charAt(0).toUpperCase() + m.slice(1))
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

type Shown = { noun: Noun; plural: boolean; group: Group }
/** words — предмет словами человека для {слова}; second — слово рядом, которого ждала строка («+»), для {2и} {2р} {2д} {2в} {2т} {2п} */
function fill(steps: string, noun: Noun, plural: boolean, group: Group, also: readonly Shown[] = [], words: string | null = null, second?: Shown): { steps: string[]; minutes: number[]; name: string } | null {
  const all = [{ noun, plural, group }, ...also]
  const g = also.length || plural || noun.gender === 'p' ? 3 : noun.gender === 'f' ? 1 : noun.gender === 'n' ? 2 : 0
  let whole = true
  const put = (name: string): string => {
    if (name.includes('|')) return name.split('|')[g] ?? ''
    if (name in PRONOUN) return PRONOUN[name][g]
    if (name === 'слова') return words?.replace(/ на зиму$/, '') ?? put('в')
    if (name.startsWith('2') && !second) {
      whole = false
      return ''
    }
    const own = (name.startsWith('2') ? [second!] : all).map((x) => {
      const many = x.plural || x.noun.gender === 'p'
      if (name === 'куда') return whereTo(x.noun, many, x.group)
      const f = formOf(x.noun, CASE[name.replace('2', '')] + (many ? 6 : 0))
      if (f === null) whole = false
      // «дочитать Войну и мир»: название — с той буквы, с какой его написали
      if (f && x.group.said) return plain(f) === plain(x.group.said) ? x.group.said : shown(f.charAt(0).toUpperCase() + f.slice(1), x.noun)
      return shown(f ?? '', x.noun)
    })
    return own.length < 2 ? own[0] : `${own.slice(0, -1).join(', ')} и ${own[own.length - 1]}`
  }
  const out = { steps: [] as string[], minutes: [] as number[], name: put('в') }
  whole = true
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
  сравнение:сравнить закрытие:закрыть открытие:открыть сдача:сдать пересдача:пересдать вынос:вынести утилизация:выбросить вызов:вызвать аренда:арендовать составление:составить заточка:заточить прополка:прополоть сушка:высушить просушка:просушить мойка:помыть протирка:протереть обрезка:обрезать подрезка:подрезать стрижка:подстричь нарезка:нарезать засолка:засолить разморозка:разморозить заморозка:заморозить распаковка:распаковать расстановка:расставить перестановка:переставить побелка:побелить утепление:утеплить перевозка:перевезти подзарядка:зарядить штопка:заштопать вязание:связать лепка:слепить прошивка:прошить сортировка:рассортировать погашение:погасить пополнение:пополнить рассылка:разослать расшифровка:расшифровать верстка:сверстать отладка:отладить тестирование:протестировать обзвон:обзвонить окучивание:окучить полировка:отполировать шлифовка:отшлифовать прочистка:прочистить промывка:промыть вакцинация:привить ревью:отревьюить ретушь:отретушировать переплет:переплести чинка:починить ремонт:починить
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
  быстрое:приготовить салат:приготовить мясное:приготовить паста:приготовить выпечка:приготовить сковородное:приготовить гарнир:приготовить еда:приготовить заготовка:приготовить продукт:купить овощ:купить фрукт:купить мясо:купить алкоголь:купить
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
const verbLists: Map<string, string[]>[] = []
/** «помытся», «пасадить», «забранировать» — действие с одной ошибкой; настоящее слово не трогаем */
function mendVerb(w: string): string | null {
  return mendVerbs(w)[0] ?? null
}
function mendVerbs(w: string): string[] {
  const { byWord } = actions()
  // «зделать», «здать» — самая частая ошибка
  const sz = /^з[бвгджзклмнпрстфхцчшщ]/.test(w) ? 'с' + w.slice(1) : /^с[бгджз]/.test(w) ? 'з' + w.slice(1) : null
  const whole = sz && w.length > 5 ? [`за${w.slice(1)}`, `со${w.slice(1)}`].filter((v) => v[0] === w[0] && byWord.has(v)) : []
  if (sz && byWord.has(sz)) return [...whole, sz]
  const soft = /тся$/.test(w) ? w.replace(/тся$/, 'ться') : /[аияеуы]т$/.test(w) ? w + 'ь' : null
  if (soft && byWord.has(soft)) return [soft]
  if (w.length < 6 || !/(?:т|ть|ти|чь|тся|ться|тьс|тс)$/.test(w) || AS_IS.test(w) || lemmas(w).size) return []
  let verbList = verbLists[pass()]
  if (!verbList) {
    verbList = verbLists[pass()] = new Map<string, string[]>()
    for (const v of byWord.keys()) {
      const same = verbList.get(v[0])
      if (same) same.push(v)
      else verbList.set(v[0], [v])
    }
  }
  const hits = (verbList.get(w[0]) ?? []).filter((v) => near(v, w))
  if (hits.length < 2) return hits
  // безударную гласную путают чаще всего: «погладеть» — погладить, а не поглядеть; «протиреть» — протереть
  const heard = hits.filter((v) => v.length === w.length && [...v].every((c, i) => c === w[i] || SOUNDS.has(c + w[i])))
  const best = heard.length ? heard : hits
  const head = mainAct(byWord.get(best[0]))!.block.head
  return best.length === 1 || best.every((v) => mainAct(byWord.get(v))!.block.head === head) ? [best[0]] : []
}
/** что слышится одинаково: безударные «и — е», «а — о», «вести — ведти» */
const SOUNDS = new Set(['ие', 'еи', 'ао', 'оа', 'ыи', 'иы', 'яе', 'ея', 'яи', 'ия', 'сд', 'зс', 'сз'])
/** настоящие слова, которых в словаре нет: в похожее не исправляем («мантры» — не «манты», «впарить» — не «выпарить») */
const AS_IS = /^(?:порно|мантр|макбет|графен|челик|фигушк|квази|бубк|медиа|злить|впари|порули|додави|насра|расписос)/
/** предмет с одной ошибкой: «сабаку», «холодилник». Слово, которое есть в русском словаре, — не ошибка */
const mendedNouns = [new Map<string, Found | null>(), new Map<string, Found | null>()]
function mendNoun(ws: readonly string[], at: number): Found | null {
  const w = ws[at]
  const mended = mendedNouns[pass()]
  if (w.length < 5 || !/^[а-я]+$/.test(w) || AS_IS.test(w) || lemmas(w).size) return null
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
    verbs = mendVerbs(w)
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

// ── подробности: каждое смысловое слово фразы должно быть учтено планом
type Detail = { preps: string[]; sel: Sel; when?: Sel }
/** слово без знака, которое не класс предметов («тц», «кашпо», «авито»), — само слово фразы */
function detailSel(text: string): Sel {
  const sel = select(text)
  const known = new Set(NOUN_CLASSES.split(' '))
  for (const c of sel.classes)
    if (!known.has(c)) {
      sel.classes.delete(c)
      sel.stems.push(plain(c))
    }
  return sel
}
type Details = { all: Detail[]; of: Map<string, Detail[]>; kind: Map<string, string> }
const details: Details[] = []
function detailTable(): Details {
  if (details[pass()]) return details[pass()]
  const kind = new Map<string, string>()
  for (const line of (wide ? `${KINDS}${KINDS_NEW.trimEnd()}\n${KINDS_LIVE}` : KINDS + KINDS_NEW).trim().split('\n')) for (const head of line.slice(line.indexOf(':') + 1).split(',')) if (!kind.has(plain(head.trim()))) kind.set(plain(head.trim()), line.slice(0, line.indexOf(':')))
  const all: Detail[] = []
  const of = new Map<string, Detail[]>()
  for (const line of (DETAILS + DETAILS_NEW).trim().split('\n')) {
    const [who, preps, what, when] = line.split(/\s*\|\s*/)
    const d: Detail = { preps: preps.trim() ? preps.split(' ') : [''], sel: detailSel(what), when: when ? select(when) : undefined }
    if (who === 'всё') all.push(d)
    else for (const k of who.split(', ')) of.set(k, [...(of.get(k) ?? []), d])
  }
  return (details[pass()] = { all, of, kind })
}
const kindOf = (head: string) => detailTable().kind.get(head) ?? ''
/** подробность, с которой план остаётся верным: кому, с кем, для чего, где — по роду действия (frame-details.ts) */
function fits(head: string, x: Group, object: Noun | null, next = false): boolean {
  const { all, of } = detailTable()
  if (/^\d/.test(x.word) || NEUTRAL.test(x.word) || (!x.prep && !x.found && IDLE.test(x.word))) return true
  const p = prepOf(x) || (x.found?.nouns.some(isAlive) || (!x.found && x.cap) ? 'кого' : '')
  // «изолентой», «машинкой»: и «кому», и «чем» — слова в словаре нет, верим обоим
  const orWith = p === 'д' && !x.found && /[ое]й$/.test(x.word)
  /** слова нет ни у нас, ни в словаре русского языка (город, марка, кличка) — или написано с заглавной */
  const strange = !x.found && (!!x.cap || !lemmas(x.word).size || p === 'д')
  const mask = x.found?.mask ?? 0
  // «под раковиной», «над плитой» — где: творительный, а не предложный
  const where = /^(?:под|над|за|перед|между)$/.test(p)
    ? x.found ? !!(mask & INSTRUMENTAL) : /(?:[ое][мй]|[аяы]ми|ью|[иы]м)$/.test(x.word)
    : x.found ? !!(mask & ((1 << 5) | (1 << 11))) : /(?:е|и|у|ю|ах|ях|ом|ем|ой|ей|ых|их)$/.test(x.word)
  const to = !x.found || !!(mask & ((1 << 3) | (1 << 9)))
  for (const d of [...all, ...(of.get(kindOf(head)) ?? []), ...(of.get(head) ?? [])]) {
    if (!d.preps.some((q) => q === p || (orWith && q === 'т') || (q === `${p}5` && where) || (q === `${p}3` && to))) continue
    if (d.when && !(object && suits(d.when, object))) continue
    if (d.sel.any === '*' || (d.sel.any === '?' && strange) || x.found?.nouns.some((n) => suits(d.sel, n)) || d.sel.stems.some((s) => x.word.startsWith(s))) return true
  }
  // «колонку Алису», «кошку Мурку»: имя сразу за предметом
  if (next && !x.prep && (strange || x.found?.nouns.some((n) => n.classes.includes('имя')))) return true
  // «на Садовой», «по Ленинградской»: улица
  if (/^(?:на|по|в|с)$/.test(p) && !x.found && /(?:ской|цкой|ском|овой|евой|ной)$/.test(x.word) && isAdj(x.word)) return true
  // «для Ашота», «с Гюльчатай»: имя, которого нет в словаре
  return !x.found && !!x.cap && /^(?:для|с|у|к|д|от|за|вместо|про|о|р)$/.test(p)
}
/** прилагательное при самом предмете: в покупке и в документе оно уточняет, в остальных делах незнакомое меняет дело */
function plainFor(head: string, w: string, object: Noun | null): boolean {
  if (isPlainAdj(w)) return true
  if (ANIMALS.test(w)) return kindOf(head) !== 'купля'
  return !(object && RISKY.has(object.name)) && !SHIFT.test(w)
}
/** после этих слов рассказ не важен: лежит, ждёт, надоело */
const IDLE = /^(?:леж|сто[ия]|вис|жд|истека|заканчив|законч|кончи|конча|обеща|прос(?:ил|ит|ят)|надоел|хож|ход|хоте|забы|забыв|приед|приез|прид|прихо|прид|попрос|есть$|буд|был|стал|скоп|накоп|зарос|загряз|гряз|запыл)/
const NEUTRAL = /^(?:очеред|срок|дедлайн|день|вечер|утр|ноч|раз$|пор[аы]|то$|черт|блин|пиздец|капец|жест|жесть|треш|кошмар|ужас|список|лол$|кек$|ип$|ооо$|ао$|№)/
/** деталь, а не целая вещь: чья она и где стоит — меняет, как с ней быть («фильтр» пылесоса, кофемашины и аквариума) */
const PART = set(`фильтр решётка стекло дверца крышка ручка полка лампочка замок кнопка шланг панель колесо колёса ножка ножки уплотнитель клапан прокладка сетка ремень петля петли корпус контейнер поддон насадка щётка
  датчик плата разъём кабель провод провода уголок край швы шов`)
/** «в ателье», «в прачечной», «в канве», «по-корейски», «в горшок»: с ними дело делают иначе (frame-details.ts, CHANGES) */
function changes(head: string, x: Group): boolean {
  const p = prepOf(x)
  if (p === 'по' && kindOf(head) === 'кухня' && /[сц]ки$/.test(x.word)) return true
  for (const d of changeTable()) {
    if (!d.who.has(kindOf(head)) && !d.who.has(head)) continue
    if (!d.preps.includes(p)) continue
    if (x.found?.nouns.some((n) => suits(d.sel, n)) || d.sel.stems.some((s) => x.word.startsWith(s))) return true
  }
  return false
}
let changeList: { who: Set<string>; preps: string[]; sel: Sel }[] | undefined
const changeTable = () =>
  (changeList ??= CHANGES.trim().split('\n').map((line) => {
    const [who, preps, what] = line.split(/\s*\|\s*/)
    return { who: new Set(who.split(', ')), preps: preps.split(' '), sel: detailSel(what) }
  }))
/** «чертёж гайки», «макет молекулы», «фото улья»: что на нём, дела не меняет */
const IMAGE = /^(?:черт[её]ж|рисун|макет|модел|схем|фото|портрет|эскиз|план|проект|описани|обзор|список|конспект|саммари|выжимк|пересказ|реферат|доклад|презентац|эссе|сочинени|рецензи|анализ|перевод|краткое|биографи|карт[аы] |график|диаграмм|таблиц|иллюстраци|картин|набросок|раскрас|наклейк|этикет|трафарет)/
/** чем делают: «отпаривателем», «содой», «шваброй» */
const TOOL = set('быттех инструмент хозтовар химия кухмел посуда канцтовар косметика аксессуар')
/** подробность, которой нет в списках, но дело с ней то же: «паутину в углах», «суп с имбирём», «посылку курьером». Предмет без предлога — не подробность, а ещё одно дело */
function mild(head: string, x: Group, object: Noun | null, sure = false): boolean {
  const p = prepOf(x)
  if (!p || changes(head, x)) return false
  const kind = kindOf(head)
  const thing = kind === 'уход' || kind === 'ремонт'
  if (object && (RISKY.has(object.name) || (thing && !sure && PART.has(object.name)))) return false
  if (x.found?.nouns.some(isAlive) && x.found.nouns.some((n) => n.classes.some((c) => PETS.has(c) || c === 'зверь'))) return p !== 'д' && p !== 'р' && p !== 'у'
  if (p === 'р' && object && IMAGE.test(object.name)) return true
  if (p === 'р') return !!x.found || (!thing && lemmas(x.word).size > 0)
  if (p === 'т') return !thing || !x.found || x.found.nouns.some((n) => n.classes.some((c) => TOOL.has(c)))
  return true
}
/** «страницы 45-60», «9 класс», «4 размер», «80 вкладок», «300 ярлыков»: какая по счёту и сколько их, а не что делать. В покупке и на кухне счёт ведут вещам — там это предмет */
const UNIT = /^(?:страниц|стр$|век|класс|размер|групп|част|глав|параграф|упражнени|номер|сери[яийюе]|сезон|том[аеу]?$|урок|этап|уров|строк|лист|абзац|вариант|задани|модул|смен|этаж|подъезд|кадр|круг|подход|раз|копи|экземпляр|слайд|пункт|градус|процент|метр|километр|км$|см$|мм$|мотк|сорт)/
const numbered = (head: string, g: Group): boolean =>
  !!g.counted && (UNIT.test(g.word) || (g.counted === 'after' && !g.prep && !/^(?:купля|кухня|дать)$/.test(kindOf(head)) && !g.found?.nouns.some(isAlive) && /(?:ов|ев|ок|ек|ей|ий|ых|их|ь|[бвгдзклмнпрстфхцчшщ])$/.test(g.word)))
/** планы второго захода написаны поимённо: из слов, о которых строка не знает, дела не меняет только место и случай — «скрабом пройтись по телу» не прогулка */
const PLACE = /^(?:в|на|у|при|около|возле|перед|после)$/
const LATIN = /^[a-z][a-z\d-]*$/i
/** слово фразы, которого план не учёл; всё учтено — null. shown — предметы плана, seen — слова человека, стоящие в шагах */
function unsaid(head: string, object: Noun | null, groups: readonly Group[], shown: readonly Group[], seen: Said | null, more: Group[] = []): string | null {
  let prev: Group | undefined
  let fine = false
  /** строка с «+» уже знает, чья это деталь */
  const sure = shown.length > 1
  for (const g of groups) {
    const own = shown.includes(g)
    if ((g.topic || g.hint) && !own) continue
    const inside = !!seen && g.from >= seen.from && g.to <= seen.to
    // «до приезда из роддома», «на собрание жильцов»: слово при том, что уже учтено
    const tied: boolean = fine && !own && !!prev && (!!prev.prep || (!g.prep && !shown.includes(prev))) && prev.to === g.from && (g.prep ? !!prev.found?.nouns.some((n) => n.classes.includes('событие') || n.classes.includes('поездка')) || /^(?:приезд|отъезд|выход|приход|возвращен)/.test(prev.word) : !!g.found && !!(g.found.mask & ((1 << 1) | (1 << 7))))
    if (!own && !inside && changes(head, g)) return `${g.prep ?? ''} ${g.word}`.trim()
    // «прочитать harry potter»: название из двух слов латиницей
    const latin: boolean = fine && !!prev && !g.prep && prev.to === g.from && LATIN.test(prev.word) && LATIN.test(g.word)
    // «купить пряжу мохер», «сыр маасдам»: сорт сразу за покупкой
    const sort: boolean = !g.prep && kindOf(head) === 'купля' && !!prev && shown.includes(prev) && prev.to === g.from && !(g.found && (g.found.nouns.some(isAlive) || !(g.found.mask & 1)))
    fine = inside || own || tied || latin || sort || numbered(head, g) || fits(head, g, object, shown.includes(prev!) || (!!seen && !!prev && prev.to === seen.to))
    if (!fine) {
      if (!mild(head, g, object, sure) || (wide && !PLACE.test(prepOf(g)) && !(prepOf(g) === 'р' && object && IMAGE.test(object.name)))) return `${g.prep ?? ''} ${g.word}`.trim()
      fine = true
      more.push(g)
    }
    prev = g
    if (!own || inside) continue
    if (!g.part) for (const w of g.adj) if (!plainFor(head, w, object)) return w
    for (const k of g.kin) if (!shown.includes(k) && !fits(head, k, object) && !mild(head, k, object, sure)) return k.word
  }
  return null
}

const manyOf = (x: Group, n: Noun) => !(!(pluralOf(x) && n.words.some((w) => !w.ends || w.ends[6] !== '-')) && n.words.every((w) => !w.ends || w.ends[0] !== '-'))
/** все слова рядом с предметом, среди них и «чьё»: «уши спаниеля» — спаниель */
const around = (groups: readonly Group[], g: Group): Group[] => [...groups.filter((x) => x !== g), ...groups.flatMap((x) => x.kin)]
function planFor(act: Act, groups: readonly Group[], first: number, ws: readonly string[], by: By | null = null, words: Said | null = null, extra: readonly Group[] = [], part: Part = 'любое'): Composed | null {
  const g = groups[first]
  const near = around(extra.length ? [...extra, ...groups] : groups, g)
  const noun = pick(act.block, g, near, by, part)
  if (!noun || forbidden(act, noun.noun)) return null
  if (g.found!.spare?.includes(noun.noun) && g.found!.nouns.some(hasPrep)) byHead = true
  if (!noun.row.words.has(noun.noun.name)) byKind = true
  const also: Shown[] = []
  for (let i = first + 1; i < groups.length && also.length < 5; i++) {
    const x = groups[i]
    const p = (!x.prep || x.prep === g.prep) && x.found && (cases(x) & cases(g) || (isFood(x.found) && isFood(g.found!))) && (ws[x.from - 1] === 'и' || (!g.prep && x.from === groups[i - 1].to && x.found.mask & OBJECT)) ? sameRow(act.block, noun.row, x) : null
    if (!p || p === noun.noun) break
    also.push({ noun: p, plural: manyOf(x, p), group: x })
  }
  const side = noun.by
  const said = noun.row.steps!.includes('{слова}') ? words : null
  const more: Group[] = []
  const lost = unsaid(act.block.head, noun.noun, [...extra, ...groups], [g, ...also.map((x) => x.group), ...(side ? [side] : [])], said, more)
  if (lost) return no(`не учтено: ${lost}`)
  const second = side && noun.second ? { noun: noun.second, plural: manyOf(side, noun.second), group: side } : undefined
  const full = fill(noun.row.steps!, noun.noun, manyOf(g, noun.noun), g, also, said?.text, second)
  const told = groups.filter((x) => x.from >= g.from && x !== g && x !== side && !also.some((a) => a.group === x) && (more.includes(x) || shows(act.block.head, x)))
  const extras = side ? [] : extrasOf(act.block.head, told, isFood(g.found!) ? noun.noun : null)
  const dressed = full && (g.prep ? full.steps : addTo(full.steps, act.block, said ? said.text : full.name, told))
  const filled = full && (withFood({ steps: dressed!, minutes: full.minutes }, extras) as { steps: string[]; minutes: number[] })
  if (filled) via.push(`${noun.row.head} | ${noun.row.who}`)
  const verb = act.words.join(' ')
  // «позвонить маме Егора»: мама чужая, строка про свою не годится; «маме и папе»: про второго строка молчит
  const misses = (g.to > g.found!.to && noun.noun.classes.includes('родные')) || (also.length > 0 && !noun.row.steps!.includes('{'))
  // строка с «+» написана ровно для этих двух слов — точнее готового плана про одно из них
  return filled && { ...filled, verb, noun: noun.noun.name, core: side ? undefined : wholeName(noun, coresOf(act, groups, g, ws, noun.noun)), ...(extras.length ? { extras } : {}), ...(g.odd && SPREAD.has(noun.noun.name) ? { unsure: true as const } : {}), ...(byAny(noun.row, noun.noun) ? { loose: true as const } : !noun.row.near && (!noun.row.words.has(noun.noun.name) || misses) ? { kind: true as const } : {}) }
}
const WHEN = /^(?:отпуск|выходн|каникул|лет[оауе]м?$|зим[аыуео]й?$|осен|весн|вечер|утр|ноч|день$|дня$|дни$|недел|месяц|праздник|дорог[еу]$|раз$|спешк)/
/** где, чем, по чему, из чего — стоит показать в шаге, даже если план с этим не меняется: «расставить книги по цветам» */
function shows(head: string, x: Group): boolean {
  if (!x.raw || x.topic || x.found?.nouns.some(isAlive) || (!x.found && x.cap) || NEUTRAL.test(x.word) || WHEN.test(x.word)) return false
  if (!/^(?:уход|ремонт|кухня|сад|бумага|цифра|дать)$/.test(kindOf(head))) return false
  if (x.prep) return /^(?:в|во|на|по|из|с|со|под|над|за|от|через)$/.test(x.prep) && !x.found?.nouns.some((n) => n.classes.includes('событие'))
  return prepOf(x) === 'т'
}
const SIDE_DISH = set('гарнир каша паста')
const ON_BREAD = /^(?:масло|сыр$|сырок|колбас|паштет|икра|джем|варень|ветчин|сало$|мед$|рыб|шпрот|авокад|нутелл|арахисов|плавлен|творожн|помидор|огурец)/
const MEAT = /^(?:сосис|сардел|колбас|котлет|тефтел|фрикадел|наггетс|купат|биточ|зраз|стейк|отбивн|шницел|крыл|голен|бедр|гуляш|печен|кури|курочк|мяс|рыб|минта|лосос|семг|шашлы|шпикач)/
const extrasOf = (head: string, list: readonly Group[], dish: Noun | null = null): Extra[] =>
  list.filter((x) => x.raw).map((x) => {
    const n = x.found?.nouns[0]
    const food = (kindOf(head) === 'кухня' || (dish && head === 'сделать')) && /^(?:с|со)$/.test(x.prep ?? '') && x.found && isFood(x.found) && n ? formOf(n, 3 + (manyOf(x, n) || n.gender === 'p' ? 6 : 0)) : null
    return { raw: x.raw!, stem: stemOf(plain(x.word)), ...(food ? { food: shown(food, n!), ...(dish?.classes.some((c) => SIDE_DISH.has(c)) && MEAT.test(plain(x.word)) ? { apart: true as const } : {}) } : {}) }
  })
/** «Наклеить звёздочки» → «Наклеить звёздочки на потолок в детской»: где, куда, чем — словами человека, в том шаге, где само дело */
function addTo(steps: string[], block: Block, name: string, more: readonly Group[]): string[] {
  const own = more.filter((x) => x.raw && !steps.some((s) => plain(s).includes(plain(x.found ? x.word.slice(0, -1) : x.word)))).slice(0, 2)
  const text = own.map((x) => x.raw!).join(' ')
  if (!text || text.length > 40 || !name) return steps
  const at = steps.findIndex((s) => {
    const verb = plain(s.split(' ')[0])
    return s.toLowerCase().includes(` ${name.toLowerCase()}`) && !!actions().byWord.get(verb)?.some((a) => a.block === block || a.block.head === block.head)
  })
  if (at < 0 || steps[at].length + text.length > 90) return steps
  const s = steps[at]
  const end = s.toLowerCase().indexOf(` ${name.toLowerCase()}`) + 1 + name.length
  if (/^[а-яё]/i.test(s.slice(end))) return steps
  return steps.map((x, i) => (i === at ? `${s.slice(0, end)} ${text}${s.slice(end)}` : x))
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
/** строка написана про всё название («обход территории», «рецепт пациенту»): сердцевина без его слов — уже другое дело */
const wholeName = (fit: Fit, core: string[]): string[] => (fit.noun.words.length > 1 && fit.row.words.has(fit.noun.name) ? core.filter((c) => plain(c).split(' ').length > fit.noun.words.length) : core)
/** второй предмет годится в ту же строку: «купить молоко и хлеб» */
const sameRow = (block: Block, row: Row, x: Group): Noun | null => x.found?.nouns.find((n) => suits(row, n) && !banned(block.head, n)) ?? null
function pick(block: Block, g: Group, near: readonly Group[] = [], by: By | null = null, part: Part = 'любое'): Fit | null {
  let best: (Fit & { at: number }) | null = null
  // одно слово — несколько предметов («карта», «брови»): какой подходит действию, скажет рамка, стоящая выше
  for (const nouns of [part === 'главное' ? [] : g.found!.nouns, part === 'целиком' ? [] : (g.found!.spare ?? [])]) {
    for (const noun of nouns) {
      const got = frameFor(block, noun, near, by)
      if (!got) continue
      const at = rowsOf(block).indexOf(got.row)
      if (!best || at < best.at) best = { ...got, at }
    }
    if (best) break
  }
  return best
}

/** почему конструктор промолчал — для проверок и доводки (research/27-breakdown/batch13) */
let miss = ''
/** какая строка рамок дала план: «помыть | собака» — для проверок и таблицы действий (research/27-breakdown/batch13/tools) */
let via: string[] = []
const no = (why: string) => {
  miss = why
  return null
}

const PAST_OR_THEY = /(?:л|ла|ло|ли)(?:ся|сь)?$|[еиаяую]т(?:ся)?$/
/** «там пролился кефир», «батя просил»: рассказ, а не второе дело */
const told = (w: string) =>
  !actions().byWord.has(w) && PAST_OR_THEY.test(w) && !mendVerb(w) && !(actions().forms.get(w) ?? []).some((v) => v === `${w}ть` || v === `${w.slice(0, -1)}оть`) // «удали», «прополи» — просьба, а не рассказ
/** за этими действиями второе — зачем звонить или о чём просить: дело одно */
const TALK = new Set(['попросить', 'уговорить', 'позвонить', 'написать', 'поговорить', 'встретиться', 'ответить', 'сообщить', 'напомнить', 'обзвонить', 'согласовать', 'договориться', 'вызвать', 'пригласить'])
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
  // «посуда посуда посуда»: одно дело, сказанное трижды
  const once = task.replace(/(?<!\p{L})(\p{L}{4,})(?:[\s,]+\1(?!\p{L}))+/giu, '$1')
  if (once !== task) return composed(once)
  // «на предмет косяков» — «насчёт»; «перед тем как», «до того как» — дальше только когда
  const said = task.replace(/(?<=\s)на предмет(?=\s)/giu, 'насчет').replace(/(?<=\s)(?:перед тем|до того|после того|вместо того|прежде чем)(?=\s|$).*$/iu, '')
  if (said !== task && said.trim()) return composed(said)
  // «начать вставать в 7» — привычка, а не один подъём: план у неё в базе свой
  if (HABIT.test(task)) return { steps: [], minutes: [], verb: '', noun: '', core: ['начать рано вставать'], bare: true }
  const plainer = inContext(task)
  if (plainer !== task) return composed(plainer)
  // «заморозить холодец... ну то есть сварить на праздник»: человек поправил себя, верно последнее
  const slip = task.match(/^(.{4,}?)[\s,.…—-]*\s(?:ну\s+)?(?:то есть|точнее|вернее)[\s,.…—-]+(.{4,})$/iu)
  if (slip) return composed(corrected(slip[1], slip[2]))
  // «порыбачить не... в тир сходить»
  const other = task.match(/^.{3,}?\s(?:не|нет|стоп|ой)\s*(?:\.{2,}|…)\s*(.{6,})$/iu)
  if (other && tokens(other[1]).some((t) => !t.kind && actions().byWord.has(t.w))) return composed(other[1])
  const toks = tokens(task.replace(SOUL, ' '))
  if (!toks.length || toks.length > 18) return no('пусто или длинно')
  whole = task
  const plan = read(toks)
  if (plan) return booked(plan, task)
  const why = miss
  const again = respell(task, toks)
  const fixed = again && read(tokens(again))
  if (fixed) return fixed
  if (shorter) return no(why)
  shorter = true
  try {
    const less = trimmed(task, accusative)
    for (const said of less) {
      const got = composed(said)
      if (got) return got
    }
    // рамки нет, но без хвоста дело может стоять в базе готовым: «закинуть стирку, пока не уснул»
    // и сама фраза без «нормально», «наконец» и «на выходных»: «выспаться нормально на выходных»; «не» и «без» меняют дело на обратное
    if (!toks.some((t) => /^(?:не|ни|без|нельзя|хватит|перестать)$/.test(t.w))) less.unshift(task)
    const phrase = toks.map((t) => t.w).join(' ')
    const core = less.map((said) => tokens(said).filter((t) => t.kind !== 'time' && t.kind !== 'light').map((t) => (t.kind || actions().byWord.has(t.w) || actions().forms.has(t.w) ? t.w : (mendVerbs(t.w)[0] ?? t.w))).join(' ')).filter((c) => c.length > 3 && c !== phrase) // слово в слово вся фраза — базу о ней уже спросили
    if (core.length) return { steps: [], minutes: [], verb: '', noun: '', core, bare: true }
  } finally {
    shorter = false
    whole = task
  }
  return no(why)
}
/** «стоматолог в среду», «к врачу завтра в 9», «сдать анализы утром»: день назван — значит, уже записаны */
const VISITS = set('сходить пойти съездить зайти сдать пройти')
const VISITED = set('врач ветеринар процедура анализы')
function booked(plan: Composed, task: string): Composed {
  if (plan.bare || !VISITS.has(plan.verb.split(' ')[0]) || !timeIn(task).some(({ found: f }) => f.dow !== undefined || f.h !== undefined || f.part || (f.day && !f.vague))) return plan
  return nounAt(plain(plan.noun).split(' '), 0)?.nouns.some((n) => n.classes.some((c) => VISITED.has(c))) ? { ...plan, booked: true } : plan
}
/** фраза уже без хвоста: второй раз не режем */
let shorter = false
/** «плитка в ванной» → «плитку в ванной»: предмет из рассказа встаёт к своему действию */
function accusative(thing: string): string {
  const said = [...thing.matchAll(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu)].map((m) => m[0])
  const ws = said.map(plain)
  for (let i = 0; i < Math.min(ws.length, 3); i++) {
    if (LIGHT.has(ws[i]) || isFiller(ws[i]) || isAdj(ws[i])) continue
    const f = nounAt(ws, i)
    if (!f || f.mask & 0b1000001000) return thing
    const form = f.mask & 1 ? 3 : f.mask & (1 << 6) ? 9 : -1
    const put = form < 0 ? null : formOf(f.nouns[0], form)
    return put ? [put, ...said.slice(f.to)].join(' ') : thing
  }
  return thing
}
/** слово решает не само, а то, что рядом: «взять лыжи напрокат» — прокат, а не покупка; «партия», где зевнули ферзя, — не песня */
const CHESS = /ферз|ладь[юяие]|пешк|шахмат|дебют|эндшпил|миттельшпил|зевну[лт]|рокировк|(?<![а-яё])(?:мат|шах)(?![а-яё])|личес|lichess|chess/iu
const HABIT = /(?<![а-яё])(?:начать|начинать|приучить себя|приучиться|привыкнуть|научиться)\s+(?:рано\s+|раньше\s+)?(?:вставать|просыпаться|подниматься)(?![а-яё])(?!\s+(?:с\s+)?(?:после|ночью|к\s+реб|из-за|из\s+за|со\s|с\s+(?:дивана|кресла|стула)))/iu
function inContext(task: string): string {
  const rent = task.replace(/(?<![а-яё])(взять|возьму|брать|беру)\s+(.{3,}?)\s+(?:напрокат|в\s+прокат|в\s+аренду)(?![а-яё])/iu, 'взять напрокат $2')
  if (rent !== task) return rent
  const said = task
    // «хачапури по аджарски»: дефис забыли; «кроссы» — кроссовки, а не бег
    .replace(/(?<=\s)по\s+([а-яё]{3,}[сц]ки)(?![а-яё])/iu, 'по-$1')
    .replace(/(?<![а-яё])пыл(?:юк|ищ)(?:а|у|и|е|ей|ой|ею|ою)(?![а-яё])/giu, 'пыль')
    .replace(/(?<![а-яё])кросс(ы|ов|ам|ами|ах)(?![а-яё])/iu, (_, e: string) => `кроссов${{ ы: 'ки', ов: 'ок', ам: 'кам', ами: 'ками', ах: 'ках' }[e.toLowerCase()]}`)
    .replace(/(?<=(?:рассад[ауыой]{1,2}|банк[ауи]|кило|кг|килограмм\p{L}*|мешок|ведро|ящик|грядк[аиу]|куст\p{L}{0,2}|сок(?:\s+из)?)\s)помидор(?![а-яё])/iu, 'помидоров')
    .replace(/^(\s*(?:(?:надо|нужно)\s+)?)уборка\s+(?=(?:под|за|над|на|в|во|у)\s)/iu, '$1убраться ')
    .replace(/(?<![а-яё])сап\s+(?=дос[кт])/iu, 'сап-')
    .replace(/(?<![а-яё])помыт(?:ие|ь[её])(?![а-яё])/iu, 'мытьё')
    .replace(/^(.{3,}?)\s+(по\s+рецепту(?:\s+(?:из|от|с)\s+\p{L}+)?)\s+попробовать\s*$/iu, 'приготовить $1 $2')
    // «футбол в 20, не забыть бутсы»: играть, а не смотреть
    .replace(/^\s*(футбол|хоккей|баскетбол|волейбол|теннис|бадминтон)(?![а-яё])(.*?)[,\s]+(?:не\s+забыть|взять|захватить)\s+(?:с\s+собой\s+)?(?:бутсы|форму|щитки|ракетк\p{L}|клюшк\p{L}|мяч|кроссовки|наколенники).*$/iu, 'поиграть в $1$2')
    // «торт на день рождения дочки»: чей праздник — не ещё один предмет
    .replace(/((?:на|ко?|для)\s+(?:др|днюх[ауеи]|день\s+рождени[яею]|дню\s+рождени[яею]|юбиле[йю]|свадьб[уеы]|выпускной|утренник|утреннику|крестины|годовщин[уе]))\s+(?:(?:мое[йг]\p{L}*|наше[йг]\p{L}*|свое[йг]\p{L}*|двоюродн\p{L}+|лучш\p{L}+|младш\p{L}+|старш\p{L}+)\s+)?(\p{L}{3,})(?=\s*(?:$|[,.;]))/iu, (all: string, day: string, who: string) => (nounAt([plain(who)], 0)?.nouns.some(isAlive) ? day : all))
  if (said !== task) return said
  // «оставить отзыв», «дать рекомендацию»: пишут, а не оставляют; «о человеке» — то же, что о коллеге
  const wrote = task
    .replace(/^(\s*(?:(?:надо|нужно|хочу|обещал[аи]?)\s+)?)(?:оставить|дать)(?=\s+(?:(?:хорош|плох|честн|подробн|сво|плохой)\p{L}*\s+)?(?:отзыв|комментари|коммент|отклик|рекомендаци|характеристик|рецензи)\p{L}*)/iu, '$1написать')
    .replace(/(отзыв|рекомендаци[юя]|характеристик[ау])\s+(?:о|об|на)\s+(?:человек[еа]|нем|нём|ней|сотрудник[еа])(?![а-яё])/iu, 'отзыв о коллеге')
    .replace(/^(\s*написать)\s+рекомендацию\s*$/iu, '$1 отзыв о коллеге')
  if (wrote !== task) return wrote
  // «съездить на речку искупаться», «сходить в парк погулять»: зачем туда едут, видно и так
  const rested = task.replace(/^(\s*(?:сходить|съездить|поехать|пойти|выбраться|сгонять|рвануть|выехать|смотаться)\s+(?:на|в|во|к)\s+(?:\p{L}+\s+){1,2}(?:со?\s+(?:\p{L}+\s+){1,2})?)(?:и\s+)?(?:искупаться|покупаться|поплавать|позагорать|погулять|прогуляться|отдохнуть|расслабиться|развеяться|проветриться|подышать(?:\s+воздухом)?)(?=\s*$|\s+(?:с|со)\s)/iu, '$1')
  if (rested !== task) return rested.trim()
  // «закапать нос ребёнку, сопли», «сходить в аптеку, температура»: после запятой — почему, а не ещё одна вещь
  const ill = task.replace(/^(.*\S)\s*[,.;:]\s*(?:а\s+то\s+|потому\s+что\s+|у\s+(?:меня|него|не[её]|сына|дочки|дочери|реб[её]нка|мужа|мамы)\s+)?(?:опять\s+|сильн\p{L}+\s+|жутк\p{L}+\s+)?(?:сопл[ия]|насморк|кашель|температура|простуда|аллергия|давление|орви|грипп)\s*$/iu, '$1')
  if (ill !== task) return ill
  // «начать читать Войну и мир хоть страничку»: сколько — не предмет; «подписать открытки каллиграфическим почерком»: как — тоже
  const some = task
    .replace(/(\s\S+(?:\s\S+)*?)[,\s]+(?:хоть|хотя\s+бы|ну\s+хоть)\s+(?:(?:по|на)\s+)?(?:(?:одн[уо]|один|пару|две|три|пять|десять|\d+)\s+)?(?:страни\p{L}+|глав[уыек]\p{L}*|абзац\p{L}*|стро[чк]\p{L}*|минут\p{L}*|полчас\p{L}*|час\p{L}*|раз\p{L}*|кусоч\p{L}*|чуть-?\s?чуть|немного|немножко)\s*$/iu, (all, before: string) => (/(?:ть|ти|чь)(?:ся)?$/iu.test(before.trim()) ? all : before))
    .replace(/\s+(?:\p{L}+(?:ым|им)\s+)?почерком(?![а-яё])/iu, '')
    .replace(/(?<![а-яё])(?:к[еэ]шб[еэ]к\p{L}*)\s+категори\p{L}+/iu, 'категории кешбэка')
  if (some !== task) return some
  // «выучить слова песни» — песню, а не десять слов на карточках; «картоха пюрешка» — ужин, а не список покупок
  const sung = task.replace(/((?:^|\s)(?:вы|за|раз|под|до|по)?уч(?:ить|у|им|ил[аи]?)\s+)(?:слова|текст)\s+(?:к\s+)?песн[иею](?![а-яё])/iu, '$1песню')
  if (sung !== task) return sung
  const mash = task.replace(/^\s*(?:картох|картошк|картоф|горох|тыкв)\p{L}*\s+(пюрешк\p{L}|пюре|запеканк\p{L}|драник\p{L}*)\s*$/iu, 'приготовить $1')
  if (mash !== task) return mash
  return CHESS.test(task) ? task.replace(/(?<![а-яё])(?<!шахматн\p{L}{2,3} )(парти)(ю|я|и)(?![а-яё])/iu, (_, a: string, b: string) => `шахматн${b === 'я' ? 'ая' : b === 'и' ? 'ые' : 'ую'} ${a}${b}`) : task
}
/** «хреново на душе» — не про душ */
const SOUL = /(?<![а-яё])(?:на душе|по душе|от души|на душу|за душой|для души)(?![а-яё])/giu
/** «заморозить холодец, то есть сварить»: другое действие с тем же предметом; «купить хлеб, точнее батон» — другой предмет */
function corrected(was: string, now: string): string {
  const verb = (text: string) => tokens(text).find((t) => !t.kind && actions().byWord.has(t.w))
  const [old, fresh] = [verb(was), verb(now)]
  if (!old) return now
  if (!fresh) return /^[а-яё]+(?:ть|ти|чь)(?:ся|сь)?(?:\s|$)/iu.test(now) ? now : `${old.raw} ${now}`
  const after = tokens(now.slice(now.indexOf(fresh.raw) + fresh.raw.length)).find((t) => !t.kind)
  const what = tokens(was.slice(was.indexOf(old.raw) + old.raw.length)).find((t) => !t.kind)
  return after || !what ? now : now.replace(fresh.raw, `${fresh.raw} ${what.raw}`)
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
const ASKING = set('узнать выяснить уточнить разузнать спросить поинтересоваться понять проверить посмотреть глянуть загуглить погуглить поискать найти вспомнить')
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
  const person = ws[i] === 'у' ? (ws[i + 1] ?? '') : ''
  if (/^(?:у|в|на|по|с)$/.test(ws[i] ?? '')) i += ws[i + 2] && !QUESTION.has(ws[i + 2]) && !toks[i + 2].cut && !toks[i + 2].kind ? 3 : 2
  const w = ws[i] ?? ''
  const li = ws[i + 1] === 'ли' ? 1 : -1
  const how = w === 'как' || w === 'во' || w === 'до' || w === 'со' || w === 'через' || w === 'на'
  if (!(QUESTION.has(w) || (how && (w === 'как' || /^(?:сколько|скольки|какой|какого|что)$/.test(ws[i + 1] ?? ''))) || li > 0)) return null
  // «посмотреть, что у нас с деньгами», «проверить, что взять» — тоже вопрос, но «проверить, есть ли штрафы» — про штрафы: у него своя рамка
  if (li > 0 && /^(?:нет|есть)$/.test(w)) return null
  const plan = questionPlan(ws.slice(i).join(' '), toks.slice(i).map((t) => t.raw).join(' '), CHOOSING.has(verb), person)
  return plan && { ...plan, verb, noun: '' }
}
/** «что подарить маме», «сколько стоит вставить зуб»: вопрос и есть дело */
function bare(ws: readonly string[], toks: readonly Tok[]): Composed | null {
  const at = firstWord(toks)
  if (at < 0) return null
  const plan = bareQuestion(ws.slice(at).join(' '), toks.slice(at).map((t) => t.raw).join(' '))
  return plan && { ...plan, verb: '', noun: '' }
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
  if (keep > 0 && all.length === keep + 2) return read(all.slice(0, keep))
  if (keep >= 0 && all.length > keep + 2) return read([...all.slice(0, keep), { ...all[keep + 2], cut: false }, ...all.slice(keep + 3)])
  const answer = asks(words, all) ?? bare(words, all) ?? avoids(words, all)
  if (answer) return answer
  // «ответить на приглашение, придём или нет»: о чём решать, а не второе дело
  const or = toks.findIndex((t, i) => i > 1 && t.w === 'или' && /^(?:нет|не)$/.test(words[i + 1] ?? ''))
  if (or > 0) toks = toks.slice(0, or - 1)
  // причина и условие — не дело: «помыть кошку, а то пахнет», «позвонить маме, пока не забыла»
  const first = toks.findIndex((t) => !t.kind && actsAt([t.w], 0).length > 0)
  const cut = toks.findIndex((t, i) => i > 0 && i > first && t.kind !== 'time' && (CLAUSE.has(t.w) || (t.w === 'есть' && i > first + 1 && i + 1 < toks.length) || (/^(?:есть|можно|нет|нужно|надо|будет|работает)$/.test(t.w) && words[i + 1] === 'ли')))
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
  const story = (vs: readonly Verb[]) => told(ws[vs[0].from]) || isPast(ws[vs[0].from])
  if (strong.length > 1 && strong.some((vs) => !story(vs) && INFINITIVE.test(ws[vs[0].from]))) strong = strong.filter((vs) => !story(vs))
  if (strong.length > 1) strong = strong.filter((vs, k) => !k || !feels(ws.slice(strong[k - 1][0].to, vs[0].from)))
  const word = (vs: readonly Verb[]) => infinitive(ws[vs[0].from])
  // «пойти купить», «успеть сдать»: дело — последний глагол. «Сходить к врачу и купить лекарства» — два дела
  // «попросить маму купить хлеб»: делает не сам человек, его дело — попросить
  if (strong.length > 1 && /^(?:попросить|напомнить|уговорить|упросить)$/.test(verbOf(ws, strong[0])) && groupsIn(toks, ws, strong[0][0].to, strong[1][0].from).some((g) => g.found?.nouns.some(isAlive) || (!g.found && (g.cap || DATIVE_LIKE.test(g.word))))) return purpose(toks, ws, strong)
  while (strong.length > 1 && LEADS.has(word(strong[0])) && !toks.slice(strong[0][0].to, strong[1][0].from).some((t) => t.w === 'и' || t.cut)) strong = strong.slice(1)
  if (strong.length) {
    const lost = ws.slice(0, strong[0][0].from).find((w, i) => !toks[i].kind && w.length > 5 && /(?:[аяиеуоы]ть|[зс]ти)(?:ся|сь)?$/.test(w) && !LEADS.has(w) && !actsAt(ws, i).length && !nounAt(ws, i))
    const seam = lost ? toks.findIndex((x, i) => i > 0 && i <= strong[0][0].from && i > ws.indexOf(lost) && (x.w === 'и' || x.cut)) : -1
    if (seam > 0) {
      // первое дело незнакомо, второе — да: первое идёт шагом, словами человека
      const said = toks.slice(0, seam).map((x) => x.raw).join(' ')
      const second = toks.slice(ws[seam] === 'и' ? seam + 1 : seam).map((x, i) => (i ? x : { ...x, cut: false }))
      // «пробурить лунки и посидеть»: второе само по себе ничего не говорит
      const rest = seam <= 6 && !HOLLOW.test(second.find((x) => !x.kind)?.w ?? '') ? (read(second) ?? onlyCore(second)) : null
      if (!rest) return no(`глагол: ${lost}`)
      const own = { step: said.charAt(0).toUpperCase() + said.slice(1), minutes: briefly(lost!), does: [], what: [] }
      // «заселиться в общагу, взять справку от врача»: справка — раньше
      return joined(rest, BEFORE.has(verbOf(ws, strong[0])) ? { before: [], after: [own] } : { before: [own], after: [] })
    }
  }
  // «проверить макеты и забрифовать дизайнера»: второе дело незнакомо — своим шагом в конце, словами человека
  const tail = strong.length ? toks.findIndex((t, i) => i > strong[strong.length - 1][0].to && !t.kind && (words[i - 1] === 'и' || t.cut) && /(?:[аяиеуоы]ть|[зс]ти|чь)(?:ся|сь)?$/.test(t.w) && t.w.length > 5 && !actsAt(ws, i).length && !nounAt(ws, i) && !LEADS.has(t.w)) : -1
  if (tail > 0 && toks.length - tail <= 6) {
    const said = toks.slice(tail).map((x) => x.raw).join(' ')
    const first = toks.slice(0, words[tail - 1] === 'и' ? tail - 1 : tail)
    const main = read(first) ?? onlyCore(first)
    const own = { step: said.charAt(0).toUpperCase() + said.slice(1), minutes: briefly(toks[tail].w), does: [], what: [] }
    return main && joined(main, { before: [], after: [own] })
  }
  if (strong.length > 1) {
    const head = strong[0][0].act.block.head
    if (TAKES.has(word(strong[0])) && !WHY[head]) {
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
/** «…ненавижу себя хвалить», «…не люблю звонить»: что человек чувствует, а не второе дело */
const feels = (ws: readonly string[]) => ws.some((w, i) => /^(?:ненавижу|боюсь|стесняюсь|обожаю|стыдно|страшно|лень|неловко|противно)$/.test(w) || (/^(?:люблю|умею|хочу|могу|привык|привыкла)$/.test(w) && ws[i - 1] === 'не'))
const HOLLOW = /^по(?:сидеть|лежать|стоять|дождать|ждать|дышать|смотреть)$/
/** рамки плана нет, но дело может стоять в базе готовым: слова как сказаны */
const onlyCore = (toks: readonly Tok[]): Composed | null => {
  const said = toks.filter((t) => t.kind !== 'time' && t.kind !== 'light').map((t) => t.w).join(' ')
  return said.includes(' ') ? { steps: [], minutes: [], verb: '', noun: '', core: [said], bare: true } : null
}
/** ещё одно дело — к плану, собранному или готовому */
const joined = (plan: Composed, more: Rest): Composed => ({
  ...withRest(plan, more),
  rest: { before: [...more.before, ...(plan.rest?.before ?? [])], after: [...(plan.rest?.after ?? []), ...more.after] },
  say: undefined,
})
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
  const plan = withVerb(toks, ws, verbs, alone)
  if (!plan && BUY.has(ws[at])) {
    const why = miss
    const list = basket(toks, ws, verbs[0].to)
    if (list) return list
    no(why)
  }
  if (plan || verbs[0].to - at < 2) return plan
  // «подать заявление в загс», «внести платёж по ипотеке»: у длинного действия строки нет — разбираем короткое
  const why = miss
  const short = actsAt([ws[at]], 0).map((v) => ({ ...v, from: at, to: at + 1 }))
  return (short.length ? withVerb(toks, ws, short, alone) : null) ?? no(why)
}

/** без этого первое дело не начать: «установить унитаз, позвонить сантехнику», «заселиться в общагу, взять справку» */
const BEFORE = set('позвонить сходить съездить зайти заехать узнать уточнить выяснить спросить найти записаться договориться решить выбрать измерить замерить взять купить заказать вызвать')
/** взять в руки, чтобы сделать второе */
const FETCH = set('достать вытащить вынуть занести принести притащить донести взять отнести открыть')
/** сначала высушить, потом сложить; а после стирки сушат в конце */
const DRY = set('просушить высушить посушить')
/** за этими делами остальное идёт по порядку, как сказано: «сходить в банк и купить хлеб» */
const ERRAND = set('купля речь идти дать')
const WASH = set('помыть почистить постирать оттереть протереть')
/** второе дело шагом, а плана для него нет: «вылить суп» — две минуты, остальное — десять */
const BRIEF = set('вылить слить выкинуть выбросить закрыть открыть включить выключить записать отправить скинуть сфотографировать положить взять достать убрать вернуть поставить вынести налить набрать сохранить нажать поздравить перезвонить узнать спросить уточнить напомнить сказать решить подписать')
const SHORTLY = set('умыться расчесаться причесаться одеться переодеться побриться накраситься позвонить написать ответить заправить проветрить полить покормить измерить померить взвесить проверить поздравить')
const briefly = (verb: string) => (BRIEF.has(verb) ? 2 : SHORTLY.has(verb) ? 5 : 10)
const stemOf = (w: string) => w.slice(0, Math.max(4, w.length - 3))
/** два дела в одной фразе: план первого, а остальные — шагами, словами человека («Купить комод и собрать самому») */
function both(toks: readonly Tok[], ws: readonly string[], strong: readonly (readonly Verb[])[]): Composed | null {
  if (strong.length > 3) return no('много действий')
  const a = strong[0]
  const head = a[0].act.block.head
  /** где начинается дело k и стоит ли перед ним «и» или знак; «палатку сложить, спальники просушить» — предмет бывает и до действия */
  const seam = (k: number): { at: number; joined: boolean } => {
    const verb = strong[k][0]
    for (let i = verb.from; i >= strong[k - 1][0].to; i--) {
      if (ws[i] !== 'и' && !toks[i].cut) continue
      const own = groupsIn(toks, ws, verb.to, k + 1 < strong.length ? strong[k + 1][0].from : toks.length).some((g) => !g.prep)
      const between = groupsIn(toks, ws, ws[i] === 'и' ? i + 1 : i, verb.from).length > 0
      return own && between ? { at: verb.from, joined: false } : { at: i, joined: true }
    }
    return { at: verb.from, joined: false }
  }
  const seams = strong.map((_, k) => (k ? seam(k) : { at: 0, joined: true }))
  const why = !seams[1].joined && (TALK.has(head) || CARRY.has(a[0].act.words[0]))
  // «отписаться от провайдера и вернуть роутер»: два дела, а не просьба
  if (why || (TALK.has(head) && ws[a[0].to] !== 'от' && strong.slice(1).every((vs) => ASK.has(verbOf(ws, vs))))) return purpose(toks, ws, strong)
  const b = strong[1]
  // «замочить и отмыть соковыжималку»: замачивают, чтобы отмыть, — план мытья
  if (head === 'замочить' && b[0].from - a[0].to <= 1 && WASH.has(b[0].act.block.head)) return read([...toks.slice(0, a[0].from), ...toks.slice(b[0].from)])
  // «достать фарш разморозить», «аккумулятор домой занести зарядить»: берут, чтобы сделать второе, — план второго
  let spare: Composed | null = null
  if (strong.length === 2 && FETCH.has(a[0].act.words[0]) && !groupsIn(toks, ws, b[0].to, toks.length).some((g) => !g.prep)) {
    const rest = [...toks.slice(0, a[0].from), ...toks.slice(a[0].to, b[0].from).filter((x) => x.w !== 'и'), ...toks.slice(b[0].from)]
    // «открыть теплицу проветрить»: рамки «проветрить теплицу» нет, а в базе это дело готовое
    const straightly = [...toks.slice(0, a[0].from), ...toks.slice(b[0].from, b[0].to), ...toks.slice(a[0].to, b[0].from).filter((x) => x.w !== 'и'), ...toks.slice(b[0].to)]
    const main = read(rest) ?? onlyCore(straightly)
    if (main?.bare) spare = main
    const what = toks.slice(0, b[0].from).filter((x, i) => (i < a[0].from || i >= a[0].to) && x.kind !== 'light' && x.w !== 'и').map((x) => x.raw)
    if (main && !main.bare && what.length && what.length < 5) {
      const does = a[0].act.words.join(' ')
      const got = /^(?:Достать|Вынуть|Переложить|Взять|Принести|Занести|Снять|Открыть) /.test(main.steps[0])
      if (got) return main
      const step = [does.charAt(0).toUpperCase() + does.slice(1), ...what].join(' ')
      return joined(main, { before: [{ step, minutes: 2, does: [], what: [] }], after: [] })
    }
  }
  const left = single(toks.slice(0, seams[1].at), ws.slice(0, seams[1].at), a)
  // «постирать и погладить рубашку»: предмет один на двоих
  const shared = left ?? (b[0].from - a[0].to <= 1 ? single([...toks.slice(0, a[0].to), ...toks.slice(b[0].to)], [...ws.slice(0, a[0].to), ...ws.slice(b[0].to)], a) : null)
  if (!shared) {
    // «снять крючки и заделать дырки»: первого дела рамки не знают — оно идёт первым шагом, словами человека, а план — второго
    const why = miss
    const from = seams[1].at + (ws[seams[1].at] === 'и' ? 1 : 0)
    const first = toks.slice(0, seams[1].at)
    const main = seams[1].joined && first.length > 1 && first.length <= 6 && !told(ws[a[0].from]) && !first.some((t) => t.w === 'не' || t.cut) && groupsIn(toks, ws, 0, seams[1].at).some((g) => !g.prep) ? read(toks.slice(from).map((t, i) => (i ? t : { ...t, cut: false }))) : null
    if (!main) {
      // «почистить зубы и расчесаться»: первого дела рамки не знают, а в базе оно готовое — дальше остальное шагами
      const ready = seams[1].joined && !told(ws[a[0].from]) && !first.some((t) => t.w === 'не' || t.cut) ? onlyCore(first) : null
      if (!ready) return spare ?? no(`два действия: ${strong.map((v) => ws[v[0].from]).join('+')}: ${why}`)
      return seconds(ready)
    }
    const said = [a[0].act.words.join(' '), ...first.slice(0, a[0].from).filter((t) => t.kind !== 'light').map((t) => t.raw), ...first.slice(a[0].to).map((t) => t.raw)].join(' ')
    return joined(main, { before: [{ step: said.charAt(0).toUpperCase() + said.slice(1), minutes: briefly(a[0].act.words[0]), does: [], what: [] }], after: [] })
  }
  return seconds(shared)
  /** план первого дела, а остальные — шагами */
  function seconds(shared: Composed): Composed | null {
  const before: Own[] = []
  const after: Own[] = []
  for (let k = 1; k < strong.length; k++) {
    const verb = strong[k][0]
    const from = seams[k].at + (ws[seams[k].at] === 'и' ? 1 : 0)
    let to = k + 1 < strong.length ? seams[k + 1].at : toks.length
    for (let i = verb.from + 1; i < to; i++) if (toks[i].cut) to = i
    while (to > verb.from + 1 && (ws[to - 1] === 'и' || toks[to - 1].kind === 'light' || toks[to - 1].kind === 'prep' || CLAUSE.has(ws[to - 1]))) to--
    if (to - from > 8) return no('второе дело длинное')
    const does = verb.act.words.join(' ')
    const raws = [...toks.slice(from, verb.from).filter((t) => t.kind !== 'light'), ...toks.slice(verb.to, to)].map((t) => t.raw)
    const own = single(toks.slice(from, to), ws.slice(from, to), strong[k].map((v) => ({ ...v, from: v.from - from, to: v.to - from })))
    const names = strong[k].flatMap((v) => [...actions().byWord].filter(([, list]) => list.some((x) => x.block === v.act.block)).map(([w]) => w))
    const what = groupsIn(toks, ws, from, to).filter((g) => !g.prep && g.found && !(g.from < verb.to && g.to > verb.from)).map((g) => stemOf(g.word))
    const step = { step: [does.charAt(0).toUpperCase() + does.slice(1), ...raws].join(' '), minutes: own ? own.minutes.reduce((n, m) => n + m, 0) : briefly(verb.act.words[0]), does: names, what }
    const word = verb.act.words[0]
    const first = (BEFORE.has(word) && !ERRAND.has(kindOf(head))) || (DRY.has(word) && /^(?:сложить|убрать|упаковать)$/.test(head))
    ;(first ? before : after).push(step)
  }
  const rest = { before, after }
  const all = withRest(shared, rest)
  // второе уже есть в плане первого («разморозить и вымыть морозилку»): план рамки подходит обоим, готовый — только первому
  const whole = all.steps.length < shared.steps.length + before.length + after.length
  return { ...all, say: undefined, rest, ...(whole ? { core: undefined } : {}) }
  }
}
const OFFICE = set('организация магазин пвз школа недвижимость связь столик ночлег услуга')
/** зачем звонок, письмо или визит — шагом: «позвонить в ветклинику спросить про счёт», «отнести часы поменять батарейку» */
const WHY: Readonly<Record<string, string>> = {
  позвонить: 'Найти номер {чей} и открыть его на экране 1; Записать одной строкой, зачем звонок: {зачем} 1; Позвонить и начать с этого 5; Записать ответ и о чём договорились 2',
  попросить: 'Выбрать момент без спешки 1; Сказать или написать одной фразой: {зачем} 2; Назвать, к какому сроку 1; Принять любой ответ и сказать спасибо 1',
  напомнить: 'Открыть переписку 1; Написать коротко: {зачем} 1; Отправить сейчас, пока помнишь 1; Проверить ответ вечером 1',
  написать: 'Открыть переписку или почту 1; Написать одной фразой: {зачем} 2; Перечитать один раз и отправить 1; Записать ответ, когда придёт 2',
}
const isTale = (text: string) => /(?:^|[^а-яё])(?:не знаю|страшно|стыдно|боюсь|не могу|не хочу|лет не|давно не|года? не)(?![а-яё])/i.test(text)
function purpose(toks: readonly Tok[], ws: readonly string[], strong: readonly (readonly Verb[])[]): Composed | null {
  const [a, b] = strong
  const head = a[0].act.block.head
  const groups = groupsIn(toks, ws, a[0].to, b[0].from)
  const talks = TALK.has(head)
  const who = groups.find((g) => (talks ? g.found?.nouns.some((n) => isAlive(n) || n.classes.some((c) => OFFICE.has(c))) || (!g.found && (!!g.prep || !!g.cap || DATIVE_LIKE.test(g.word))) : true))
  // «написать заявление и отправить» — это бумага, а не разговор
  if (!who) return talks && head !== 'написать' && !groups.length ? no('кому: не сказано') : no('зачем: не разобрать')
  let from = talks ? who.to : b[0].from
  while (from < b[0].from && (ws[from] === 'и' || toks[from].kind === 'light')) from++
  const said = toks.slice(from).filter((t, i, all) => !(i === all.length - 1 && t.kind === 'light'))
  if (said.length > 10) return no('зачем: длинно')
  const text = said.map((t, i) => (i && t.cut ? ', ' : i ? ' ' : '') + t.raw).join('').replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase())
  // «написать отцу, 10 лет не общались, не знаю с чего начать»: это рассказ, а не текст письма
  if (isTale(text)) return no('зачем: рассказ')
  const own = WHY[head === 'ответить' || head === 'сообщить' ? 'написать' : head === 'уговорить' ? 'попросить' : head]
  const noun = who.found?.nouns[0]
  const chei = noun ? shown(formOf(noun, manyOf(who, noun) ? 7 : 1) ?? '', noun) : ''
  const verb = a[0].act.words.join(' ')
  if (own) {
    const list = own.split('; ').map((x) => x.match(/^(.*) (\d+)$/)!)
    via.push(`${head} | зачем`)
    return { steps: list.map((m) => m[1].replace(/ \{чей\}/, chei && ` ${chei}`).replace('{зачем}', text)), minutes: list.map((m) => Number(m[2])), verb, noun: noun?.name ?? '' }
  }
  const only = single(toks.slice(0, from), ws.slice(0, from), a)
  if (!only) return null
  // «Записать, что нужно сделать» уже стоит первым шагом — вместо него
  const skip = /^Записать(?:,| )/.test(only.steps[0]) ? 1 : 0
  return { ...only, say: undefined, core: undefined, steps: [`Записать одной строкой, что нужно: ${text}`, ...only.steps.slice(skip)], minutes: [1, ...only.minutes.slice(skip)] }
}

/** «купить давление», «помыть отношение»: рукой берут вещь, а не понятие */
const THING = set('купить взять помыть протереть почистить постирать погладить оттереть собрать разобрать упаковать поднять повесить')
const isThing = (verbs: readonly Verb[]) => verbs.some((v) => THING.has(v.act.block.head) || THING.has(v.act.words[0]))
const ABSTRACT = /(?:ани|ени|ост|аци|изм|ств)(?:е|я|ю|и|ь|о|а|у|)$/
/** «проводку бы поставить вечером» → «поставить проводку» */
function straight(act: Act, toks: readonly Tok[], g: Group, from: number): string {
  // прилагательное между действием и предметом тоже важно: «лотерейный билет» — не «билет»
  const start = Math.min(g.from, from)
  // «заготовки на смену» — название предмета целиком, и «смена» в нём не время
  const whole = g.found && g.found.nouns[0].words.length > 2 ? g.found.to - g.found.nouns[0].words.length : g.to
  const own = toks.slice(start, g.to).filter((t, i) => t.w !== g.prep && ((t.kind !== 'time' && t.kind !== 'light') || start + i >= whole)).map((t) => t.raw)
  return [...act.words, g.prep && !act.words.includes(g.prep) ? g.prep : '', ...own].filter(Boolean).join(' ')
}

/**
 * строка «*» («?» — под слово, которого нет в словаре) под слова человека или «-», если предмета нет. groups — всё, что стоит рядом с действием:
 * чего план не учёл — тому плана нет
 */
function anyPlan(act: Act, words: Said | null, known: boolean, living: boolean, groups: readonly Group[], core?: string[]): Composed | null {
  // «покрасить клиентку»: сам предмет — не «кому»; соседнее слово строки ищем среди остальных
  const others = words ? groups.filter((g) => g.from < words.from || g.from >= words.to) : groups
  const row = words ? (anyRow(act.block, known ? '*' : '?', others)) : anyRow(act.block, '-', groups)
  if (!row?.steps || (known && groups.some((g) => !g.prep && g.found && g.found.mask & OBJECT && g.found.nouns.every((n) => forbidden(act, n))))) return null
  const says = /\{(?:слова|в)\}/.test(row.steps)
  // «свести баланс стенда»: предмет уже внутри действия, второй в шаги не вставить
  const last = act.words[act.words.length - 1]
  if (says && (!words || living || act.preps.length || (act.words.length > 1 && !PREPS.has(last) && nounAt([last], 0) !== null))) return null
  const by = row.near && beside(row.near, others)?.by
  // «подписка, связь, *»: предмет назван в самой строке — она про него, а не «про что угодно»
  const listed = groups.some((g) => !g.prep && g.found && g.found.nouns.some((n) => suits({ ...row, any: undefined }, n)))
  const more: Group[] = []
  const lost = unsaid(act.block.head, null, groups, by ? [by] : [], words, more)
  if (lost) return no(`не учтено: ${lost}`)
  const steps: string[] = []
  const minutes: number[] = []
  via.push(`${row.head} | ${row.who}`)
  for (const s of row.steps.split(';')) {
    const m = s.trim().match(/^(.*?) (\d+)$/)!
    // слова человека стоят в винительном, как и {в}
    const text = m[1].replace(/\{(?:слова|в)\}/g, words?.text ?? '')
    if (text.includes('{')) return null
    steps.push(text.charAt(0).toUpperCase() + text.slice(1))
    minutes.push(Number(m[2]))
  }
  return { steps: words ? addTo(steps, act.block, words.text, more.filter((x) => x.from >= words.from)) : steps, minutes, verb: act.words.join(' '), noun: words?.text ?? '', core: by ? undefined : core, ...((words ? !row.near && !listed : groups.some((g) => g.prep && !g.found && !g.topic && !g.hint)) ? { loose: true as const } : {}) }
}

/** слова до действия, которые дело не меняют: о ком и где («кухня: помыть пол»), из какой темы («алгебра, решить номер 5»), в чём («авито отправить телефон») */
const TOPIC = new Set([...LIVING, 'помещение', 'рабместо', 'недвижимость', 'место', 'предмет', 'приложение', 'аккаунт', 'связь'])
/** у этих действий слова до них — тема: «перевод на бюджет написать заявление» */
const ABOUT = set('бумага речь учёба')
function besides(toks: readonly Tok[], ws: readonly string[], from: number, to: number, head = ''): Group[] {
  // «старый лопнул», «мать просила», «шатается»: рассказ, почему
  for (let i = from; i < to; i++) if (CLAUSE.has(ws[i]) || (!toks[i].kind && isStory(ws[i]))) return []
  // «съездить на дачу полить цветы»: «съездить» — действие, а не тема
  const groups = groupsIn(toks, ws, from, to).filter((g) => g.found || g.prep || !isInfinitive(g.word))
  // «вытяжку, фильтр жёлтый уже»: утверждение, а не ещё один предмет
  const first = groups[0]
  if (from > 0 && first && !first.prep && first.found && first.found.mask & 0b1000001 && (first.adj.length > 0 || groups.length > 1 || toks.slice(first.to, to).some((t) => !t.kind))) return []
  for (const g of groups) if ((from === 0 && (ABOUT.has(kindOf(head)) || head === 'собрать')) || LEADS.has(g.word) || (from === 0 && ((!g.found && !lemmas(g.word).size) || NAMES.test(g.word))) || g.found?.nouns.some((n) => n.classes.some((c) => TOPIC.has(c)))) g.topic = true
  return groups
}

const HINTS = new Set(['собака', 'кошка', 'грызун', 'кролик', 'птица'])
function withVerb(toks: readonly Tok[], ws: readonly string[], said: readonly Verb[], alone: boolean): Composed | null {
  const was = couldPart
  couldPart = byHead = byKind = false
  const plan = readVerb(toks, ws, said, alone)
  const weak = !plan || plan.loose || byHead
  const again = couldPart && !parted && (weak || byKind)
  couldPart = was
  if (!again) return plan
  const why = miss
  parted = true
  byKind = false
  try {
    const other = readVerb(toks, ws, said, alone)
    // «лампочка в коридоре» нашлась только по роду («чинимое»), а у «лампочки» строка своя
    if (other && !other.loose && (weak || !byKind)) return other
  } finally {
    parted = false
  }
  miss = why
  return plan
}
/** план взят по главному слову длинного предмета («мама» из «мама в больницу») */
let byHead = false
/** план взят по роду предмета, а не по самому слову */
let byKind = false
function readVerb(toks: readonly Tok[], ws: readonly string[], said: readonly Verb[], alone: boolean): Composed | null {
  let verbs = said
  const { from, to } = verbs[0]
  // после знака — пояснение, если до него предмет уже назван
  let end = ws.length
  const holds = (gs: readonly Group[]) => gs.some((g) => g.found && !g.prep && g.found.mask & OBJECT)
  const was = holds(groupsIn(toks, ws, 0, from))
  const some = (gs: readonly Group[]) => holds(gs) || gs.some((g) => g.prep && verbs.some((v) => v.act.preps.includes(g.prep!)))
  /** действие, которому предмет не нужен: «подстричься», «погулять» */
  const lone = /(?:ся|сь)$/.test(ws[from]) || verbs.some((v) => !!anyRow(v.act.block, '-', []))
  for (let i = to; i < end; i++) {
    const story = (!toks[i].kind && isStory(ws[i])) || (toks[i].kind === 'prep' && /^(?:ней|ним|нем|ними|них|нею)$/.test(ws[i + 1] ?? '') && i + 2 < ws.length && !toks[i + 2].kind) || (toks[i + 1]?.kind === 'time' && !toks[i].kind && kindOf(verbs[0].act.block.head) !== 'купля' && nounAt([ws[i]], 0)?.mask === 1)
    if (!(toks[i].cut || story) || !(was || (i > to && (lone || some(groupsIn(toks, ws, to, i)))))) continue
    end = i
    // «отнести телефон в ремонт экран разбит», «пожаловаться зарплату не платят»: о ком рассказ — тоже рассказ
    if (toks[i].cut) continue
    let last = i
    while (last > to && toks[last - 1].kind === 'light') last--
    const gs = groupsIn(toks, ws, to, last)
    const about = gs[gs.length - 1]
    if (about && !about.prep && about.to === last && (was || lone || some(gs.slice(0, -1)))) end = about.from - about.adj.length
  }
  // «купить молоко, хлеб и яйца»: за знаком — ещё предметы того же рода, а не пояснение
  const kin = (a: Group, b: Group) => !!a.found && !!b.found && a.found.nouns.some((n) => b.found!.nouns.some((m) => n.classes.some((c) => m.classes.includes(c))))
  const listed = end < ws.length && !was ? groupsIn(toks, ws, to, end).find((g) => g.found && !g.prep && g.found.mask & OBJECT) : undefined
  while (listed && end < ws.length) {
    let stop = end + 1
    while (stop < ws.length && !toks[stop].cut) stop++
    const more = groupsIn(toks, ws, end, stop)
    const things = more.slice(0, more.some((g) => g.prep) ? more.findIndex((g) => g.prep) : more.length)
    const buys = kindOf(verbs[0].act.block.head) === 'купля'
    if (!things.length || things.length > 3 || ws.slice(end, stop).some((w, i) => !toks[end + i].kind && isStory(w))) break
    if (!things.every((g) => !g.odd && (g.found ? g.found.mask & STRICT && (buys || kin(g, listed) || verbs.some((v) => !!pick(v.act.block, g))) : buys && looksObject(g.word)))) break
    end = stop
  }
  const after = groupsIn(toks, ws, to, end)
  // «посылку отнести на почту», «книгу сдать в библиотеку»: предмет стоит впереди вплотную к действию, а после него — только место
  const ahead = from > 0 && !toks[from].cut ? groupsIn(toks, ws, 0, from).find((g) => g.to === from && !g.prep && !!g.found && !!(g.found.mask & (g.found.nouns.some(isAlive) ? STRICT : OBJECT))) : undefined
  const near = after.some((g) => !g.found && !g.prep && g.from === to && looksObject(g.word)) || after.some((g) => g.found && (g.prep ? !ahead && verbs.some((v) => v.act.preps.includes(g.prep!)) : g.found.mask & STRICT || (from === 0 && g.found.mask & OBJECT)))
  // «словарные слова учить», «окна помыть»: предмет раньше действия
  const comma = toks.slice(0, from).findLastIndex((x) => x.cut)
  const close = near || comma < 1 ? [] : groupsIn(toks, ws, comma, from)
  // «ящик не задвигается, посмотреть»: предмет назван до рассказа о нём
  const tale = toks.findIndex((x, i) => i < from && !x.kind && isStory(ws[i]))
  const named = tale > 0 ? groupsIn(toks, ws, 0, tale) : []
  const before = near ? [] : holds(close) ? close : holds(named) ? named : groupsIn(toks, ws, 0, from)
  const groups = [...before, ...after]
  // стоит в стороне от действия, но сказано: план должен учесть и это
  const head = verbs[0].act.block.head
  const extra = [...(near ? besides(toks, ws, 0, from, head) : holds(close) && comma > 0 ? besides(toks, ws, 0, comma, head) : []), ...(MENDING.has(head) ? [] : besides(toks, ws, end, ws.length).map((g) => ({ ...g, topic: true })))]
  // «собака напрудила на палас, убрать запах»: рассказ плана не требует, но подсказывает, чей и откуда запах
  if (near && from > 1 && !extra.length && ws.slice(0, from).some((w, i) => !toks[i].kind && isStory(w))) extra.push(...groupsIn(toks, ws, 0, from).filter((g) => g.found && (g.prep || g.found.nouns.some((n) => n.classes.some((c) => HINTS.has(c))))).map((g) => ({ ...g, hint: true })))
  const words = spokenAt(toks, ws, to, end) ?? spokenAt(toks, ws, 0, from)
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
    // строки поправок (fix) — про свои слова: «вернуть, отправить | ребёнка в школу» не делает «отправить главу» возвратом
    const headed = (head: string) => verbs.some((v) => !v.act.fix && v.act.block.head === head)
    if (headed('вернуть') && groups.some((g) => !g.prep && forWhom(g, ws)) && !groups.some((g) => g.found?.nouns.some((n) => n.classes.some((c) => OWED.has(c)))))
      verbs = actsAt(['отдать'], 0).map((v) => ({ ...v, from, to }))
    if (headed('отдать') && groups.some((g) => !g.prep && forWhom(g, ws)) && groups.some((g) => !g.prep && g.found && g.found.mask & OBJECT && g.found.nouns.every((n) => n.classes.some((c) => FILES.has(c)))))
      verbs = actsAt(['отправить'], 0).map((v) => ({ ...v, from, to }))
    const gives = headed('отдать')
    // «отдать сноуборд на заточку», «сдать куртку в ремонт» — мастерская, а не чужие руки
    const fix = verbs.some((v) => CARRY.has(v.act.words[0])) && ws.some((w, i) => i > 0 && FIXING.test(w) && /^(?:в|на)$/.test(ws[i - 1]))
    const wash = verbs.some((v) => CARRY.has(v.act.words[0])) && ws.some((w, i) => i > 0 && WASHING.test(w) && /^(?:в|на)$/.test(ws[i - 1])) && groups.some((g) => !g.prep && (g.found ? g.found.nouns.some((n) => n.classes.some((c) => CLOTH.has(c))) : looksObject(g.word)))
    // «отдать соседу дрель» — кому, уже решено
    // «отдать зонт, который забыли у нас» — хозяину, а не в добрые руки
    const lost = gives && toks.length > 1 && LOST.test(whole)
    const hand = lost || gives && !fix && !/^(?:по|пере)?дар/.test(ws[from]) && groups.some((g) => !g.prep && forWhom(g, ws)) && groups.some((g) => g.found && !g.prep && g.found.mask & OBJECT && !g.found.nouns.some((n) => isAlive(n) || n.name === 'дела' || n.classes.some((c) => OWED.has(c))))
    const special = wash ? 'отдать в химчистку' : fix ? 'отдать в ремонт' : hand ? 'отдать лично' : null
    if (special) {
      const act = actions().byWord.get('отдать')!.find((a) => a.block.head === special)!
      const at = groups.findIndex((g) => g.found && !g.prep && g.found.mask & OBJECT && !forWhom(g, ws))
      const plan = (at < 0 ? null : planFor(act, groups, at, ws, null, words, extra)) ?? (words ? anyPlan({ ...act, words: ['отдать'] }, words, groups.some((g) => !g.prep && g.found && g.found.mask & OBJECT), false, [...extra, ...groups]) : null)
      // «вернуть бывшей её вещи»: готовый план «Отдать вещи» — про ненужное, а здесь чужое и хозяин известен
      if (plan) return { ...plan, core: special === 'отдать лично' ? undefined : coresOf(verbs[0].act, groups, null, ws) }
    }
    // «записать клиентку на мелирование»: записывает мастер, а не идёт сам
    if (/^запи(?:сать|шу|ши|шем|шите)$/.test(ws[from]) && groups.some((g) => g.prep && g.found?.nouns.some((n) => n.classes.some((c) => SIGN_UP.has(c)))) && groups.some((g) => !g.prep && !(g.found && g.found.nouns.some((n) => n.classes.some((c) => MINE.has(c)))))) return no(`кого записать: ${ws.slice(to).join(' ')}`)
    // строка с соседним словом важнее строки с классом, а та — строки с группой, в каком бы файле они ни стояли
    // «поехать с друзьями на море», «сходить с мамой к врачу»: куда — важнее, чем с кем. План «с друзьями» — только если места никто не знает
    const placed = groups.some((g) => g.prep && TOWARD.has(g.prep))
    const company = ({ act }: Verb) => placed && GOING.has(act.words[0]) && act.preps.length > 0 && act.preps.every((p) => p === 'с' || p === 'со')
    const ways = groups.some((g) => g.found?.spare?.length) ? BY_PART : BY_ANY
    const turn = (by: readonly (readonly [By, Part])[], who: readonly Verb[]) => by.flatMap((w) => who.map((x) => [x, ...w] as const))
    const beside = ways.filter(([w]) => w === 'near')
    const other = ways.filter(([w]) => w !== 'near')
    const turns = verbs.some(company) ? [...turn(beside, verbs), ...turn(other, verbs.filter((v) => !company(v))), ...turn(other, verbs.filter(company))] : turn(ways, verbs)
    for (const [v, by, part] of turns) {
      let { act } = v
      const at = objectOf(act, groups, to, ws)
      if (at < 0) {
        const g = groups.find((x) => !x.found)
        why ||= g ? `предмет: ${ws.slice(g.from, g.to).join(' ')}` : `место предмета: ${ws.slice(from, to).join(' ')}`
        continue
      }
      if (doubtful(groups, at)) return no(`неясно: ${ws.slice(groups[at].from, groups[at].to).join(' ')}`)
      // «химия уравнения решить», «загс подать заявление»: первое слово — о чём, второе — что
      if (!near && ABOUT.has(kindOf(act.block.head))) for (const g of groups.slice(0, at)) if (!g.prep && g.found && g.found.mask & 0b1000001) g.topic = true
      // «обработать руки и стол», «тетради в клетку и обложки»: остальные предметы, которых строка не возьмёт, — своими шагами в конце
      const mine = pick(act.block, groups[at], around(groups, groups[at]), by, part)
      const rest: Own[] = []
      const own: Group[] = []
      if (mine)
        for (let i = at + 1; i < groups.length; i++) {
          const x = groups[i]
          if (x.prep !== null && !(x.prep === groups[at].prep && ws[x.from - 1] === 'и')) continue
          const comma = toks[x.from].cut || toks[x.from - x.adj.length]?.cut
          if (!(ws[x.from - 1] === 'и' || ws[x.from - x.adj.length - 1] === 'и' || comma)) continue
          if (x === mine.by || forWhom(x, ws) || (x.found ? !(cases(x) & cases(groups[at])) : !looksObject(x.word) || isStory(x.word))) continue
          // тот же ряд и та же строка — войдёт в шаги вместе с первым
          if (groups[i - 1].to >= x.from - x.adj.length - 1 && !own.length && sameRow(act.block, mine.row, x)) continue
          const plan = x.found ? planFor(act, [{ ...x, prep: groups[at].prep }], 0, ws) : null
          if (!plan && !(kindOf(act.block.head) === 'купля' || ws[x.from - 1] === 'и' || ws[x.from - x.adj.length - 1] === 'и')) continue
          own.push(x)
          const text = [act.words.join(' '), ...(groups[at].prep && !x.prep && !act.words.includes(groups[at].prep!) ? [groups[at].prep!] : []), ...toks.slice(x.from, x.to).filter((t) => t.kind !== 'time').map((t) => t.raw)].join(' ')
          rest.push({ step: text.charAt(0).toUpperCase() + text.slice(1), minutes: plan ? plan.minutes.reduce((n, m) => n + m, 0) : 5, does: [], what: [] })
        }
      if (rest.length) {
        const one = groups.filter((x) => !own.includes(x))
        const plan = planFor(act, one, one.indexOf(groups[at]), ws, by, words && { ...words, text: toks.slice(groups[at].from, groups[at].to).map((x) => x.raw).join(' ') }, extra, part)
        if (!plan) {
          why = miss
          continue
        }
        return { ...withRest(plan, { before: [], after: rest }), rest: { before: [], after: rest } }
      }
      const is = (classes: ReadonlySet<string>) => groups[at].found!.nouns.some((n) => n.classes.some((c) => classes.has(c)))
      // «сходить за хлебом» — купить, «сходить за посылкой» — забрать, «сходить за грибами» — собрать
      const buy = act.words[act.words.length - 1] === 'за' && is(SHOP) ? actions().byWord.get(groups[at].found!.nouns.some((n) => WILD.test(n.name)) ? 'собрать' : 'купить')! : null
      for (const one of buy ? buy.filter((a) => a.fix || a === mainAct(buy)) : [act]) {
        act = one
        const plan = planFor(act, groups, at, ws, by, words, extra, part)
        if (plan) return groups.length === 1 && !lead(groups[at]) ? { ...plan, say: straight(act, toks, groups[at], groups[at].from >= to ? to : 0) } : company(v) && by !== 'near' ? { ...plan, loose: true } : plan
      }
      why = miss.startsWith('не учтено') ? miss : `рамка: ${act.words.join(' ')} + ${groups[at].found!.nouns.map((n) => n.classes.join('/')).join('|')}`
    }
  }
  // класса нет — действие само по себе: предмет словами человека
  // «подстричься», «пожаловаться» предмета в винительном не берут
  const closed = /(?:ся|сь)$/.test(ws[from]) && !verbs.some((v) => PREPS.has(v.act.words[v.act.words.length - 1]))
  const own = closed || (words && isThing(verbs) && ABSTRACT.test(words.text.split(' ').slice(-1)[0].toLowerCase())) ? null : words
  const known = groups.some((g) => !g.prep && g.found && g.found.mask & OBJECT && !narrow(g.found))
  const living = groups.some((g) => !g.prep && g.found?.nouns.some(isAlive) && g.found.mask & OBJECT)
  const direct = !closed && groups.some((g) => !g.prep)
  // «засолить шкаф», «распечатать суп»: слова знакомые, а пара — нет
  const food = groups.map((g) => (!g.prep && g.found && g.found.mask & OBJECT ? g.found.nouns.some((n) => n.classes.some((c) => FOOD.has(c))) : null))
  if ((food.includes(false) && SALT.test(ws[from])) || (food.includes(true) && ON_PAPER.test(ws[from]))) return no('несовместимо')
  const all = [...extra, ...groups]
  // «попить чаю с бабушкой»: строка про гостью точнее строки «попить чаю», в каком бы файле она ни стояла
  const nearer = verbs.filter((v) => !!(anyRow(v.act.block, words ? (known ? '*' : '?') : '-', all)?.near))
  for (const { act } of new Set([...nearer, ...verbs])) {
    const core = coresOf(act, groups, null, ws)
    const taken = act.preps.length ? groups.find((g) => g.prep && act.preps.includes(g.prep)) : undefined
    const plan = anyPlan(act, own ?? (taken ? { text: 'это', from: taken.from, to: taken.to } : null), known || !!taken?.found, living, all, core) ?? (!direct || alone ? anyPlan(act, null, false, false, all, core) : null)
    if (plan) return own && groups.length === 1 && !groups[0].prep && !lead(groups[0]) ? { ...plan, say: `${act.words.join(' ')} ${own.text}` } : plan
    if (miss.startsWith('не учтено')) why = miss
  }
  return no(why || 'нет рамки')
}

const TOWARD = set('в во на к ко по за')
const GOING = set('поехать съездить ехать ездить отправиться сходить пойти идти ходить сгонять смотаться слетать полететь лететь выбраться рвануть махнуть выехать')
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
  if (/^(?:пройтись|пройти|пробежаться)$/.test(verb)) {
    if (ws.some((w) => /^(?:швабр|ерш|тряпк|щетк|губк|салфетк)/.test(w))) return 'помыть'
    if (ws.some((w) => /^пылесос/.test(w))) return 'пропылесосить'
  }
  if (/^(?:поставить|ставить|воткнуть|кинуть)$/.test(verb) && after(/^на$/, /^зарядку$/)) return 'зарядить'
  if (/^(?:посадить|сажать|высадить|посажу)$/.test(verb) && ws.some((w) => /^рассад/.test(w)) && ws.some((w) => /^(?:январ|феврал|март|апрел)/.test(w))) return 'посеять на рассаду'
  if (/^(?:занести|заносить|забить|записать|добавить|вбить)$/.test(verb) && after(/^(?:в|во)$/, /^(?:каталог|таблиц[уы]|баз[уы]|реестр|журнал|эксель|excel|1с|црм|срм|crm)$/)) return 'внести'
  return null
}
const BROKEN = /^(?:барахл|глючит|скрип(?:ит|ят)|стуч(?:ит|ат)|сломал|сломан|заедает|заедают|заклинил|искрит|подтекает|протекает|течет|дребезжит|отвалил|шатается|шатаются|болтается|глохнет|троит|дымит|воняет|отошл[аои]|треснул)/
const WORKS = /^(?:работает|включается|выключается|задвигается|выдвигается|открывается|закрывается|греет|крутится|заводится|заряжается|морозит|сливает|горит|печатает|ловит|держит|крутит|отжимает|набирает|показывает)$/
const LOST = /(?:^|[^а-яё])(?:забыл[аи]?|забыто[ей]|забытый|забытую|оставил[аи]?|чужо[йе]|чужую|чужие|хозяину|хозяйке|владельцу)(?=[^а-яё]|$)/i
/** вся фраза, вместе с тем, что отрезано как причина: «…который забыли у нас» */
let whole = ''
const MENDING = new Set(['починить', 'подтянуть', 'подклеить', 'вызвать', 'прочистить', 'отдать в ремонт'])
const OWED = set('долг деньги платёж показания')
const CLOTH = set('одежда верхняя деликат текстиль постель ковёр обувь мягмеб аксессуар сумка')
const SIGN_UP = set('процедура врач ветеринар школа курс спорт обследование')
const MINE = set('ребёнок родные собака кошка грызун кролик птица имя друг')
const CARRY = set('отдать сдать отнести отвезти вернуть нести везти отдавать сдавать')
const FIXING = /^(?:ремонт|починку|заточку|чистку|проявку|реставрацию|настройку|перетяжку|переделку|диагностику|полировку|перешив|замену|покраску|перекраску|сварку|шиномонтаж|мастерскую|ателье|сервис|автосервис|сервисный)$/
/** «отдать спецовку в стирку»: прачечная или химчистка */
const WASHING = /^(?:стирку|глажку|химчистку|чистку|прачечную)$/
const WILD = /^(?:гриб|ягод|черник|брусник|клюкв|земляник|морошк|опят|лисичк|хворост)/
const SHOP = set('продукт овощ фрукт мясо корм химия хозтовар алкоголь лекарство канцтовар косметика выпечка')
/** какой из предметов — тот, с которым делают: без предлога (не «кому» и не «чем») или с предлогом, который ставит действие */
/** «Светке», «маме» — кому, а не что */
const forWhom = (g: Group, ws: readonly string[]) => (g.found ? toWhom(g.found) || (!(g.found.mask & OBJECT) && !!(g.found.mask & DATIVE_ONLY) && g.found.nouns.some(isAlive)) : DATIVE_LIKE.test(ws[g.from]) && !looksObject(ws[g.from]))
function objectOf(act: Act, groups: readonly Group[], to: number, ws: readonly string[]): number {
  // «сходить за лекарствами для соседа»: предмет — слово сразу за «за»
  if (act.words.length > 1 && PREPS.has(act.words[act.words.length - 1])) return groups.findIndex((g) => g.found && !g.prep && ws1(g, to))
  if (act.preps.length) {
    const at = groups.findIndex((g) => g.prep && act.preps.includes(g.prep))
    // «написать маме в телеграм»: сначала тот, кому, — без предлога
    if (at >= 0 && !(act.both && groups.slice(0, at).some((g) => !g.prep))) return groups[at].found ? at : -1
    // «гастроскопия подготовиться», «дискретка разобраться»: предмет назван первым, без предлога
    const first = at < 0 ? groups.findIndex((g) => !g.prep && g.to <= to - act.words.length && g.found && g.found.mask & 0b1000001) : -1
    if (first >= 0) return first
    // «ответить Стасу»: у таких действий человек стоит в дательном и без предлога
    if (!act.both && !WHO.has(act.words[0])) return -1
  }
  const direct = groups.map((g, i) => [g, i] as const).filter(([g]) => !g.prep)
  // «насыпать курам зерна»: чья еда — важнее, чем сама еда
  if (FEED.has(act.words[0]) && direct.every(([g]) => !g.found || !(g.found.mask & OBJECT) || g.found.nouns.some((n) => n.classes.some((c) => FOOD.has(c) || c === 'корм')))) {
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
  подсыпать намекнуть пообещать отчитаться отписаться отзвониться поныть поплакаться`)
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

/** «батон молоко лампочка е14 корм»: вещи подряд — список покупок. В шаг идут слова человека, как он их написал */
const BASKET = new Set([...SHOP, 'детское', 'гарнир', 'свет', 'провод', 'посуда', 'разное', 'напиток', 'бумага'])
const BUY = set('купить докупить взять заказать прикупить набрать')
/** «режим держится 3 дня», «трекер пустой неделю» — рассказ, а не покупки: без глагола в списке бывают только вещи и их признаки */
const NO_GOODS = /^(?:дн[яеиюё]|день|дней|недел\p{L}*|месяц\p{L}*|год\p{L}*|лет|час\p{L}{0,2}|минут\p{L}*|раз\p{L}?)$/u
const isGoods = (toks: readonly Tok[], ws: readonly string[]) =>
  toks.every((t, i) => t.w === 'и' || t.kind === 'light' || t.kind === 'prep' || (t.kind === 'time' ? !NO_GOODS.test(t.w) : /\d/.test(t.w) || (!NO_GOODS.test(t.w) && (lemmas(t.w).size > 0 || nounAt(ws, i) !== null || isPlainAdj(t.w) || t.kind === 'num' || PACK.test(t.w)))))

const PACK = /^(?:пач\p{L}{1,3}|бутыл\p{L}{1,3}|банк\p{L}{1,2}|банок|пакет\p{L}{0,2}|упаков\p{L}{1,3}|десят\p{L}{1,3}|штук\p{L}?|шт|кг|кило|килограмм\p{L}?|грамм\p{L}?|гр?|л|литр\p{L}?|мл|рулон\p{L}{0,2}|короб\p{L}{1,3}|пучо?к\p{L}?)$/u
function basket(toks: readonly Tok[], ws: readonly string[], start: number): Composed | null {
  if (!start && !isGoods(toks, ws)) return null
  const groups = groupsIn(toks, ws, start, ws.length)
  // «список: сыр, колбаса, хлеб»
  if (groups.length > 2 && /^(?:список|покупки|продукты)$/.test(ws[groups[0].from]) && groups[0].to - groups[0].from === 1) groups.shift()
  const list: string[] = []
  let things = 0
  let goods = 0
  for (const [i, g] of groups.entries()) {
    // «2 батона», «творог 2 пачки»: число стоит при своей вещи
    const begin = (x: Group) => (x.prep ? Math.max(x.from - 1, 0) : x.from > start && toks[x.from - 1].kind === 'num' && !toks[x.from].cut ? x.from - 1 : x.from)
    const said = toks.slice(begin(g), groups[i + 1] ? begin(groups[i + 1]) : toks.length)
    const text = said.filter((x) => x.w !== 'и' && x.kind !== 'light' && x.kind !== 'time').map((x) => x.raw.toLowerCase()).join(' ')
    const add = () => (list[list.length - 1] += ` ${text}`)
    // «корм для кота», «таблетки от головы»: подробность к вещи перед ней
    if (g.prep) {
      if (!list.length || !/^(?:для|от|из|с|со|без)$/.test(g.prep)) return null
      add()
    } else if (list.length && !toks[begin(g)].cut && (PACK.test(g.word) || g.found?.nouns.some(isAlive))) add()
    else if (g.found) {
      if (!g.found.nouns.some((n) => n.classes.some((c) => BASKET.has(c)))) return null
      things++
      if (g.found.nouns.some((n) => n.classes.some((c) => SHOP.has(c)))) goods++
      list.push(text)
    } else if (list.length && /\d/.test(text)) add()
    else return null
  }
  // «аккредитация, тесты»: без «купить» покупки узнаём по тому, что среди них есть товар
  if (things < 2 || list.length > 12 || (!start && !goods)) return null
  via.push('купить | список')
  return {
    steps: ['Проверить, чего из списка правда нет дома', 'Дописать то, что ещё кончилось', 'Дойти до магазина или открыть доставку', `Взять по списку: ${list.join(', ')}`, 'Оплатить покупку', 'Разложить всё по местам'],
    minutes: [2, 1, 12, Math.min(20, 3 + 2 * list.length), 2, 4],
    verb: 'купить',
    noun: 'продукты',
  }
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
  // «анализ продаж», «анализ стихотворения» — не анализ крови
  if (g && ws[g.from] === 'анализ' && nounAt(ws, g.from)?.to === g.from + 1 && ws[g.from + 1] && !MEDICAL.test(ws[g.from + 1])) return no('анализ чего-то')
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
  if (!g.prep && (is(g, STUDY) || (is(g, STUDY_WORK) && groups.slice(1).some((x) => !x.prep))) && groups.length > 1) {
    const work = groups.find((x) => !x.prep && is(x, STUDY_WORK)) ?? g
    const noun = work.found!.nouns.find((n) => n.classes.some((c) => STUDY_WORK.has(c) || STUDY.has(c)))!
    for (const v of noun.classes.some((c) => STUDY_WORK.has(c)) ? USUAL.filter(([c]) => noun.classes.includes(c)).map(([, x]) => x) : ['заняться']) {
      for (const { act: a } of actsAt([v], 0)) {
        const got = frameFor(a.block, noun, groups)
        // предмет («физика») сам по себе — тема, остальное план учесть обязан
        const lost = unsaid(a.block.head, noun, groups.filter((x) => x === work || !is(x, STUDY)), [work], null)
        const filled = got && !lost && fill(got.row.steps!, noun, pluralOf(work), work)
        if (filled) {
          via.push(`${got.row.head} | ${got.row.who}`)
          return { ...filled, verb: v, noun: noun.name }
        }
      }
    }
  }
  if (!g.prep && groups.length > 1 && isFood(g.found) && groups.slice(1).every((x) => /^(?:с|со|на|в|во|под|из|по)$/.test(x.prep ?? '')) && groups.slice(1).some((x) => /^со?$/.test(x.prep!) && x.found && isFood(x.found))) {
    // «хлеб с маслом», «тост с сыром» — бутерброд, а не выпечка
    if (groups.length === 2 && /^(?:хлеб|булк|булочк|батон|тост|багет)/.test(ws[g.from]) && ON_BREAD.test(plain(groups[1].found?.nouns[0].name ?? ''))) return { steps: [], minutes: [], verb: '', noun: '', core: ['сделать бутерброд'], bare: true }
    for (const { act: a } of actsAt(['приготовить'], 0)) {
      const plan = planFor(a, groups, 0, ws)
      if (plan) return plan
    }
  }
  const bought = groups.length > 1 ? basket(toks, ws, 0) : null
  if (bought) return bought
  if (doubtful(groups, 0) || (groups[1] && alsoThing(g, groups[1], ws))) return no(`неясно: ${g.found.nouns[0].name}`)
  // второй предмет без предлога — «военка конспект», «хлеб молоко»: что из них дело, не ясно
  if (groups.slice(1).some((x) => !x.prep && !(x.found && (x.found.mask & 0b10000010 || toWhom(x.found))))) return no(`без глагола, два предмета: ${groups.map((x) => ws.slice(x.from, x.to).join(' ')).join(' + ')}`)
  const way = g.prep === 'к' || g.prep === 'ко' || g.prep === 'в' || g.prep === 'во' || g.prep === 'на' ? ['сходить'] : g.prep === 'за' ? (g.found.nouns.some((n) => WILD.test(n.name)) ? ['собрать'] : g.found.nouns.some((n) => n.classes.some((c) => SHOP.has(c))) ? ['купить'] : ['забрать', 'купить']) : g.prep ? [] : null
  const hasTime = toks.some((t) => t.kind === 'time')
  for (const noun of g.found.nouns) {
    const own = USUAL_WORD[noun.name]
      const byClass = USUAL.filter(([c]) => noun.classes.includes(c)).map(([, v]) => v)
    const rare = own || byClass.length || (groups.length < 2 && noun.words.length < 2) ? undefined : ownVerb(noun.name)
    const usually = own ? [own] : rare ? [rare] : byClass
    // «хлеб», «яйца» одним словом — список покупок, а не готовка
    const usual = way ?? (groups.length === 1 && noun.classes.includes('продукт') ? ['купить', ...usually] : usually)
    for (const v of usual) {
      const does = hasTime && v === 'записаться' ? 'сходить' : v
      const acts = actsAt(does.split(' '), 0)
      // строка про само слово точнее строки про его род, в каком бы файле она ни стояла: «терапия в 19» — не «у мастера»
      for (const [{ act: a }, by] of BY.flatMap((w) => acts.map((x) => [x, w] as const))) {
        // «в шкафу» — не «сходить за шкафом»: строка с предлогом ждёт свой предлог
        const way = a.preps.length ? a.preps : PREPS.has(a.words[a.words.length - 1]) ? a.words.slice(-1) : null
        if (g.prep && way && !way.includes(g.prep)) continue
        const got = frameFor(a.block, noun, groups, by)
        if (!got) continue
        const more: Group[] = []
        const lost = unsaid(a.block.head, noun, groups, [g, ...(got.by ? [got.by] : [])], null, more)
        if (lost) return no(`не учтено: ${lost}`)
        // «горячее масло на кончики»: действия нет, а слово непонятно — гадать, что это покупка, нельзя
        const dark = more[0] ?? groups.find((x) => x !== g && x.prep && !x.found && !x.cap)
        if (dark && v === 'купить') return no(`не учтено: ${dark.word}`)
        const filled = fill(got.row.steps!, noun, pluralOf(g), g)
        if (filled) {
          via.push(`${got.row.head} | ${got.row.who}`)
          // «диплом уже неделю» — то же дело, что «диплом» и «написать диплом»: в базе на него может быть свой план
          const said = ws.slice(g.from, g.to).join(' ')
          const core = groups.length > 1 || got.by ? undefined : way ? [`${does} ${said}`] : [said, `${does} ${plain(formOf(noun, pluralOf(g) ? 9 : 3) ?? said)}`]
          return { ...filled, verb: does, noun: noun.name, core }
        }
      }
    }
  }
  return no(`без глагола, класс: ${g.found.nouns.map((n) => n.classes.join('/')).join('|')}`)
}

const MEDICAL = /^(?:кров[ьи]|мочи|моча|кала|на|и|в|во|из|для|перед|завтра|сегодня|утром|щитовидки|гормонов|ребенка|ребенку|кота|кошки|собаки)$/
/** слово, у которого обычное дело не то, что у его класса: «гости в 7» — встретить, «инвентаризация в магазине» — провести */
/** «капчу на сайт», «арабская вязь буквы»: слово, которое знает только своя строка исправлений, — её глагол и есть привычный */
let rowVerbs: Map<string, string> | undefined
function ownVerb(name: string): string | undefined {
  if (!rowVerbs) {
    rowVerbs = new Map()
    for (const { names, read } of fileHeads(0))
      for (const line of read().split('\n'))
        for (const word of line.slice(0, line.indexOf(': ')).split(' + ')[0].split(',')) {
          const w = plain(word.trim())
          if (w[0] === '=' && !rowVerbs.has(w.slice(1))) rowVerbs.set(w.slice(1), names[0].name)
        }
  }
  return rowVerbs.get(name)
}
const USUAL_WORD: Readonly<Record<string, string>> = { аккредитация: 'сдать', кассация: 'подать', апелляция: 'подать', капча: 'поставить', чекап: 'пройти', патчи: 'наложить', дрон: 'запустить', скетч: 'нарисовать', тариф: 'сменить', скакалка: 'попрыгать на', батарейки: 'купить', лампочки: 'купить', чехол: 'купить', памперсы: 'купить', подгузники: 'купить', прокладки: 'купить', тампоны: 'купить', 'фильтр для воды': 'купить', 'фильтры для воды': 'купить', салфетки: 'купить', 'влажные салфетки': 'купить', гости: 'встретить', инвентаризация: 'провести', переучет: 'провести', согласие: 'оформить', 'согласие на поездку ребенка': 'оформить', доверенность: 'оформить', цветы: 'купить', ветпаспорт: 'оформить', инвента: 'провести', передержка: 'найти', 'слуховой аппарат': 'подобрать', 'родительский контроль': 'включить', авансовый: 'сдать', 'авансовый отчет': 'сдать', 'капли от клещей': 'капнуть', 'капли от блох': 'капнуть', 'маршрут экскурсии': 'составить', 'согласие на выезд': 'получить', 'согласие на выезд ребенка': 'получить', туалетка: 'купить', фейри: 'купить', газель: 'заказать', грузотакси: 'заказать', плесень: 'убрать', 'черная плесень': 'убрать', 'кредитная история': 'проверить', очки: 'купить', 'план урока': 'составить', др: 'организовать', 'карточка товара': 'сделать' }
const GONE = /^(?:нет|нету|кончил(?:ся|ась|ось|ись)|закончил(?:ся|ась|ось|ись)|заканчива(?:ется|ются)|кончается|кончаются)$/
const STUDY = set('предмет навык')
const STUDY_WORK = set('работа_письм задание конспект экзамен наизусть рабдок')

/** для проверок: все предметы и рамки как есть */
const NOTHING = set('это этот эту эти то все всё его ее её их чтото чтонибудь коечто что-то что-нибудь кое-что чего-нибудь чего-то куда-нибудь куда-то кому-нибудь кому-то что ли')
/**
 * «помыть», «надо купить завтра», «сдать бы это»: действие названо, а предмет — нет. Первым — само действие, за ним названия того
 * же действия с тем же управлением («вымыть» → «помыть»). Предмет есть, действие уже случилось («купил») или незнакомо — null
 */
const meant = (t: Tok) => t.kind !== 'time' && t.kind !== 'light' && !NOTHING.has(t.w)
/** «прийти на работу», «пригласить на ужин»: на вид «когда», а на деле «куда» — ради этого фразу и читают во второй раз */
export const headsFor = (task: string): boolean => widely(() => tokens(task)).filter(meant).length > tokens(task).filter(meant).length
export function bareAction(task: string): string[] | null {
  const all = tokens(task)
  const toks = all.filter(meant)
  const ws = toks.map((t) => t.w)
  const found = ws.length ? actsAt(ws, 0).filter((v) => !v.weak) : []
  if (!found.length || found[0].to !== ws.length || (told(ws[0]) && !all.some((t) => t.w === 'бы' || t.w === 'б'))) return null
  const names = found.map((v) => v.act.words.join(' '))
  for (const { act } of found) {
    if (act.fix) continue
    const head = actions().byWord.get(act.block.head.split(' ')[0])?.find((a) => a.block === act.block && a.words.join(' ') === act.block.head)
    if (head && head.preps.join() === act.preps.join()) names.push(act.block.head)
  }
  return [...new Set(names)]
}

/** знают ли рамки такое слово: действие или предмет; в словаре русских слов его может и не быть («выгулять», «посудомойка») */
export const inFrames = (w: string): boolean => actions().byWord.has(w) || actions().forms.has(w) || nounAt([w], 0) !== null
export const INSIDE = {
  /** «мытьё», «стирка»: слово само называет действие */
  namesAct: (w: string) => w in NOUN_ACTS,
  dictionary, actions, rowsOf, frameFor, formOf, fill, whereTo, isAlive, nounAt, select, suits, groupNamed, banned, kindOf,
  /** слова фразы, как их понял конструктор */
  groups(task: string): Group[] {
    const toks = tokens(task)
    return groupsIn(toks, toks.map((t) => t.w), 0, toks.length)
  },
  why(task: string): string {
    miss = ''
    return composed(task) ? '' : miss
  },
  /** строки рамок, из которых сложен план; пусто — плана нет */
  via(task: string): string[] {
    via = []
    return composed(task) ? via : []
  },
}
