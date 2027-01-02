import { PLANS } from './base-pack'
import { sameWords } from './base-shelf'
import { basePlan, dealOf, eachStep, ENTRIES, entryCodes, entryTitle, MAIN, WORD_COUNT, wordAt, type BasePlan } from './base-store'
import { normalize } from './breakdown-match'
import { goesByItself, hasLongWait, isWaitStep, RESULT, slowWait, splitMinutes } from './wait-steps'
export { isWaitStep, splitMinutes } from './wait-steps'

/**
 * Автономная оценка времени шага (владелец 18.11: «правильная, настоящая, самая близкая — как база микрошагов, без
 * модели»). Основа — 15 606 шагов готовых планов с минутами, оценёнными вручную (breakdown-minutes.ts). Любой шаг —
 * из базы, от модели или написанный человеком — получает время самого похожего шага базы:
 *   1) тот же шаг в плане этого дела; 2) тот же шаг в любом плане; 3) самые близкие по словам шаги (вес редких слов
 *   выше, глагол важнее, план похожего дела важнее) — медиана их минут; 4) медиана по глаголу; 5) 10 минут.
 * Работает на сервере без сети и без модели, ответ мгновенный.
 */

const STOP = new Set(
  'или для при если что как это все всё его её их они она оно себя свой своя свои своё под над про без через после перед между также чтобы когда нужно нужные нужный необходимые необходимо необходимый каждый каждую каждое каждой весь всю всего этот эту эти том тот той так уже ещё еще можно лучше более очень только'.split(
    ' ',
  ),
)

/** «Помыть посуду под горячей водой» → основы слов: «помыт», «посуд», «горяч», «водой»→«вод» */
function stem(w: string): string {
  let s = w.replace(/(ами|ями|ого|его|ому|ему|ыми|ими|ах|ях|ов|ев|ой|ей|ий|ый|ая|яя|ое|ее|ые|ие|ую|юю|ом|ем|ам|ям|а|я|о|е|ы|и|у|ю|ь)$/u, '')
  if (s.length < 3) s = w
  return s.slice(0, 6)
}

export function stepTokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-я0-9]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w))
  return [...new Set(words.map(stem))]
}

const norm = (t: string) => stepTokens(t).join(' ')

/** основа → её номер; слово словаря базы → номера его основ (31.12: 62 тысячи шагов лежат числами, а не строками) */
const stemIds = new Map<string, number>()
const stemsOfWord: (number | number[] | undefined)[] = new Array(WORD_COUNT)
function stemsOf(word: number): number | number[] {
  const ready = stemsOfWord[word]
  if (ready !== undefined) return ready
  // почти все слова словаря — просто слова: разбирать их как фразу незачем
  const w = wordAt(word)
  const list = (/^[а-я]{3,}$/.test(w) ? (STOP.has(w) ? [] : [stem(w)]) : stepTokens(w)).map((t) => {
    let id = stemIds.get(t)
    if (id === undefined) stemIds.set(t, (id = stemIds.size))
    return id
  })
  return (stemsOfWord[word] = list.length === 1 ? list[0] : list)
}

