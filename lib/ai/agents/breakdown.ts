import { dataMessage } from '../context'
import { newTurn, type TurnContext } from '../core/turn'
import { NoMemory, prefetchWithin, type MemoryProvider } from '../memory/provider'
import { memoryWords, renderTaskMemory } from '../memory/render'
import { runTurn } from '../core/run-turn'
import { examplesBlock } from './breakdown-examples'
import { GOBLIN_PLANS } from './breakdown-goblin'
import { GOBLIN_MINUTES } from './breakdown-minutes'
import { calibratePlan, estimateStep } from './step-time'
import { TASK_ALIASES } from './breakdown-aliases'
import { buildMatcher, normalize } from './breakdown-match'
import { dangerIn, dangerPlan, safePlan } from './breakdown-danger'
import { lemmas } from './russian-words'
import { blankTitle, nameless } from '@/lib/break-task'
import { careOf, feelingOf, type CareKey } from '@/lib/care'
import { startsWithVerb } from '@/lib/infinitive'
import { coresOf } from '@/lib/lines'
import { knowsVerb, simpleFiner, simplePlan } from '@/lib/simple-plan'
import { ALL_TEMPLATES } from '@/lib/templates'
import { urgentIn, urgentPlan } from '@/lib/urgent'
import { anyPlan, simpleKind } from '@/lib/verb-plans'
import { goesOn } from '@/lib/resume'

type Ready = { steps: string[]; minutes?: number[]; wait?: boolean[] }
/**
 * Готовые разбивки: сначала goblin.tools (решение владельца 16.11), потом наши шаблоны из «Дел». Ищутся с опечатками,
 * лишними словами, не той раскладкой и другим порядком слов (breakdown-match.ts); при совпадении дело записывается
 * правильным названием
 */
const READY_ENTRIES: [string, Ready][] = [
  // минуты шагов оценены вручную (breakdown-minutes.ts, 18.11): план из базы сразу приходит со временем каждого шага
  ...Object.entries(GOBLIN_PLANS).map(([t, s]): [string, Ready] => {
    const m = GOBLIN_MINUTES[t]
    // поправка суммы (step-time.ts calibratePlan): минуты шагов в сумме — время дела целиком, как его оценил бы человек
    return [t, m && m.length === s.length ? { steps: [...s], minutes: calibratePlan(s, m) } : { steps: [...s] }]
  }),
  ...ALL_TEMPLATES.map((t): [string, Ready] => [t.title, { steps: t.steps.map((s) => s.text), minutes: t.steps.map((s) => s.minutes), wait: t.steps.map((s) => !!s.wait) }]),
]
/** план дела по названию — тот же, что отдаёт поиск: при совпадении названий гоблин важнее шаблона (первый побеждает) */
const BY_TITLE = new Map<string, Ready>()
for (const [t, r] of READY_ENTRIES) if (!BY_TITLE.has(t)) BY_TITLE.set(t, r)
/** синонимы — после основных дел: дословное основное дело всегда важнее совпавшего синонима */
const READY = buildMatcher<Ready>([
  ...READY_ENTRIES,
  ...Object.entries(TASK_ALIASES).flatMap(([title, aliases]) => {
    const plan = BY_TITLE.get(title)
    return plan ? aliases.map((a): [string, Ready] => [a, plan]) : []
  }),
], { understand: true })
/**
 * Спросить базу — единственная дверь. Слова без дела («дело», «задача», «что-то») она не ищет: поиск принимал их за описку в
 * «Дела», и в списке ложилась карточка «Дело» с планом на завтра (№64). У немногих план есть (blankTitle) — с названием из базы
 */
