import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'
import { breakdown } from '@/lib/ai/agents/breakdown'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { readable, SIMPLE_PLANS } from '@/lib/verb-plans'
import { careText, CARE } from '@/lib/care'

/**
 * Нейросеть молчит: кончился баланс, сбой, мусор вместо плана (29.12, №164). Разбивка всё равно отвечает планом: база,
 * мастер для опасного, простой план по глаголу. «Не понял» — только набору букв, помощь — раньше всего
 */
const chain = vi.hoisted(() => ({ steps: [] as Array<{ id: string; model: unknown }>, asked: 0 }))
vi.mock('@/lib/ai/models', () => ({ modelChain: () => chain.steps }))

const says = (text: string) =>
  new MockLanguageModelV4({
    doStream: async () => {
      chain.asked++
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 't' },
            { type: 'text-delta', id: 't', delta: text },
            { type: 'text-end', id: 't' },
            { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } } },
          ] as never[],
        }),
      }
    },
  })
const broken = new MockLanguageModelV4({
  doStream: async () => {
    chain.asked++
    throw Object.assign(new Error('Payment Required'), { statusCode: 402 })
  },
})
/** как молчит модель */
const SILENT: Record<string, () => void> = {
  'ключей нет': () => (chain.steps = []),
  'баланс пуст': () => (chain.steps = [{ id: 'a', model: broken }]),
  'пустой ответ': () => (chain.steps = [{ id: 'a', model: says('') }]),
  'мусор вместо плана': () => (chain.steps = [{ id: 'a', model: says('Извините, я не могу помочь.') }]),
}
const PLAN = '1. Открыть кладовку (2)\n2. Вынуть верхний слой (5)\n3. Протереть полку (4)'

beforeEach(() => {
  chain.steps = []
  chain.asked = 0
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

/** дел в базе нет: проверяем живыми формулировками, а не придуманными */
const LIVE = ['Перекантоваться у друзей', 'Собрать дирижабль из спичек', 'Переклеить обложку у паспорта кота', 'Дописать раздел про методику у научника', 'купить синий бархатный абажур в прихожую', 'подбить хвосты по старому проекту', 'сгонять к Лёхе за дрелью']

describe('модель молчит — план всё равно есть', () => {
  for (const [name, silence] of Object.entries(SILENT)) {
    it(`${name}: понятное дело получает шаги своими словами, набор букв — просьбу`, async () => {
      silence()
      for (const task of LIVE) {
        const r = await breakdown({ task, timeoutMs: 400 })
        expect(r.kind, task).toBe('steps')
        if (r.kind !== 'steps') continue
        expect(['library', 'simple'], task).toContain(r.source)
        expect(r.steps.length, task).toBeGreaterThanOrEqual(3)
        expect(r.minutes, task).toHaveLength(r.steps.length)
        expect(r.minutes?.every((m) => (m ?? 0) > 0), task).toBe(true)
        // название — слова человека, а не «Дело»
        expect(r.title?.toLowerCase(), task).toBe(task.toLowerCase())
      }
      for (const task of ['фывапролд', 'ыва ывап', 'йцукен', 'ггг ххх']) expect((await breakdown({ task, timeoutMs: 400 })).kind, task).toBe('unclear')
    })
  }

  it('«Ещё мельче»: сначала спрашивает модель, и ответ модели важнее базы', async () => {
    for (const [context, again] of [[undefined, true], [{ 'Это часть дела': 'Убраться в комнате' }, false]] as const) {
      chain.steps = [{ id: 'a', model: says(PLAN) }]
      const r = await breakdown({ task: 'Вынести мусор', context, again, timeoutMs: 400 })
      expect(r, JSON.stringify(context)).toMatchObject({ kind: 'steps', source: 'model' })
    }
  })
  it('«Ещё мельче» без модели: у шага внутри дела — свой план базы без уже видных шагов, у большого шага — план', async () => {
    const inside = await breakdown({ task: 'Вынести мусор', context: { 'Это часть дела': 'Убраться в комнате', 'Соседние шаги': `${GOBLIN_PLANS['Вынести мусор'][1]}; Протереть пыль` } })
    expect(inside).toMatchObject({ kind: 'steps', source: 'library' })
    expect(inside.kind === 'steps' && inside.steps).not.toContain(GOBLIN_PLANS['Вынести мусор'][1])
    const step = await breakdown({ task: 'Написать первую главу целиком', context: { 'Это часть дела': 'Написать диплом' } })
    expect(step).toMatchObject({ kind: 'steps', source: 'simple', steps: SIMPLE_PLANS.write.map(([t]) => t) })
  })
  it('«Ещё мельче» без модели: маленький шаг — честное «не вышло», а не общие слова', async () => {
    const r = await breakdown({ task: 'Открыть файл на нужной странице', context: { 'Это часть дела': 'Написать отчёт' } })
    expect(r).toMatchObject({ kind: 'steps', source: 'fallback' })
  })
  it('беда узнаётся раньше модели и раньше базы — и с опечаткой, которую исправил поиск', async () => {
    chain.steps = [{ id: 'a', model: says(PLAN) }]
    for (const [task, care] of [['Вызвать скорую', '103'], ['вызаать скорую', '103'], ['вызвать скоруюпомощь', '103'], ['не хочу жить', 'life']] as const) {
      expect(await breakdown({ task }), task).toMatchObject({ kind: 'care', care })
    }
    expect(chain.asked).toBe(0)
  })
  it('опасный план модели не показывается: вместо него путь к мастеру', async () => {
    chain.steps = [{ id: 'a', model: says('1. Снять крышку розетки (2)\n2. Подключить провода (10)\n3. Включить автомат (1)') }]
    const r = await breakdown({ task: 'Оживить угол за диваном', timeoutMs: 400 })
    expect(r.kind === 'steps' && r.steps.join(' ')).toMatch(/мастер|электрик/i)
    expect(r.kind === 'steps' && r.steps.join(' ')).not.toMatch(/Подключить провода/)
  })
})

it('ни один вариант ответа с помощью не кончается пустым местом', () => {
  for (const c of Object.values(CARE)) {
    expect(careText(c).length, c.key).toBeGreaterThan(20)
    expect(c.calls.length, c.key).toBeGreaterThan(0)
  }
})

it('слова человека, которые можно прочитать, набором букв не считаются', () => {
  for (const t of ['Кенгуру нарисовать', 'Цукерберг, доклад', 'Счетчик', 'Сёрф', 'Щётка', 'Пролдонг']) expect(readable(t), t).toBe(t !== 'Пролдонг')
})
