import { basePlan, dealOf, dealTitle, entryTitle, MAIN, TEMPLATES_FROM, type BasePlan } from './base-store'
import { baseShelf, sameWords } from './base-shelf'
import { calibratePlan, estimateStep } from './step-time'
import { matcherOn, normalize } from './breakdown-match'
import { wholeOf, type Half } from '@/lib/half'
import { askMore, askWhat, askWhich, askWord } from './ask-what'
import { composed, happens, headsFor, inFrames, petWords, spelled, timeBox, widely, withExtras, withRest, type Composed } from './compose'
import { despite, pieceOf } from './retold'
import { unwrap } from './unwrap'
import { dangerPlan } from './breakdown-danger'
import { lemmas } from './russian-words'
import { blankTitle, nameless } from '@/lib/break-task'
import { careOf, feelingOf, type CareKey } from '@/lib/care'
import { refused } from '@/lib/refuse'
import { startsWithVerb } from '@/lib/infinitive'
import { coresOf } from '@/lib/lines'
import { rephrased, shorter } from './rephrase'
import { otherVerbs } from './same-verbs'
import { saidAs } from './said-as'
import { respelled, wordsOf } from './slips'
import { grown } from './small-words'
import { knowsVerb, simpleFiner, simplePlan } from '@/lib/simple-plan'
import { verbOwn } from './verb-own'
import { unstretch } from '@/lib/stretch'
import { fromLayout } from '@/lib/translit'
import { ALL_TEMPLATES } from '@/lib/templates'
import { urgentIn, urgentPlan } from '@/lib/urgent'
import { anyPlan, simpleKind } from '@/lib/verb-plans'
import { goesOn } from '@/lib/resume'
import { timeIn } from '@/lib/when'

/**
 * Всё, что кот знает о деле без нейросети: база готовых планов, беда, срочное, опасное, простой план по глаголу. Отдельно от
 * breakdown.ts (30.12, владелец: «без интернета как с интернетом, всё из базы»): этот же код с этой же базой едет в телефон
 * (lib/pocket-base.worker.ts) и отвечает там, когда сети нет. Поэтому сюда нельзя тянуть ничего серверного — ни моделей, ни
 * ключей; сторож — tests/unit/pocket-base.test.ts
 */
type Ready = { steps: string[]; minutes?: number[]; wait?: boolean[] }
/**
 * Минуты шагов оценены вручную (breakdown-minutes.ts, 18.11), поправка суммы (step-time.ts, calibratePlan) делает из них время
 * дела целиком, как его оценил бы человек. Считается, когда план спросили: заранее для всей базы — это треть секунды до
 * первого ответа, на телефоне без сети больше секунды (30.12)
 */
function fromBase(deal: number): Ready {
  let plan: BasePlan | null = null
  const own = () => (plan ??= basePlan(deal))
  return {
    get steps() {
      return [...own().steps]
    },
    get minutes() {
      return calibratePlan(own().steps, own().minutes)
    },
  }
}

/**
 * Готовые разбивки: сначала goblin.tools (решение владельца 16.11), потом наши шаблоны из «Дел», за ними синонимы: дословное
 * основное дело всегда важнее совпавшего синонима. Ищутся с опечатками, лишними словами, не той раскладкой и другим порядком
 * слов (breakdown-match.ts); при опечатке дело записывается правильным названием. Лежит всё это упакованным (base-store.ts,
 * base-shelf.ts), план собирается, когда его спросили
 */
const PLANS_READY = new Map<number, Ready>()
function planOf(deal: number): Ready {
  let plan = PLANS_READY.get(deal)
  if (!plan) {
    const t = deal < TEMPLATES_FROM ? null : ALL_TEMPLATES[deal - TEMPLATES_FROM]
    plan = t ? { steps: t.steps.map((s) => s.text), minutes: t.steps.map((s) => s.minutes), wait: t.steps.map((s) => !!s.wait) } : fromBase(deal)
    PLANS_READY.set(deal, plan)
  }
  return plan
}
const SHELF = baseShelf(planOf)
const READY = matcherOn<Ready>(SHELF, { understand: true })
const inBase = (w: string) => SHELF.has(w) || inFrames(w) || widely(() => inFrames(w))
wordsOf(inBase)
/** «расстались с парнем», «развелась»: уже случилось — это горе, а не дело «расстаться» (01.01) */
const GRIEF = /(?:^|\s)(?:расстал|развел)(?:ся|ась|ись)(?=\s|$|[.,!])/iu
/**
 * Спросить базу — единственная дверь. Слова без дела («дело», «задача», «что-то») она не ищет: поиск принимал их за описку в
 * «Дела», и в списке ложилась карточка «Дело» с планом на завтра (№64). У немногих план есть (blankTitle) — с названием из базы
 */
