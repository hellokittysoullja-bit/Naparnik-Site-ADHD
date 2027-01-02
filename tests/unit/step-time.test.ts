import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { calibratePlan, estimateDeal, estimateStep, estimateTitle, splitMinutes } from '@/lib/ai/agents/step-time'
import { estimate, estimateTotal } from '@/lib/ai/agents/estimate'
import { readyPlan } from '@/lib/ai/agents/breakdown'
import { dealTime } from '@/lib/how-long'

describe('база времени шагов (оценено вручную 18.11)', () => {
  it('у каждого готового плана есть минуты на каждый шаг', () => {
    const missing = Object.entries(GOBLIN_PLANS).filter(([t, s]) => GOBLIN_MINUTES[t]?.length !== s.length).map(([t]) => t)
    expect(missing).toEqual([])
    for (const m of Object.values(GOBLIN_MINUTES)) for (const x of m) expect(Number.isInteger(x) && x >= 1 && x <= 525600).toBe(true)
  })
  it('план из базы приходит со временем шагов', () => {
    const hit = readyPlan('Постирать бельё')
    // минуты с поправкой суммы (step-time.ts calibratePlan, 22.11)
    expect(hit?.value.minutes).toEqual(calibratePlan(GOBLIN_PLANS['Постирать бельё'], GOBLIN_MINUTES['Постирать бельё']))
  })
  it('ожидание считается целиком: стирка — час, а не минута на кнопку', () => {
    const at = GOBLIN_PLANS['Постирать бельё'].findIndex((s) => /пока стирает|конца стирки/.test(s))
    expect(GOBLIN_MINUTES['Постирать бельё'][at]).toBeGreaterThanOrEqual(45)
  })
})

describe('оценка любого шага по его словам', () => {
  it('дело из базы — ровно его ручные минуты, даже с опечаткой в названии не теряется по шагам', () => {
    const steps = [...GOBLIN_PLANS['Помыть посуду']]
    expect(estimateDeal('Помыть посуду', steps)).toEqual(calibratePlan(steps, GOBLIN_MINUTES['Помыть посуду']))
  })
  it('шаг не из базы получает правдоподобное время', () => {
    expect(estimateStep('Набрать номер банка', 'Позвонить в банк')).toBeLessThanOrEqual(5)
    expect(estimateStep('Погладить штанины с двух сторон', 'Погладить джинсы')).toBeLessThanOrEqual(10)
  })
  it('пустой или непонятный шаг — без падения, время есть всегда', () => {
    expect(estimateStep('')).toBeGreaterThan(0)
    expect(estimateStep('ыыыы ффф')).toBeGreaterThan(0)
  })
  // 02.01: похожие шаги базы давали «Взять телефон и разблокировать экран» 75 минут, «Подтвердить перевод» — 12
  it.each([
    ['Взять телефон и разблокировать экран', 1, 3], ['Взять сумку', 1, 4], ['Подтвердить перевод', 1, 4], ['Открыть файл', 1, 3],
    ['Закрыть почтовый ящик', 1, 4], ['Подготовить поверхность для упаковки', 2, 15], ['Помыть стаканы', 2, 10], ['Написать тему письма', 2, 10],
    ['Развесить бельё', 3, 12], ['Пропылесосить', 5, 20], ['Дойти до магазина', 5, 20], ['Купить продукты', 15, 45], ['Написать введение', 10, 60],
  ])('«%s» — от %i до %i минут', (step, from, to) => {
    expect(estimateStep(step)).toBeGreaterThanOrEqual(from)
    expect(estimateStep(step)).toBeLessThanOrEqual(to)
  })
  it('сколько сказано в самом шаге, столько и стоит; таймер, срок и «каждый день по» — не про него', () => {
    expect(estimateStep('Почитать 20 минут')).toBe(20)
    expect(estimateStep('Погулять полчаса')).toBe(30)
    expect(estimateStep('Посидеть в тишине час')).toBe(60)
    for (const s of ['Поставить таймер на 25 минут', 'Лечь на час раньше', 'Открыть окно на 40 минут раньше']) expect(estimateStep(s), s).toBeLessThan(20)
  })
})

