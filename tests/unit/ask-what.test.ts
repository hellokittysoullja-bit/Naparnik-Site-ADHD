import { afterEach, describe, expect, it, vi } from 'vitest'
import { asked, askedOf, askWhat, askWhich } from '@/lib/ai/agents/ask-what'
import { breakdown } from '@/lib/ai/agents/breakdown'
import { answerWithoutModel, knownPlan } from '@/lib/ai/agents/breakdown-base'
import { breakInput, breakReply } from '@/lib/ai/answers'
import { askBreak } from '@/lib/break-client'
import { isHalf, wholeOf } from '@/lib/half'
import { tell } from '@/lib/pocket-base.worker'
import { handleUpdate, type Deps } from '@/lib/tg/bot'
import { botBreakdown } from '@/lib/tg/deps'
import { MemoryStore } from '@/lib/tg/store'

/**
 * 31.12. «Помыть», «надо купить»: дело названо наполовину. Раньше шло к нейросети, а она отвечала «не понял» или придумывала
 * предмет. Теперь кот спрашивает вторую половину и подсказывает, как она звучит: «Помыть что? Посуду, пол, окна?»
 */
const q = (t: string) => askWhat(t)?.question ?? null

describe('действие без предмета: кот спрашивает, что именно', () => {
  it('каждый пример — дело, у которого есть план; у самого действия плана нет', () => {
    const bad: string[] = []
    expect(asked().size).toBeGreaterThan(110)
    for (const [verb, { like }] of asked()) {
      if (knownPlan(verb)) bad.push(`${verb}: план есть и без предмета`)
      if (!askWhat(verb)) bad.push(`${verb}: нет вопроса`)
      if (like.length < 2 || like.length > 3) bad.push(`${verb}: примеров ${like.length}`)
      for (const x of like) if (!knownPlan(`${verb} ${x}`)) bad.push(`${verb} ${x}: нет плана`)
    }
    expect(bad).toEqual([])
  })
  it('в любой форме и с пустыми словами вокруг', () => {
    for (const t of ['помыть', 'Помой', 'помыл бы', 'надо помыть', 'хочу помыть завтра', 'помыть надо срочно!!!', 'помыть это', 'блин, надо бы помыть']) expect(q(t), t).toBe('Помыть *что*? Посуду, пол, окна?')
    expect(q('мыть')).toBe('Мыть *что*? Посуду, пол, окна?')
    expect(q('приобрести')).toBe('Приобрести *что*? Продукты, подарок, билеты?')
    expect(q('позвони')).toBe('Позвонить *кому*? Маме, врачу, в банк?')
    expect(q('сходить вечером')).toBe('Сходить *куда*? В магазин, к врачу, в банк?')
    expect(q('заняться')).toBe('Заняться *чем*? Спортом, английским, уборкой?')
  })
  it('«купить маме»: назвали, кому, а что — нет; ответ встаёт в дело вместе с «маме» (01.01)', () => {
    expect(q('купить маме')).toBe('Купить маме *что*? Продукты, подарок, билеты?')
    expect(q('надо заказать ребёнку завтра')).toBe('Заказать ребёнку *что*? Еду, лекарства, такси?')
    const half = askWhat('купить маме')!.half
    expect(wholeOf(half, 'Цветы', (t) => !!knownPlan(t))).toBe('купить маме цветы')
    for (const t of ['купить маме цветы', 'позвонить маме', 'написать', 'маме']) expect(q(t) ?? '', t).not.toMatch(/маме \*что/)
  })
  it('дело целиком, уже сделанное, чувство и чужое слово — не вопрос', () => {
    for (const t of ['помыть посуду', 'купить хлеб', 'купил', 'помыла', 'помыть кракозябру', 'постирать', 'поспать', 'устал', 'не хочу жить', 'мытьё', 'посуда', 'созвониться', '', 'дело']) expect(q(t), t).toBeNull()
  })
  it('«научиться играть», «пойти поговорить»: одни действия — просим договорить, а ответ встаёт к ним (02.01)', () => {
    for (const task of ['научиться играть', 'пойти поговорить', 'надо попробовать сделать', 'ограничивать']) {
      const r = answerWithoutModel({ task })
      expect(r, task).toMatchObject({ kind: 'unclear', question: expect.stringContaining('пару слов') })
    }
    const half = (answerWithoutModel({ task: 'хочу научиться играть' }) as { half?: { verb: string } }).half
    expect(half).toEqual({ verb: 'научиться играть' })
    expect(wholeOf(half, 'На гитаре', (t) => !!knownPlan(t))).toBe('научиться играть на гитаре')
    // план у двух действий есть — не вопрос
    for (const task of ['пойти поесть', 'научиться плавать', 'лечь спать', 'заставить себя встать']) expect(answerWithoutModel({ task })?.kind, task).toBe('steps')
  })
  it('сервер и телефон отвечают вопросом сразу и одинаково, без нейросети', async () => {
    for (const task of ['помыть', 'надо купить', 'сдать']) {
      const r = await breakdown(breakInput({ task }))
      expect(r).toMatchObject({ kind: 'unclear', question: q(task) })
      expect(tell({ id: 1, path: '/api/breakdown', body: { task } })).toMatchObject({ said: JSON.stringify(breakReply(r)), sure: true })
    }
    // «Ещё мельче» у шага «Помыть» — не вопрос
    expect((await breakdown(breakInput({ task: 'Помыть', parent: 'Прибраться', siblings: ['Вытереть'] }))).kind).toBe('steps')
  })
})