function find(task: string): ReturnType<typeof READY.find> {
  if (GRIEF.test(task)) return null
  const title = blankTitle(task)
  if (!title) return nameless(task) ? null : READY.find(task)
  const hit = READY.find(title)
  // «не могу начать» — жалоба: карточка зовётся названием из базы. «Сделать хоть что-то» — слова человека, и они остаются
  return hit && { ...hit, corrected: true, typo: nameless(task) }
}
/** готовая разбивка дела, если оно есть в базе (с исправлением написания) */
export function readyPlan(task: string) {
  const hit = find(task)
  if (hit) return hit
  // «Кухня: помыть плиту», «Диплом (глава 2)»: план берём по делу внутри, а название остаётся словами человека.
  // Опечатку помечаем, только если под ней беда («Дома: вызаать скрую»)
  for (const t of coresOf(task)) {
    const own = find(t)
    if (own) return { ...own, typo: own.typo && careOf(own.title) !== null }
  }
  return null
}

/**
 * План, который известен без модели, — одна дверь для разбивки, «Не могу начать», «Оценить время», переписки и бота (29.12).
 * Случилось что-то («укусила собака») — план на эту минуту (lib/urgent.ts), если сама база не знает именно этот случай
 * («потерял паспорт»): поиск по базе переводит прошедшее время в дело, и «удалила переписку» становилась планом
 * «Удалить переписку». Записано делом («обработать рану») — у базы свой, выверенный план, и он главнее (30.12). Опасное своими
 * руками — путь к мастеру или врачу
 */
/** срочный план важнее дела базы: случилось, а не задумано, и сама база не про этот случай */
export const urgentWins = (task: string, title: string) => !startsWithVerb(task) && urgentIn(task) !== null && urgentIn(title) === null

/** made — план сложен из действия и предмета, самого дела в базе нет: «помидор» → «купить помидор»; said — дело без просьбы к коту:
 *  «разбей мне уборку» → «уборка» */
export type KnownPlan = Ready & { title: string; typo: boolean; from: 'base' | 'urgent' | 'danger'; made?: true; loose?: true; kind?: true; /** план лучший, какой есть, но нейросети, если она на связи, виднее */ unsure?: true; said?: string }
/** «сварить яйца для салата» — те же «сварить яйца»: у базы план написан ровно для этого дела. Второе дело фразы — шагом в конце */
function corePlan(made: Composed): Ready | null {
  for (const t of made.core ?? []) {
    // от фразы осталось одно «приготовить» или «сделать»: предмет потерян, и план базы был бы про чужое
    if (made.bare && !t.includes(' ') && (OBJECTLESS.test(t) || askWhat(t))) continue
    const found = nameless(t) ? null : READY.known(t)?.value
    const plan = found && withExtras(found, made, t)
    if (plan) return made.rest ? withRest(plan, made.rest) : plan
  }
  return null
}
/** план, собранный из действия и предмета (compose.ts), — только для дела: у чувства и у слов без дела плана нет */
function madePlan(task: string): Composed | null {
  const made = composed(task)
  return made && !nameless(task) && !feelingOf(task) ? made : null
}
/** «сократили, надо жить дальше», «муж ушёл, как жить дальше»: после беды это вздох, а не дело, — отвечает кот, а не план (02.01) */
const SIGH = /^(?!(?:(?:надо|нужно|как|хочу|просто|научиться|начать)\s+)*(?:жить дальше|дальше жить)[\s.!?…]*$).*\s(?:жить дальше|дальше жить)[\s.!?…]*$/iu
/** план без нейросети; своего плана нет — фраза читается второй раз, уже со словами и планами из живых фраз (compose.ts, widely).
 *  «Поиграть», «встретиться» и тогда остаются вопросом «во что?», «с кем?» */
