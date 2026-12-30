import { startOf } from '@/lib/break-task'
import { CARE, callsIn, careByKey, type Care } from '@/lib/care-lines'
import { loadSimplePlan } from '@/lib/simple-plan-load'
import { soonWords, words } from '@/lib/words'

/**
 * Разломать дело с экрана — одна дверь для Фокуса, знакомства и «Подскажи» (29.12, №164). Раньше каждый экран сам ходил
 * в /api/breakdown и сам решал, что делать с отказом: Фокус говорил «не вышло», знакомство — «Не понял дело», а при
 * зависшей сети оба ждали без конца. Теперь ответ есть всегда:
 *  - беда — помощь со звонком, без сети и без сервера (lib/care.ts);
 *  - сервер ответил — его план (база, модель или простой план, если модель молчит);
 *  - сети нет, сервер занят или молчит дольше WAIT_MS — тот же простой план собирается в телефоне (lib/simple-plan.ts).
 * `lost` остаётся только там, где честнее признаться: «Ещё мельче» для маленького шага и телефон без куска кода.
 */
export type Broken = { text: string; minutes?: number; wait?: boolean }
export type BreakAnswer =
  /** simple — простой план: кот говорит об этом честно */
  | { kind: 'steps'; steps: Broken[]; title?: string; source: 'library' | 'model' | 'simple' }
  | { kind: 'care'; care: Care }
  /** чувство вместо дела: реплика кота */
  | { kind: 'mood'; reply: string }
  /** набор букв: кот просит написать словами */
  | { kind: 'unclear' }
  | { kind: 'lost' }

/** Сервер отвечает за ≤ 3 с (lib/ai/agents/breakdown.ts); запас — на плохую сеть. Дальше ждать нечего: план соберёт телефон */
export const WAIT_MS = 8000

export type BreakAsk = {
  task: string
  /** «Ещё мельче»: сколько минут стоит у шага — маленький шаг без нейросети не дробим */
  finer?: { minutes?: number }
  /** остальные поля /api/breakdown: память, силы, размер шагов, дело и соседние шаги */
  extra?: Record<string, unknown>
  signal?: AbortSignal
  waitMs?: number
}

const zip = (p: { steps: string[]; minutes?: (number | null | undefined)[]; wait?: boolean[] }): Broken[] =>
  p.steps.map((text, i) => ({ text, ...(p.minutes?.[i] ? { minutes: p.minutes[i]! } : {}), ...(p.wait?.[i] ? { wait: true } : {}) }))

/** План без сервера */
async function here(ask: BreakAsk): Promise<BreakAnswer> {
  const mod = await loadSimplePlan().catch(() => null)
  if (ask.finer) {
    const p = mod?.simpleFiner(ask.task, ask.finer.minutes)
    return p ? { kind: 'steps', steps: zip(p), source: 'simple' } : { kind: 'lost' }
  }
  const mood = words().feelingOf(ask.task)
  if (mood) return { kind: 'mood', reply: mood }
  if (!mod) return { kind: 'lost' }
  const p = mod.simplePlan(ask.task)
  return p ? { kind: 'steps', steps: zip(p), source: 'simple' } : { kind: 'unclear' }
}

export async function askBreak(ask: BreakAsk): Promise<BreakAnswer> {
  const stop = new AbortController()
  const abort = () => stop.abort()
  const timer = setTimeout(abort, ask.waitMs ?? WAIT_MS)
  ask.signal?.addEventListener('abort', abort, { once: true })
  // отменили раньше, чем спросили: события уже не будет
  if (ask.signal?.aborted) abort()
  try {
    const care = (await soonWords()).careOf(ask.task)
    if (care) return { kind: 'care', care }
    stop.signal.throwIfAborted()
    const res = await fetch('/api/breakdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...ask.extra, task: startOf(ask.task) }),
      signal: stop.signal,
    })
    if (!res.ok) return await here(ask)
    const data = (await res.json()) as {
      steps?: string[] | null
      minutes?: (number | null)[]
      wait?: boolean[]
      reply?: string
      care?: string
      source?: string
      unclear?: boolean
      title?: string
    }
    if (data.reply) {
      const known = careByKey(data.care)
      const calls = callsIn(data.reply)
      if (known) return { kind: 'care', care: known }
      return calls.length ? { kind: 'care', care: { ...CARE.life, line: data.reply, calls } } : { kind: 'mood', reply: data.reply }
    }
    if (data.unclear) return { kind: 'unclear' }
    const steps = (data.steps ?? []).filter((s) => typeof s === 'string' && s.trim())
    if (!steps.length || data.source === 'fallback') return await here(ask)
    return {
      kind: 'steps',
      steps: zip({ steps, minutes: data.minutes, wait: data.wait }),
      ...(data.title ? { title: data.title } : {}),
      source: data.source === 'model' || data.source === 'simple' ? data.source : 'library',
    }
  } catch {
    return await here(ask)
  } finally {
    clearTimeout(timer)
    ask.signal?.removeEventListener('abort', abort)
  }
}
