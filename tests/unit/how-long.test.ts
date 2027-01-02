import { describe, expect, it } from 'vitest'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { calibratePlan } from '@/lib/ai/agents/step-time'
import { estimateTotal } from '@/lib/ai/agents/estimate'
import { goesByItself, hasLongWait } from '@/lib/ai/agents/wait-steps'
import { dealTime, longByName, ownPace, shortLine, stepTime, stepTimeShort, timerFor } from '@/lib/how-long'

/** «13 часов» человека с СДВГ пугают и всё равно неправда (№26, 31, владелец 30.12): до трёх часов — точно, дальше — словами */
const plans = Object.entries(GOBLIN_PLANS)
const timeOf = (t: string) => dealTime(t, GOBLIN_PLANS[t], calibratePlan(GOBLIN_PLANS[t], GOBLIN_MINUTES[t]), 0, true)!
const typed = (t: string) => {
  const e = estimateTotal({ task: t, steps: [] })
  return dealTime(t, [], [e.work], e.wait)
}

describe('время дела: точно до трёх часов, дальше словами', () => {
  it('ни одно дело базы не показывает своё время больше трёх часов цифрами', () => {
    const bad = plans.map(([t]) => [t, timeOf(t).text] as const).filter(([, x]) => /день|дня|дней|(?:[4-9]|\d\d) час|3 час\S* \d/.test(x) && !x.startsWith('несколько'))
    expect(bad).toEqual([])
  })
  it('большое — словами и по кусочку', () => {
    for (const t of ['Написать диплом', 'Сделать ремонт в ванной', 'Написать книгу', 'Найти работу', 'Купить квартиру', 'Переехать в другой город', 'Устроиться на работу']) {
      const x = timeOf(t) ?? typed(t)
      expect(x.text, t).toMatch(/^несколько (?:дней|недель|месяцев)$/)
      expect(x.more, t).toBe('по кусочку')
    }
  })
  // поездку, праздник и экзамен не делают «по кусочку» (02.01)
  it('поездка и праздник — без «по кусочку»', () => {
    for (const title of ['Съездить в Египет', 'Поехать на море', 'Съездить на рыбалку с ночёвкой', 'Сходить в поход', 'Отпраздновать день рождения']) {
      const x = typed(title)!
      expect(x.text, title).toMatch(/^(?:несколько (?:часов|дней)|\d+ час.*)$/)
      expect(x.more ?? '', title).not.toMatch(/по кусочку/)
    }
  })
  it('сон на ночь — не «9 минут» (02.01), а вздремнуть — по часам', () => {
    for (const t of ['Поспать 8 часов', 'Поспать сутки', 'Поспать хотя бы 7 часов', 'Спать 8 часов']) expect(typed(t)?.text, t).toBe('в своём темпе')
    expect(typed('Поспать 20 минут')?.text).toBe('25 минут')
    expect(typed('Поспать 2 часа')?.text).toMatch(/^2 часа/)
    expect(typed('Погулять 2 часа')?.text).toMatch(/^(?:2 часа|1 час 5\d минут)/)
  })
  it('чувства, привычки и навыки — без часов', () => {
    for (const t of ['Пережить расставание', 'Бросить курить', 'Научиться водить машину', 'Вернуться в режим после праздников', 'Выучить английский']) expect(typed(t)?.text, t).toBe('в своём темпе')
    for (const t of ['Справиться с завалом', 'Начать ремонт', 'Восстановить пароль', 'Начать день']) expect(ownPace(t), t).toBe(false)
  })
  it('цель на жизнь — не «49 минут» (02.01), а похожее обычное дело время сохраняет', () => {
    for (const x of ['Добиться успеха', 'Стать лучше', 'Стать сильнее', 'Жить спокойно', 'Жить долго', 'Влюбиться', 'Повзрослеть', 'Не бояться высоты', 'Не злиться', 'Приручить кота', 'Сохранить верность'])
      expect(timeOf(x), x).toEqual({ text: 'в своём темпе' })
    for (const x of ['Жить отдельно', 'Жить в деревне', 'Полететь в космос', 'Лишить родительских прав']) expect(timeOf(x).text, x).toBe('несколько месяцев')
    for (const x of ['Не бояться уколов', 'Не бояться экзамена', 'Не забыть', 'Не поскользнуться', 'Научиться пользоваться дрелью', 'Добиться выплаты задержанной зарплаты'])
      expect(timeOf(x).text, x).toMatch(/минут|час/)
  })
  it('обычные дела — точно, а сушка и холодильник не считаются работой', () => {
    expect(timeOf('Помыть посуду').text).toMatch(/^\d+ минут/)
    expect(timeOf('Помыть межкомнатные двери')).toEqual({ text: expect.stringMatching(/^\d+ минут/) })
    expect(timeOf('Покрасить обувь')).toEqual({ text: expect.stringMatching(/^\d+ минут/), more: expect.stringMatching(/^и ждать \d+ час/) })
    expect(timeOf('Заморозить ягоды').more).toBe('и ждать 2 часа')
    // холодец варится сам, а тесто подходит само: твоих рук там меньше часа (01.01)
    expect(timeOf('Сделать холодец')).toEqual({ text: expect.stringMatching(/^\d+ минут/), more: expect.stringMatching(/^и ждать \d+ часов/) })
    expect(timeOf('Испечь хлеб').more).toMatch(/^и ждать (?:около )?\d+ час/)
  })
  it('у своих шагов человека срок — их сумма: «Диплом» из двух правок не «несколько недель»', () => {
    expect(dealTime('Диплом', ['Исправить опечатки', 'Распечатать'], [30, 10], 0, false)).toEqual({ text: '40 минут' })
    expect(dealTime('Диплом', ['Исправить опечатки', 'Распечатать'], [30, 10], 0, true)?.text).toBe('несколько недель')
  })
  it('похожее слово — не большое дело', () => {
    for (const t of ['Сдать книги в букинист', 'Купить стиральную машину', 'Распечатать диплом', 'Титульный лист диплома', 'Сделать дизайн сайта', 'Открыть магазин на Авито', 'Спланировать ремонт', 'Купить игрушечную машину'])
      expect(longByName(t), t).toBeNull()
  })
  it('шаг и короткая строка — тем же правилом', () => {
    expect(stepTime('Написать первую главу', 1200)).toBe('несколько дней')
    expect(stepTimeShort('Написать первую главу', 1200)).toBe('несколько дней')
    expect(stepTime('Дождаться решения', 43200)).toBe('30 дней')
    expect(stepTime('Открыть файл', 3)).toBe('3 минуты')
    expect(shortLine('Помыть посуду', ['Намочить губку', 'Помыть'], [2, 13])).toBe('≈ 15 мин · первый шаг 2 мин')
    expect(shortLine('Написать диплом', ['Выбрать тему', 'Написать главы'], [30, 6000])).toMatch(/^несколько \S+ · первый шаг 30 мин$/)
  })
  it('таймер не ставит час на большой шаг, а «на ночь в холодильник» — пять минут', () => {
    expect(timerFor(60, 'Собрать материалы и источники')).toBe(25)
    expect(timerFor(1200, 'Написать первую главу')).toBe(25)
    expect(timerFor(45, 'Помыть полы')).toBe(45)
    expect(timerFor(60, 'Дождаться окончания стирки')).toBe(60)
    expect(timerFor(480, 'Поставить фарш в холодильник на ночь')).toBe(5)
    expect(timerFor(0.4, 'Встать')).toBe(1)
  })
})