function find(task: string): ReturnType<typeof READY.find> {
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

export type KnownPlan = Ready & { title: string; typo: boolean; from: 'base' | 'urgent' | 'danger' }
export function knownPlan(task: string): KnownPlan | null {
  const what = goesOn(task)
  // «доготовить суп» узнавалось как опечатка в «сготовить суп», «доклеить обои» — как «поклеить обои», и план шёл с начала (№34)
  const found = readyPlan(task)
  const hit = found && what && !goesOn(found.title) ? null : found
  if (hit && !urgentWins(task, hit.title)) return { ...hit.value, title: hit.title, typo: hit.typo, from: 'base' }
  const own = { title: ownWords(task), typo: false }
  const now = urgentPlan(task)
  if (now) return { steps: now.steps, minutes: now.minutes, ...own, from: 'urgent' }
  const danger = dangerPlan(task)
  if (danger) return { steps: danger.steps, minutes: danger.minutes, ...own, from: 'danger' }
  // «дописать», «доделать», «закончить» — с места остановки: «Дописать диплом» начиналось с «Выбрать тему» (30.12, №34).
  // Подробности есть («дописать раздел диплома про методику») — сначала модель: она помнит человека; без неё план тот же, по глаголу
  if (!what || what.split(' ').filter((w) => !SMALL_WORD.test(w)).length > 2 || !/^finish/.test(simpleKind(task))) return null
  const rest = anyPlan(task)
  return { steps: rest.map((s) => s.text), minutes: rest.map((s) => s.minutes), ...own, from: 'base' }
}
const SMALL_WORD = /^(?:в|во|на|по|к|ко|с|со|о|об|про|для|из|у|и)$/i

/** синоним → дело, к которому он ведёт («Посуда» → «Помыть посуду»): компилятору нужно действие, а не слово */
const ALIAS_OF = new Map<string, string>()
for (const [title, aliases] of Object.entries(TASK_ALIASES)) for (const a of aliases) if (!ALIAS_OF.has(a)) ALIAS_OF.set(a, title)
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
let exactMap: Map<string, string> | null = null
/** те же слова в любом порядке: «зуб болит» и «болит зуб» */
const bagOf = (t: string) => normalize(t).split(' ').sort().join(' ')
/** дело, если фраза стоит в базе теми же словами (названием или синонимом): мгновенно, без поиска похожих */
export function exactTitle(task: string): string | null {
  const blank = blankTitle(task)
  if (blank || nameless(task)) return blank ?? null
  if (!exactMap) {
    exactMap = new Map()
    for (const title of [...BY_TITLE.keys(), ...ALIAS_OF.keys()]) {
      const key = bagOf(title)
      if (!exactMap.has(key)) exactMap.set(key, titleOf({ title }))
    }
  }
  return exactMap.get(bagOf(task)) ?? null
}
function titleOf(hit: { title: string }): string {
  // само дело базы — как есть («Вынести мусор», хотя «Вынести» — синоним того же дела)
  if (BY_TITLE.has(hit.title)) return hit.title
  const whole = ALIAS_OF.get(hit.title)
  if (whole) return whole
  // понимание дописывает уточнение к синониму: «Экзамен» + «по истории» → «Подготовиться к экзамену» + «по истории»
  const ws = hit.title.split(' ')
  for (let n = ws.length - 1; n > 0; n--) {
    const head = ALIAS_OF.get(ws.slice(0, n).join(' '))
    // хвост уже есть в названии дела («Вынести» → «Вынести мусор» + «мусор») — не дописываем его второй раз
    const tail = ws.slice(n).join(' ')
    if (head) return head.toLowerCase().endsWith(tail.toLowerCase()) ? head : `${head} ${tail}`
  }
  return hit.title
}

/**
 * Разбивка дела на шаги до самого конца, как у goblin.tools (владелец 16.11: «он что угодно правильно разбивает»).
 * Раньше кот давал ровно 3 крошечных шага на старт, и дело дальше старта не доходило. Теперь — весь путь: первый шаг
 * крошечный (вход), последний доводит дело до результата; число шагов решает дело и настройка «Как дробить». Любой шаг
 * можно разбить ещё раз — тогда в запросе есть всё дело и соседние шаги (у гоблина цепочка родителей — главное, что
 * делает глубокое дробление осмысленным: research/12-earlier-agents/goblin-tools-breakdown.md). Зовут Фокус, «Дела»,
 * бот и знакомство («Подскажи» — берётся первый шаг).
 */
/**
 * Образцы похожих дел в запросе (breakdown-examples.ts) — выключены, пока живой прогон не покажет, что они не хуже
 * (16.11: модели для прогона недоступны; без них запрос совпадает с проверенным на 96 делах). Включить: BREAKDOWN_EXAMPLES=1.
 */
const examplesOn = () => process.env.BREAKDOWN_EXAMPLES === '1'
const EXAMPLES_ON = examplesOn()
const EXAMPLES_RULE = `- Если перед делом есть блок ОБРАЗЦЫ, это правильные разбивки похожих дел: повторяй их полноту, порядок и то, как они доходят до конца, и их длину, если в данных нет «Размер шагов» и «Силы сейчас». Шаги пиши под дело человека, с его предметами и словами; если дело отличается от образца, следуй делу, а не образцу`

export const BREAKDOWN_SYSTEM = `Ты разбиваешь дела на шаги для людей с СДВГ, которым трудно держать в голове порядок действий. Человек назвал дело (оно в блоке данных). Разбей его на шаги-действия, пройдя по которым он доведёт дело до конца, не думая, что делать дальше. Правила:
- Разбивай ЛЮБОЕ дело, которое можно понять: рабочее, учебное, бытовое, телесное (поспать, сходить в туалет, помыться), личное и интимное (секс, мастурбация), странное или шуточное («поорать»). Понимай сленг, мат, опечатки и латиницу вместо кириллицы. Не отказывайся, не стыди и не читай мораль: это обычное дело человека
- Интимные и телесные дела разбивай спокойно и по-взрослому, без смакования и анатомических подробностей: место, приватность, само действие одним нейтральным шагом, гигиена после; если дело с партнёром, ещё согласие и защита
- САМОЕ ВАЖНОЕ про длину: обычно 3-5 шагов, совсем простое дело 3, большое и долгое 5-8 этапов. Никогда больше 8. Мелкие движения, которые идут подряд, объединяй в один шаг («Снять штаны и сесть на унитаз», «Включить воду и намочить губку»). Короткий список, который ведёт до конца, лучше длинного
- Ответь только шагами, по порядку, по одному на строку, без нумерации, вступлений и пояснений
- Каждый шаг это одно конкретное действие: глагол в неопределённой форме первым словом («Открыть», «Взять», «Написать», не «Открой», не «Глубоко вдохнуть»), не длиннее 8 слов, грамотным русским языком
- Первый шаг самый простой, его можно сделать прямо сейчас за минуту
- Главное действие дела обязательно есть отдельным шагом (в «помыть посуду» сам мытьё, в «потрахаться» сам секс, в «позвонить» сам разговор)
- Шаги покрывают ВСЁ дело от начала до результата, а не только первые минуты работы. Последний шаг завершает дело: отправлено, сдано, оплачено, записан на время, бельё разложено, руки вымыты, вернулся домой. Нельзя заканчивать на «начать», «первое предложение», «один параграф», «повторить с остальным», «закрыть документ», если дело ещё не сделано
- Не пиши адреса сайтов и ссылки: «сайт налоговой», «приложение Госуслуг», а не nalog.ru или gosuslugi.ru
- Шаги про это дело, с его предметами, программами, людьми и местами. Не пиши общих шагов вроде «Подготовиться», «Определить цели», «Собраться с мыслями»
- Большое и долгое дело (курсовая, диплом, экзамен, переезд, ремонт, найти работу, выучить язык, похудеть, свадьба, свой бизнес) не сужай до сегодняшнего кусочка: дай 5-8 крупных этапов, которые ведут до самого результата (переехал и разобрал коробки, сдал экзамен, вышел на работу, сыграли свадьбу). Первый этап маленький и делается сегодня, остальные доводят дело до конца; каждый этап человек потом разобьёт ещё
- Опасное человек своими руками НЕ делает: проводка и розетки, газ, крыша и любая высота, разборка техники, тормоза и двигатель, смешивание едкой химии, уколы, удаление родинок и зубов, доза и отмена лекарств. Такое дело доводи до конца через мастера, сервис или врача: записать, что не так, найти, договориться, проверить работу
- «Дописать», «доделать», «закончить», «завершить», «продолжить», «вернуться к …»: часть дела уже сделана. Начни с того, чтобы открыть начатое и найти, на чём всё остановилось, и веди от этого места до конца. Не начинай с выбора темы и подготовки с нуля
- Если в деле есть ожидание (стирка, духовка, суп варится, загрузка, ответ человека), шаг, который можно сделать в это время, начни словами «Пока ждёшь:»
- В конце каждой строки через вертикальную черту поставь честную оценку в минутах числом
- Если в данных есть «Это часть дела», разбей ТОЛЬКО этот шаг на 3-5 шагов мельче его самого, внутри всего дела. Шаги из «Соседние шаги» не повторяй: они уже в плане
- Если в данных есть «Силы сейчас: мало», шаги совсем лёгкие, по 1-3 минуты, без решений и без письма с нуля. Если «много», шаги могут быть крупнее
- Если в данных есть «Размер шагов: мельче», дроби до одного движения рукой, шагов больше, до 10; если «крупнее», 3-4 крупных этапа, шаг может занимать до 20 минут
- Образец обычного дела: стирка → собрать бельё → загрузить машинку и включить → пока ждёшь: протереть полку → развесить → сложить в шкаф. Образец большого дела: курсовая → выбрать тему и план → найти источники → написать главы по плану → написать введение и заключение → оформить по требованиям → отправить научруку. Это образцы порядка, не копируй их слова
${EXAMPLES_ON ? EXAMPLES_RULE + '\n' : ''}- Ответь ровно одним знаком «?» ТОЛЬКО если в «Деле» нет смысла вообще: случайные буквы без слова («Hh», «ывапрол», «кккк»). Смех и возгласы («хахахаха», «ахахах», «лол», «кек», «ору») это НЕ бессмыслица, это дело «посмеяться», разбивай. Если хоть как-то можно понять, что человек хочет сделать, разбивай
- Если перед делом есть блок ПАМЯТЬ О ЧЕЛОВЕКЕ, делай шаги под этого человека: его программы и места, то, с чего он уже начинал это дело, то, что ему мешает и помогает, и его просьбы «как говорить» (короче, буквально, без шуток). Саму память не пересказывай и не упоминай: в ответе только шаги`

export const BREAKDOWN_FALLBACK = ['Открыть то, что нужно для дела', 'Сделать одно крошечное действие', 'Записать, что дальше']

/**
 * Три шага из ответа модели. Модель иногда добавляет вступление («Слишком огромно, давай сузим. Вот три кусочка:»),
 * и оно попадало первым «шагом», а третий настоящий терялся (живой прогон 12.11). Поэтому:
 *  - если пронумерованных или маркированных строк хотя бы три — шаги только они;
 *  - иначе строки, оканчивающиеся двоеточием, — вступление, не шаг;
 *  - выделение звёздочками снимается: шаг показывается на кнопке и в поле ввода как есть.
 * Каждый шаг — 1–8 слов; иначе ответ не годится (следующая модель).
 */
const MARKER = /^\s*(?:\d{1,2}[.)]|[-–—•*])\s+/