/** Много коротких списков основ: шаги планов или названия дел. По основе сразу видно, где она встречается */
class Rows {
  private from: number[] = [0]
  private flat = new Uint16Array(1 << 16)
  private n = 0
  private idf = new Map<number, number>()
  private lists = new Map<number, Uint32Array>()
  add(words: readonly number[]) {
    if (this.n + 200 > this.flat.length) {
      const more = new Uint16Array(this.flat.length * 2)
      more.set(this.flat)
      this.flat = more
    }
    const start = this.n
    const put = (id: number) => {
      for (let k = start; k < this.n; k++) if (this.flat[k] === id) return
      this.flat[this.n++] = id
    }
    for (const w of words) {
      const s = stemsOf(w)
      if (typeof s === 'number') put(s)
      else for (const x of s) put(x)
    }
    this.from.push(this.n)
  }
  get size() {
    return this.from.length - 1
  }
  length = (i: number) => this.from[i + 1] - this.from[i]
  at = (i: number, k: number) => this.flat[this.from[i] + k]
  has(i: number, id: number): boolean {
    for (let k = this.from[i]; k < this.from[i + 1]; k++) if (this.flat[k] === id) return true
    return false
  }
  /** списки для каждой основы: сколько раз встретилась, столько и мест — считаем один раз на все */
  private spread() {
    const count = new Uint32Array(stemIds.size)
    for (let k = 0; k < this.n; k++) count[this.flat[k]]++
    const all = new Uint32Array(this.n)
    const at = new Uint32Array(stemIds.size)
    for (let id = 0, sum = 0; id < count.length; id++) {
      at[id] = sum
      if (count[id]) this.lists.set(id, all.subarray(sum, sum + count[id]))
      sum += count[id]
    }
    for (let i = 0; i < this.size; i++) for (let k = this.from[i]; k < this.from[i + 1]; k++) all[at[this.flat[k]]++] = i
  }
  /** где встречается основа, по порядку */
  where(id: number | undefined): Uint32Array {
    if (!this.lists.size) this.spread()
    return (id === undefined ? undefined : this.lists.get(id)) ?? NOWHERE
  }
  /** вес основы: чем реже, тем больше; основы, которой здесь нет, — undefined */
  weight(id: number | undefined): number | undefined {
    if (id === undefined) return undefined
    let v = this.idf.get(id)
    if (v === undefined) {
      const n = this.where(id).length
      if (!n) return undefined
      this.idf.set(id, (v = Math.log(1 + this.size / n)))
    }
    return v
  }
  /** сумма весов списка i */
  total(i: number): number {
    let sum = 0
    for (let k = this.from[i]; k < this.from[i + 1]; k++) sum += this.weight(this.flat[k])!
    return sum
  }
  /** списки, где те же основы в том же порядке */
  same(ids: readonly (number | undefined)[]): number[] {
    let rare: Uint32Array = NOWHERE
    for (const id of ids) {
      const list = this.where(id)
      if (!list.length) return []
      if (rare === NOWHERE || list.length < rare.length) rare = list
    }
    return Array.from(rare).filter((i) => this.length(i) === ids.length && ids.every((id, k) => this.at(i, k) === id))
  }
}
const NOWHERE: Uint32Array = new Uint32Array(0)

type Index = { steps: Rows; minutes: Uint32Array; plan: Uint16Array; names: Rows }
let built: Index | null = null
/** шаги всех планов с минутами и названия планов: собирается с первого шага, которого нет в плане самого дела */
function index(): Index {
  if (built) return built
  const steps = new Rows()
  const minutes: number[] = []
  const plan: number[] = []
  eachStep((p, words, m) => {
    steps.add(words)
    minutes.push(m)
    plan.push(p)
  })
  const names = new Rows()
  const codes: number[] = []
  for (let i = 0; i < PLANS; i++) {
    codes.length = 0
    entryCodes(i, codes)
    names.add(codes)
  }
  built = { steps, minutes: Uint32Array.from(minutes), plan: Uint16Array.from(plan), names }
  return built
}
const idsOf = (tokens: readonly string[]) => tokens.map((t) => stemIds.get(t))
/** план базы с этим названием, буква в букву без знаков и регистра */
function planNo(title: string): number | undefined {
  const key = normalize(title)
  return sameWords(title).findLast((e) => e < PLANS && normalize(entryTitle(e)) === key)
}

/** такой же шаг уже есть в чьём-то плане: его минуты поставлены руками */
export function isBaseStep(text: string): boolean {
  const { steps } = index()
  const q = stepTokens(text)
  return q.length > 0 && steps.same(idsOf(q)).length > 0
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor((s.length - 1) / 2)]
}

/** взвешенная медиана: минута, на которую приходится середина суммарного веса */
function weightedMedian(items: { minutes: number; w: number }[]): number {
  const s = [...items].sort((a, b) => a.minutes - b.minutes)
  const total = s.reduce((a, x) => a + x.w, 0)
  let acc = 0
  for (const x of s) {
    acc += x.w
    if (acc >= total / 2) return x.minutes
  }
  return s[s.length - 1].minutes
}

/** слово, которого в базе нет вовсе, — самое редкое */
const UNKNOWN = Math.log(1 + 15000)
const sumIdf = (ids: readonly (number | undefined)[], rows: Rows) => ids.reduce<number>((a, id) => a + (rows.weight(id) ?? UNKNOWN), 0)

/**
 * Минуты одного шага; `deal` — название дела (план похожего дела весит больше). `skipPlan` — только для проверки
 * точности: оценить шаги дела, будто его плана в базе нет
 */
export function estimateStep(text: string, deal?: string, skipPlan?: string): number {
  return pieceOf(text) || Math.max(bySimilar(text, deal, skipPlan), slowWait(text, deal), chunkOf(text, deal))
}

/**
 * Кусок большой работы (30.12): глава диплома получала 20 минут — как «Написать письмо», двадцать билетов — тоже двадцать.
 * Глава и введение — по самой работе, билеты и вопросы — по их числу, ремонт — часы. 0 — обычный шаг
 */