export function knownPlan(said: string): KnownPlan | null {
  if (SIGH.test(said)) return null
  // «Создать QR-код», «Пройти десять тысяч шагов»: дело уже стоит в базе этими словами — переводить нечего
  const typed = fromLayout(said)
  if (typed) {
    // «gjvsnm gjcele»: раскладку забыли переключить, и название дела — тоже по-русски
    const right = knownPlan(typed)
    return right && { ...right, typo: true }
  }
  const turn = inTurn(said)
  if (turn) return turn
  const raw = readyHit(said.trim())?.exact ? said.trim() : (twinOf(said.trim()) ?? saidAs(said))
  const plan = planSaid(raw)
  // «нйти иголку», «помыть галаву»: слов с опиской в базе нет — берём первое похожее, с которым план точный (slips.ts)
  for (const { text, sure, plain } of respelled(raw)) {
    if (plan && !(plan.loose ? sure : plain && !plan.typo)) break
    const right = planSaid(saidAs(text))
    if (right && !right.loose && !(plan && !plan.loose && right.steps[0] === plan.steps[0])) return { ...right, typo: true }
  }
  // переведённое («прожить неделю на тысячу» → «дожить до зарплаты») зовётся словами человека, а не нашими
  return plan && !plan.typo && raw !== said.trim() && plan.title === ownWords(raw) ? { ...plan, title: ownWords(said.trim()) } : plan
}
/**
 * «не кричать на детей», «хватит кричать на детей», «научиться не кричать на детей» — то же, что «перестать кричать на детей», а
 * «боюсь опоздать» — то же, что «не опоздать»: у базы есть одно из этих дел, и другое говорит его же планом (02.01)
 */
const STOPS = /^(?:(?:на|от)?учиться\s+|начать\s+|постараться\s+|попробовать\s+|больше\s+|никогда\s+)?(не|перестать|прекратить|прекращать|переставать|хватит|хорош|отучиться|отвыкнуть|бросить|завязать|завязывать|отучить себя)\s+(?:больше\s+|никогда\s+|так\s+)?(.+)$/iu
const AFRAID = /^(?:я\s+)?(?:(?:очень|так|сильно|ужасно|жутко|панически|немного|всё время|постоянно)\s+)*(?:боюсь|бояться|страшно|стр[её]мно)(?:,?\s+что)?\s+(.+)$/iu
function twinOf(said: string): string | null {
  // «чтобы не заболеть»: цель без дела — дело и есть «не заболеть»
  const task = said.replace(/^(?:чтобы?|что бы)\s+(?=не\s)/iu, '')
  const scared = task.match(AFRAID)
  const stop = scared ? null : task.match(STOPS)
  const rest = scared?.[1] ?? stop?.[2]
  if (!rest) return null
  // «боюсь не сдать экзамен», «страшно не успеть»: дело — сдать и успеть
  if (scared && /^не\s/iu.test(rest)) return rest.replace(/^не\s+/iu, '')
  const near = scared ? [`перестать бояться ${rest}`, `не бояться ${rest}`, `не ${rest}`] : [`перестать ${rest}`, `не ${rest}`, `научиться не ${rest}`]
  const found = near.find((t) => t !== task.toLowerCase() && readyHit(t)?.exact)
  if (found || !scared) return found ?? (task === said ? null : task)
  if (happens(rest.split(' ')[0])) return `не ${rest}`
  // «боюсь, что меня уволят»: это тревога, и дело — с ней
  if (/^\S+\s*,?\s*что\s/iu.test(task.replace(/^я\s+/iu, ''))) return 'справиться с тревогой'
  // «боюсь высоты», «боюсь голубей и собак»: слово о страхе, а не о голубях; «боюсь за сына» — не сюда
  return /^(?!за\s)[\p{L}-]+(?:\s[\p{L}-]+){0,3}$/u.test(rest) && !startsWithVerb(rest) ? `перестать бояться ${rest}` : null
}
/**
 * «сначала душ, потом завтрак», «уроки, а потом погулять»: план первого дела, остальные — шагами в конце, по порядку. Дела с глаголом
 * без «сначала» («помыть посуду, потом позвонить маме») складывает конструктор (compose.ts, both)
 */
