import { knownPlan, readyTitle } from './breakdown-base'
import { calibratePlan, estimateDeal, estimateTitle, isBaseStep, nice, splitMinutes } from './step-time'

/**
 * «Оценить время» — как кнопка Estimator у goblin.tools, только без модели (владелец 18.11: «как база микрошагов,
 * автономная»): дело из базы получает свои минуты, оценённые вручную, любой другой шаг — время самого похожего шага
 * базы (step-time.ts). Мгновенно, без сети к модели и без расходов; сумма — время всего дела.
 *
 * 22.11 (владелец: «у любого дела абсолютно»): дело узнаётся тем же поиском, что разбивка, — «Пойти к психиатру»
 * получает минуты плана «Сходить к психиатру», даже если название осталось словами человека. Дело без шагов получает
 * время целиком (`total`): план из базы — его сумма, иначе время самых похожих дел базы.
 */
export function estimate(input: { task: string; steps: string[] }): number[] {
  const known = knownPlan(input.task) ?? undefined
  const raw = estimateDeal(input.task, input.steps, known)
  // шаги своего плана уже с поправкой; остальные — по сырым минутам похожих шагов, им поправка суммы нужна
  const own = new Set(known?.steps ?? [])
  if (input.steps.every((s) => own.has(s))) return raw
  const whole = input.steps.map((s, i) => (own.has(s) ? 0 : wholeDeal(s, raw[i])))
  return calibratePlan(input.steps, raw.map((m, i) => (whole[i] ? 0 : m))).map((m, i) => whole[i] || m)
}

/**
 * Шаг, который сам целое дело (30.12, №41): «Написать реферат» в своём деле человека получал 7 минут, как «Написать
 * письмо», «Погулять с собакой» — 3. База знает такое дело целиком, и время у шага — всего дела. Сверка со 163 делами,
 * оценёнными руками (research/30-estimate): в пределах ×2 — три четверти вместо трети. 0 — обычный шаг
 */
function wholeDeal(step: string, like: number): number {
  const known = knownPlan(step)
  if (!known || known.typo || known.minutes?.length !== known.steps.length) return 0
  // «почитать», «порисовать» — сколько хочется, а не вся книга и не вся картина
  if (A_BIT.test(step.trim()) && !A_BIT.test(readyTitle(step) ?? '')) return 0
  const { work } = splitMinutes(known.steps, known.minutes.map((m) => m ?? 0))
  // такой же шаг стоит в чьём-то плане: там он кусочек («помыть пол» в уборке ванной), здесь — целый: берём середину
  if (isBaseStep(step)) return work > like * 1.3 ? nice(Math.sqrt(work * like)) : 0
  // меньше похожего шага — у него уже своя мерка: глава диплома, плитка в ванной
  return work > like ? nice(work) : 0
}
const A_BIT = /^по(?:читать|учить|рисовать|работать|заниматься|писать|делать|сидеть|решать|думать|играть|смотреть|слушать|вязать|шить|печатать|кодить|трудиться|возиться|копаться)(?=\s|$)/i

/**
 * Время всего дела: `work` — твоё время (с коротким ожиданием рядом), `wait` — долгое ожидание (сохнет ночь, решение
 * налоговой). Шаги есть — по шагам; шагов нет — план из базы или похожие дела базы.
 */
export function estimateTotal(input: { task: string; steps: string[] }): { work: number; wait: number } {
  if (input.steps.length) return splitMinutes(input.steps, estimate(input))
  const known = knownPlan(input.task)
  const m = known?.minutes
  if (known && m?.length === known.steps.length && m.every((x) => typeof x === 'number' && x > 0)) return splitMinutes(known.steps, m)
  return { work: estimateTitle(input.task), wait: 0 }
}
