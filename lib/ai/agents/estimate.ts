import { knownPlan, readyTitle, type KnownPlan } from './breakdown-base'
import { handsAndWait } from './wait-steps'
import { baseSteps, estimateDeal, estimateTitle, keepsTime, nice, saysTime, splitMinutes } from './step-time'

/**
 * «Оценить время» — как кнопка Estimator у goblin.tools, только без модели (владелец 18.11: «как база микрошагов,
 * автономная»): дело из базы получает свои минуты, оценённые вручную, любой другой шаг — по словам (step-guess.ts). Мгновенно, без сети к модели и без расходов; сумма — время всего дела.
 *
 * 22.11 (владелец: «у любого дела абсолютно»): дело узнаётся тем же поиском, что разбивка, — «Пойти к психиатру»
 * получает минуты плана «Сходить к психиатру», даже если название осталось словами человека. Дело без шагов получает
 * время целиком (`total`): план из базы — его сумма, иначе время самых похожих дел базы.
 */
export function estimate(input: { task: string; steps: string[] }): number[] {
  const known = knownPlan(input.task) ?? undefined
  const mins = estimateDeal(input.task, input.steps, known)
  const own = new Set(known?.steps ?? [])
  if (input.steps.every((s) => own.has(s))) return mins
  // «Биология», «Дела на неделю» — ярлык, а не дело: шаги под ним сами по себе
  const title = /^\S+(?:ть|ти|чь)(?:ся)?(?=\s|$)/i.test(input.task.trim()) ? sureOf(known) : null
  const whole = wholeDeals(input.steps, mins, own, title ? 0.5 : 0.7)
  const said = mins.map((m, i) => whole[i] || m)
  if (!title) return said
  // «Помыть тарелки» и «Помыть кастрюли» сами по себе — сорок минут, а в «Помыть посуду» это кусочки: целыми они остаются, пока дело не длиннее себя
  const fits = splitMinutes(input.steps, said).work <= title.work * 1.3
  return likeTitle(input.steps, said, title.work, known!.steps.length, (s, i) => own.has(s) || saysTime(s) > 0 || (fits && whole[i] > 0))
}

/** сколько дело занимает по своему названию — когда база знает его точно */
function sureOf(known: KnownPlan | null | undefined): { work: number; wait: number } | null {
  const m = known?.minutes
  if (!known || known.from !== 'base' || known.typo || known.loose || known.unsure || m?.length !== known.steps.length || !m.every((x) => typeof x === 'number' && x > 0)) return null
  const t = totalOf(known.steps, m)
  return t.work > 0 ? t : null
}

/**
 * Шаги свои, а само дело база знает (02.01): «Постирать бельё» — это четверть часа рук, какими бы словами ни записали шаги. Время по
 * названию верно у девяти дел из десяти, по словам шагов — у шести, поэтому сумма подтягивается к названию. Не подтягиваются шаги,
 * которые сами целое дело, стоят в плане базы или называют своё время («почитать 20 минут»): они уже верны
 */
function likeTitle(steps: readonly string[], mins: readonly number[], want: number, stepsInBase: number, fixed: (step: string, i: number) => boolean): number[] {
  let sure = 0
  let rest = 0
  const free = steps.map((s, i) => {
    const is = !fixed(s, i) && !keepsTime(s, mins[i])
    if (is) rest += mins[i]
    else sure += splitMinutes([s], [mins[i]]).work
    return is
  })
  const sum = sure + rest
  // своих шагов меньше, чем в плане: человек записал только часть дела — вверх не тянем
  if (!rest || sure > want * 0.6 || (sum < want && (steps.length < 3 || steps.length * 2 < stepsInBase))) return [...mins]
  const k = Math.min(4, Math.max(0.2, (sum ** 0.25 * want ** 0.75 - sure) / rest))
  return mins.map((m, i) => (free[i] ? Math.max(1, nice(m * k)) : m))
}

/**
 * Шаг, который сам целое дело (30.12, №41): «Написать реферат» в своём деле человека получал 7 минут, как «Написать
 * письмо», «Погулять с собакой» — 3. База знает такое дело целиком, и время у шага — всего дела. Сверка со 163 делами,
 * оценёнными руками (research/30-estimate): в пределах ×2 — три четверти вместо трети. 0 — обычный шаг
 */
function wholeDeals(steps: readonly string[], like: readonly number[], own: ReadonlySet<string>, weight: number): number[] {
  const works = steps.map((s) => (own.has(s) ? 0 : workOf(s)))
  // такой же шаг стоит в чьём-то плане: там он кусочек («помыть пол» в уборке ванной), здесь — целый: берём между ними
  const pieces = baseSteps(steps.filter((_, i) => works[i] > like[i] * 1.3))
  return works.map((work, i) => {
    if (pieces.has(steps[i])) return work > like[i] * 1.3 ? nice(work ** weight * like[i] ** (1 - weight)) : 0
    // меньше, чем говорят слова, — у него уже своя мерка: глава диплома, плитка в ванной
    return work > like[i] ? nice(work) : 0
  })
}
function workOf(step: string): number {
  const known = knownPlan(step)
  // «взять сумку», «помыть стаканы» — планы, сложенные из действия и предмета: в чужом деле это шаг, а не отдельное дело
  if (!known || known.typo || known.made || known.minutes?.length !== known.steps.length) return 0
  // «почитать», «порисовать» — сколько хочется, а не вся книга и не вся картина
  if (A_BIT.test(step.trim()) && !A_BIT.test(readyTitle(step) ?? '')) return 0
  return splitMinutes(known.steps, known.minutes.map((m) => m ?? 0)).work
}
const A_BIT = /^по(?:читать|учить|рисовать|работать|заниматься|писать|делать|сидеть|решать|думать|играть|смотреть|слушать|вязать|шить|печатать|кодить|трудиться|возиться|копаться)(?=\s|$)/i

/**
 * Время всего дела: `work` — твоё время (с коротким ожиданием рядом), `wait` — долгое ожидание (сохнет ночь, решение
 * налоговой). Шаги есть — по шагам; шагов нет — план из базы или похожие дела базы.
 */
export function estimateTotal(input: { task: string; steps: string[] }): { work: number; wait: number } {
  const known = knownPlan(input.task)
  const m = known?.minutes
  if (input.steps.length) {
    const t = totalOf(input.steps, estimate(input))
    // «Постирать бельё» своими словами: «запустить стирку» — минута рук, а машина всё равно крутит час
    return t.wait ? t : { ...t, wait: sureOf(known)?.wait ?? 0 }
  }
  if (known && m?.length === known.steps.length && m.every((x) => typeof x === 'number' && x > 0)) return totalOf(known.steps, m)
  return { work: estimateTitle(input.task), wait: 0 }
}
/** памятка в конце («три дня не мочить») — не ожидание: дело уже сделано */
const totalOf = (steps: readonly string[], minutes: readonly number[]) => ({ work: splitMinutes(steps, minutes).work, wait: handsAndWait(steps, minutes).wait })