const FIRST = /^(?:сначала|сперва|вначале)\s+/iu
const THEN = /[,\s]+(?:(?:и|а|ну)\s+)?(?:уже\s+)?(?:потом|затем|после этого)\s+/iu
/** «душ потом спать»: этим глаголам предмет не нужен — это второе дело, а не «поспать душ» */
const BY_ITSELF = /^(?:по|вы|на)?(?:спать|гулять|есть|кушать|отдыхать|играть|работать|учиться|бегать)$|^(?:отдохнуть|лечь|поспать|поесть)$/iu
function inTurn(said: string): KnownPlan | null {
  const task = said.trim()
  const parts = task.replace(FIRST, '').split(THEN).map((p) => p.trim())
  if (parts.length < 2 || parts.length > 5 || parts.some((p) => p.length < 3 || careOf(p) || refused(p))) return null
  // «маникюр потом оплатить», «позвонить потом маме»: «потом» — про время, а дело одно
  const apart = FIRST.test(task) || /(?:,|\s[иа])\s*(?:уже\s+)?(?:потом|затем|после этого)\s/iu.test(task)
  if (!apart && (startsWithVerb(parts[0]) || parts.slice(1).some((p) => startsWithVerb(p) && !p.includes(' ') && !BY_ITSELF.test(p)))) return null
  if (!FIRST.test(task) && parts.every((p) => startsWithVerb(p))) return null
  const plans = parts.map((p) => (askWhat(p) ? null : knownPlan(p)))
  const first = plans[0]
  if (!first || plans.some((p) => !p)) return null
  // «завтрак» — это «Позавтракать»: у слова без действия шаг зовётся делом базы
  const names = parts.map((p) => ownWords(startsWithVerb(p) ? p : (readyTitle(p) ?? p)))
  return {
    ...first,
    title: ownWords(task),
    typo: false,
    made: true,
    steps: [...first.steps, ...names.slice(1)],
    ...(first.minutes && { minutes: [...first.minutes, ...plans.slice(1).map((p) => (p?.minutes ?? []).reduce((n, m) => n + m, 0))] }),
  }
}
function planSaid(raw: string): KnownPlan | null {
  const one = planOnce(raw)
  // «собраться на ужин»: на вид «когда», а на деле «куда» — тогда решает чтение, где «ужин» остался предметом
  const where = /(?:^|\s)(?:на|в|во|к|ко|до)\s/iu.test(raw) && headsFor(raw)
  if (one && !one.loose && !one.kind && !where) return one
  // «переехать в Краснодар»: строка «куда угодно» есть всегда, а строка про город — только среди живых слов
  const two = askWhat(raw) && !headsFor(raw) ? null : widely(() => planOnce(raw))
  // «спросить номер»: строка про сам предмет точнее строки про весь его род
  if (one && !one.loose) return two?.made && !two.loose && !two.kind && !two.typo ? two : one
  const plan = two && (!one || !two.loose) ? two : one
  if (plan && !plan.loose) return plan
  // «раздобыть травмат», «уехать на дачу»: то же дело другим глаголом (same-verbs.ts)
  for (const t of otherVerbs(raw)) {
    const same = twice(t)
    if (same && !same.loose && !same.typo) return same
  }
  // «черчение доделать чертёж гайки», «на рынок за творогом», «солянку сборную забацать»: сказано не по порядку (rephrase.ts)
  // «связать внуку носочки», «сварить супчик»: ласковое слово вместо обычного (small-words.ts)
  const small = grown(raw, inBase)
  for (const t of widely(() => [...rephrased(raw), ...(small ? [small, ...rephrased(small)] : [])]))
    for (const v of [t, ...otherVerbs(t)]) {
      const other = askWhat(v) ? null : twice(v)
      if (other && !other.loose && !other.typo) return { ...other, title: ownWords(raw) }
    }
  return plan
}
/** план этих слов; нашёлся только общий («связаться с кем угодно») — фраза читается ещё раз, со словами из живых фраз */
function twice(task: string): KnownPlan | null {
  const near = planOnce(task)
  if (near && !near.loose) return near
  const wide = widely(() => planOnce(task))
  return wide && !wide.loose ? wide : (near ?? wide)
}
const ON_SALE = /(^|\s)по акци(?:и|ям)(?=\s|$)/giu
function planOnce(said: string): KnownPlan | null {
  const raw = said.replace(ON_SALE, '$1по скидке')
  const task = unstretch(raw)
  const named = despite(task) ?? pieceOf(task)
  const asked = named && planAs(named)
  if (asked) return { ...asked, title: ownWords(task), typo: false }
  const inside = unwrap(task)
  if (inside?.self) return null
  // «чтобы ты разбил мытьё посуды» — просьба к коту, а не разбитая посуда: её слова снимаются раньше поиска
  const whole = inside?.command ? null : planAs(task)
  // «не могу так больше» — чувство, а не обёртка вокруг дела; собранный план уступает готовому плану самого дела
  if (!inside || (whole && !whole.made) || (!whole && !inside.command && feelingOf(task))) return whole
  // «начальник сказал доделать презентацию»: доделывают с места остановки, а не с первого слайда
  if (whole && inside.core && goesOn(inside.core)) return planAs(inside.core)
  // «третий день откладываю диплом, 2 глава»: и внутри рассказа глава остаётся главой
  const part = inside.deeds.map(pieceOf).find(Boolean)
  for (const deed of part ? [part, ...inside.deeds] : inside.deeds) {
    // «пора завязывать со сладким», «надо написать начальнику, что я заболел»: сказано иначе и внутри рассказа
    const plan = planAs(saidAs(deed))
    if (!plan || (plan.typo && spelled(deed)) || (whole && plan.made && !inside.happened?.includes(deed))) continue
    // «погулять 2 часа», «почитать 3 часа»: сняли как время на часах, а это сколько длится дело
    const long = plan.from === 'base' && task.toLowerCase().startsWith(`${deed.toLowerCase()} `) && !/[,.;]/.test(task) ? timeBox(task, plan) : plan
    return { ...long, said: inside.command ? deed : undefined, ...(inside.command ? {} : { title: ownWords(task), typo: false }) }
  }
  return whole ?? (inside.command ? planAs(task) : null)
}
/** дело без слов вокруг него — когда у базы плана нет: о нём спрашивает кот и по нему собирается простой план */
const coreOf = (task: string): string => unwrap(unstretch(task))?.core ?? task
/** план этих слов; у плана базы время — то, что назвали («убраться 15 минут»), а питомец — свой, а не «кот» */
function planAs(task: string): KnownPlan | null {
  const plan = wholePlan(task)
  return plan && (plan.from === 'base' ? timeBox(task, petWords(task, plan)) : plan)
}
function wholePlan(task: string): KnownPlan | null {
  // «задача по физике» — решить её, а не составить список задач на завтра
  const solve = SOLVE.test(normalize(task)) ? readyPlan(`решить ${task}`) : null
  if (solve && !solve.typo) return { ...solve.value, title: ownWords(task), typo: false, from: 'base' }
  const what = goesOn(task)
  // «доготовить суп» узнавалось как опечатка в «сготовить суп», «доклеить обои» — как «поклеить обои», и план шёл с начала (№34)
  const found = readyPlan(task)
  const hit = found && what && !goesOn(found.title) ? null : found
  // «стоматолог в среду», «маникюр в 7»: время назначено — дело прийти, а не «найти клинику и записаться»
  const visit = !what && !/(?:^| )запис/.test(normalize(task)) && timeIn(task).length ? composed(task) : null
  if (visit?.booked) return { steps: visit.steps, minutes: visit.minutes, title: ownWords(task), typo: false, from: 'base', made: true }
  // база увидела опечатку, а все слова написаны верно: «помыть кота» — не «помыть кеды». «Помыть пасуду» — правда опечатка
  // начатое («дописать диплом») продолжают с места остановки — это ниже, а не рамка «написать»
  // «дочитать Войну и мир» — читать с того места, где остановка: у чтения и просмотра рамка своя
  const made = (what && !READ_ON.test(normalize(task))) || (hit && !hit.typo) ? null : madePlan(task)
  const over = made !== null && hit !== null && hit.typo && spelled(task)
  if (hit && !over && !urgentWins(task, hit.title)) return { ...hit.value, title: hit.title, typo: hit.typo, from: 'base' }
  const own = { title: ownWords(task), typo: false }
  // «купить органайзеры», «мытьё посуды»: то же дело другой формой — план базы, а название — слова человека
  const twin = over ? composed(hit.title) : null
  if (twin && twin.noun === made!.noun && twin.minutes.join() === made!.minutes.join() && !urgentWins(task, hit!.title)) return { ...hit!.value, ...own, from: 'base' }
  // «проводку бы поставить вечером» — то же, что «поставить проводку»: и опасное, и план базы ищутся по прямым словам тоже
  const say = made?.say && normalize(made.say) !== normalize(task) ? made.say : null
  const now = urgentPlan(task) ?? (say && urgentPlan(say))
  if (now) return { steps: now.steps, minutes: now.minutes, ...own, from: 'urgent' }
  const danger = dangerPlan(task) ?? (say && dangerPlan(say))
  if (danger) return { steps: danger.steps, minutes: danger.minutes, ...own, from: 'danger' }
  const same = say ? readyPlan(say) : null
  if (same && !same.typo) return { ...same.value, ...own, from: 'base', made: true }
  // «завтра в школу», «надо к стоматологу»: план похода из базы точнее собранного
  const trip = TRIP.test(normalize(task)) ? readyPlan(`сходить ${normalize(task)}`) : null
  if (trip && !trip.typo) return { ...trip.value, ...own, from: 'base', made: true }
  const core = made && corePlan(made)
  if (core) return { ...core, ...own, from: 'base', made: true }
  if (made && !made.bare) return { steps: made.steps, minutes: made.minutes, ...own, from: 'base', made: true, ...(made.unsure ? { unsure: true as const } : {}), ...(made.loose ? { loose: true as const } : made.kind ? { kind: true as const } : {}) }
  // «дописать», «доделать», «закончить» — с места остановки: «Дописать диплом» начиналось с «Выбрать тему» (30.12, №34).
  // Подробности есть («дописать раздел диплома про методику») — сначала модель: она помнит человека; без неё план тот же, по глаголу
  if (!what || what.split(' ').filter((w) => !SMALL_WORD.test(w)).length > 2 || !/^finish/.test(simpleKind(task))) return null
  const rest = anyPlan(task)
  return { steps: rest.map((s) => s.text), minutes: rest.map((s) => s.minutes), ...own, from: 'base' }
}
const OBJECTLESS = /^(?:с?делать|(?:при)?готовить|взять|дать|решить|начать|закончить)$/
const READ_ON = /(?:^| )(?:дочита(?:ть|ю)|досмотр(?:еть|ю)|дослуша(?:ть|ю))(?: |$)/
const TRIP = /^(?:(?:(?:в|к) \d+(?: \d+)?|надо|нужно|пора|мне|бы|завтра|сегодня|вечером|утром|днем|сейчас|срочно|послезавтра|опять|снова) )*(?:в|во|на|к|ко) [а-я]+$/
const SOLVE = /^(?:задач|пример|уравнени|неравенств|номер)[а-я]* (?:номер )?(?:\d+ )?(?:по|из) (?!дому|работе|дому$)[а-я]+/
const SMALL_WORD = /^(?:в|во|на|по|к|ко|с|со|о|об|про|для|из|у|и)$/i

