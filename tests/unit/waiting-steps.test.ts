import { beforeEach, describe, expect, it } from 'vitest'
import { isLongWait } from '@/lib/ai/agents/wait-steps'
import { getDeals, markStepDone, nextAfter, nextWork, upsertDeal, waitOver } from '@/lib/deals'
import { installStorage } from './storage-stub'

const DAY = 24 * 60
const open = () => getDeals()[0].steps.filter((s) => !s.done).map((s) => s.text)

// «Кот предлагает «Дождаться ответа» как шаг и включает на него таймер» (30.12)
describe('шаг, на котором остаётся только ждать', () => {
  it('долгое ожидание — не работа; короткое и дело со словом «ждать» — работа', () => {
    for (const [text, minutes] of [
      ['Дождаться готовности справки', 5 * DAY],
      ['Дождаться ответа научного руководителя', undefined],
      ['Дать краске высохнуть', 240],
      ['Получить результаты анализов', DAY],
      ['Ожидать решения налоговой', 30 * DAY],
    ] as const)
      expect(isLongWait(text, minutes), text).toBe(true)
    for (const [text, minutes] of [
      ['Подождать 15 минут, пока отмокнет', undefined],
      ['Подождать, пока отмокнет', 15],
      ['Дождаться закипания', 10],
      ['Получить результаты анализов', 10],
      ['Забрать справку', 3 * 60],
      ['Написать, что жду ответа', undefined],
    ] as const)
      expect(isLongWait(text, minutes), text).toBe(false)
  })

  beforeEach(() => {
    installStorage()
    upsertDeal('Получить справку', [
      { text: 'Подать заявление', minutes: 15 },
      { text: 'Дождаться готовности справки', minutes: 5 * DAY },
      { text: 'Забрать справку', minutes: 40 },
    ])
  })
  it('дальше — шаг после ожидания, и видно, чего ждать', () => {
    markStepDone('Подать заявление')
    expect(nextAfter('Подать заявление')).toMatchObject({ step: { text: 'Забрать справку' }, wait: { text: 'Дождаться готовности справки' } })
  })
  it('дождался — ожидание закрыто, шаг на месте', () => {
    markStepDone('Подать заявление')
    waitOver('Забрать справку', getDeals()[0].id)
    expect(open()).toEqual(['Забрать справку'])
  })
  it('сделал шаг после ожидания — дело закончено, а не висит из-за ожидания, которое уже позади', () => {
    markStepDone('Подать заявление')
    markStepDone('Забрать справку')
    expect(open()).toEqual([])
    expect(nextAfter('Забрать справку')).toBeNull()
  })
  it('ожидание, которое ничего не держит, само не закрывается', () => {
    installStorage()
    upsertDeal('Диплом', [{ text: 'Дождаться ответа руководителя' }, { text: 'Написать первую главу' }, { text: 'Внести правки' }])
    expect(nextWork(getDeals()[0].steps).step?.text).toBe('Написать первую главу')
    markStepDone('Написать первую главу')
    expect(open()).toEqual(['Дождаться ответа руководителя', 'Внести правки'])
  })
  it('осталось одно ожидание: звать не на что, но дело не закончено', () => {
    installStorage()
    upsertDeal('Вернуть деньги', [{ text: 'Подать заявление на возврат' }, { text: 'Дождаться зачисления денег' }])
    markStepDone('Подать заявление на возврат')
    expect(nextAfter('Подать заявление на возврат')).toMatchObject({ step: null, wait: { text: 'Дождаться зачисления денег' } })
    expect(open()).toEqual(['Дождаться зачисления денег'])
  })
})
