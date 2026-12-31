import { isLongWait } from './ai/agents/wait-steps'
import { goesWith } from './resume'
import { nameless, startOf, stepHref, TASK_MAX } from './break-task'
import { plural } from './plural'
import { tryOf } from './stuck-steps'
/**
 * «Дела» (прототип этапа 2, research/24-product-teardown/PLAN.md): куда уходят шаги после дробления и мысли, которые
 * пришли во время сессии. Только на устройстве (localStorage), как вся память Напарника. Ничего не сгорает и не
 * помечается «просрочено»: у дела есть только сделанные и следующие шаги.
 */
export type DealStep = { text: string; minutes?: number; done?: boolean }
/** Часть дня вместо часов (у Tiimo: ANYTIME / MORNING / DAY / EVENING). Точного времени у дела нет: поминутный план
 *  у них же главная жалоба («отстаю и бросаю»), а «когда угодно» ничего не просрочивает */
export type DayPart = 'any' | 'morning' | 'day' | 'evening'
export const DAY_PARTS: { key: DayPart; label: string; short: string }[] = [
  { key: 'any', label: 'Когда угодно', short: 'Любое' },
  { key: 'morning', label: 'Утро', short: 'Утро' },
  { key: 'day', label: 'День', short: 'День' },
  { key: 'evening', label: 'Вечер', short: 'Вечер' },
]
export type Deal = {
  id: string
  title: string
  steps: DealStep[]
  createdAt: number
  when?: DayPart
  /** «Оценить» нажато: у дела и у шагов показано время (как у goblin.tools — по запросу, а не всегда) */
  estimated?: boolean
  /** время дела без шагов (оценено по названию, 22.11) — у дела с шагами время = сумма шагов */
  minutes?: number
  /** долгое ожидание дела (сохнет ночь, ждать решения): показывается отдельно от твоего времени */
  wait?: number
  /** отпечаток плана, который предложил кот: совпадает с шагами — человек в нём ничего не менял (planOf) */
  auto?: number
}
/** Карточка после сессии (у Shimmer — «Win / Action / Insight»): что получилось, что дальше, что понял */
export type WinCard = { id: string; at?: number; win: string; next?: string; insight?: string; minutes?: number }
export type Thought = { id: string; text: string; at: number }

const DEALS_KEY = 'naparnik:deals'
const THOUGHTS_KEY = 'naparnik:thoughts'
const CARDS_KEY = 'naparnik:cards'
const EVENT = 'naparnik:memory'