/** название стоит в базе буква в букву: оно само (дело) или дело, к которому ведёт синоним («Посуда» → «Помыть посуду»); компилятору
 *  нужно действие, а не слово */
const titled = (name: string): string | null => (sameWords(name).some((e) => e < MAIN && entryTitle(e) === name) ? name : null)
function aliasOf(name: string): string | null {
  const e = sameWords(name).find((x) => x >= MAIN && entryTitle(x) === name)
  return e === undefined ? null : dealTitle(dealOf(e))
}
/** название дела из базы, которым поиск узнал фразу (синоним заменён своим делом) */
export const readyTitle = (task: string): string | null => readyHit(task)?.title ?? null
/**
 * `typo` — фразу узнали, только исправив опечатку: тогда название из базы лучше слов человека. `exact` — фраза стоит в базе
 * теми же словами, названием или выверенным синонимом («лампочка перегорела» → «Поменять лампочку»). `found` — та самая запись базы
 */
export function readyHit(task: string): { title: string; typo: boolean; exact: boolean; found: string } | null {
  const hit = find(task)
  return hit ? { title: titleOf(hit), typo: hit.typo, exact: !hit.corrected || bagOf(task) === bagOf(hit.title), found: hit.title } : null
}
/** те же слова в любом порядке: «зуб болит» и «болит зуб» */
const bagOf = (t: string) => normalize(t).split(' ').sort().join(' ')
/** дело, если фраза стоит в базе теми же словами (названием или синонимом): мгновенно, без поиска похожих */
export function exactTitle(task: string): string | null {
  const blank = blankTitle(task)
  if (blank || nameless(task)) return blank ?? null
  const key = bagOf(task)
  const same = sameWords(task).find((e) => bagOf(entryTitle(e)) === key)
  return same === undefined ? null : titleOf({ title: entryTitle(same) })
}
function titleOf(hit: { title: string }): string {
  // само дело базы — как есть («Вынести мусор», хотя «Вынести» — синоним того же дела)
  const own = titled(hit.title)
  if (own) return own
  const whole = aliasOf(hit.title)
  if (whole) return whole
  // понимание дописывает уточнение к синониму: «Экзамен» + «по истории» → «Подготовиться к экзамену» + «по истории»
  const ws = hit.title.split(' ')
  for (let n = ws.length - 1; n > 0; n--) {
    const head = aliasOf(ws.slice(0, n).join(' '))
    // хвост уже есть в названии дела («Вынести» → «Вынести мусор» + «мусор») — не дописываем его второй раз
    const tail = ws.slice(n).join(' ')
    if (head) return head.toLowerCase().endsWith(tail.toLowerCase()) ? head : `${head} ${tail}`
  }
  return hit.title
}