/**
 * 31.12. «Дверь», «мама», «зимняя куртка завтра» — вещь или человек без действия: из 6 056 таких слов 2 414 получали общий план
 * «Достать или открыть то, что для этого нужно». Что с ними сделать, знает только человек
 */
describe('вещь или человек без действия: кот спрашивает, что сделать', () => {
  const has = (t: string) => !!knownPlan(t)
  const w = (t: string) => askWhich(t, has)
  it('подсказка — дела, у которых есть план, в правильном падеже', () => {
    const like = (t: string) => {
      const h = w(t)?.half
      return h && 'like' in h ? h.like : null
    }
    expect(w('дверь')?.question).toBe('Дверь… а *что* сделать? Помыть, покрасить, починить?')
    expect(w('Моя зимняя куртка завтра')?.question).toBe('Зимняя куртка… а *что* сделать? Постирать, купить?')
    expect(like('мама')).toEqual(['позвонить маме', 'навестить маму', 'поздравить маму'])
    expect(like('Саша')).toEqual(['позвонить Саше', 'написать Саше', 'встретиться с Сашей'])
    expect(like('двери')).toEqual(['помыть двери', 'покрасить двери', 'починить двери'])
    expect(like('градусник')).toEqual(['купить градусник', 'найти градусник'])
    // «старая» склонять не умеем, а терять слово нельзя: половину не запоминаем
    expect(w('старая дверь')).toEqual({ question: 'Старая дверь… а *что* сделать? Помыть, покрасить, починить?' })
    expect(w('родинка')).toEqual({ question: 'Родинка… а *что* сделать? Напиши *действием*, и разломаю' })
  })
  it('у каждого вида предметов подсказки приводят к плану', () => {
    const bad: string[] = []
    for (const [kind, deals] of askedOf()) if (deals.length < 2 || deals.length > 3 || deals.some((x) => !/^[а-яё]+(ть|ти|чь)(ся)? /.test(x))) bad.push(kind)
    expect(bad).toEqual([])
    for (const t of ['брат', 'ребёнок', 'собака', 'хомяк', 'рубашка', 'ботинки', 'простыня', 'аккумулятор', 'гантели', 'дрель', 'стул', 'утюг', 'планшет', 'фикус', 'теплица', 'коляска', 'кубики', 'деньги']) {
      const h = w(t)?.half
      expect(h && 'like' in h && h.like.length > 1 && h.like.every(has), t).toBe(true)
    }
  })
  it('план у слова есть, действие названо или вещей две — не вопрос', () => {
    for (const t of ['помыть дверь', 'дверь помыть', 'дверь на дачу к маме', 'хлеб и дверь', '', 'дело']) expect(w(t), t).toBeNull()
    for (const t of ['посуда', 'реферат', 'стоматолог', 'хлеб', 'налоги']) expect(answerWithoutModel({ task: t }), t).toMatchObject({ kind: 'steps', source: 'library' })
    // незнакомое настоящее слово: общий план ни о чём, а набор букв — по-прежнему «Не понял дело»
    expect(answerWithoutModel({ task: 'Стратосфера' })).toEqual({ kind: 'unclear', question: 'Стратосфера… а *что* сделать? Напиши *действием*, и разломаю' })
    expect(answerWithoutModel({ task: 'фывапр' })).toEqual({ kind: 'unclear' })
  })
})