const INTRO = /^(?:давай|вот|смотри|окей|ок|хорошо|слушай|так|итак|ладно|понял|готово|держи)(?!\p{L})/iu

/** «Открыть документ | 2», «Открыть документ (2 мин)» → минуты; оценка необязательна, шаг годится и без неё */
// до 5 цифр: «| 10080» (неделя в минутах) иначе оставался хвостом в тексте шага; больше 240 — не оценка, просто срезается
const MINUTES = /\s*(?:\||\()\s*(?:≈\s*)?(\d{1,5})\s*(?:мин\p{L}*\.?)?\s*\)?\s*$/u

/** Сколько шагов принимаем от модели: меньше 2 — не разбивка, больше 12 — новая стена (у гоблина на остроте 5 их 42) */
// совсем простое дело модель честно разбивает на 2 шага («Опустить веки» → «Поднять веки»): это план, не брак
export const PLAN_MIN = 2
export const PLAN_MAX = 12
// «Пока ждёшь:», «Пока ждёшь закипания воды:», «Пока стирается:» — любое «Пока …:» в начале шага
const WAIT = /^пока\s+(?:жд[её]шь\s*[:,—–-]|[^:]{1,40}:)\s*/iu

export type Plan = { steps: string[]; minutes: (number | undefined)[]; wait: boolean[] }

