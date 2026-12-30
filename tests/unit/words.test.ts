import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { careOf } from '@/lib/care'
import { TROUBLE } from '@/tests/fixtures/trouble'
import { plain, soon, soonWords, words } from '@/lib/words'

/**
 * Правила, которые понимают слова, едут следом за экраном (lib/words.ts). Пока их нет или сеть пропала именно в этот миг,
 * отвечают простые: они обязаны узнать самую прямую беду, ничего не выдумать и ничего не потерять
 */
describe('пока правила едут', () => {
  it('самые прямые слова о беде — уже помощь', () => {
    const say: [string, string][] = [
      ['не хочу жить', 'life'], ['Не хочу больше жить.', 'life'], ['хочу умереть', 'life'], ['убить себя', 'life'], ['посуда, не хочу жить', 'life'], ['Вызвать скорую', '103'], ['нужна скорая!', '103'], ['ребёнок не дышит', '103'],
      ['Пожар', '101'], ['горит квартира', '101'], ['пахнет газом', '104'], ['вызвать полицию', '102'], ['меня бьёт муж', 'harm'],
    ]
    expect(say.filter(([t, key]) => plain.careOf(t)?.key !== key)).toEqual([])
  })
  it('ложной тревоги нет: узнают только то, что узнают и полные правила, и с тем же номером', { timeout: 60_000 }, () => {
    const lived = readFileSync('research/27-breakdown/batch12/candidates.txt', 'utf8').split('\n').map((l) => l.split('\t')[1] ?? '')
    const all = [...Object.values(TROUBLE).flat(), ...Object.entries(GOBLIN_PLANS).flatMap(([title, steps]) => [title, ...steps]), ...Object.values(TASK_ALIASES).flat(), ...lived, 'не хочу жить в общаге', 'умереть со смеху', 'хочу умереть от смеха', 'реферат про суицид', 'фильм Пожар', 'убить время']
    expect(all.length).toBeGreaterThan(40_000)
    const wrong = all.filter((t) => {
      const near = plain.careOf(t)
      return near && careOf(t)?.key !== near.key
    })
    expect(wrong).toEqual([])
  })
  it('ни одна строка не пропадает', () => {
    const text = '- Отчёт, 10 слайдов\n2) купить хлеб; молоко\n\n«Мастер и Маргарита»\n14:30 созвон'
    expect(plain.readDump(text)).toEqual({ items: ['Отчёт, 10 слайдов', 'купить хлеб', 'молоко', '«Мастер и Маргарита»', '14:30 созвон'] })
    expect(plain.readDump('…').reply).toBeTruthy()
    expect(plain.readDump('').reply).toBeUndefined()
    expect(plain.readDump('отчёт\nне хочу жить')).toMatchObject({ items: [], care: 'life', left: 'отчёт\nне хочу жить' })
    expect(plain.pastedList('хлеб\nмолоко', 'купить ', 7, 7)).toBe('купить хлеб; молоко')
    expect(plain.pastedList('хлеб', 'купить ', 7, 7)).toBeNull()
  })
})

describe('правила приехали', () => {
  it('отвечают они, а не простые', async () => {
    expect(words()).toBe(plain)
    const full = await soonWords()
    expect(words()).toBe(full)
    expect(full.careOf('у бабули прихватило сердце')?.key).toBe('103')
    expect(full.splitDump('отчёт, записаться к врачу')).toHaveLength(2)
  })
  it('сети нет — ждать без конца не заставляют', async () => {
    expect(await soon(() => Promise.reject(new Error('нет сети')))).toBeNull()
    expect(await soon(() => Promise.resolve(7))).toBe(7)
  })
})
