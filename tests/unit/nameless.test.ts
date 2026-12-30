import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { breakdown, exactTitle, knownPlan, readyHit, readyPlan, readyTitle } from '@/lib/ai/agents/breakdown'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { compile } from '@/lib/ai/agents/compile'
import { oneStep } from '@/lib/ai/agents/one-step'
import { findPlan } from '@/lib/ai/agents/plan-hint'
import { askBreak } from '@/lib/break-client'
import { blankTitle, breakable, nameless } from '@/lib/break-task'
import { getDeals, inField, upsertDeals } from '@/lib/deals'
import { listOf, readDump, splitDump } from '@/lib/dump'
import { NO_DEALS } from '@/lib/dump-lines'
import { simplePlan } from '@/lib/simple-plan'
import { stuckStep } from '@/lib/stuck-steps'
import { installStorage } from './storage-stub'

/**
 * 30.12, №28 и 64 с другого входа. «Обезьянка» написала в Фокусе просто «дело», нажала «Раздробить» — и база приняла слово за
 * описку в «Дела»: в списке появилась карточка «Дело» с планом «Составить список дел на завтра». То же слово приходило из
 * списков («курсовая, дело») и хвостов («и так далее»). Правило одно — `nameless`, и стоит оно там, где дело рождается
 */
const BLANK = ['дело', 'Дело', 'дело.', 'дело!', 'одно дело', 'моё дело', 'задача', 'задачу', 'что-то', 'что-нибудь', 'всё', 'не знаю', 'хз', 'привет', 'много дел', 'куча всего', 'всё остальное', 'и так далее', 'это']
/** пустые слова, с которых есть что начать, и название, под которым дело ляжет */
const WITH_PLAN = {
  Дела: 'Составить список дел на завтра',
  'задачи на завтра': 'Составить список дел на завтра',
  'Дела на сегодня': 'Составить план на день',
  'с чего начать?': 'Выбрать, с чего начать',
  'Не знаю, с чего начать': 'Выбрать, с чего начать',
  'Не могу начать...': 'Выйти из ступора',
  'ничего не могу делать': 'Выйти из ступора',
  'сделать одно дело': 'Сделать одно дело из списка',
}

describe('слово без дела не находит плана ни через одну дверь базы', () => {
  it.each(BLANK)('«%s»', async (t) => {
    expect([readyPlan(t), readyHit(t), readyTitle(t), exactTitle(t), knownPlan(t), findPlan(t), simplePlan(t)]).toEqual([null, null, null, null, null, null, null])
    expect(breakable(t)).toBe(false)
    expect((await breakdown({ task: t })).kind).not.toBe('steps')
    // «Не могу начать»: общий шаг, а не «первый шаг дела «Дело»»
    expect(await oneStep({ situation: 'other', task: t, level: 0, avoid: [] })).toMatchObject({ source: 'pool' })
  })
  it('план есть у немногих, и дело зовётся названием из базы, а не «Дела» и не «Не могу начать»', async () => {
    for (const [said, title] of Object.entries(WITH_PLAN)) {
      expect(breakable(said), said).toBe(true)
      expect(knownPlan(said), said).toMatchObject({ title, typo: true, steps: readyPlan(title)!.value.steps })
      expect(await breakdown({ task: said }), said).toMatchObject({ kind: 'steps', source: 'library', title })
    }
  })
  it('ни одно дело базы и ни один синоним этим правилом не потеряны', () => {
    for (const [title, aliases] of [...Object.keys(GOBLIN_PLANS).map((t) => [t, []] as const), ...Object.entries(TASK_ALIASES)])
      for (const said of [title, ...aliases]) if (nameless(said)) expect(blankTitle(said), said).toBe(title)
  })
  it('«Ничего не делать» — дело, и план у него свой, с сетью и без', () => {
    expect(nameless('Ничего не делать')).toBe(false)
    expect(knownPlan('Ничего не делать')?.title).toBe('Ничего не делать')
    expect(simplePlan('Ничего не делать')?.steps.join(' ')).toMatch(/Побыть в этом без спешки/)
  })
})