/**
 * План из ответа модели: 2–12 шагов по 1–14 слов, у каждого необязательная оценка в минутах («| 2», «(2 мин)») и
 * пометка «Пока ждёшь:». Вступление («Вот шаги:», «Давай разобьём.») и напутствие («Ты справишься!») отбрасываются,
 * нумерация и выделение снимаются, повтор шага — один раз. Негодный ответ — null (следующая модель).
 */
export function parsePlan(text: string): Plan | null {
  const lines = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  // «Итог: …» — модель сначала называет результат дела, чтобы план до него дошёл; человеку эта строка не нужна
  const body = lines.filter((s) => !/^\**\s*итог\s*[:—–-]/iu.test(s))
  const marked = body.filter((s) => MARKER.test(s))
  let rows = marked.length >= PLAN_MIN ? marked : body.filter((s) => !s.endsWith(':') && !(INTRO.test(s) && !MINUTES.test(s)) && !/[!?]$/.test(s))
  rows = rows.slice(0, PLAN_MAX)
  const out: Plan = { steps: [], minutes: [], wait: [] }
  for (const row of rows) {
    let line = row.replace(MARKER, '').replace(/\*/g, '').trim()
    const m = line.match(MINUTES)
    let minutes: number | undefined
    if (m) {
      const n = Number(m[1])
      // этап большого дела бывает и на пару часов («Перевезти коробки | 120»); дальше — уже не оценка
      minutes = n >= 1 && n <= 240 ? n : undefined
      line = line.slice(0, m.index).trim()
    }
    const wait = WAIT.test(line)
    // устойчивая опечатка модели в одном слове («Лчь», «Лячь», «Лчься» вместо «Лечь»; живые прогоны 16.11)
    line = line.replace(/^(?:лчь|лячь|лчься|лечься|ляжь)(?=\s|$)/iu, 'Лечь')
    line = line.replace(WAIT, '').replace(/^[\s\d\-–—.)•]+/, '').replace(/[.;]+$/, '').trim()
    if (!line) continue
    const words = line.split(/\s+/).length
    // абзац вместо шага — негодный ответ; 11–14 слов ещё шаг («Взять пакет для мусора и собрать весь крупный мусор с пола»):
    // при пороге 10 из-за одного такого шага браковался весь годный план (прогон 16.11)
    if (words > 14) return null
    // шаг из одного слова — только целый глагол («Раздеться», «Обуться»); «На», «Раз» — обрывок ответа, весь ответ негоден
    if (words === 1 && !/^\p{L}{2,}(ть|ться|ти|чь|чься|сь)$/u.test(line)) return null
    if (out.steps.some((x) => x.toLowerCase() === line.toLowerCase())) continue
    out.steps.push(line.charAt(0).toUpperCase() + line.slice(1))
    out.minutes.push(minutes)
    out.wait.push(wait)
  }
  return out.steps.length >= PLAN_MIN ? out : null
}