function chunkOf(text: string, deal = ''): number {
  const t = text.toLowerCase().replace(/ё/g, 'е')
  const intro = /(?:^|\s)(?:введение|заключение|выводы)(?=\s|$)/.test(t)
  if (/^(?:написать|писать|дописать|переписать|сделать|доделать|закончить)\s/.test(t) && (intro || /(?:^|\s)(?:глав[ауы]|раздел|основную часть|(?:теоретическ|практическ)\S+)(?=\s|$)/.test(t))) {
    const work = `${deal} ${t}`.toLowerCase()
    const [chapter, small] = /диплом|диссертац|вкр|магистерск|выпускн/.test(work) ? [1200, 240] : /курсов|книг|роман|монограф|учебник/.test(work) ? [600, 120] : [240, 60]
    return intro ? small : chapter
  }
  // замечания к диплому — вечер работы, а не «поправить одну запятую»
  if (/^(?:исправить|внести|учесть|поправить|доработать|устранить)\s.*(?:замечани|правк|исправлени)/.test(t)) {
    const work = `${deal} ${t}`.toLowerCase()
    const mins = /диплом|диссертац|вкр|магистерск|выпускн/.test(work) ? 180 : /курсов|книг|роман|монограф|учебник/.test(work) ? 90 : /реферат|доклад|эссе|отч[её]т|стать|презентац|проект/.test(work) ? 30 : 0
    if (mins) return mins
  }
  const hands = HANDS.find(([re]) => re.test(t))
  if (hands) return hands[1]
  if (/^(?:кухня|ванная|комната|спальня|зал|гостиная|детская|коридор|прихожая|балкон)$/.test(t) && /убра|убор|прибра|поряд|чист/.test(deal.toLowerCase())) return 20
  const many = /^(выучить|учить|повторить|прорешать|разобрать|решить|ответить на)\s.*(?:билет|вопрос|задач|параграф)/.exec(t)
  if (!many) return 0
  const range = /(\d+)\s*(?:[-–—]|до|по)\s*(\d+)/.exec(t)
  const n = range ? Number(range[2]) - Number(range[1]) + 1 : Number(/\d+/.exec(t)?.[0] ?? 0)
  return n > 1 && n <= 200 ? n * (many[1] === 'повторить' ? 5 : 15) : 0
}

/**
 * ремонт руками: «Положить плитку» получала 12 минут, как «Положить ключи на место». Комната или ванная, не одна плитка,
 * и своими руками, а не бригадой: ванная — это дни, а не вечер (владелец 30.12: «не знаю, правда ли ремонт делается 4 часа»)
 */
const HANDS: readonly [RegExp, number][] = [
  [/^(?:снять|сбить|убрать|демонтировать|содрать)\s(?!.*(?:с|со)\s(?:\S+\s)?(?:плитк|кафел)).*(?:плитк|кафел)/, 360],
  [/^(?:положить|уложить|класть|выложить|поклеить)\s.*(?:плитк|кафел)/, 1200],
  [/^(?:снять|содрать|ободрать)\s.*(?:обои|обоев)/, 150],
  [/^(?:поклеить|наклеить|переклеить|клеить)\s.*(?:обои|обоев)/, 480],
  [/^(?:положить|уложить|постелить|настелить)\s(?!.*подложк).*(?:ламинат|линолеум|паркет|ковролин)/, 360],
  [/^(?:выровнять|зашпаклевать|шпаклевать|заштукатурить|оштукатурить|штукатурить)\s.*(?:стен|потол)/, 720],
  [/^(?:покрасить|побелить|красить)\s.*(?:стены|потолок|комнату|забор)/, 240],
  [/^(?:затереть|заделать)\s.*шв/, 180],
]
/** одна отвалившаяся плитка или дырка в стене — минуты, а не часы ремонта */
const pieceOf = (text: string) =>
  /^(?:приклеить|подклеить|положить|уложить|поклеить|наклеить|снять|зашпаклевать|заделать|замазать|закрасить|покрасить)\s(?:.*\s)?(?:одн[уо]|перв[уы]\S*|треснут|отвалив|отпавш|отклеив|кусо[кч]|уг[ао]л|участок|трещин|дырк)/.test(text.toLowerCase()) &&
  /плитк|кафел|обо[ий]|стен|потол|трещин|дырк/.test(text.toLowerCase())
    ? 20
    : /^(?:убрать|вывести|оттереть|отмыть|удалить|отстирать|закрасить|стереть)\s(?:\S+\s)?пят(?:н[оаы]|ен)/.test(text.toLowerCase())
      ? 20
      : 0