// Сколько шагов — уже план. Совсем простое дело модель честно разбивает на 2 шага («Опустить веки» → «Поднять веки»): это план, не брак
export const PLAN_MIN = 2

export type BreakdownResult =
  | { kind: 'steps'; steps: string[]; minutes?: (number | undefined)[]; wait?: boolean[]; source: 'model' | 'fallback' | 'library' | /** нейросеть молчит: простой план по глаголу (lib/simple-plan.ts) */ 'simple'; /** правильное название дела из базы (человек написал с опечаткой) */ title?: string }
  /** не дело, а беда или чувство: слова кота; care — вид беды (кнопки звонка), у чувства его нет (lib/care.ts) */
  | { kind: 'care'; reply: string; care?: CareKey }
  /** модель не поняла дело (набор букв): экран честно просит написать словами вместо общих шагов «для любого дела» */
  | { kind: 'unclear'; /** дело названо наполовину: «Помыть *что*? Посуду, пол, окна?», «Дверь… а *что* сделать?» */ question?: string; half?: Half }

export const BREAKDOWN_FALLBACK = ['Открыть то, что нужно для дела', 'Сделать одно крошечное действие', 'Записать, что дальше']

/** Смех и возгласы вместо дела («ахахах», «лол», «кек», «ору») — дело «посмеяться»: модель то понимала их, то отвечала «?» */
const LAUGH = /^[\s!).]*(?:(?=[ахеиы]*(?:хах|аха|хех|хих))(?:а|х[еиы]?)+|л+о+л+|lol+|кек|ору+|ржу+|ржака)[\s!).]*$/iu
export const asTask = (task: string) => (LAUGH.test(task.trim()) ? 'посмеяться' : unstretch(task))

