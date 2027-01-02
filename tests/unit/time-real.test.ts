import { describe, expect, it } from 'vitest'
import { answerWithoutModel } from '@/lib/ai/agents/breakdown-base'
import { estimateTotal } from '@/lib/ai/agents/estimate'
import { splitMinutes } from '@/lib/ai/agents/wait-steps'
import { dealTime } from '@/lib/how-long'

/**
 * Время — настоящее (02.01, владелец: «точный план с точным временем»). Проверка по 163 ручным оценкам показала, где оно
 * врало: сохнет и варится само — а считалось работой; в поход к врачу не входила дорога; «Записаться» тянуло за собой
 * весь курс, а «Выучить даты» кончалось первой пятёркой. Здесь — каждое такое правило
 */
const share = (step: string, minutes: number) => splitMinutes([step], [minutes])
const plan = (said: string) => {
  const r = answerWithoutModel({ task: said })
  if (r.kind !== 'steps') throw new Error(`${said}: ${r.kind}`)
  return r.steps.join(' · ')
}
const time = (said: string) => estimateTotal({ task: said, steps: [] })
const words = (said: string) => {
  const e = time(said)
  return dealTime(said, [], [e.work], e.wait)?.text ?? ''
}

describe('что делается само — ожидание, а не работа', () => {
  it.each([
    ['Дать высохнуть', 60],
    ['Подождать, пока тесто подойдёт', 90],
    ['Дать остыть', 40],
    ['Разморозить мясо в холодильнике', 480],
    ['Не мочить после этого сутки', 1440],
    ['Оставить телефон на зарядке', 90],
    ['Уйти погулять, пока пол сохнет', 60],
  ])('%s (%i)', (step, minutes) => {
    const { work, wait } = share(step, minutes)
    expect(wait, step).toBeGreaterThan(minutes * 0.5)
    expect(work, step).toBeLessThan(20)
  })
  it('сделал и оставил: руки — несколько минут, остальное ждать', () => {
    const { work, wait } = share('Натереть солью и оставить на ночь', 480)
    expect(work).toBeLessThanOrEqual(20)
    expect(wait).toBeGreaterThan(400)
  })
  it.each([
    ['Дождаться своей очереди', 40],
    ['Дождаться окончания концерта', 120],
    ['Дождаться полиции', 30],
    ['Доехать и дождаться своей очереди', 35],
    ['Погулять с собакой', 60],
  ])('%s — человек занят всё это время', (step, minutes) => {
    expect(share(step, minutes), step).toEqual({ work: minutes, wait: 0 })
  })
  it('короче получаса не делится: «подождать, пока отмокнет» — часть дела', () => {
    expect(share('Подождать, пока отмокнет', 15).wait).toBe(0)
  })
})

describe('в план входит само дело, а не только сборы', () => {
  it.each([
    ['сходить к окулисту', 60, 200],
    ['сходить к психологу', 60, 200],
    ['обратиться к дерматологу', 55, 200],
    ['отметить день рождения', 150, 1000],
    ['сходить на лекцию по истории', 90, 240],
    ['сделать маникюр в салоне', 90, 240],
    ['выучить столицы', 60, 1000],
    ['решить вариант егэ', 120, 400],
    ['разобрать шкаф с одеждой', 60, 300],
    ['сделать генеральную уборку', 150, 900],
  ])('%s', (said, min, max) => {
    const { work } = time(said)
    expect(work, said).toBeGreaterThanOrEqual(min)
    expect(work, said).toBeLessThanOrEqual(max)
  })
  it.each(['записаться в автошколу', 'записаться на танцы', 'записаться к стоматологу', 'записаться в бассейн', 'записаться на операцию'])('%s — только запись', (said) => {
    expect(time(said).work, said).toBeLessThanOrEqual(50)
  })
  it.each(['купить хлеб', 'купить наушники', 'купить джинсы', 'купить корм коту', 'купить перчатки маме'])('%s — с дорогой до магазина', (said) => {
    expect(plan(said), said).toMatch(/магазин|аптек|сайт|заказать|дойти|рынок|по пути/i)
  })
})

describe('долгое — словами', () => {
  it.each([
    ['закончить институт', /месяц/],
    ['пройти испытательный срок', /месяц/],
    ['снять квартиру', /дней|недел/],
    ['изучить психологию', /темпе/],
    ['нарастить мышцы', /темпе/],
    ['избавиться от целлюлита', /темпе/],
    ['съездить в Геленджик', /дней/],
    ['купить двушку', /недел/],
    ['снять короткометражку', /дней/],
    ['укрепить иммунитет', /темпе/],
    ['приучить кошку к лотку', /темпе/],
  ])('%s', (said, want) => {
    expect(words(said), said).toMatch(want)
  })
})
