import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'
import { chatTurn, topicOf, warmPlans } from '@/lib/ai/agents/chat'
import { newTurn } from '@/lib/ai/core/turn'
import { NoMemory } from '@/lib/ai/memory/provider'
import { localDay, shiftOf, situation } from '@/lib/ai/prompt/tasks/chat'

/**
 * 31.12. Что модель видит перед ответом. Она не знала числа и дня недели, не видела кнопок приложения, а на «а дальше?»
 * искала знания и план по самому «а дальше?» и отвечала общими словами.
 */
const chain = vi.hoisted(() => ({ steps: [] as Array<{ id: string; model: unknown }> }))
vi.mock('@/lib/ai/models', () => ({ modelChain: () => chain.steps }))
beforeEach(() => vi.spyOn(console, 'info').mockImplementation(() => {}))
beforeAll(() => warmPlans())

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }
/** запрос, который ушёл бы модели после этих реплик человека */
async function asked(...userTexts: string[]): Promise<string> {
  let prompt = ''
  const model = new MockLanguageModelV4({
    doStream: async (opts) => {
      prompt = JSON.stringify(opts.prompt)
      const chunks = [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Понял, давай с малого. Что откроем первым?' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage }]
      return { stream: simulateReadableStream({ chunks: chunks as never[] }) }
    },
  })
  chain.steps = [{ id: 'm', model }]
  const conversation = userTexts.flatMap((content, i) => [...(i ? [{ role: 'assistant' as const, content: 'Попробуй так.' }] : []), { role: 'user' as const, content }])
  const stream = await chatTurn({ ctx: newTurn({ task: 'chat' }), memory: NoMemory, mode: 'companion', conversation, userTexts, clientHour: 14 })
  for await (const p of stream as unknown as AsyncIterable<unknown>) void p
  return prompt
}

describe('число и день недели', () => {
  const NOW = Date.parse('2026-12-31T21:30:00Z')
  it.each([
    [21, 0, 'четверг, 31 декабря 2026'],
    [0, 3, 'пятница, 1 января 2027'],
    [7, 10, 'пятница, 1 января 2027'],
    [16, -5, 'четверг, 31 декабря 2026'],
  ])('у человека %i часов: сдвиг %i, %s', (hour, shift, day) => {
    expect(shiftOf(NOW, hour)).toBe(shift)
    expect(localDay(NOW, hour)).toContain(day)
  })
  it('часа нет — и дня не выдумываем', () => {
    expect(situation(undefined, 'on')).not.toMatch(/сегодня/)
    expect(situation(10)).toMatch(/сегодня/)
  })
})

describe('«а дальше?» — о прошлой реплике', () => {
  it.each(['а дальше?', 'не помогло', 'почему?', 'давай другое', 'сделал', 'ну и что дальше'])('«%s»', (said) => {
    expect(topicOf(['не могу помыть посуду', said])).toBe('не могу помыть посуду')
  })
  it('обычная реплика — о себе самой', () => {
    expect(topicOf(['помыть посуду', 'как уснуть'])).toBe('как уснуть')
    expect(topicOf(['почему?'])).toBe('почему?')
  })
  it('план дела остаётся перед глазами модели', async () => {
    expect(await asked('помыть посуду', 'а дальше?')).toContain('Собрать всю грязную посуду')
  })
})

describe('точный ответ, который кот знает сам', () => {
  it('кнопки приложения', async () => {
    expect(await asked('где посмотреть мой остров')).toMatch(/Точный ответ[^}]*Мир/)
  })
  it('счёт', async () => {
    expect(await asked('сколько будет 17*23')).toMatch(/Точный ответ[^}]*391/)
  })
  it('в обычной реплике его нет', async () => {
    expect(await asked('мне сегодня лень')).not.toContain('Точный ответ')
    expect(await asked('помыть посуду')).not.toContain('Точный ответ')
  })
})