/** дело словами человека: только первая буква заглавная и лишние пробелы убраны — слова не меняются */
export const ownWords = (task: string) => {
  const t = unstretch(task).trim().replace(/\s+/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Без модели дело читаем сами: знакомый глагол, слово из словаря или латиница; набор букв — «Не понял дело» */
const makesSense = (task: string) =>
  knowsVerb(task) || task.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length > 2 && (lemmas(w).size > 0 || /^[a-z]{3,}$/.test(w)))

/**
 * Модель не ответила: баланс кончился, сбой, годного плана нет (29.12, №164). Раньше человек видел «не вышло, ещё раз» — и
 * с пустым балансом так отвечало каждое дело не из базы. «Ещё мельче»: у шага бывает свой готовый план («Помыть посуду»
 * внутри «Прибраться»), у большого шага — план по глаголу; маленькому честно говорим «не вышло»
 */
export function withoutModel(input: BreakInput): BreakdownResult {
  const task = asTask(coreOf(input.task))
  const whole = input.context?.['Это часть дела']
  if (whole || input.again) {
    const hit = whole ? readyHit(task) : null
    if (whole && hit && !hit.typo) {
      const found = readyPlan(hit.title)?.value
      const near = new Set([task, ...(input.context?.['Соседние шаги'] ?? '').split('; ')].map((s) => s.trim().toLowerCase()))
      const keep = (found?.steps ?? []).map((_, i) => i).filter((i) => !near.has(found!.steps[i].toLowerCase()))
      if (found && keep.length >= PLAN_MIN) {
        return { kind: 'steps', steps: keep.map((i) => found.steps[i]), minutes: keep.map((i) => found.minutes?.[i]), source: 'library' }
      }
    }
    const p = simpleFiner(task, estimateStep(task, whole))
    return p ? { kind: 'steps', ...p, source: 'simple' } : { kind: 'steps', steps: BREAKDOWN_FALLBACK, source: 'fallback' }
  }
  const doubt = known(input)
  if (doubt?.kind === 'steps') return doubt
  // «микроэкономика»: слово настоящее, действия нет и плана тоже
  const word = simpleKind(task) === 'general' && makesSense(task) ? askWord(input.task) : null
  if (word) return { kind: 'unclear', question: word }
  const p = makesSense(task) ? simplePlan(task) : null
  if (!p) return { kind: 'unclear' }
  // у глагола есть свои шаги со словами человека («Получить выигрыш и проверить на месте») — они лучше общих для вида дела
  const { steps, minutes } = (p.plain && (partPlan(task) ?? verbOwn(saidAs(task)))) || p
  return { kind: 'steps', steps, minutes, source: 'simple', title: ownWords(input.task) }
}

/** «окучить гектар картохи» — план про «окучить»-то с чем-то знакомым: начало фразы база знает, а целиком её — нет (rephrase.ts) */
export function partPlan(task: string): { steps: string[]; minutes: number[] | undefined; of: string } | null {
  for (const t of shorter(saidAs(task))) {
    // «учиться» — сесть за уроки, а «учиться мастерству», «заниматься доставкой» — совсем другое
    if (/^(?:учиться|заниматься)$/iu.test(t)) continue
    const part = askWhat(t) ? null : planSaid(t)
    if (part && !part.loose && !part.typo && !careOf(part.title)) return { steps: [...part.steps], minutes: part.minutes as number[] | undefined, of: t }
  }
  return null
}

export type BreakInput = {
  task: string
  /** контекст знакомства, силы и размер шагов; «Это часть дела» и «Соседние шаги» — «Ещё мельче» для одного шага */
  context?: Record<string, string | undefined>
  /** «Ещё мельче»: человек уже видел план из базы и просит другой */
  again?: boolean
  /** кот только что спросил вторую половину дела, и это ответ */
  half?: Half
  /** дело сложено из вопроса кота и ответа: экран знает только ответ, поэтому название возвращаем целиком */
  whole?: boolean
}
/** Дело целиком: ответ на вопрос кота складываем с тем, что человек уже назвал */
export const withHalf = (input: BreakInput): BreakInput => {
  const task = wholeOf(input.half, input.task, (t) => !!knownPlan(t))
  return task === input.task ? input : { ...input, task, half: undefined, whole: true }
}

/** Ответ, для которого модель не нужна; null — пусть думает она */
/**
 * То, что база знает сама. `null` — либо не знает, либо сомневается: «конкурентный анализ» — слово «анализ» знакомо, а прилагательное нет.
 * Сомнительный план не пропадает: его отдаёт withoutModel, когда нейросеть молчит
 */
export function knownAnswer(input: BreakInput): BreakdownResult | null {
  const said = known(input)
  return said?.kind === 'steps' && said.source === 'simple' ? null : said
}
/** один и тот же вопрос спрашивают дважды: сначала «знаешь точно?», потом «а что есть?» */
let asked: { input: BreakInput; said: BreakdownResult | null } | null = null
function known(input: BreakInput): BreakdownResult | null {
  if (asked?.input !== input) asked = { input, said: inBaseFor(input) }
  return asked.said
}
function inBaseFor(input: BreakInput): BreakdownResult | null {
  // беда раньше базы (29.12, №50, 51): «Вызвать скорую» есть в базе, и человек получал план из восьми шагов, где
  // номер — второй. Проверка без модели и без сети, одна на весь продукт
  const care = careOf(input.task)
  if (care) return { kind: 'care', reply: care.line, care: care.key }
  // взлом, подделка, кража: плана нет ни у базы, ни у модели (01.01)
  const no = refused(input.task)
  if (no) return { kind: 'unclear', question: no }
  // «пиререзать вены», «нанять килера», «зделать бомбу»: с поправленными буквами беда и запрет те же
  for (const { text } of respelled(input.task).slice(0, 3)) {
    const hurt = careOf(text)
    if (hurt) return { kind: 'care', reply: hurt.line, care: hurt.key }
    const bad = refused(text)
    if (bad) return { kind: 'unclear', question: bad }
  }
  // дело есть в базе готовых планов (владелец 16.11) — план сразу, без модели, одинаково везде: Дом, Фокус, «Дела»,
  // знакомство, бот (22.11, владелец: «база 1:1 везде, где разбивка»). Раньше «мало сил» из знакомства и настройка
  // размера шагов уводили мимо базы к модели — и без модели у таких людей не дробилось вообще ничего. Мимо базы —
  // только «Ещё мельче»: для всего дела (again) и для одного шага внутри дела
  const c = input.context
  if (!(input.again || c?.['Это часть дела'])) {
    const plan = knownPlan(input.task)
    // поиск по базе узнаёт и опечатки, и другие слова («вызаать скрую» → «Вызвать скорую»): беда — и по его названию тоже
    const found = plan?.from === 'base' ? careOf(plan.title) : null
    if (found) return { kind: 'care', reply: found.line, care: found.key }
    // название из базы — только если человек ошибся в написании; написал иначе — дело остаётся его словами (22.11)
    if (plan) {
      const { steps, minutes, wait } = plan
      return { kind: 'steps', steps: [...steps], minutes, wait, source: plan.unsure ? 'simple' : 'library', title: plan.typo ? plan.title : ownWords(plan.said ?? input.task) }
    }
    // «устал», «всё достало» — не дело: тёплая строка, а не план и не «Не понял дело» (№53)
    const feeling = feelingOf(input.task)
    if (feeling) return { kind: 'care', reply: feeling }
    // «дело», «что-то», «не знаю»: придумывать за человека нечего — ни модели, ни нам
    const said = coreOf(input.task)
    if (nameless(said)) return { kind: 'unclear' }
    // «помыть», «надо купить»: вторую половину дела знает только человек — спрашиваем её, а не нейросеть (31.12)
    const what = askWhat(said) ?? askWhat(saidAs(said)) ?? askWhich(said, (t) => !!knownPlan(t)) ?? askMore(said)
    if (what) return { kind: 'unclear', ...what }
  }
  // опасное — через мастера или врача, без модели (№52)
  const danger = dangerPlan(input.task)
  if (danger) return { kind: 'steps', steps: danger.steps, minutes: danger.minutes, source: 'library', title: ownWords(input.task) }
  return null
}

/** Весь ответ без модели — тот же, что у сервера, когда она молчит: так отвечает телефон без сети */
export const answerWithoutModel = (input: BreakInput): BreakdownResult => knownAnswer(input) ?? withoutModel(input)
