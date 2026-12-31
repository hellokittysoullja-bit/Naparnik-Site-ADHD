import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mergeCopy } from '@/lib/backup'
import { clearPlan, forgetTopics, memoryForRequest, peekPlan, peekPlans, savePlan } from '@/lib/memory'
import { hourIn } from '@/lib/plan-when'
import { renderMemory } from '@/lib/ai/memory/render'
import { parseSnapshot } from '@/lib/ai/memory/schema'
import { installStorage } from './storage-stub'

/** Договорённости (30.12): второе «Договорились» молча стирало первое — стоматолог пропадал, когда вечером договорились об отчёте */
const DENTIST = { task: 'Стоматолог', firstStep: 'Позвонить в клинику', startTime: 'Завтра утром', forDate: '2026-12-31' }
const REPORT = { task: 'Отчёт', firstStep: 'Открыть таблицу', startTime: 'Завтра вечером', forDate: '2026-12-31' }

describe('у каждого дела своя договорённость', () => {
  let store: ReturnType<typeof installStorage>
  const tasks = () => peekPlans().map((p) => p.task)
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00') })
    store = installStorage()
    return () => vi.useRealTimers()
  })
  const later = () => vi.advanceTimersByTime(1000)

  it('вторая не стирает первую, а говорить начинаем с той, что раньше', async () => {
    await savePlan(REPORT)
    later()
    await savePlan(DENTIST)
    expect(tasks()).toEqual(['Стоматолог', 'Отчёт'])
    expect(peekPlan()?.task).toBe('Стоматолог')
  })
  it('о том же деле договорились заново — время новое, договорённость одна', async () => {
    await savePlan(DENTIST)
    await savePlan(REPORT)
    await savePlan({ ...REPORT, firstStep: 'Дописать выводы', startTime: 'Завтра утром' })
    expect(tasks().sort()).toEqual(['Отчёт', 'Стоматолог'])
    expect(peekPlans().find((p) => p.task === 'Отчёт')?.firstStep).toBe('Дописать выводы')
    // кот в переписке назвал то же дело чуть иначе
    await savePlan({ ...REPORT, task: 'Дописать отчёт', firstStep: 'Дописать выводы' })
    expect(tasks().sort()).toEqual(['Дописать отчёт', 'Стоматолог'])
  })
  it('одинаковый первый шаг у разных дел — это две договорённости, и закрывается одна', async () => {
    await savePlan({ ...REPORT, task: 'Курсовая', firstStep: 'Открыть ноутбук' })
    await savePlan({ ...REPORT, firstStep: 'Открыть ноутбук' })
    expect(tasks()).toHaveLength(2)
    await clearPlan('открыть ноутбук', 'Отчёт')
    expect(tasks()).toEqual(['Курсовая'])
    await clearPlan('Открыть ноутбук')
    expect(tasks()).toEqual([])
    expect(JSON.parse(store.data.get('naparnik:plan')!)).toBeNull()
  })
  it('начал чужой шаг — договорённости на месте', async () => {
    await savePlan(DENTIST)
    await clearPlan('Помыть посуду', 'Уборка')
    expect(tasks()).toEqual(['Стоматолог'])
  })
  it('прежняя запись — один план без списка — читается и не теряется рядом с новой', async () => {
    store.data.set('naparnik:plan', JSON.stringify({ ...DENTIST, createdAt: '2026-12-29T10:00:00Z' }))
    expect(peekPlan()?.task).toBe('Стоматолог')
    await savePlan(REPORT)
    expect(tasks()).toEqual(['Стоматолог', 'Отчёт'])
  })
  it('битая запись среди списка пропадает одна', () => {
    store.data.set('naparnik:plan', JSON.stringify([null, 5, { task: 'x' }, { ...DENTIST, createdAt: '' }]))
    expect(tasks()).toEqual(['Стоматолог'])
  })
  it('сегодняшняя главнее просроченной; из просроченных остаётся последний день целиком', async () => {
    const on = (task: string, forDate: string) => savePlan({ task, firstStep: task, startTime: 'утром', forDate })
    for (const [t, d] of [['Старое', '2026-12-20'], ['Вчера раз', '2026-12-29'], ['Вчера два', '2026-12-29'], ['Завтра', '2026-12-31'], ['Сегодня', '2026-12-30']]) await on(t, d)
    expect(tasks()).toEqual(['Вчера раз', 'Вчера два', 'Сегодня', 'Завтра'])
    expect(peekPlan()?.task).toBe('Сегодня')
    await clearPlan('Сегодня')
    expect(peekPlan()?.task).toBe('Вчера раз')
  })
  it('«забудь про отчёт» убирает только его', async () => {
    await savePlan(DENTIST)
    await savePlan(REPORT)
    forgetTopics(['отчёт'])
    expect(tasks()).toEqual(['Стоматолог'])
  })
  it('кот в разговоре знает обе', async () => {
    await savePlan(DENTIST)
    later()
    await savePlan(REPORT)
    const seen = renderMemory(parseSnapshot(JSON.parse(JSON.stringify(memoryForRequest()))))
    expect(seen).toContain('Стоматолог')
    expect(seen).toContain('Отчёт')
  })
  it('копия с прошлого телефона: договорённости складываются, своя о том же деле остаётся, прошедшая не возвращается', () => {
    const put = (v: unknown) => ({ 'naparnik:plan': JSON.stringify(v) })
    const read = (m: Record<string, string>) => (m['naparnik:plan'] ? (JSON.parse(m['naparnik:plan']) as { task: string; startTime: string }[]) : null)
    const old = [{ ...REPORT, startTime: 'днём' }, DENTIST, { ...DENTIST, task: 'Паспорт', forDate: '2026-12-01' }]
    expect(read(mergeCopy(put([REPORT]), put(old)))?.map((p) => [p.task, p.startTime])).toEqual([['Стоматолог', 'Завтра утром'], ['Отчёт', 'Завтра вечером']])
    expect(read(mergeCopy({}, put(DENTIST)))?.map((p) => p.task)).toEqual(['Стоматолог'])
    // здесь прежняя запись без списка — её не теряем
    expect(read(mergeCopy(put(REPORT), put([DENTIST])))?.map((p) => p.task)).toEqual(['Стоматолог', 'Отчёт'])
  })
  it('утро раньше вечера, как бы его ни назвали', () => {
    const order = ['завтра утром', '10:30', 'в 12', '', 'в 7 вечера', 'Завтра вечером', 'ночью']
    expect(order.map(hourIn)).toEqual([9, 10, 12, 13, 19, 19, 23])
  })
})
