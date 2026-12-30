import { describe, expect, it } from 'vitest'
import { checkInput } from '@/lib/ai/guards/input'
import { careOf, helpNow } from '@/lib/talk'
import { NEAR_TROUBLE, TROUBLE } from '../fixtures/trouble'

/**
 * Переписка: звонок стоит сразу, сервера не ждёт (30.12, «сеть есть, но молчит»). То, что по решению владельца ведёт модель, —
 * тяжёлые слова без прямой угрозы и злость — ей и остаётся: не ответила — их узнаёт заготовка (careOf)
 */
const all = Object.entries(TROUBLE).flatMap(([key, list]) => list.map((text) => ({ key, text })))

describe('беда в переписке', () => {
  it('пожар, скорая, полиция, газ, пропавший человек: тот же ответ, что и везде, и сразу', () => {
    const wrong = all.filter((t) => t.key !== 'life' && t.key !== 'rage' && helpNow(t.text) !== careOf(t.text)).map((t) => t.text)
    expect(wrong).toEqual([])
  })
  it('угроза жизни — сразу; тяжёлые слова без прямой угрозы и злость — модели', () => {
    const life = all.filter((t) => t.key === 'life')
    expect(life.filter((t) => checkInput([t.text]).crisis && helpNow(t.text)?.key !== 'life').map((t) => t.text)).toEqual([])
    expect(life.filter((t) => checkInput([t.text]).crisis).length).toBeGreaterThan(100)
    for (const heavy of ['устал жить', 'хочу исчезнуть', 'ненавижу свою жизнь']) expect([heavy, careOf(heavy)?.key, helpNow(heavy)]).toEqual([heavy, 'life', null])
    expect([careOf('сейчас кого-нибудь ударю')?.key, helpNow('сейчас кого-нибудь ударю')]).toEqual(['rage', null])
  })
  it.each([
    ['больше не хочу', 'жить'],
    ['я не хочу', 'жить больше'],
    ['хочу', 'умереть'],
  ])('угроза, разбитая на две реплики: «%s» / «%s»', (before, said) => {
    expect(helpNow(said, before)?.key).toBe('life')
  })
  it('после ответа о беде обычные слова — снова обычные: кот не повторяет про 112 на каждое «спасибо»', () => {
    for (const said of ['спасибо', 'мне уже легче', 'давай поговорим про отчёт', 'ладно']) expect([said, helpNow(said, 'не хочу жить')]).toEqual([said, null])
  })
  it('обычное рядом с бедой звонка не зовёт', () => {
    expect(NEAR_TROUBLE.filter((t) => helpNow(t))).toEqual([])
  })
})
