import { describe, expect, test } from 'vitest'
import { knownPlan } from '@/lib/ai/agents/breakdown'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { slowWait } from '@/lib/ai/agents/wait-steps'
import { estimateStep, splitMinutes } from '@/lib/ai/agents/step-time'
import { ALL_TEMPLATES } from '@/lib/templates'

/**
 * Ошибки в готовых планах, найденные людьми (тир Б, 30.12). Каждая — правило на всю базу, а не на одно дело:
 * новая партия дел с той же ошибкой уронит тест.
 */
const plan = (t: string) => knownPlan(t)?.steps ?? []
const every = Object.entries(GOBLIN_PLANS) as [string, string[]][]

describe('одно дело — один план (№33)', () => {
  test.each(ALL_TEMPLATES.map((t) => [t.title, t] as const))('«%s»: в листе «Готовые шаги» и набранное руками — те же шаги и минуты', (title, t) => {
    const k = knownPlan(title)
    expect(k?.steps).toEqual(t.steps.map((s) => s.text))
    expect(k?.minutes).toEqual(t.steps.map((s) => s.minutes))
  })
})

describe('порядок шагов (№32)', () => {
  test('из дома: ключи и плита раньше обуви', () => {
    const s = plan('Выйти из дома')
    const at = (re: RegExp) => s.findIndex((x) => re.test(x))
    expect(at(/ключи/)).toBeLessThan(at(/обув/))
    expect(at(/плиту/)).toBeLessThan(at(/обув/))
    expect(at(/обув/)).toBeLessThan(at(/дверь/))
  })
})

describe('«дописать» начинается с места остановки (№34)', () => {
  const FROM_SCRATCH = /^(Выбрать|Определить|Придумать) (тему|стиль|сюжет|идею)|^Купить материалы/
  test.each([
    'Дописать диплом', 'диплом дописать', 'Добить диплом', 'Дописать курсовую', 'Добить курсач', 'доделать презентацию', 'Доделать ремонт', 'закончить ремонт',
    'доделать домашку', 'доделать дз по химии', 'Добить лабу', 'дорисовать картину', 'доделать иллюстрацию', 'Доделать отчёт', 'закончить отчёт', 'Дописать реферат', 'Дописать статью', 'закончить уборку',
  ])('«%s»', (t) => {
    const s = plan(t)
    // у каждого дела своё первое движение, и оно — про начатое
    expect(s[0], t).toMatch(/остан|остал|пролистать слайды|ещё не убрано/)
    expect(s.filter((x) => FROM_SCRATCH.test(x))).toEqual([])
  })
  test('у дел, где свой план «дочитать» и «закончить» уже есть, он и остаётся', () => {
    expect(plan('Дочитать книгу')).toEqual(GOBLIN_PLANS['Дочитать книгу'])
    expect(plan('Закончить проект')).toEqual(GOBLIN_PLANS['Закончить проект'])
  })
  test('то, что не доделывают по кускам, сюда не попадает', () => {
    // у школы и звонка с 01.01 свои планы, а не «открыть то, что начато»
    expect(knownPlan('закончить школу')?.steps[0]).toBe('Выписать предметы и сегодняшние оценки')
    expect(knownPlan('завершить звонок')?.steps[0]).toBe('Сказать, что осталось пять минут')
    for (const t of [ 'добить таракана', 'закончить', 'доделать']) expect(knownPlan(t), t).toBeNull()
  })
  test('ни один синоним со словом «доделать» не ведёт к плану с нуля', () => {
    const bad = (Object.entries(TASK_ALIASES) as [string, string[]][]).flatMap(([title, names]) =>
      names.filter((n) => /^(дописать|доделать|добить|дорисовать|закончить|завершить)(?![а-яё])/i.test(n) && FROM_SCRATCH.test((GOBLIN_PLANS as Record<string, string[]>)[title]?.[0] ?? '')).map((n) => `${n} → ${title}`),
    )
    expect(bad).toEqual([])
  })
})

describe('«через 10 минут» не мешает узнать дело (№35)', () => {
  test.each(['Помыть посуду через 10 минут', 'через полчаса помыть посуду', 'помыть посуду через час', 'Помыть посуду через пару часов', 'через 2 часа помыть посуду'])('«%s»', (t) => {
    expect(plan(t)).toEqual(GOBLIN_PLANS['Помыть посуду'])
  })
  test('«за 10 минут» — другое дело, оно остаётся собой', () => {
    expect(plan('Убраться за 10 минут')).toEqual(GOBLIN_PLANS['Убраться за 10 минут'])
  })
})

describe('не то дело и устаревшее (№37–39)', () => {
  test('«Восстановить права» — водительские', () => {
    for (const t of ['Восстановить права', 'восстановление прав']) expect(plan(t), t).toEqual(GOBLIN_PLANS['Восстановить водительские права'])
  })
  test('«Поменять зубную щётку» — достать новую, а не выбирать по отзывам', () => {
    expect(plan('поменять зубную щётку')[0]).toMatch(/^Достать новую щётку/)
    expect(plan('купить зубную щётку')).toEqual(GOBLIN_PLANS['Выбрать зубную щётку'])
  })
  test('Пенсионного фонда больше нет, больничный — электронный', () => {
    const old = every.flatMap(([t, s]) => s.filter((x) => /пенсионн\S* фонд|(?<![а-яё])пфр(?![а-яё])|(оригинал|копию|печать)[^.]*больничн/i.test(x)).map((x) => `${t}: ${x}`))
    expect(old).toEqual([])
  })
  test('«Сдать» готовую работу не начинается с выбора темы', () => {
    for (const t of ['Сдать реферат', 'Сдать доклад', 'Сдать эссе', 'Сдать работу', 'Сдать курсовую', 'Сдать лабораторную работу']) {
      expect(plan(t).filter((x) => /^(Выбрать|Определить) тему|^Написать|^Собрать (необходим|информац|материал)/.test(x)), t).toEqual([])
    }
  })
})