describe('ответ на вопрос складывается с тем, что уже названо', () => {
  const has = (t: string) => !!knownPlan(t)
  const door = { noun: 'дверь', like: ['помыть дверь', 'покрасить дверь'] }
  it('одно правило на сайт, телефон и бота', () => {
    expect(wholeOf({ verb: 'помыть' }, 'Окна', has)).toBe('помыть окна')
    expect(wholeOf({ verb: 'позвонить', who: true }, 'Олегу', has)).toBe('позвонить Олегу')
    expect(wholeOf({ noun: 'маму', like: ['позвонить маме', 'навестить маму'] }, 'Позвонить', has)).toBe('позвонить маме')
    expect(wholeOf(door, 'Починить.', has)).toBe('починить дверь')
    // ответили делом целиком или передумали
    expect(wholeOf({ verb: 'помыть' }, 'Купить хлеб', has)).toBe('Купить хлеб')
    expect(wholeOf({ verb: 'покормить' }, 'экзамен', has)).toBe('экзамен')
    expect(wholeOf(door, 'дверь помыть', has)).toBe('дверь помыть')
    expect(wholeOf(door, 'Позвонить маме', has)).toBe('Позвонить маме')
    expect(wholeOf(undefined, 'окна', has)).toBe('окна')
  })
  it('сервер и телефон называют дело целиком: экран знает только ответ', async () => {
    for (const [task, half, title] of [['окна', { verb: 'помыть' }, 'Помыть окна'], ['починить', door, 'Починить дверь']] as const) {
      expect(isHalf(half)).toBe(true)
      const r = await breakdown(breakInput({ task, half: half as never }))
      expect(r).toMatchObject({ kind: 'steps', source: 'library', title })
      expect(JSON.parse(tell({ id: 1, path: '/api/breakdown', body: { task, half } }).said!)).toEqual(JSON.parse(JSON.stringify(breakReply(r))))
    }
    // чужое поле в запросе — не половина
    for (const h of [null, 5, 'мыть', {}, { verb: 5 }, { noun: 'дверь' }, { noun: 'дверь', like: [5] }, { verb: 'я'.repeat(99) }]) expect(isHalf(h)).toBe(false)
  })
})

describe('экран показывает вопрос', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('askBreak доносит его до Фокуса', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ steps: null, unclear: true, question: 'Помыть *что*? Посуду, пол, окна?' }), { headers: { 'content-type': 'application/json' } }))
    expect(await askBreak({ task: 'помыть' })).toEqual({ kind: 'unclear', question: 'Помыть *что*? Посуду, пол, окна?' })
  })
})

describe('бот: ответ на вопрос — вторая половина дела', () => {
  const rig = () => {
    const store = new MemoryStore()
    const sent: Record<string, unknown>[] = []
    const deps: Deps = {
      store, send: async (_m, body) => (sent.push(body), true), now: () => Date.UTC(2026, 11, 31, 12), site: 'https://adhd-naparnik.vercel.app',
      breakdown: botBreakdown, converse: async () => null, known: (t) => !!knownPlan(t), sign: (v) => `sig${v}`, wait: async () => {},
    }
    const msg = (text: string) => handleUpdate({ message: { chat: { id: 5, type: 'private' }, text } }, deps)
    return { msg, last: () => String(sent.filter((b) => b.text).at(-1)?.text ?? ''), user: () => store.getUser(5) }
  }
  it('«Разбей помыть» → «Помыть что?» → «Окна» → план мытья окон', async () => {
    const r = rig()
    await r.msg('Разбей помыть')
    expect(r.last()).toBe('Помыть что? Посуду, пол, окна?')
    await r.msg('Окна')
    expect(await r.user()).toMatchObject({ task: 'Помыть окна', steps: knownPlan('помыть окна')!.steps, awaiting: null })
    expect((await r.user())?.half).toBeUndefined()
  })
  it('«Разбей мама» → «Мама… а что сделать?» → «Позвонить» → план звонка маме', async () => {
    const r = rig()
    await r.msg('Разбей мама')
    expect(r.last()).toBe('Мама… а что сделать? Позвонить, навестить, поздравить?')
    await r.msg('Позвонить')
    expect(await r.user()).toMatchObject({ task: 'Позвонить маме', awaiting: null })
    expect((await r.user())?.half).toBeUndefined()
  })
  it('имя остаётся с заглавной; ответ делом целиком — само это дело', async () => {
    const r = rig()
    await r.msg('Разбей позвонить')
    await r.msg('Олегу')
    expect((await r.user())?.task).toBe('Позвонить Олегу')
    await r.msg('Разбей купить')
    await r.msg('Помыть посуду')
    expect((await r.user())?.task).toBe('Помыть посуду')
  })
  it('половина не прилипает к следующему делу', async () => {
    const r = rig()
    await r.msg('Разбей помыть')
    await r.msg('Разбей курсовую')
    expect((await r.user())?.task?.toLowerCase()).toContain('курсов')
    await r.msg('🐾 Разбить задачу')
    await r.msg('окна')
    expect((await r.user())?.task?.toLowerCase()).not.toContain('помыть')
  })
})
