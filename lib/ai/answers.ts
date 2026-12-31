import { startOf } from '@/lib/start-of'
import { unstretch } from '@/lib/stretch'
import { readDump } from '@/lib/dump'
import { compile } from './agents/compile'
import { estimate, estimateTotal } from './agents/estimate'
import type { Half } from '@/lib/half'
import { withHalf, type BreakdownResult, type BreakInput } from './agents/breakdown-base'

/**
 * Что спрашивает экран и какой ответ он получает: разбить дело, оценить время, разложить поток мыслей. Собирается здесь и на
 * сервере (app/api/{breakdown,estimate,compile}), и в телефоне без сети (lib/pocket-base.worker.ts): разойтись они не могут
 */
export type BreakBody = {
  task: string
  context?: { sphere?: string; blocker?: string }
  /** «сколько сил сейчас» и размер шагов — ключи; слова для модели подставляем мы */
  energy?: 'low' | 'mid' | 'high'
  fineness?: 'fine' | 'normal' | 'coarse'
  /** «Ещё мельче» для одного шага: всё дело и соседние шаги */
  parent?: string
  siblings?: string[]
  /** «Ещё мельче» для всего дела: план из базы человек уже видел */
  more?: boolean
  /** вторую половину дела спросил кот, и это ответ (lib/half.ts) */
  half?: Half
}

const ENERGY = { low: 'мало', mid: 'средне', high: 'много' } as const
const FINENESS = { fine: 'мельче', normal: undefined, coarse: 'крупнее' } as const

const own = (s: string) => startOf(unstretch(s).trim())

export function breakInput({ task, context, energy, fineness, parent, siblings, more, half }: BreakBody): BreakInput {
  const extra = {
    'Это часть дела': parent ? own(parent) : undefined,
    'Соседние шаги': parent && siblings?.length ? siblings.slice(0, 12).map(own).filter(Boolean).join('; ') : undefined,
    'Силы сейчас': energy ? ENERGY[energy] : undefined,
    'Размер шагов': fineness ? FINENESS[fineness] : undefined,
  }
  const hasExtra = Object.values(extra).some(Boolean)
  return withHalf({
    task: own(task),
    context: context ? { Сфера: context.sphere, 'Что мешает': context.blocker, ...extra } : hasExtra ? extra : undefined,
    again: more === true,
    ...(half && !parent ? { half } : {}),
  })
}

export function breakReply(r: BreakdownResult) {
  // беда или чувство вместо дела: слова кота и вид беды — экран ставит кнопку звонка (lib/care.ts)
  if (r.kind === 'care') return { steps: null, reply: r.reply, care: r.care }
  // дело не понято (набор букв): экран просит написать словами, а не показывает общие шаги
  if (r.kind === 'unclear') return { steps: null, unclear: true, question: r.question, half: r.half }
  return { steps: r.steps, minutes: r.minutes, wait: r.wait, source: r.source, title: r.title }
}

/** minutes — на каждый шаг; total — твоё время и долгое ожидание отдельно (у дела без шагов — по названию) */
export const estimateReply = (deal: { task: string; steps: string[] }) => ({ minutes: estimate(deal), total: estimateTotal(deal) })

export const compileReply = ({ text }: { text: string }) => readDump(text, compile)
