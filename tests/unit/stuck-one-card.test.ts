import { beforeEach, describe, expect, it } from 'vitest'
import { dealIdOf, getDeals, keepStep, markStepDone, nextAfter, stepWaits, toggleWhole, upsertDeal } from '@/lib/deals'
import { stuckStep } from '@/lib/stuck-steps'
import { installStorage } from './storage-stub'

/** «Не могу начать» (30.12): рядом с «Оплатить квартплату» вырастала вторая карточка «оплатить квартплату: 5 минут нарочно криво» */
describe('подход к делу из «Не могу начать» — не второе дело', () => {
  beforeEach(() => void installStorage())
  const titles = () => getDeals().map((d) => d.title)

  for (const kind of ['fear', 'tired', 'bored', 'big'] as const)
    it(`${kind}: отложил или начал — в «Делах» одна карточка`, () => {
      const id = upsertDeal('Оплатить квартплату')!.id
      const step = stuckStep(kind, 'Оплатить квартплату', kind === 'big' ? 'найти квитанцию' : '').text
      expect(dealIdOf(step, { id })).toBe(id)
      expect(keepStep(step, id)).toBe('Оплатить квартплату')
      expect(titles()).toEqual(['Оплатить квартплату'])
      expect(stepWaits(step, id)).toBe(true)
    })
  it('сделал подход — дело не отмечено целиком, дальше само дело или его следующий шаг', () => {
    const step = stuckStep('fear', 'Курсовая').text
    const id = upsertDeal('Курсовая')!.id
    expect(markStepDone(step, id)?.steps).toEqual([])
    expect(nextAfter(step, id)).toMatchObject({ step: { text: 'Курсовая' } })
    upsertDeal('Курсовая', [{ text: 'Открыть файл' }, { text: 'Написать план' }])
    markStepDone(step, id)
    expect(nextAfter(step, id)).toMatchObject({ step: { text: 'Открыть файл' } })
    expect(getDeals()[0].steps.some((s) => s.done)).toBe(false)
  })
  it('чужое дело с похожим началом подходом не считается', () => {
    const id = upsertDeal('Курсовая')!.id
    upsertDeal('Позвонить маме')
    expect(keepStep('Купить хлеб', id)).toBe('Купить хлеб')
    expect(dealIdOf('Курсовая по истории', { id })).toBeUndefined()
  })
  it('отложил законченное дело — оно снова ждёт', () => {
    const id = upsertDeal('Помыть пол')!.id
    toggleWhole(id)
    expect(keepStep(stuckStep('tired', 'Помыть пол').text, id)).toBe('Помыть пол')
    expect(getDeals()[0].steps.every((s) => !s.done)).toBe(true)
  })
})
