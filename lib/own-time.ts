/**
 * Время, которое человек сам поставил шагу до старта (30.12): кругом или кнопкой. Живёт вместе с шагом, а не с экраном:
 * обновил страницу, заглянул в соседний шаг, открыл тот же шаг из «Дел» — выбор на месте. Сутки и только на телефоне,
 * как черновики. `''` — дело, которое ещё печатают в поле: его слова меняются, а выбор один
 */
import { readDraft, saveDraft } from './draft'
import { sameText } from './deals'

const KEY = 'own-time'
const KEEP = 20

function all(): [string, number][] {
  try {
    const list: unknown = JSON.parse(readDraft(KEY) || '[]')
    return Array.isArray(list) ? list.filter((x): x is [string, number] => Array.isArray(x) && typeof x[0] === 'string' && Number.isInteger(x[1]) && x[1] >= 1 && x[1] <= 60) : []
  } catch {
    return []
  }
}
const others = (step: string) => all().filter(([s]) => !sameText(s, step))
const put = (list: [string, number][]) => saveDraft(KEY, list.length ? JSON.stringify(list.slice(-KEEP)) : '')

export const ownTime = (step: string): number | undefined => all().find(([s]) => sameText(s, step))?.[1]
export const saveOwnTime = (step: string, minutes: number): void => put([...others(step), [step, minutes]])
export const forgetOwnTime = (step: string): void => put(others(step))