export function parseStepsWithMinutes(text: string): { steps: string[]; minutes: (number | undefined)[] } | null {
  const p = parsePlan(text)
  return p ? { steps: p.steps.slice(0, 3), minutes: p.minutes.slice(0, 3) } : null
}

export function parseSteps(text: string): string[] | null {
  const lines = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const marked = lines.filter((s) => MARKER.test(s))
  let candidates = marked.length >= 3 ? marked : lines.filter((s) => !s.endsWith(':'))
  // вступление без двоеточия («Давай разобьём.», «Смотри, вот так!») — не шаг: при лишних строках оно уходит первым,
  // иначе третий настоящий шаг терялся (аудит 12.11)
  if (marked.length < 3 && candidates.length > 3) {
    const steps = candidates.filter((s) => !INTRO.test(s) && !/[!?]$/.test(s))
    if (steps.length >= 3) candidates = steps
  }
  const steps = candidates
    .map((s) => s.replace(MARKER, '').replace(/\*/g, '').replace(/^[\s\d\-–—.)•]+/, '').trim())
    .filter(Boolean)
  if (steps.length < 3) return null
  const three = steps.slice(0, 3)
  return three.every((s) => {
    const words = s.split(/\s+/).length
    return words >= 1 && words <= 8
  })
    ? three
    : null
}