/** Человек записал дело своими шагами, или их дала нейросеть, или оно сохранено давно: время всё равно настоящее (02.01) */
describe('свои шаги у знакомого дела', () => {
  const rows = readFileSync('research/30-estimate/own-steps.tsv', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'))
  it('140 дел чужими шагами: в пределах ×2 от ручной оценки не меньше 85 %', () => {
    expect(rows.length).toBeGreaterThanOrEqual(140)
    const near = rows.filter(([task, m, steps]) => {
      const r = estimateTotal({ task, steps: steps.split(' ; ') }).work / Number(m)
      return r >= 0.5 && r <= 2
    })
    expect(near.length / rows.length).toBeGreaterThanOrEqual(0.85)
  }, 60_000)
  it('стирка: четверть часа рук, а час стирки — ожидание, даже если в шагах его нет', () => {
    const steps = ['Отсортировать бельё по цвету и типу ткани', 'Проверить карманы', 'Загрузить бельё в стиральную машину', 'Добавить моющее средство', 'Запустить программу стирки', 'Вынуть бельё из машины', 'Развесить бельё для сушки']
    const t = estimateTotal({ task: 'Постирать бельё', steps })
    expect(t.work).toBeGreaterThanOrEqual(10)
    expect(t.work).toBeLessThanOrEqual(25)
    expect(t.wait).toBeGreaterThanOrEqual(45)
    // и карточка это показывает, хотя ни один шаг человека не ждёт
    const mins = estimate({ task: 'Постирать бельё', steps })
    expect(dealTime('Постирать бельё', steps, mins, t.wait)?.more).toMatch(/^и ждать /)
    expect(dealTime('Постирать бельё', steps, mins)?.more).toBeUndefined()
  })
  it('памятка в конце («не есть, пока не отойдёт онемение») — не ожидание', () => {
    const steps = ['Записаться к стоматологу', 'Полечить зуб', 'Не есть, пока не отойдёт онемение']
    expect(estimateTotal({ task: 'Вылечить зуб', steps }).wait).toBe(0)
    // и старая запись с лишним ожиданием в памяти его не возвращает
    expect(dealTime('Вылечить зуб', steps, [5, 60, 180], 180)?.more).toBeUndefined()
  })
  it('сумма шагов и время дела — одно число; каждый шаг хотя бы минута', () => {
    for (const [task, , steps] of rows.slice(0, 40)) {
      const list = steps.split(' ; ')
      const mins = estimate({ task, steps: list })
      expect(mins.every((m) => Number.isInteger(m) && m >= 1), task).toBe(true)
      expect(splitMinutes(list, mins).work, task).toBe(estimateTotal({ task, steps: list }).work)
    }
  })
  it('записана только часть дела — время части, а не всего дела', () => {
    expect(estimateTotal({ task: 'Сделать ремонт на кухне', steps: ['Позвонить мастеру'] }).work).toBeLessThan(60)
    expect(estimateTotal({ task: 'Написать диплом', steps: ['Открыть файл', 'Написать первый абзац'] }).work).toBeLessThan(90)
  })
  it('ярлык вместо дела: шаги под ним — сами по себе', () => {
    const t = estimate({ task: 'Домашние дела', steps: ['Помыть посуду', 'Приготовить ужин'] })
    expect(t[0]).toBeGreaterThanOrEqual(12)
    expect(t[1]).toBeGreaterThanOrEqual(20)
  })
})

describe('оценка любого дела (22.11, research/30-estimate)', () => {
  it('дело без шагов оценивается по названию: из базы — сумма плана, чужое — по похожим делам, никогда не ноль', () => {
    const own = estimateTotal({ task: 'Помыть посуду', steps: [] })
    expect(own.work).toBeGreaterThan(5)
    expect(own.work).toBeLessThan(60)
    for (const t of ['Покрасить скамейку во дворе', 'Перебрать гербарий бабушки', 'Сделать скворечник для синиц', 'Хрюндель']) {
      expect(estimateTotal({ task: t, steps: [] }).work).toBeGreaterThan(0)
    }
    expect(estimateTitle('Покрасить скамейку')).toBeGreaterThan(estimateTitle('Покормить кота'))
  })
  it('дело своими словами получает минуты своего плана из базы («Пойти к психиатру» = «Сходить к психиатру»)', () => {
    const base = readyPlan('Сходить к психиатру')!.value
    expect(estimate({ task: 'Пойти к психиатру', steps: [...base.steps] })).toEqual(base.minutes)
  })
  it('долгое ожидание не твоё время: «ждать решения» и «дать высохнуть» за ночь — отдельно', () => {
    const r = splitMinutes(['Заполнить заявление', 'Дождаться решения налоговой', 'Нанести краску и дать высохнуть', 'Получить результаты анализов'], [30, 43200, 480, 1440])
    expect(r.work).toBe(30 + 60)
    expect(r.wait).toBe(43200 + 420 + 1440)
    // стирает машина, а не ты: с 01.01 и час стирки — ожидание, до этого «Постирать» выходило на полтора часа работы
    expect(splitMinutes(['Дождаться конца стирки'], [60])).toEqual({ work: 0, wait: 60 })
    // очередь, поезд и приём врача не отпускают: это твоё время
    for (const t of ['Дождаться своей очереди', 'Дождаться поезда', 'Дождаться начала приёма']) expect(splitMinutes([t], [60]), t).toEqual({ work: 60, wait: 0 })
  })
  it('поправка суммы сжимает работу и не трогает долгое ожидание; шаг не меньше минуты', () => {
    const c = calibratePlan(['Собрать вещи', 'Сложить вещи', 'Дождаться решения банка'], [60, 60, 4320])
    expect(c[2]).toBe(4320)
    expect(c[0] + c[1]).toBeLessThan(120)
    expect(calibratePlan(['Открыть', 'Нажать'], [1, 1])).toEqual([1, 1])
  })
})

/** №41 (30.12): «Собрать материал» — 40 минут, а «Написать реферат» — 7, как «Написать письмо» */
describe('шаг, который сам целое дело', () => {
  const minutes = (task: string, steps: string[]) => estimate({ task, steps })
  it.each([
    ['Реферат по истории', 'Собрать материал', 'Написать реферат'],
    ['Доклад', 'Найти материал', 'Написать доклад'],
    ['Биология', 'Прочитать параграф', 'Подготовить презентацию'],
    ['Учёба', 'Составить план', 'Написать эссе'],
    ['Практика', 'Собрать документы', 'Написать отчёт'],
  ])('«%s»: «%s» короче, чем «%s»', (task, small, big) => {
    const [a, b] = minutes(task, [small, big])
    expect(b).toBeGreaterThan(a)
    expect(b).toBeGreaterThanOrEqual(60)
  })
  it('обычные дела в своём списке — по-настоящему, а не по минуте на каждое', () => {
    const list = ['Погулять с собакой', 'Помыть посуду', 'Помыть пол', 'Сделать домашку', 'Помыть окна', 'Приготовить ужин']
    minutes('Дела на неделю', list).forEach((m, i) => expect(m, list[i]).toBeGreaterThanOrEqual(12))
  })
  it('мелкое остаётся мелким, «почитать» — не вся книга, глава и плитка — со своей меркой', () => {
    const small = ['Вынести мусор', 'Заправить кровать', 'Полить цветы', 'Попить воды', 'Почитать']
    minutes('Дела на неделю', small).forEach((m, i) => expect(m, small[i]).toBeLessThanOrEqual(25))
    expect(minutes('Диплом', ['Написать вторую главу'])[0]).toBeGreaterThanOrEqual(600)
    expect(minutes('Ремонт в ванной', ['Положить новую плитку'])[0]).toBeGreaterThanOrEqual(600)
  })
  it('сверка с ручными оценками: своё дело шагом — в пределах ×2 не меньше чем у 70 %', () => {
    const rows = readFileSync('research/30-estimate/manual-set.tsv', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')).filter((r) => Number(r[2]) > 0)
    expect(rows.length).toBeGreaterThan(150)
    const near = rows.filter(([, t, m]) => {
      const r = minutes('Дела на неделю', [t])[0] / Number(m)
      return r >= 0.5 && r <= 2
    })
    expect(near.length / rows.length).toBeGreaterThanOrEqual(0.7)
  })
})