describe('без сети и без сервера — то же самое', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))))
  afterEach(() => vi.unstubAllGlobals())
  it('«дело» — просьба сказать словами; «не могу начать» — план с названием из базы', async () => {
    expect(await askBreak({ task: 'дело' })).toEqual({ kind: 'unclear' })
    for (const [said, title] of Object.entries(WITH_PLAN)) expect(await askBreak({ task: said }), said).toMatchObject({ kind: 'steps', source: 'simple', title })
  })
})

describe('в списке пустая запись не становится карточкой', () => {
  const LISTS: [string, string[]][] = [
    ['курсовая, дело', ['Курсовая']],
    ['дело, курсовая', ['Курсовая']],
    ['дело\nкурсовая\nстирка', ['Курсовая', 'Стирка']],
    ['курсовая, что-то ещё', ['Курсовая']],
    ['курсовая, всё остальное', ['Курсовая']],
    ['посуда, стирка и т.д.', ['Посуда', 'Стирка']],
    ['посуда, стирка итп', ['Посуда', 'Стирка']],
    ['посуда, стирка, и так далее', ['Посуда', 'Стирка']],
    ['посуда, стирка и всё такое', ['Посуда', 'Стирка']],
    ['посуда, стирка, вот и всё', ['Посуда', 'Стирка']],
    ['посуда, стирка и т. п. Позвонить маме', ['Посуда', 'Стирка', 'Позвонить маме']],
  ]
  it.each(LISTS)('«%s»', (text, want) => {
    expect(readDump(text).items).toEqual(want)
    expect(readDump(text, compile).items).toHaveLength(want.length)
    for (const t of readDump(text, compile).items) expect(nameless(t), t).toBe(false)
    expect(inField(text, splitDump)).toEqual(want)
  })
  it('одни пустые слова: кот отвечает, а не кладёт', () => {
    for (const t of ['дело', 'дело; ещё дело', 'дело, задача', 'всё, что-нибудь', 'дела']) {
      expect(readDump(t), t).toEqual({ items: [], reply: NO_DEALS })
      expect(readDump(t, compile), t).toEqual({ items: [], reply: NO_DEALS })
    }
  })
  it('слова, за которыми стоит дело, остаются', () => {
    for (const [t, want] of [
      ['купить ручки и т. п. мелочи', ['Купить ручки и т. п. мелочи']],
      ['купить хлеб и всё для салата', ['Купить хлеб и всё для салата']],
      ['написать «и так далее» в конце', ['Написать «и так далее» в конце']],
      ['торт и др', ['Торт и др']],
      ['собрать вещи (ключи, документы и т. д.)', ['Собрать вещи (ключи, документы и т. д.)']],
      ['ничего не делать, посуда', ['Ничего не делать', 'Посуда']],
      ['5 задач по химии, посуда', ['5 задач по химии', 'Посуда']],
    ] as const)
      expect(readDump(t).items, t).toEqual(want)
  })
  it('поле одного дела: одно — словами человека как есть, список — без пустых, одни пустые — одной строкой', () => {
    installStorage()
    expect(inField(' - курсовая ', listOf)).toEqual(['- курсовая'])
    expect(inField('дело; курсовая; стирка', listOf)).toEqual(['курсовая', 'стирка'])
    expect(inField('дело; ещё дело', listOf)).toEqual(['дело; ещё дело'])
    expect(inField('', listOf)).toEqual([''])
  })
  it('последний рубеж — сама память: пустую запись списком не положить', () => {
    installStorage()
    expect(upsertDeals(['Дело', 'Посуда', 'Что-то ещё', 'всё'])).toBe(true)
    expect(getDeals().map((d) => d.title)).toEqual(['Посуда'])
  })
})

describe('«Не могу начать» с пустым словом — как без дела', () => {
  it('ни заголовка «Дело: …», ни разбивки слова «дело»', () => {
    for (const t of ['дело', 'Дела', 'задача', 'что-то', 'не могу начать'])
      for (const kind of ['fear', 'unclear', 'tired', 'bored', 'big'] as const) {
        expect(stuckStep(kind, t), `${kind} / ${t}`).toEqual(stuckStep(kind, ''))
        expect(stuckStep(kind, '', t), `${kind} / слово ${t}`).toEqual(stuckStep(kind, ''))
      }
  })
})