/** Записи, которые телефон не дал сохранить (место кончилось, хранилище закрыто): живут, пока открыта страница */
export const unsaved = new Map<string, string>()
function read<T>(key: string, fallback: T): T {
  try {
    const raw = unsaved.get(key) ?? window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
/** false — на телефон не легло: до конца визита запись на месте, но говорить «запомнил» нельзя */
function write(key: string, value: unknown): boolean {
  const raw = JSON.stringify(value)
  let stored = true
  try {
    window.localStorage.setItem(key, raw)
    unsaved.delete(key)
  } catch {
    unsaved.set(key, raw)
    stored = false
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { key } }))
  return stored
}
/** Касается ли запись экрана «Дел»: на остальные он себя не перерисовывает (31.12). События без ключа — «изменилась вся память» */
export function touchesDeals(e?: Event): boolean {
  const key = (e as CustomEvent<{ key?: string } | null> | undefined)?.detail?.key
  return !key || [DEALS_KEY, THOUGHTS_KEY, CARDS_KEY, 'naparnik:starts'].includes(key)
}
const uid = () => Math.random().toString(36).slice(2, 10)
/** Одно и то же дело: большие буквы, «ё», лишние пробелы, кавычки и точка в конце не в счёт. «Отчёт.» и «отчет» — одно */
const plain = (t: string) =>
  t
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .replace(/^[\s«"„“']+|[\s»"“”'.!?…,;:]+$/g, '') || t.trim()
export const sameText = (a: string, b: string) => plain(a) === plain(b)
/**
 * Что стоит в поле: список или одно дело — оно словами человека, как есть. То, что уже лежит в «Делах» делом или шагом, — одно,
 * сколько бы в нём ни было «;» (№67). Пустые записи («дело», «и всё такое») в список не входят (№64)
 */
export function inField(text: string, split: (t: string) => string[]): string[] {
  const all = split(text)
  if (all.length < 2 || wordsOf(getDeals()).some((t) => same(t, text))) return [text.trim()]
  const real = all.filter((t) => !nameless(t))
  return real.length ? real : [text.trim()]
}
const same = sameText

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isAmount = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
/**
 * Записи памяти, какими бы они ни пришли: оборванные, из старой версии, из файла копии. Слова человека (`words`) остаются
 * всегда; поле, которое ни на что не похоже, убирается одно, нет номера — номером становятся слова. Раньше дело с чужой
 * пометкой «когда» считалось, но на экране его не было. Правит на месте
 */
function records<T extends { id: string }>(list: unknown, words: keyof T, fields: { [K in keyof T]?: (v: unknown) => boolean }): T[] {
  if (!Array.isArray(list)) return []
  const good = list.filter((x): x is T => x !== null && typeof x === 'object' && isText(x[words]))
  for (const x of good) {
    for (const k in fields) if (x[k] !== undefined && !fields[k]!(x[k])) delete x[k]
    if (!isText(x.id)) x.id = plain(String(x[words]))
  }
  return good
}
const stepsOf = (d: { steps?: unknown }): DealStep[] =>
  Array.isArray(d.steps) ? d.steps.filter((s) => s && isText(s.text)).map((s) => (s.minutes === undefined || isAmount(s.minutes) ? s : { ...s, minutes: undefined })) : []
/** и память телефона, и файл копии (lib/backup.ts) читают дела только так */
export function asDeals(list: unknown): Deal[] {
  const deals = records<Deal>(list, 'title', { minutes: isAmount, wait: isAmount, when: (v) => DAY_PARTS.some((p) => p.key === v) })
  for (const d of deals) d.steps = stepsOf(d)
  return deals
}
export const getDeals = (): Deal[] => asDeals(read<unknown>(DEALS_KEY, []))

export const dealDone = (d: Deal) => d.steps.length > 0 && d.steps.every((s) => s.done)
const openSteps = (d: Deal) => d.steps.filter((s) => !s.done)
/** «Курсовая: 5 минут нарочно криво» из «Не могу начать» — подход к делу «Курсовая», а не другое дело и не шаг его плана */
const isTry = (d: Deal, step: string) => step.startsWith(tryOf(d.title))
const bare = ({ text, minutes }: DealStep): DealStep => (minutes === undefined ? { text } : { text, minutes })
/** шаги законченного дела для нового раза: те же, без отметок; дело, которое отмечали целиком, снова без шагов */
export const anew = (d: Deal): DealStep[] => (isWhole(d) ? [] : d.steps.map(bare))
const printOf = (steps: readonly DealStep[]) => {
  let h = 7
  for (const s of steps) for (const c of `${plain(s.text)}\n`) h = (h * 31 + (c.codePointAt(0) ?? 0)) | 0
  return h
}

/** В плане есть что-то от человека: сделанный шаг, свои слова, убранный или добавленный шаг. Иначе это план кота, как был */
export const isOwn = (d: Deal) => d.auto !== printOf(d.steps) || d.steps.some((s) => s.done)
/** дело без шагов или с планом кота как есть (сделанные шаги не мешают): срок у него бывает и по названию (lib/deal-time.ts) */
export const asGiven = (d: Deal) => !d.steps.length || d.auto === printOf(d.steps)

/** План дела, с которым ещё есть что делать: шаги, которые ждут, и сколько уже сделано */
export type LivePlan = {
  id: string
  title: string
  steps: DealStep[]
  done: number
  own: boolean
  /** дело закончено, план — для нового раза: отметки снимет upsertDeal(title) */
  again?: true
}
function livePlan(d: Deal | undefined): LivePlan | null {
  const steps = d ? openSteps(d) : []
  // дело из одного шага с тем же названием — ещё не план: его и просят разломать
  if (!d || !steps.length || (d.steps.length === 1 && same(steps[0].text, d.title))) return null
  return { id: d.id, title: d.title, steps, done: d.steps.length - steps.length, own: isOwn(d) }
}
/**
 * План по названию дела; дела нет или оно ещё не разломано — null. Законченное дело берут снова (посуда, отчёт): если его
 * шаги человек правил под себя, новый раз — тоже по ним, а не по готовым
 */
export function planOf(title: string): LivePlan | null {
  const deals = getDeals()
  const d = deals.find((x) => same(x.title, title))
  if (!d || !dealDone(d)) return livePlan(d) ?? livePlan(begun(deals, title))
  if (d.steps.length < 2 || d.auto === printOf(d.steps)) return null
  return { id: d.id, title: d.title, steps: anew(d), done: 0, own: true, again: true }
}
/** «Дописать диплом», а «Написать диплом» уже начат и ждёт: это он и есть (№34). Подходят двое — не угадываем */
function begun(deals: Deal[], title: string): Deal | undefined {
  const fit = deals.filter((d) => d.steps.some((s) => s.done) && openSteps(d).length > 0 && goesWith(title, d.title))
  return fit.length === 1 ? fit[0] : undefined
}
/** План дела по номеру (кнопка в «Делах», следующий шаг) */
export const planById = (id: string | null | undefined): LivePlan | null => (id ? livePlan(getDeals().find((d) => d.id === id)) : null)
/** Шаг ещё ждёт: дело на месте, и в нём он не отмечен. Номера дела нет — судить не по чему, значит ждёт */
export function stepWaits(step: string, dealId?: string | null): boolean {
  if (!dealId) return true
  const d = getDeals().find((x) => x.id === dealId)
  return !!d && (openSteps(d).some((s) => same(s.text, step)) || (!d.steps.length && same(d.title, step)) || (isTry(d, step) && !dealDone(d)))
}
/** Старая очередь шагов не знает про отметки в «Делах»: из неё — только то, что в деле ещё не сделано и не убрано (№3) */
export function stillOpen(title: string, steps: readonly string[]): string[] {
  const d = getDeals().find((x) => same(x.title, title))
  if (!d?.steps.length) return [...steps]
  const open = openSteps(d)
  return steps.filter((t) => open.some((s) => same(s.text, t)))
}
const inAddress = (t: string) => startOf(t.trim()).trim()
const wordsOf = (deals: Deal[]) => deals.flatMap((d) => [d.title, ...d.steps.map((s) => s.text)])
/**
 * В адресе едет только начало длинного дела или шага — целиком его слова лежат в «Делах». Сначала ищем под этим номером, а
 * номера нет (старая ссылка, повтор прошлого шага) — в остальных. Короткий текст в адресе и так целый
 */
export function inFull(start: string, id?: string | null): string {
  if (start.length < TASK_MAX / 2) return start
  const deals = getDeals()
  const own = deals.find((x) => x.id === id)
  return wordsOf(own ? [own, ...deals] : deals).find((t) => t.length > TASK_MAX && inAddress(t) === start) ?? start
}
/** Слова, которые в адрес не помещаются, сперва ложатся в «Дела» целиком; в ответ — номер дела. Короткие — ничего не пишем */
export function keepWhole(text: string): string | undefined {
  const t = text.trim()
  if (t.length <= TASK_MAX) return undefined
  // подпись старта у очень длинного дела обрезана (lib/memory.ts): узнаём его по началу, а не кладём второй раз
  const longer = wordsOf(getDeals()).find((x) => x.startsWith(t))
  return dealIdOf(t) ?? (longer && dealIdOf(longer)) ?? upsertDeal(t)?.id
}
/**
 * Открыть Фокус с этим шагом — для всех кнопок «Начинаю», «Повторить», «Разломать»: длинный шаг не теряет ни слова. Пишет в
 * память, поэтому звать при нажатии, а не при отрисовке
 */
export const focusHref = (step: string, more: Record<string, string | number | null | undefined> = {}): string =>
  stepHref(step, { ...more, deal: keepWhole(step) ?? more.deal })
const COUNT = ['', 'Один', 'Два', 'Три', 'Четыре', 'Пять', 'Шесть', 'Семь', 'Восемь', 'Девять']
/** Слова кота, когда дело уже разломано: не «Разломал на N шагов», а сколько сделано и с чего дальше (№21, 23) */
export const keptLine = (done: number): string =>
  // каждое предложение на своей строке пузыря: сам браузер рвал «Один шаг / уже есть. Дальше этот.»
  done < 1 ? 'Это уже разломано.\nНачнём *с этого*.' : `${COUNT[done] ? `${COUNT[done]} ${plural(done, 'шаг', 'шага', 'шагов')} уже есть` : `Шагов сделано: ${done}`}.\nДальше *этот*.`

/**
 * Положить дело. Оно уже лежит — встаёт наверх, а его шаги остаются: план кота никогда не ложится поверх того, что человек
 * сделал или написал сам (29.12, №21; раньше свои шаги молча менялись на готовые, и вернуть их было нельзя). Заменить
 * можно только нетронутый план кота. Менять отдельный шаг — replaceStep.
 * Дело сделано целиком, а человек кладёт его снова (посуда, полы, отчёт) — это новый раз: все шаги с чистого листа и дело
 * сверху. Раньше оно оставалось зачёркнутым и без кнопки старта (29.12).
 * Пустое слово («дело», «что-то ещё») карточкой не становится, откуда бы оно ни пришло (№64): null
 */
export function upsertDeal(title: string, steps: DealStep[] = []): Deal | null {
  const deals = getDeals()
  const found = deals.find((d) => same(d.title, title)) ?? (steps.length ? undefined : begun(deals, title))
  if (!found) {
    if (nameless(title)) return null
    const deal: Deal = { id: uid(), title: title.trim(), steps, createdAt: Date.now(), ...(steps.length ? { auto: printOf(steps) } : {}) }
    write(DEALS_KEY, [deal, ...deals])
    return deal
  }
  const again = dealDone(found)
  if (steps.length && !planOf(found.title)?.own) {
    found.steps = steps.map(bare)
    found.auto = printOf(steps)
    // шаги могли смениться — время, посчитанное для старых, не показываем
    delete found.estimated
    delete found.wait
  } else if (again) found.steps = anew(found)
  if (again) found.createdAt = Date.now()
  write(DEALS_KEY, [found, ...deals.filter((d) => d !== found)])
  return found
}

/**
 * Положить сразу несколько дел одной записью: порядок — как написано, первое сверху. Уже лежащие встают наверх со своими
 * шагами (upsertDeal), повтор в самом списке — одно дело, пустые слова («дело», «что-то ещё») — не дело, откуда бы они ни
 * пришли (№64). false — телефон не дал сохранить
 */
export function upsertDeals(titles: readonly string[]): boolean {
  const before = getDeals()
  const top: Deal[] = []
  for (const t of titles) {
    if (!t.trim() || nameless(t) || top.some((d) => same(d.title, t))) continue
    const found = before.find((d) => same(d.title, t)) ?? begun(before, t)
    if (found && top.includes(found)) continue
    if (found && dealDone(found)) {
      found.steps = anew(found)
      found.createdAt = Date.now()
    }
    top.push(found ?? { id: uid(), title: t.trim(), steps: [], createdAt: Date.now() })
  }
  return !top.length || write(DEALS_KEY, [...top, ...before.filter((d) => !top.includes(d))])
}

/** Связки и «когда»: добавили, убрали или сменили — дело то же */
const SIDE =
  /^(?:[аиуя]|но|не|бы|ли|же|мне|это|еще|уже|тоже|просто|сегодня|завтра|послезавтра|сейчас|потом|утром|днем|вечером|ночью|срочно|быстро|понедельник|вторник|сред[ау]|четверг|пятниц[ау]|суббот[ау]|воскресенье)$/
/** «с друзьями» и «к друзьям» — разное, «на кухне» и «в кухне» — одно */
const PREPS = /^(?:во?|на|со?|ко?|по|об?|от|до|из|за|для|при|про)$/
type Word = { w: string; prep: string }
/** слова, по которым одно дело отличают от другого, вместе с предлогом; буква в конце — номер («вариант А»), а не связка */
function keyWords(t: string): Word[] {
  const out: Word[] = []
  let prep = ''
  const all = plain(t).match(/[\p{L}\p{N}]+/gu) ?? []
  all.forEach((w, i) => {
    const last = i === all.length - 1
    if (!last && PREPS.test(w)) return void (prep = /^(?:во?|на)$/.test(w) ? 'в' : w[0] === 'с' ? 'с' : w[0] === 'к' ? 'к' : w)
    if (!SIDE.test(w) || (last && w.length < 2)) out.push({ w, prep })
    prep = ''
  })
  // «Отметить пятницу»: кроме «когда», в деле ничего и нет — тогда это и есть дело
  return out.length > 1 || all.length < 2 ? out : all.map((w) => ({ w, prep: '' }))
}
const ENDING = /^(?:[аяоеиыуюьй]?|[аяуюоеыи][яюей]|[аяоеиы][мхв]|[аяиы]ми|[ое](?:го|му))$/
const ADJECTIVE = /[а-я]{2}(?:ая|яя|ую|юю|ое|ее|[ыи]й|ые|(?<![нтвлс])ие|[ыи]х|[ыи]м|[ое]го|[ое]му)$/
/** соседние клавиши и согласные, которые путают на слух */
const KEYS = 'йцукенгшщзхъ фывапролджэ ячсмитьбю зс дт бп гк жш вф ыи'
/**
 * То же слово: другое окончание или явная опечатка. В сомнении — другое: «Саше» и «Маше», «отметить» и «отменить»,
 * «включить» и «выключить» тоже отличаются одной буквой
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  if (/[^а-я]/.test(a + b)) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [x, y] = [a.slice(i), b.slice(i)]
  if ((i > 2 || (i > 1 && x.length < 2 && y.length < 2)) && ENDING.test(x) && ENDING.test(y)) return true
  const short = Math.min(a.length, b.length)
  if (short > 3 && x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)) return true
  // пропала или лишняя буква; в первых трёх — приставка, там сомневаемся. Слов без гласных не бывает: «хлб» — опечатка
  if (((i > 2 && short > 4) || (short > 2 && !/[аеиоуыэюя]/.test(a))) && (x.slice(1) === y || x === y.slice(1))) return true
  if (short < 4 || x.slice(1) !== y.slice(1)) return false
  const swapped = (pairs: string) => pairs.includes(x[0] + y[0]) || pairs.includes(y[0] + x[0])
  // «пасуду», «призентация» пишут на слух где угодно в слове; «полку» и «палку» короче — там это разные вещи
  return swapped('шщ ьъ ий еэ') || (short > 5 && swapped('оа еи')) || (i > 2 && short > 6 && swapped(KEYS))
}
/** слова `part` стоят в `whole` в том же порядке, а лишние — только в конце или прилагательные: «(чёрный) хлеб (в ларьке)» */
function within(part: Word[], whole: Word[]): boolean {
  let n = 0
  const extra = whole.filter(({ w, prep }) => {
    const p = part[n]
    if (!p || !sameWord(p.w, w) || (p.prep && prep && p.prep !== prep)) return n < part.length
    n++
    return false
  })
  return n > 0 && n === part.length && extra.every(({ w }) => ADJECTIVE.test(w))
}
const joints = (t: string) => t.match(/[,;+\n]|\s(?:и|или)(?=\s)/giu)?.length ?? 0
const digits = (t: string) => (t.match(/\d+/g) ?? []).join(' ')
/**
 * Слова поправили, а шаг тот же: дописали («Сходить в магазин» → «…за хлебом»), убрали подробность, исправили опечатку,
 * сменили день. Прежний шаг при этом заменяется, поэтому в сомнении — нет: шаг-двойник убирают одним касанием, а стёртый
 * не вернуть (29.12: «Прочитать главу 1» → «…главу 2» стирало первую главу, «Позвонить маме» → «…папе» — маму). Из списка
 * или с номером что-то убрали («хлеб и молоко» → «хлеб») — тоже нет: убранное ещё не сделано
 */
export function sameIdea(was: string, now: string): boolean {
  if (same(was, now)) return true
  const [a, b] = [keyWords(was), keyWords(now)]
  const solid = (t: string) => plain(t).replace(/[^\p{L}\p{N}]/gu, '')
  // «накухне» → «на кухне», «по английски» → «по-английски»
  if (digits(was) === digits(now) && solid(was) === solid(now)) return true
  if (within(a, b)) return true
  return b.length * 2 > a.length && within(b, a) && digits(was).length <= digits(now).length && joints(was) <= joints(now)
}

/**
 * Кот узнал дело по слову с ошибкой («Помыть пасуду») и назвал его правильно — так оно называется везде, где лежало: и дело,
 * и шаг другого дела. Раньше рядом вставало второе дело, а прежнее оставалось пустым (29.12)
 */
export function fixWords(was: string, right: string): void {
  if (same(was, right)) return
  const deals = getDeals()
  const twin = deals.some((d) => same(d.title, right))
  // под правильным названием дело уже лежит — пустой двойник с ошибкой не нужен
  const kept = deals.filter((d) => !(twin && same(d.title, was) && isWhole(d) && !dealDone(d)))
  let fixed = kept.length < deals.length
  for (const d of kept) {
    if (!twin && same(d.title, was)) fixed = Boolean((d.title = right))
    for (const s of d.steps) if (same(s.text, was)) fixed = Boolean((s.text = right))
  }
  if (fixed) write(DEALS_KEY, kept)
}

/**
 * Поставить на место одного шага другие: подшаги («Ещё мельче»), новые слова («Своими словами»), ничего («Не то»).
 * Остальные шаги, их порядок и отметки не трогаются. Шага уже нет (дело удалили, шаг сделали в «Делах») — false
 */
export function replaceStep(id: string | null | undefined, step: string, parts: DealStep[]): boolean {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  const i = d ? d.steps.findIndex((s) => !s.done && same(s.text, step)) : -1
  if (!d || i < 0) return false
  d.steps.splice(i, 1, ...parts.map(bare))
  // время считали для прежних шагов
  delete d.estimated
  delete d.wait
  write(DEALS_KEY, deals)
  return true
}
/** «Вернуть» убранный шаг: он встаёт перед тем, перед которым стоял; того уже нет — в конец */
export function insertStep(id: string | null | undefined, step: DealStep, before?: string): boolean {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  if (!d) return false
  const i = before === undefined ? -1 : d.steps.findIndex((s) => !s.done && same(s.text, before))
  d.steps.splice(i < 0 ? d.steps.length : i, 0, bare(step))
  write(DEALS_KEY, deals)
  return true
}

/**
 * Какому делу принадлежит то, что человек делал. Одинаковые шаги («Открыть ноутбук») есть в разных делах, поэтому сначала —
 * дело, из которого он начал (`hint`: номер или название), потом дело с таким НАЗВАНИЕМ (набрал в Фокусе «Помыть посуду» —
 * это дело целиком, №101), потом дело, где такой шаг ещё не сделан
 */
function ownerOf(deals: Deal[], step: string, hint?: { id?: string | null; title?: string | null }): Deal | undefined {
  const has = (d: Deal) => d.steps.some((s) => same(s.text, step))
  const named = (d: Deal) => same(d.title, step)
  return (
    deals.find((d) => d.id === hint?.id && (has(d) || named(d) || isTry(d, step))) ??
    deals.find((d) => hint?.title && same(d.title, hint.title) && (has(d) || named(d))) ??
    deals.find((d) => named(d) && !dealDone(d)) ??
    deals.find((d) => openSteps(d).some((s) => same(s.text, step))) ??
    deals.find((d) => has(d) || named(d))
  )
}
export function dealIdOf(step: string, hint?: { id?: string | null; title?: string | null }): string | undefined {
  return ownerOf(getDeals(), step, hint)?.id
}

/**
 * Сделано: отмечаем только в том деле, которое человек делал (раньше зачёркивался и в чужих, 29.12). Делал дело целиком —
 * отмечаются все его шаги, а дело без шагов становится сделанным (№31, 101: «Сделал», а в «Делах» — «0 из 6»).
 * Возвращает дело, в котором продолжать, каким оно стало; дела нет — null
 */
export function markStepDone(step: string, dealId?: string | null): Deal | null {
  const deals = getDeals()
  const own = ownerOf(deals, step, { id: dealId })
  if (!own) return null
  const one = own.steps.find((x) => !x.done && same(x.text, step))
  if (one) {
    one.done = true
    // «Забрал справку» — значит, и дождался её: дело не висит из-за ожидания, которое уже позади
    if (!nextWork(own.steps).step) for (const s of own.steps.slice(0, own.steps.indexOf(one))) s.done = true
  } else if (same(own.title, step)) own.steps = own.steps.length ? own.steps.map((s) => ({ ...s, done: true })) : [{ text: own.title, done: true }]
  else return own
  // Шаг большого дела разломали отдельным делом и довели до конца — в большом он тоже сделан, и дальше идёт оно. Каждый
  // круг закрывает ещё один шаг, поэтому круги кончаются
  let last = own
  while (dealDone(last)) {
    const part: Deal = last
    const whole = deals.find((d) => d !== part && openSteps(d).some((s) => same(s.text, part.title)))
    if (!whole) break
    for (const s of whole.steps) if (same(s.text, part.title)) s.done = true
    last = whole
  }
  write(DEALS_KEY, deals)
  return last
}

/**
 * «Сделаю позже» и «Начал, но не закончил»: шаг обязан ждать в «Делах». Есть в деле — просто остаётся не отмеченным
 * (начатый заново сделанный шаг снова ждёт), набрали прямо в Фокусе — кладём отдельным делом. Возвращает название дела; null —
 * вместо дела стояло пустое слово, ждать нечему
 */
export function keepStep(step: string, dealId?: string | null): string | null {
  const deals = getDeals()
  const own = ownerOf(deals, step, { id: dealId })
  if (!own) return upsertDeal(step, [{ text: step.trim() }])?.title ?? null
  if (openSteps(own).some((s) => same(s.text, step))) return own.title
  const redo = own.steps.filter((s) => same(s.text, step))
  if (redo.length) {
    for (const s of redo) delete s.done
    write(DEALS_KEY, deals)
  } else if (dealDone(own)) upsertDeal(own.title) // законченное дело начали снова и отложили — ждёт с чистого листа
  return own.title
}

/** Что делать дальше: первый шаг, который ждёт рук. `wait` — ожидание перед ним («Дождаться ответа»): на нём таймер не нужен */
export function nextWork(steps: readonly DealStep[]): { step: DealStep | null; wait: DealStep | null } {
  const open = steps.filter((s) => !s.done)
  const step = open.find((s) => !isLongWait(s.text, s.minutes)) ?? null
  return { step, wait: open[0] === step ? null : (open[0] ?? null) }
}
/** «Когда дождёшься» нажали — ждать больше нечего: ожидания перед этим шагом закрыты */
export function waitOver(step: string, dealId?: string | null) {
  const deals = getDeals()
  const d = deals.find((x) => x.id === dealId)
  const at = d?.steps.findIndex((s) => !s.done && same(s.text, step)) ?? -1
  if (!d || at < 1) return
  for (const s of d.steps.slice(0, at)) if (!s.done && isLongWait(s.text, s.minutes)) s.done = true
  write(DEALS_KEY, deals)
}

/** Следующий шаг того же дела, к которому относится только что сделанный шаг */
export function nextAfter(step: string, dealId?: string | null): { deal: Deal; step: DealStep | null; wait: DealStep | null } | null {
  const deals = getDeals()
  // без номера — как раньше: первое дело, где есть этот шаг
  const d = deals.find((x) => x.id === dealId) ?? deals.find((x) => x.steps.some((s) => same(s.text, step)))
  // дело без шагов само себе шаг: после «Курсовая: 5 минут нарочно криво» дальше — сама курсовая
  const n = d && (d.steps.length ? nextWork(d.steps) : { step: { text: d.title, minutes: d.minutes }, wait: null })
  return n && (n.step || n.wait) ? { deal: d, ...n } : null
}

/**
 * «Начинаю» в переписке (31.12): дело ложится в «Дела» со всеми шагами, и Фокус открывается в нём, а не на голом шаге —
 * после шага есть следующий. Шаги до этого человек в разговоре уже прошёл: они отмечены. Есть у дела свои шаги — остаются свои
 */
export function dealFromTalk(title: string, steps: readonly DealStep[], step: string): { id: string; step: string } | null {
  // дело с этим шагом уже лежит — берём его как есть, со всеми шагами
  const kept = upsertDeal(title, planOf(title)?.steps.some((s) => same(s.text, step)) ? [] : steps.map(bare))
  if (!kept) return null
  for (const s of steps.slice(0, Math.max(0, steps.findIndex((x) => same(x.text, step))))) {
    if (planById(kept.id)?.steps.some((x) => same(x.text, s.text))) markStepDone(s.text, kept.id)
  }
  const open = planById(kept.id)?.steps ?? []
  return { id: kept.id, step: (open.find((s) => same(s.text, step)) ?? nextWork(open).step)?.text ?? step }
}

export function removeDeal(id: string) {
  write(DEALS_KEY, getDeals().filter((d) => d.id !== id))
}
/** «Вернуть» после удаления: дело встаёт на прежнее место со всеми шагами и отметками */
export function restoreDeal(deal: Deal, index: number) {
  const deals = getDeals()
  if (deals.some((d) => d.id === deal.id || same(d.title, deal.title))) return
  deals.splice(index, 0, deal)
  write(DEALS_KEY, deals)
}

/** Шаг в правке дела: `was` — каким он был (у нового шага нет) */
export type StepDraft = { text: string; was?: DealStep }
const clean = (t: string) => t.replace(/\s+/g, ' ').trim()

/**
 * «Изменить дело» (29.12, просьба человека, который проверял сайт: опечатку можно было только удалить вместе с делом).
 * Пустые шаги пропадают, отметки «сделано» остаются. Минуты поправленного шага убираем — они считались для других слов;
 * если от правки меняется время дела, «Оценить время» надо нажать снова, а не показывать старую цифру.
 * `taken` — такое дело уже есть: по названию дела узнают друг друга (upsertDeal), два одинаковых путали бы шаги.
 * `nameless` — вместо названия пустое слово: по «дело» его потом не узнать (№64); старое название такой карточки правке не мешает.
 */
export function editDeal(id: string, title: string, steps: StepDraft[]): 'ok' | 'empty' | 'taken' | 'nameless' {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  const name = clean(title)
  if (!d || !name) return 'empty'
  if (deals.some((x) => x.id !== id && same(x.title, name))) return 'taken'
  if (nameless(name) && !same(name, d.title)) return 'nameless'
  const next = steps
    .map(({ text, was }): DealStep => {
      const t = clean(text)
      if (was && clean(was.text) === t) return was
      return was?.done ? { text: t, done: true } : { text: t }
    })
    .filter((s) => s.text)
  const stepsChanged = next.length !== d.steps.length || next.some((s, i) => s.text !== d.steps[i].text)
  if (stepsChanged || (!next.length && name !== d.title)) {
    delete d.estimated
    delete d.minutes
    delete d.wait
  }
  d.title = name
  d.steps = next
  write(DEALS_KEY, deals)
  return 'ok'
}

export const getThoughts = (): Thought[] => records<Thought>(read<unknown>(THOUGHTS_KEY, []), 'text', {})
export function addThought(text: string) {
  const said = text.trim()
  if (said) write(THOUGHTS_KEY, [{ id: uid(), text: said, at: Date.now() }, ...getThoughts()])
}
export function removeThought(id: string) {
  write(THOUGHTS_KEY, getThoughts().filter((t) => t.id !== id))
}

export function setDealWhen(id: string, when: DayPart) {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  if (!d) return
  d.when = when
  write(DEALS_KEY, deals)
}

/** Отметить или снять шаг руками (лента дня): возвращает, стал ли шаг сделанным */
export function toggleStep(id: string, index: number): boolean {
  const deals = getDeals()
  const st = deals.find((x) => x.id === id)?.steps[index]
  if (!st) return false
  st.done = !st.done
  write(DEALS_KEY, deals)
  return Boolean(st.done)
}
/** Дело без шагов — отметить целиком или снять отметку (№31): разламывать, чтобы вычеркнуть, больше не нужно */
export function toggleWhole(id: string): boolean {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  if (!d || !isWhole(d)) return false
  const done = !dealDone(d)
  d.steps = done ? [{ text: d.title, done: true }] : []
  write(DEALS_KEY, deals)
  return done
}
/** у дела нет своих шагов: оно не разломано (отмеченное целиком хранит один шаг со своим названием) */
export const isWhole = (d: Deal) => !d.steps.length || (d.steps.length === 1 && same(d.steps[0].text, d.title))

/** «Оценить»: время шагам. Уже стоящее у шага время не трогаем (оно из готового плана), дописываем только пустое */
export function setDealEstimate(id: string, minutes: (number | undefined)[], total?: { work: number; wait: number }) {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  if (!d) return
  d.steps.forEach((st, i) => {
    const m = minutes[i]
    if (!st.minutes && typeof m === 'number' && m > 0) st.minutes = Math.round(m)
  })
  // дело без шагов — время целиком по названию; ожидание — отдельно (у дела с шагами тоже)
  if (total && !d.steps.length && total.work > 0) d.minutes = Math.round(total.work)
  if (total) d.wait = total.wait > 0 ? Math.round(total.wait) : undefined
  d.estimated = true
  write(DEALS_KEY, deals)
}

/** «Очистить оценку» в инструментах дела: время снова скрыто до «Оценить» (минуты шагов остаются — посчитанное не теряется) */
export function clearDealEstimate(id: string) {
  const deals = getDeals()
  const d = deals.find((x) => x.id === id)
  if (!d || !d.estimated) return
  d.estimated = false
  write(DEALS_KEY, deals)
}

/** «1 шаг», «3 шага», «7 шагов» */
export const stepsCount = (n: number) => `${n} ${plural(n, 'шаг', 'шага', 'шагов')}`

/** Свои готовые дела («Сохранить как готовое дело» в «Делах»): лежат на устройстве и встают первыми в «Готовых шагах» */
const MINE_KEY = 'naparnik:my-ready'
export type MyReady = { key: string; title: string; icon: string; steps: { text: string; minutes: number }[] }
export function getMyReady(): MyReady[] {
  const v = read<unknown>(MINE_KEY, [])
  return (Array.isArray(v) ? v : []).filter((x) => x && isText(x.title) && stepsOf(x).length > 0).map((x) => ({
    ...x,
    key: isText(x.key) ? x.key : `mine-${plain(x.title)}`,
    steps: stepsOf(x).map((s) => ({ text: s.text, minutes: s.minutes ?? 0 })),
  }))
}
export function saveMyReady(deal: Deal): boolean {
  if (isWhole(deal)) return false
  const item: MyReady = {
    key: `mine-${uid()}`,
    title: deal.title,
    icon: dealIcon(deal.title),
    steps: deal.steps.map((s) => ({ text: s.text, minutes: s.minutes ?? 0 })),
  }
  keepMyReady(item)
  return true
}
/** то же название — заменяем: последняя версия плана важнее. Потолка нет: 41-е дело молча выбрасывало самое старое */
export const keepMyReady = (item: MyReady) => write(MINE_KEY, [item, ...getMyReady().filter((x) => !same(x.title, item.title))])
/** Убрать своё готовое дело (30.12): опечатка или разовое дело иначе оставались в списке навсегда. Само дело в «Делах» не трогаем */
export const dropMyReady = (title: string) => write(MINE_KEY, getMyReady().filter((x) => !same(x.title, title)))
/** лежит в готовых ровно таким, как сейчас; поправил шаги — можно сохранить заново */
export function isMyReady(deal: Deal): boolean {
  const saved = getMyReady().find((x) => same(x.title, deal.title))
  return !!saved && saved.steps.length === deal.steps.length && saved.steps.every((s, i) => s.text === deal.steps[i].text)
}

export function dealMinutes(deal: Deal): number {
  return deal.steps.filter((s) => !s.done).reduce((a, s) => a + (s.minutes ?? 0), 0)
}

/** Иконка дела по словам названия (у Tiimo ИИ подбирает эмодзи и ошибается — у нас простой словарь и общий запасной значок) */
const ICON_WORDS: [string, RegExp][] = [
  ['utensils', /посуд|готов|ужин|обед|завтрак|кухн|еда|еду/],
  ['bath', /ванн|душ|туалет|раковин/],
  ['shirt', /стир|бель|одежд|вещи|глад/],
  ['sofa', /комнат|убор|убрат|пылесос|порядок|разобрать шкаф|стол/],
  ['trash', /мусор/],
  ['mail', /почт|письм|ответить|написать|сообщен|email/],
  ['phone', /позвон|звон|созвон/],
  ['book', /экзамен|учеб|учёб|конспект|лекци|билет|читать|домашк|реферат/],
  ['grad', /курсов|диплом|диссер/],
  ['file', /отч[её]т|документ|резюме|договор|текст|стать/],
  ['slides', /презентац|слайд/],
  ['stethoscope', /врач|поликлин|анализ|стоматолог|зубн/],
  ['landmark', /госуслуг|мфц|паспорт|заявлен|справк/],
  ['receipt', /налог|вычет|чек|деклар/],
  ['wallet', /оплат|счет|счёт|банк|деньг|перевод|кварт/],
  ['cart', /купить|магазин|продукт|заказ/],
  ['paw', /кот|кошк|собак|корм|ветеринар/],
  ['dumbbell', /спорт|зал|трениров|пробеж|зарядк/],
]
export function dealIcon(title: string): string {
  const t = title.toLowerCase()
  return ICON_WORDS.find(([, re]) => re.test(t))?.[0] ?? 'spark'
}

export const getCards = (): WinCard[] => records<WinCard>(read<unknown>(CARDS_KEY, []), 'win', { at: isAmount, next: isText, insight: isText, minutes: isAmount })
export function addCard(card: Omit<WinCard, 'id' | 'at'>): WinCard {
  const full: WinCard = { ...card, id: uid(), at: Date.now() }
  write(CARDS_KEY, [full, ...getCards()].slice(0, 30))
  return full
}
export function updateCard(id: string, patch: Partial<WinCard>) {
  write(CARDS_KEY, getCards().map((c) => (c.id === id ? { ...c, ...patch } : c)))
}

/** «1 дело», «3 дела», «20 дел» */
export function dealsCount(n: number) {
  const m10 = n % 10;
  const m100 = n % 100;
  const word = m10 === 1 && m100 !== 11 ? "дело" : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "дела" : "дел";
  return `${n} ${word}`;
}
