import { afterEach, describe, expect, it, vi } from 'vitest'
import { asked, askWhat } from '@/lib/ai/agents/ask-what'
import { breakdown } from '@/lib/ai/agents/breakdown'
import { knownPlan } from '@/lib/ai/agents/breakdown-base'
import { breakInput, breakReply } from '@/lib/ai/answers'
import { askBreak } from '@/lib/break-client'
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
  it('дело целиком, уже сделанное, чувство и чужое слово — не вопрос', () => {
    for (const t of ['помыть посуду', 'купить хлеб', 'купил', 'помыла', 'помыть кракозябру', 'постирать', 'поспать', 'устал', 'жить', 'не хочу жить', 'мытьё', 'посуда', 'созвониться', '', 'дело']) expect(q(t), t).toBeNull()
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
