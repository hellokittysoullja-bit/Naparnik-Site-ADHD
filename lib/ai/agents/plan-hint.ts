import { talkReply } from '@/lib/brain/answer'
import type { Kind, Where } from '@/lib/brain/types'
import { plainText } from '@/lib/emphasis'
import { dataBlock } from '../context'
import { startsWithVerb } from '@/lib/infinitive'
import { urgentPlan } from '@/lib/urgent'
import { knownPlan, readyPlan, urgentWins } from './breakdown-base'
import { spelled } from './compose'
import { CHOOSE, blankTitle } from '@/lib/break-task'

/**
 * Готовый план из базы (7951 дело, research/27-breakdown) — коту в разговоре, без модели и без лишнего хода.
 * Человек пишет «не могу заставить себя помыть посуду» или «надо позвонить маме, но страшно»: дело ищется в реплике
 * тем же поиском, что у Фокуса и бота, и кот получает проверенные шаги с минутами. Первый шаг он берёт отсюда, а не
 * придумывает. Не нашлось — блока нет вовсе.
 *
 * Где искать в реплике: целиком (короткая реплика) и куски от глагола в неопределённой форме до союза или запятой
 * («написать курсовую а я лежу» → «написать курсовую»); «начать / сесть за / заставить себя» перед делом снимаются.
 * Исправление опечаток здесь не берётся (`typo`): посреди разговора оно «чинит» настоящие слова в чужое дело
 * (урок 20.11: «мыться» → «Умыться»).
 */
const STOP = new Set(['а', 'но', 'и', 'или', 'потому', 'так', 'если', 'когда', 'что', 'чтобы', 'хотя', 'лень', 'блин', 'пока'])
const INF = /^[а-яё-]{2,}(?:ть|ться|ти|чь|тись)$/
const LEAD = /^(?:начать|начинать|сесть|взяться|заставить|продолжить|доделать|успеть)$/
const WHOLE_MAX_WORDS = 6
const STEPS_SHOWN = 8

export function planCandidates(text: string): string[] {
  const w = text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?;:()«»"…]/g, ' , ')
    .split(/\s+/)
    .filter(Boolean)
  const out: string[] = []
  const words = w.filter((x) => x !== ',')
  if (words.length > 0 && words.length <= WHOLE_MAX_WORDS) out.push(words.join(' '))
  for (let i = 0; i < w.length; i++) {
    if (!INF.test(w[i])) continue
    let j = i
    while (j < w.length && w[j] !== ',' && !(j > i && STOP.has(w[j]))) j++
    let k = i
    if (LEAD.test(w[k])) {
      k++
      if (w[k] === 'за' || w[k] === 'себя') k++
    }
    if (k < j && INF.test(w[k])) out.push(w.slice(k, j).join(' '))
    if (j - i >= 1) out.push(w.slice(i, j).join(' '))
  }
  return [...new Set(out)].slice(0, 8)
}

/**
 * То, что кот знает точно и сам (lib/brain): счёт, даты, кнопки приложения, справочник. Модели это — готовым ответом:
 * кнопок она не видит, а числа и дни недели выдумывает (31.12)
 */
const EXACT: ReadonlySet<Kind> = new Set<Kind>(['count', 'date', 'unit', 'fact', 'app'])
export function ownAnswer(said: string, where: Where, now: number, tz: number): string | null {
  if (said.length > 300) return null
  const r = talkReply({ said, turns: [], now, tz, memo: null, where })
  return r && EXACT.has(r.kind) && !r.startStep ? plainText(r.text) : null
}

export type PlanHint = { title: string; steps: string[]; minutes: (number | undefined)[] }

export function findPlan(text: string): PlanHint | null {
  if (text.length > 400) return null
  const hint = (hit: NonNullable<ReturnType<typeof readyPlan>>): PlanHint => ({ title: hit.title, steps: [...hit.value.steps], minutes: [...(hit.value.minutes ?? [])] })
  // вся реплика — «не могу начать»: план у этого есть. «Что делать» и «с чего начать» в разговоре — про то, о чём говорили
  const blank = blankTitle(text)
  const whole = blank && blank !== CHOOSE ? readyPlan(blank) : null
  if (whole) return hint(whole)
  for (const c of planCandidates(text)) {
    const hit = readyPlan(c)
    // «удалила переписку, что делать» — случилось, а не дело «Удалить переписку»; «что делать» посреди разговора — не дело вовсе
    if (!hit || hit.typo || urgentWins(c, hit.title)) continue
    return hint(hit)
  }
  // самого дела в базе нет, но база сложила его из действия и предмета («отвезти телевизор на дачу») — тот же план, что у
  // Фокуса и бота (31.12). Только кусок с глагола: в рассказе предметы без действия — не дела. Опечатки и здесь не чиним
  for (const c of planCandidates(text)) {
    const plan = startsWithVerb(c) && spelled(c) ? knownPlan(c) : null
    if (plan?.made && !plan.typo) return { title: plan.title, steps: [...plan.steps], minutes: [...(plan.minutes ?? [])] }
  }
  // случилось что-то прямо сейчас («меня укусила собака»): коту — выверенный план, а не память модели (lib/urgent.ts)
  const now = urgentPlan(text)
  return now && { title: text.trim(), steps: now.steps, minutes: now.minutes }
}

export function renderPlan(p: PlanHint | null): string | undefined {
  if (!p) return undefined
  return dataBlock(
    'plan',
    {
      дело: p.title,
      шаги: p.steps.slice(0, STEPS_SHOWN).map((s, i) => (p.minutes[i] ? `${s} (${p.minutes[i]} мин)` : s)),
      ...(p.steps.length > STEPS_SHOWN ? { 'ещё шагов': p.steps.length - STEPS_SHOWN } : {}),
    },
    200,
  )
}