describe('русский язык шагов (№40)', () => {
  test('нет ошибок, которые уже находили', () => {
    const bad = every.flatMap(([t, s]) => s.filter((x) => /(?<![а-яё])(придти|расскрыть)(?![а-яё])|^придать (в|на) /i.test(x)).map((x) => `${t}: ${x}`))
    expect(bad).toEqual([])
  })
  test('покупка в шаге — в винительном падеже: «Записать молоко в список», а не «молока»', () => {
    const bad = every.flatMap(([t, s]) => {
      const what = /^Купить (.+)$/.exec(t)?.[1].toLowerCase()
      if (!what) return []
      const last = what.split(' ').at(-1)!
      return s.filter((x) => {
        const m = /^(?:Записать|Взять|Убрать) (.+?) (?:в список покупок|на место)$/.exec(x)
        // то же слово, но в другой форме
        return m && m[1].toLowerCase() !== what && m[1].toLowerCase().split(' ').at(-1) !== last && m[1].toLowerCase().split(' ').at(-1)!.slice(0, 4) === last.slice(0, 4)
      }).map((x) => `${t}: ${x}`)
    })
    expect(bad).toEqual([])
  })
})

describe('время шагов считается верно (№26, 31, 41)', () => {
  test('справки, доставки и ответы ждут дни, а не «час»', () => {
    const bad = every.flatMap(([t, s]) => s.flatMap((x, i) => {
      const m = (GOBLIN_MINUTES as Record<string, number[]>)[t]?.[i] ?? 0
      return m < 1440 && slowWait(x, t) > m ? [`${t}: ${x} (${m})`] : []
    }))
    expect(bad).toEqual([])
  })
  test('у письменной работы писать дольше, чем собирать материал', () => {
    for (const t of ['Написать реферат', 'Написать курсовую', 'Написать диплом', 'Написать сочинение', 'Написать доклад']) {
      const steps = (GOBLIN_PLANS as Record<string, string[]>)[t]
      if (!steps) continue
      const m = (GOBLIN_MINUTES as Record<string, number[]>)[t]
      const sum = (re: RegExp) => steps.reduce((a, x, i) => (re.test(x) ? a + m[i] : a), 0)
      expect(sum(/^Написать|^Писать|глав[уы]|част[ьи]|^Описать/), t).toBeGreaterThanOrEqual(sum(/^Собрать|^Найти/))
    }
  })
  test('свои шаги ремонта — часы, а одна отвалившаяся плитка — минуты', () => {
    for (const x of ['Положить плитку', 'Снять старую плитку', 'Поклеить обои', 'Покрасить стены', 'Выровнять стены']) expect(estimateStep(x, 'Ремонт в ванной'), x).toBeGreaterThanOrEqual(60)
    for (const x of ['Приклеить отвалившуюся плитку', 'Зашпаклевать дырку в стене', 'Убрать пятно с плитки']) expect(estimateStep(x, 'Ремонт в ванной'), x).toBeLessThanOrEqual(30)
  })
  test('глава диплома — это часы, а билеты считаются по их числу', () => {
    expect(estimateStep('Написать первую главу', 'Написать диплом')).toBeGreaterThanOrEqual(600)
    expect(estimateStep('Написать письмо', 'Написать диплом')).toBeLessThanOrEqual(60)
    expect(estimateStep('Выучить билеты 1-20', 'Подготовиться к экзамену')).toBeGreaterThanOrEqual(200)
  })
  test('ответ научного руководителя — не твоя работа, а ожидание в сутки', () => {
    const steps = ['Дождаться ответа научного руководителя', 'Написать первую главу', 'Внести правки']
    const m = [slowWait(steps[0], 'Написать диплом'), 600, 60]
    expect(m[0]).toBeGreaterThanOrEqual(1440)
    expect(splitMinutes(steps, m)).toMatchObject({ work: 660 })
  })
})

describe('«Реферат» — шагами из ролика (30.12, владелец, пункт 6)', () => {
  const STEPS = [
    'Открыть пустой файл',
    'Вписать тему, можно криво',
    'Открыть 3 статьи по теме',
    'Скопировать из каждой по 2 мысли',
    'Пересказать их своими словами',
    'Дописать вступление и вывод',
    'Сделать титульник и список источников',
  ]
  test.each(['Написать реферат', 'реферат', 'сделать реферат', 'написать риферат', 'начать реферат'])('«%s»: первый шаг на минуту, всего около двух часов', (said) => {
    const k = knownPlan(said)
    expect(k?.steps).toEqual(STEPS)
    expect(k?.minutes).toEqual([1, 2, 10, 20, 60, 25, 15])
  })
  test('реферат по любому предмету — те же шаги', () => {
    const own = every.filter(([t]) => /^Написать реферат( по |$)/.test(t))
    expect(own.length).toBeGreaterThanOrEqual(19)
    for (const [t, steps] of own) expect(steps, t).toEqual(STEPS)
    expect(plan('реферат по истории')).toEqual(STEPS)
  })
  test('готовый реферат сдать и начатый дописать — другие дела, заново его не начинают', () => {
    expect(plan('Сдать реферат')).not.toEqual(STEPS)
    expect(plan('дописать реферат')).not.toContain('Открыть пустой файл')
  })
})
