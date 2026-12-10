import type { OutputViolation } from '../guards/output'
import type { TurnContext } from './turn'

/**
 * Наблюдатели хода (Hermes observer hooks, OpenAI Agents SDK TracingProcessor): ядро публикует типизированные
 * события, подписчики (журнал, метрики, оценки) их читают. Правила:
 *  - наблюдатель НЕ меняет ход (для этого — middleware.ts); его ошибка проглатывается (fail-open);
 *  - в событиях нет текста человека и ответа модели — только метаданные (приватность, CLAUDE.md §5.5);
 *  - синхронная доставка: на сервере без фоновых процессов (Vercel) асинхронный журнал мог бы не успеть.
 */
/** cancelled — попытку отменили, потому что другая модель уже ответила (не сбой) */
/** 'no-tool' — модель ответила словами вместо обязательного вызова инструмента (это её поведение, не сбой провайдера) */
export type AttemptResult = 'ok' | 'parse' | 'timeout' | 'cancelled' | 'error' | 'no-tool' | 'filtered' | OutputViolation
export type TurnOutcome = 'model' | 'fallback' | 'crisis' | 'aborted'

export type HarnessEvent =
  | { type: 'turn.start' }
  | { type: 'guard.input'; crisis: boolean; injection: boolean }
  | { type: 'model.start'; model: string; hedge: boolean; retry?: boolean }
  | { type: 'tool.retry'; without: string[] }
  /** первый годный кусок ответа (точка фиксации) — по нему считается задержка модели (core/latency.ts) */
  | { type: 'model.commit'; model: string; ms: number }
  /** committed — попытка успела пройти точку фиксации (тогда ms — длительность всего потока, а не задержка) */
  /** status — HTTP-код ошибки провайдера (429, 5xx…): по нему видно, что именно случилось, без тела ответа */
  | {
      type: 'model.end'; model: string; ms: number; result: AttemptResult; committed?: boolean; status?: number
      inTokens?: number; outTokens?: number; cachedTokens?: number
    }
  /** предохранитель разомкнул модель или поставщика (core/breaker.ts): reason — вид сбоя, ms — на сколько */
  | { type: 'breaker.open'; model: string; reason: string; ms: number }
  | { type: 'tool.call'; tool: string; executor: 'client' | 'server'; valid: boolean }
  /** модель предложила запись в память (до конца хода) */
  | { type: 'memory.proposed'; kind: string }
  /** итог записи серверным хранилищем: сейчас только сбой (accepted: false) */
  | { type: 'memory.write'; kind: string; accepted: boolean }
  /** какие карточки знаний ушли в этот ход (только наши ID из content/cat/knowledge, без текста) */
  | { type: 'knowledge.used'; ids: string[] }
  | { type: 'turn.end'; outcome: TurnOutcome; model?: string; ms: number; inTokens?: number; outTokens?: number; attempts?: number; cut?: AttemptResult }

export type Observer = (event: HarnessEvent, ctx: TurnContext) => void

const observers = new Set<Observer>()

/** Подписка; возвращает отписку (тесты, временные стенды оценки) */
export function observe(fn: Observer): () => void {
  observers.add(fn)
  return () => observers.delete(fn)
}

export function emit(event: HarnessEvent, ctx: TurnContext): void {
  for (const fn of observers) {
    try {
      fn(event, ctx)
    } catch {
      /* наблюдатель не мешает ответу */
    }
  }
}

/**
 * Журнал по умолчанию: одна JSON-строка на ход (итог + попытки), теперь собирается из
 * событий. Подключается один раз при загрузке модуля ядра.
 */
export function createTurnLogger(write: (line: string) => void = (l) => console.info(l)): Observer {
  const open = new Map<string, { attempts: Array<{ model: string; ms: number; result: AttemptResult; status?: number; cached?: number }>; injection?: boolean; knowledge?: string[] }>()
  // агент выбирает знания до того, как ядро откроет ход: держим их, пока не придёт turn.start
  const early = new Map<string, string[]>()
  return (e, ctx) => {
    if (e.type === 'knowledge.used' && !open.has(ctx.turnId)) {
      if (early.size >= 500) early.delete(early.keys().next().value as string)
      early.set(ctx.turnId, e.ids)
      return
    }
    if (e.type === 'turn.start') {
      // ход без turn.end (сбой процесса посреди потока) не должен копиться вечно в тёплом экземпляре
      if (open.size >= 500) open.delete(open.keys().next().value as string)
      open.set(ctx.turnId, { attempts: [], knowledge: early.get(ctx.turnId) })
      early.delete(ctx.turnId)
    }
    const acc = open.get(ctx.turnId)
    if (!acc) return
    if (e.type === 'knowledge.used') acc.knowledge = e.ids
    if (e.type === 'guard.input' && e.injection) acc.injection = true
    if (e.type === 'model.end') acc.attempts.push({ model: e.model, ms: e.ms, result: e.result, status: e.status, cached: e.cachedTokens })
    if (e.type === 'turn.end') {
      open.delete(ctx.turnId)
      write(
        JSON.stringify({
          t: 'ai',
          turn: ctx.turnId,
          session: ctx.sessionId,
          channel: ctx.channel,
          task: ctx.task,
          outcome: e.outcome,
          model: e.model,
          ms: e.ms,
          attempts: acc.attempts,
          injection: acc.injection,
          knowledge: acc.knowledge,
          inTokens: e.inTokens,
          outTokens: e.outTokens,
        }),
      )
    }
  }
}

/** Журнал подключён всегда; тесты и стенды могут отключить его этой функцией */
export const detachDefaultLogger = observe(createTurnLogger())