function bySimilar(text: string, deal?: string, skipPlan?: string): number {
  const { steps, minutes, plan, names } = index()
  const tokens = stepTokens(text)
  if (!tokens.length) return 5
  const q = idsOf(tokens)
  const skip = skipPlan === undefined ? -1 : (planNo(skipPlan) ?? -1)
  const keep = (i: number) => plan[i] !== skip
  const mins = (list: readonly number[]) => list.filter(keep).map((i) => minutes[i])
  const ex = mins(steps.same(q))
  if (ex.length) return median(ex)

  const dealTokens = deal ? idsOf(stepTokens(deal)) : []
  const qw = sumIdf(q, steps)
  const scores = new Map<number, number>()
  // совпало ли что-то кроме глагола: «Положить плитку» не должен брать время у «Положить ключи на место»
  const content = new Set<number>()
  q.forEach((t, k) => {
    const w = steps.weight(t)
    if (!w) return
    for (const i of steps.where(t)) {
      scores.set(i, (scores.get(i) ?? 0) + w)
      if (k > 0) content.add(i)
    }
  })
  const ranked: { minutes: number; w: number }[] = []
  for (const [i, shared] of scores) {
    if (!keep(i)) continue
    let s = shared / Math.sqrt(qw * steps.total(i))
    if (steps.at(i, 0) === q[0]) s *= 1.5
    if (q.length > 1 && !content.has(i)) s *= 0.6
    if (dealTokens.length) {
      const p = plan[i]
      const overlap = dealTokens.filter((t) => t !== undefined && names.has(p, t)).length
      if (overlap) s *= 1 + 3 * Math.min(1, overlap / Math.max(1, names.length(p)))
    }
    if (s >= 0.3) ranked.push({ minutes: minutes[i], w: s })
  }
  if (ranked.length) {
    ranked.sort((a, b) => b.w - a.w)
    return weightedMedian(ranked.slice(0, 9))
  }
  const byVerb = mins(Array.from(steps.where(q[0])).filter((i) => steps.at(i, 0) === q[0]))
  if (byVerb.length >= 3) return median(byVerb)
  return 10
}

/** Минуты на каждый шаг дела: свой план из базы — его минуты; иначе каждый шаг — по самым похожим шагам базы */
export function estimateDeal(title: string, steps: string[], known?: { steps: readonly string[]; minutes?: readonly (number | undefined)[] }): number[] {
  const p = planNo(title)
  const plan = p === undefined ? null : basePlan(p)
  const own = new Map<string, number>()
  plan?.steps.forEach((s, i) => own.set(norm(s), plan.minutes[i]))
  // план, которым поиск узнал дело («Пойти к психиатру» → «Сходить к психиатру»): его шаги — с его минутами
  // и его минуты важнее сырых: у плана из поиска уже поправка суммы (calibratePlan)
  known?.steps.forEach((s, i) => {
    const m = known.minutes?.[i]
    if (typeof m === 'number' && m > 0) own.set(norm(s), m)
  })
  return steps.map((s) => own.get(norm(s)) ?? estimateStep(s, title))
}

/**
 * Поправка суммы (22.11, research/30-estimate): шаги базы оценены по сетке с запасом («мелкие накладные» у каждого), и
 * сумма плана выходит в среднем в 1,4 раза больше, чем дело занимает целиком. Сверка со 151 делом, оценённым целиком
 * вручную: время дела ≈ 0,94 × сумма^0,93 (проверка «без себя» — каждое дело оценено поправкой, подобранной без него:
 * в пределах ×2 — 79 % дел против 71 % без поправки, у Estimator goblin.tools — 70 %). Число шагов не влияет.
 * Поправка сжимает только работу; долгое ожидание (сохнет ночь, ждать решения) не трогается.
 */
/** шаг, где работает машина, а не руки: «Запустить программу стирки», «Поставить в духовку на 40 минут» */
const MACHINE = /^(?:запустить|включить)\s+(?:программу|стирк|стиральн|посудомо|цикл|сушк|мультиварк|хлебопечк)|(?:в духовку|в духовке|запекать|выпекать|варить)\s.*(?:минут|час)/i
const CAL_K = 0.94
const CAL_P = 0.93
const NICE = [1, 2, 3, 4, 5, 7, 10, 12, 15, 20, 25, 30, 40, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720]
export const nice = (m: number) => (m >= 720 ? Math.round(m / 60) * 60 : NICE.reduce((b, x) => (Math.abs(x - m) < Math.abs(b - m) ? x : b), 1))