export type BreakdownResult =
  | { kind: 'steps'; steps: string[]; minutes?: (number | undefined)[]; wait?: boolean[]; source: 'model' | 'fallback' | 'library' | /** нейросеть молчит: простой план по глаголу (lib/simple-plan.ts) */ 'simple'; /** правильное название дела из базы (человек написал с опечаткой) */ title?: string }
  /** не дело, а беда или чувство: слова кота; care — вид беды (кнопки звонка), у чувства его нет (lib/care.ts) */
  | { kind: 'care'; reply: string; care?: CareKey }
  /** модель не поняла дело (набор букв): экран честно просит написать словами вместо общих шагов «для любого дела» */
  | { kind: 'unclear' }

/** Ответ модели → результат: «?» — дело не понято, 3–12 строк — план (с оценками и «пока ждёшь», если есть), иначе негоден */
export function parseBreakdownAnswer(text: string): BreakdownResult | null {
  if (/^[\s«»"'*?]*\?[\s«»"'*?]*$/.test(text)) return { kind: 'unclear' }
  const p = parsePlan(text)
  if (!p) return null
  // поля без единого значения не отдаём вовсе
  return {
    kind: 'steps',
    steps: p.steps,
    ...(p.minutes.some(Boolean) ? { minutes: p.minutes } : {}),
    ...(p.wait.some(Boolean) ? { wait: p.wait } : {}),
    source: 'model',
  }
}

/** Смех и возгласы вместо дела («ахахах», «лол», «кек», «ору») — дело «посмеяться»: модель то понимала их, то отвечала «?» */
const LAUGH = /^[\s!).]*(?:(?:а|х|ах|ха|хе|хи|хы)*(?:хах|аха|хаха|хех|хих)(?:а|х|ха|ах)*|л+о+л+|lol+|кек|ору+|ржу+|ржака)[\s!).]*$/iu
export const asTask = (task: string) => (LAUGH.test(task.trim()) ? 'посмеяться' : task)

