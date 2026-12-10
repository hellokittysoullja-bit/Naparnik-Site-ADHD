import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Ревью 09.12: чат грузил базу готовых планов (~8 МБ кода) при загрузке модуля. Её разбор синхронный (~0,4 с), поэтому
 * первый ход холодного экземпляра ждал его до вызова модели, и гонка с таймером не спасала. База грузится только через
 * warmPlans() — после ответа.
 */
describe('база планов не грузится вместе с чатом', () => {
  afterEach(() => {
    vi.doUnmock('@/lib/ai/agents/plan-hint')
    vi.resetModules()
  })

  it('импорт чата не трогает plan-hint, warmPlans — трогает', async () => {
    vi.resetModules()
    const loaded = { n: 0 }
    vi.doMock('@/lib/ai/agents/plan-hint', () => {
      loaded.n++
      return { findPlan: () => null, renderPlan: () => undefined, planCandidates: () => [] }
    })
    const chat = await import('@/lib/ai/agents/chat')
    await new Promise((r) => setTimeout(r, 20))
    expect(loaded.n).toBe(0)
    await chat.warmPlans()
    expect(loaded.n).toBe(1)
  })
})
