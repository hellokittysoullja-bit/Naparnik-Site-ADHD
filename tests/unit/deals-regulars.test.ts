import { beforeEach, describe, expect, it } from 'vitest'
import { DAY_PARTS, dealIdOf, getCards, getDeals, getMyReady, getThoughts, keepStep, markStepDone, nextAfter, removeDeal, restoreDeal, upsertDeal } from '@/lib/deals'
import { splitDump } from '@/lib/dump'
import { installStorage } from './storage-stub'

// Что ломалось у тех, кто пользуется каждый день (29.12)
const done = () => getDeals().map((d) => [d.title, d.steps.map((s) => Boolean(s.done))])
const STEPS = [{ text: 'Открыть ноутбук' }, { text: 'Написать план' }]

describe('дела у постоянных пользователей', () => {
  beforeEach(() => installStorage())

  it('битый шаг или битая запись не роняют «Дела» и не уносят остальное, а слова человека остаются', () => {
    const { data } = installStorage()
    data.set('naparnik:deals', JSON.stringify([null, 5, { title: 'Без шагов' }, { id: 'a', title: 'Отчёт', createdAt: 1, steps: [null, 'x', { text: 'Открыть' }, { text: 7 }, { text: ' ' }, { text: 'Сдать', done: true }] }]))
    expect(done()).toEqual([['Без шагов', []], ['Отчёт', [false, true]]])
    // у дела без номера он появляется сам и не меняется: по нему дело отмечают и убирают
    expect(getDeals()[0].id).toBe(getDeals()[0].id)
    removeDeal(getDeals()[0].id)
    expect(done()).toEqual([['Отчёт', [false, true]]])
  })
  it('непонятная пометка дела убирается одна: раньше дело считалось, но на экране его не было', () => {
    const { data } = installStorage()
    data.set('naparnik:deals', JSON.stringify([{ id: 'a', title: 'Отчёт', createdAt: 1, when: 'ночью', minutes: 'час', wait: -5, steps: [{ text: 'Открыть', minutes: 'много' }, { text: 'Сдать', minutes: 5 }] }]))
    const [d] = getDeals()
    expect(DAY_PARTS.some((p) => p.key === (d.when ?? 'any'))).toBe(true)
    expect([d.minutes, d.wait, ...d.steps.map((s) => s.minutes)]).toEqual([undefined, undefined, undefined, 5])
  })
  it('битая карточка, мысль или готовое дело не роняют экран', () => {
    const { data } = installStorage()
    data.set('naparnik:cards', JSON.stringify([null, 'x', { win: 7 }, { id: 'c', win: 'Сдал отчёт', at: 'вчера', minutes: null, next: {} }, { win: 'Без номера', at: 5 }]))
    data.set('naparnik:my-ready', JSON.stringify([null, { title: 'Пусто', steps: [] }, { title: 'Моё', steps: [null, { text: 'Раз' }, { text: 'Два', minutes: 'x' }] }]))
    expect(getCards()).toEqual([{ id: 'c', win: 'Сдал отчёт' }, { id: 'без номера', win: 'Без номера', at: 5 }])
    expect(getMyReady().map((x) => [x.title, x.key !== '', x.steps])).toEqual([['Моё', true, [{ text: 'Раз', minutes: 0 }, { text: 'Два', minutes: 0 }]]])
    for (const k of ['cards', 'my-ready', 'thoughts', 'deals']) {
      for (const v of ['{"a":1}', '"строка"', '7', 'null', '[[1]]', '{обрыв']) {
        data.set(`naparnik:${k}`, v)
        expect([getCards(), getMyReady(), getThoughts(), getDeals()].every((l) => Array.isArray(l) && l.every((x) => !Array.isArray(x))), `${k}: ${v}`).toBe(true)
      }
      data.delete(`naparnik:${k}`)
    }
  })

  it('сделанное дело, положенное снова, начинается с чистого листа и встаёт сверху', () => {
    upsertDeal('Помыть посуду', [{ text: 'Собрать' }, { text: 'Помыть', minutes: 5 }])
    markStepDone('Собрать')
    markStepDone('Помыть')
    upsertDeal('Отчёт', STEPS)
    upsertDeal('помыть посуду')
    expect(getDeals().map((d) => d.title)).toEqual(['Помыть посуду', 'Отчёт'])
    expect(getDeals()[0].steps).toEqual([{ text: 'Собрать' }, { text: 'Помыть', minutes: 5 }])
  })
  it('разломали снова — новые шаги, ни одного зачёркнутого', () => {
    upsertDeal('Посуда', [{ text: 'Собрать' }])
    markStepDone('Собрать')
    upsertDeal('Посуда', [{ text: 'Собрать' }, { text: 'Вытереть' }])
    expect(done()).toEqual([['Посуда', [false, false]]])
  })
  it('начатое, но не законченное дело отметок не теряет', () => {
    upsertDeal('Отчёт', STEPS)
    markStepDone('Открыть ноутбук')
    upsertDeal('Отчёт', STEPS)
    expect(done()).toEqual([['Отчёт', [true, false]]])
  })
  it('одинаковый шаг в двух делах отмечается только там, где его делали', () => {
    const a = upsertDeal('Отчёт', STEPS.map((s) => ({ ...s })))!
    upsertDeal('Курсовая', STEPS.map((s) => ({ ...s })))
    markStepDone('Открыть ноутбук', a.id)
    expect(done()).toEqual([['Курсовая', [false, false]], ['Отчёт', [true, false]]])
    expect(nextAfter('Открыть ноутбук', a.id)?.deal.title).toBe('Отчёт')
    expect(dealIdOf('Открыть ноутбук', { title: 'отчёт' })).toBe(a.id)
    expect(keepStep('Открыть ноутбук', a.id)).toBe('Отчёт')
    expect(done()).toEqual([['Курсовая', [false, false]], ['Отчёт', [false, false]]])
  })
  it('«Вернуть» ставит дело на прежнее место со всеми отметками', () => {
    for (const t of ['А1', 'Б1', 'В1']) upsertDeal(t, STEPS.map((s) => ({ ...s })))
    const before = getDeals()
    removeDeal(before[1].id)
    restoreDeal(before[1], 1)
    expect(getDeals()).toEqual(before)
  })
  it('без сервера длинный список делится целиком', () => {
    expect(splitDump(Array.from({ length: 22 }, (_, i) => `дело ${i}`).join(', '))).toHaveLength(22)
  })
})