/** минуты шагов с поправкой суммы: работа сжимается, долгое ожидание как было, каждый шаг — не меньше минуты */
export function calibratePlan(steps: readonly string[], minutes: readonly number[]): number[] {
  const { work } = splitMinutes(steps, minutes)
  if (work <= 3) return [...minutes]
  const f = Math.min(1, (CAL_K * work ** CAL_P) / work)
  return minutes.map((m, i) => {
    const t = steps[i]?.trim() ?? ''
    // ожидание и работа машины (стирка, духовка, доставка) идут столько, сколько идут, — сжимаются только руки
    if (isWaitStep(t) || RESULT.test(t) || MACHINE.test(t) || goesByItself(t, m) || hasLongWait(t, m)) return m
    return Math.max(1, nice(m * f))
  })
}

/**
 * Время всего дела по одному названию — для дела без шагов (владелец 22.11: «у любого дела оценивалось время»). Дело,
 * которого нет в базе, получает время самых похожих дел базы по словам названия: глагол и редкие слова весят больше,
 * без совпадения кроме глагола дело чужое («Покрасить забор» не «Покрасить волосы»). Медиана — по логарифму: у дел
 * от минут до дней середина считается в разах, а не в минутах. Нет похожих — медиана по глаголу, потом 30 минут.
 */
/** названия дел базы, за ними синонимы — те же планы другими словами («Мытьё посуды», «Закинуть стирку»): больше слов, по которым
 *  узнать похожее. of — чей это план */
type TitleIx = { titles: Rows; of: number[] }
let titleBuilt: TitleIx | null = null
function titleIndex(): TitleIx {
  if (titleBuilt) return titleBuilt
  const titles = new Rows()
  const of: number[] = []
  const codes: number[] = []
  for (let e = 0; e < ENTRIES; e++) {
    // шаблоны «Дел» и названия без своего плана время не подсказывают
    if (dealOf(e) >= PLANS || (e >= PLANS && e < MAIN)) continue
    codes.length = 0
    entryCodes(e, codes)
    titles.add(codes)
    of.push(dealOf(e))
  }
  titleBuilt = { titles, of }
  return titleBuilt
}
/** сколько твоей работы в плане базы: считается, только когда план оказался похожим */
const totals = new Map<number, number>()
function totalOf(plan: number): number {
  let total = totals.get(plan)
  if (total === undefined) {
    const p: BasePlan = basePlan(plan)
    totals.set(plan, (total = splitMinutes(p.steps, calibratePlan(p.steps, p.minutes)).work))
  }
  return total
}

const logMedian = (items: { minutes: number; w: number }[]) =>
  weightedMedian(items.map((x) => ({ minutes: Math.log(Math.max(1, x.minutes)), w: x.w })))

export function estimateTitle(title: string, skip?: string): number {
  const tokens = stepTokens(title)
  if (!tokens.length) return 30
  const { titles, of } = titleIndex()
  const q = idsOf(tokens)
  // только для проверки точности: оценить дело, будто его плана (и синонимов) в базе нет
  const skipPlan = skip ? (planNo(skip) ?? -1) : -1
  const qw = sumIdf(q, titles)
  const scores = new Map<number, number>()
  const content = new Set<number>()
  q.forEach((w, k) => {
    const v = titles.weight(w)
    if (!v) return
    for (const i of titles.where(w)) {
      scores.set(i, (scores.get(i) ?? 0) + v)
      if (k > 0) content.add(i)
    }
  })
  const ranked: { plan: number; w: number }[] = []
  for (const [i, shared] of scores) {
    if (of[i] === skipPlan) continue
    let s = shared / Math.sqrt(qw * titles.total(i))
    if (titles.at(i, 0) === q[0]) s *= 1.4
    if (q.length > 1 && !content.has(i)) continue
    if (s >= 0.35) ranked.push({ plan: of[i], w: s * s })
  }
  const timed = (list: { plan: number; w: number }[]) => Math.round(Math.exp(logMedian(list.map((x) => ({ minutes: totalOf(x.plan), w: x.w })))))
  if (ranked.length) {
    ranked.sort((a, b) => b.w - a.w)
    return timed(ranked.slice(0, 7))
  }
  const byVerb = Array.from(titles.where(q[0])).filter((i) => titles.at(i, 0) === q[0] && of[i] !== skipPlan).map((i) => ({ plan: of[i], w: 1 }))
  if (byVerb.length >= 3) return timed(byVerb)
  return 30
}