/** дело словами человека: только первая буква заглавная и лишние пробелы убраны — слова не меняются */
const ownWords = (task: string) => {
  const t = task.trim().replace(/\s+/g, ' ')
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
function withoutModel(input: { task: string; again?: boolean; context?: Record<string, string | undefined> }): BreakdownResult {
  const task = asTask(input.task)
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
  const p = makesSense(task) ? simplePlan(task) : null
  return p ? { kind: 'steps', ...p, source: 'simple', title: ownWords(input.task) } : { kind: 'unclear' }
}

export async function breakdown(input: {
  ctx?: TurnContext
  task: string
  /** память о человеке (Фокус); знакомство зовёт без неё: человек только пришёл */
  memory?: MemoryProvider
  /** контекст знакомства: сфера и помеха (необязательно) */
  context?: Record<string, string | undefined>
  timeoutMs?: number
  signal?: AbortSignal
  /** «Ещё мельче»: человек уже видел план из базы и просит другой — его пишет модель */
  again?: boolean
  /** прямо перед моделью: здесь маршрут считает лимит — ответы без модели (база, беда, мастер) лимит не тратят */
  beforeModel?: () => void
}): Promise<BreakdownResult> {
  // беда раньше базы (29.12, №50, 51): «Вызвать скорую» есть в базе, и человек получал план из восьми шагов, где
  // номер — второй. Проверка без модели и без сети, одна на весь продукт
  const care = careOf(input.task)
  if (care) return { kind: 'care', reply: care.line, care: care.key }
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
      return { kind: 'steps', steps: [...steps], minutes, wait, source: 'library', title: plan.typo ? plan.title : ownWords(input.task) }
    }
    // «устал», «всё достало» — не дело: тёплая строка, а не план и не «Не понял дело» (№53)
    const feeling = feelingOf(input.task)
    if (feeling) return { kind: 'care', reply: feeling }
    // «дело», «что-то», «не знаю»: придумывать за человека нечего — ни модели, ни нам
    if (nameless(input.task)) return { kind: 'unclear' }
  }
  // опасное — через мастера или врача, без модели (№52)
  const danger = dangerPlan(input.task)
  if (danger) return { kind: 'steps', steps: danger.steps, minutes: danger.minutes, source: 'library', title: ownWords(input.task) }
  input.beforeModel?.()
  const ctx = input.ctx ?? newTurn({ task: 'breakdown' })
  const snapshot = await prefetchWithin(input.memory ?? NoMemory, ctx)
  const { value, outcome } = await runTurn<BreakdownResult>({
    ctx,
    system: BREAKDOWN_SYSTEM,
    noPersona: true,
    memory: renderTaskMemory(snapshot, input.task, 'breakdown'),
    echoExtra: memoryWords(snapshot),
    // 2 правильных плана похожих дел (библиотека эталонов, владелец 16.11); мельче одного шага — не нужны: там своё дело
    examples: !examplesOn() || input.context?.['Это часть дела'] ? undefined : examplesBlock(input.task),
    data: dataMessage({ Дело: asTask(input.task), ...input.context }),
    userTexts: [input.task],
    // ≤ 3 с на всё (владелец 16.11): годный план приходит за 1–1,5 с; не пришёл — простой план (withoutModel)
    timeoutMs: input.timeoutMs ?? 3000,
    // страховой запрос по второму маршруту, если первый не дал годного плана за 1,3 с (медиана ответа 1,3 с)
    hedgeAfterMs: 1300,
    // Gemini через AnyModel иногда рассуждает скрыто, несмотря на reasoning_effort: none (набор задач 12.11: 160 из 160
    // токенов ушли на рассуждение, текста ноль). Платим за потраченное, запас бесплатен
    maxOutputTokens: 1500,
    // низкая случайность: при температуре по умолчанию (~1) модель путала буквы («Онести», «Сстричь», «Лчь») и
    // план плавал от запуска к запуску; при 0,3 те же дела дают ровные и стабильные планы (research/27-breakdown)
    temperature: 0.3,
    maxChars: 1100,
    parse: parseBreakdownAnswer,
    fallback: () => ({ kind: 'steps', steps: BREAKDOWN_FALLBACK, source: 'fallback' }),
    // кризисный текст вместо дела — не шаги, а бережный проверенный ответ (lib/ai/crisis.ts)
    onCrisis: (reply) => ({ kind: 'care', reply }),
    signal: input.signal,
  })
  if (value.kind !== 'steps') return value
  if (outcome !== 'model') return withoutModel(input)
  // модель всё же написала опасный шаг («подключить провода») — её план не показываем, вместо него путь к мастеру
  const risky = dangerIn(value.steps)
  if (risky) return { kind: 'steps', ...safePlan(risky), source: 'library', title: ownWords(input.task) }
  // шагам, которым модель не поставила минуты, — время самого похожего шага базы (step-time.ts): время есть везде
  const deal = input.context?.['Это часть дела'] ?? input.task
  return { ...value, minutes: value.steps.map((st, i) => value.minutes?.[i] ?? estimateStep(st, deal)) }
}