describe('минуты базы — без заглушек', () => {
  it('сутки у шага бывают, только если это ожидание или большое дело', () => {
    const bad = plans.flatMap(([t, steps]) =>
      longByName(t) !== null || ownPace(t) ? [] : steps.filter((s, i) => GOBLIN_MINUTES[t][i] >= 1440 && !hasLongWait(s, GOBLIN_MINUTES[t][i]) && !goesByItself(s, GOBLIN_MINUTES[t][i])).map((s) => `${t}: ${s}`),
    )
    // 22 больших дела, просмотрены глазами 30.12: утеплить дачу, вышить картину, отработать две недели
    expect(bad.length, bad.join('\n')).toBeLessThanOrEqual(25)
  })
  it('маршрут, звонок, запись, подпись и пароль — минуты, а не час', () => {
    const QUICK = /^(?:при необходимости\s+)?(?:проложить\s|построить маршрут|позвонить\s|записаться\s|нажать\s|ввести\s(?!режим|помощ)|распечатать\s|подтвердить\s+(?:дату|запись|номер)|сохранить\s+(?:файл|номер|чек)|открыть\s+(?:сайт|прилож|файл|карт))/i
    const bad = plans.flatMap(([t, steps]) => steps.filter((s, i) => QUICK.test(s) && GOBLIN_MINUTES[t][i] >= 60 && !hasLongWait(s, GOBLIN_MINUTES[t][i])).map((s) => `${t}: ${s}`))
    expect(bad).toEqual([])
  })
})
