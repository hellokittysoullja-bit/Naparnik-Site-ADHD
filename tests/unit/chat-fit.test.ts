import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import { fitMessages } from '@/lib/chat-fit'

const msg = (id: number, text: string): UIMessage => ({ id: String(id), role: id % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text }] })
const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length

describe('разговор помещается в запрос', () => {
  it('обычный разговор едет целиком и без изменений', () => {
    const all = Array.from({ length: 30 }, (_, i) => msg(i, 'Устал, давай по одному шагу'))
    expect(fitMessages(all)).toEqual(all)
  })
  it('тридцать длинных реплик: уходят старые, порядок и последняя на месте', () => {
    const all = Array.from({ length: 30 }, (_, i) => msg(i, `${i} ${'я сегодня весь день думаю про диплом '.repeat(120)}`))
    const sent = fitMessages(all)
    expect(bytes(sent)).toBeLessThan(100 * 1024)
    expect(sent.at(-1)).toEqual(all.at(-1))
    expect(sent).toEqual(all.slice(-sent.length))
    expect(sent.length).toBeGreaterThan(5)
  })
  it('одна огромная реплика едет началом, эмодзи на краю целый', () => {
    for (const text of ['а'.repeat(200_000), '😀'.repeat(100_000)]) {
      const sent = fitMessages([msg(0, 'привет'), msg(1, 'м'), msg(2, text)])
      expect(bytes(sent)).toBeLessThan(100 * 1024)
      const last = sent.at(-1)!.parts[0]
      expect(last.type === 'text' && last.text.length).toBeGreaterThan(10_000)
      expect(() => encodeURIComponent(last.type === 'text' ? last.text : '')).not.toThrow()
    }
  })
  it('карточки (план, старт) едут как есть; пустой разговор — пустой', () => {
    const card = { id: 'c', role: 'assistant', parts: [{ type: 'tool-savePlan', toolCallId: 't', state: 'output-available', input: {}, output: 'ок' }] } as unknown as UIMessage
    expect(fitMessages([card])).toEqual([card])
    expect(fitMessages([])).toEqual([])
  })
})
