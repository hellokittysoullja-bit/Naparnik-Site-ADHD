import { beforeEach, describe, expect, it } from 'vitest'
import { getDeals, keepStep, markStepDone, nextAfter, upsertDeal } from '@/lib/deals'
import { getStarts, getStepQueue, recordStart, removeStart, returnQueueStep, saveStepQueue } from '@/lib/memory'
import { sessionVoicePresets } from '@/lib/scripted-companion'
import { installStorage } from './storage-stub'

// «Сделаю позже» и «Начал, но не закончил» (владелец 29.12): шаг не отмечен и ждёт в «Делах»
describe('шаг ждёт в «Делах»', () => {
  beforeEach(() => {
    installStorage()
  })
  it('шаг из дела остаётся не отмеченным и следующим', () => {
    upsertDeal('Убраться', [{ text: 'Собрать посуду' }, { text: 'Вынести мусор' }])
    expect(keepStep('собрать посуду ')).toBe('Убраться')
    expect(nextAfter('Собрать посуду')?.step?.text).toBe('Собрать посуду')
    expect(getDeals()).toHaveLength(1)
  })
  it('сделанный раньше шаг, начатый заново, снова ждёт', () => {
    upsertDeal('Убраться', [{ text: 'Собрать посуду' }])
    markStepDone('Собрать посуду')
    keepStep('Собрать посуду')
    expect(getDeals()[0].steps[0].done).toBeUndefined()
  })
  it('шаг, набранный прямо в Фокусе, становится делом; дело с таким названием не теряет шаги', () => {
    keepStep('Написать маме')
    keepStep('Написать маме')
    expect(getDeals()).toMatchObject([{ title: 'Написать маме', steps: [{ text: 'Написать маме' }] }])
    upsertDeal('Курсовая', [{ text: 'Открыть файл' }])
    expect(keepStep('курсовая')).toBe('Курсовая')
    expect(getDeals()[0].steps).toHaveLength(1)
  })
  it('старт отложенного шага не считается, остальные целы; шаг возвращается в очередь первым', async () => {
    const a = await recordStart({ label: 'а' })
    const b = await recordStart({ label: 'б' })
    removeStart(b.id)
    expect((await getStarts()).map((s) => s.id)).toEqual([a.id])
    await saveStepQueue('Убраться', ['Вынести мусор'])
    await returnQueueStep('Убраться', 'Собрать посуду')
    await returnQueueStep('Другое', 'Чужой шаг')
    expect((await getStepQueue())?.steps).toEqual(['Собрать посуду', 'Вынести мусор'])
  })
  it('«полная сессия» — только когда время вышло', () => {
    for (const k of ['step-done', 'early-exit']) for (const t of sessionVoicePresets[k]) expect(t).not.toMatch(/полн|целик|ранн/i)
  })
})
