import { beforeEach, describe, expect, it } from 'vitest'
import { editDeal, getDeals } from '@/lib/deals'
import { installStorage } from './storage-stub'

/** «Изменить дело» (29.12): правка не теряет отметки и не показывает время, посчитанное для других слов */
const seed = () =>
  window.localStorage.setItem(
    'naparnik:deals',
    JSON.stringify([
      { id: 'a', title: 'Сдать отчет', createdAt: 1, estimated: true, wait: 60, steps: [{ text: 'Открыть файл', minutes: 2, done: true }, { text: 'Вписать цифры', minutes: 10 }] },
      { id: 'b', title: 'Помыть посуду', createdAt: 2, estimated: true, minutes: 15, steps: [] },
    ]),
  )
const deal = (id: string) => getDeals().find((d) => d.id === id)!

describe('editDeal', () => {
  beforeEach(() => {
    installStorage()
    seed()
  })
  const draft = (id: string) => deal(id).steps.map((was) => ({ text: was.text, was }))

  it('название поменялось — шаги, отметки и время шагов на месте', () => {
    expect(editDeal('a', '  Сдать   отчёт ', draft('a'))).toBe('ok')
    expect(deal('a')).toMatchObject({ title: 'Сдать отчёт', estimated: true, wait: 60, steps: [{ text: 'Открыть файл', minutes: 2, done: true }, { text: 'Вписать цифры', minutes: 10 }] })
  })
  it('поправленный шаг: «сделано» остаётся, старые минуты — нет, оценка снята', () => {
    const d = draft('a')
    d[0].text = 'Открыть файл отчёта'
    editDeal('a', 'Сдать отчет', d)
    expect(deal('a').steps).toEqual([{ text: 'Открыть файл отчёта', done: true }, { text: 'Вписать цифры', minutes: 10 }])
    expect(deal('a').estimated).toBeUndefined()
    expect(deal('a').wait).toBeUndefined()
  })
  it('пустые шаги пропадают, новые встают в конец', () => {
    editDeal('a', 'Сдать отчет', [draft('a')[1], { text: '  ' }, { text: ' Отправить ' }])
    expect(deal('a').steps.map((s) => s.text)).toEqual(['Вписать цифры', 'Отправить'])
  })
  it('у дела без шагов время посчитано по названию — новое название его снимает', () => {
    editDeal('b', 'Помыть машину', [])
    expect(deal('b')).toMatchObject({ title: 'Помыть машину' })
    expect(deal('b').minutes).toBeUndefined()
  })
  it('пустое название и название другого дела не сохраняются', () => {
    expect(editDeal('a', '  ', draft('a'))).toBe('empty')
    expect(editDeal('a', 'помыть ПОСУДУ', draft('a'))).toBe('taken')
    expect(deal('a').title).toBe('Сдать отчет')
  })
})
