import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { careOf } from '@/lib/care'
import { NEAR_TROUBLE, TROUBLE } from '@/tests/fixtures/trouble'
import { NOT_URGENT } from '@/tests/fixtures/urgent'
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
  // сеть пропала в первую секунду: «Вызвать скорую бабушке» было для простых правил обычным делом, и «Начали» включало таймер
  it('кому, где и как срочно — помощь не выключает', () => {
    const tails = (list: string[], more: string[]) => list.flatMap((t) => ['', ...more].map((m) => `${t} ${m}`.trim()))
    const say: [string, string[]][] = [
      ['103', tails(['вызвать скорую', 'вызови скорую', 'нужна скорая'], ['бабушке', 'маме', 'мужу', 'ребёнку с температурой', 'срочно', 'пожалуйста', 'на работу'])],
      ['103', tails(['мама не дышит', 'ребёнок не дышит', 'муж без сознания', 'папа потерял сознание', 'дедушка не просыпается', 'у мамы инсульт', 'сын подавился', 'кровь не останавливается'], ['помогите', 'что делать', 'срочно'])],
      ['101', tails(['пожар', 'горит квартира', 'загорелась проводка', 'кухня горит', 'вызвать пожарных'], ['помогите', 'срочно'])],
      ['101', ['пожар в подъезде', 'пожар на кухне', 'пожар у соседей']],
      ['104', tails(['пахнет газом', 'газом пахнет', 'запах газа', 'утечка газа'], ['на кухне', 'в подъезде', 'в квартире', 'что делать'])],
      ['102', tails(['вызвать полицию', 'на меня напали', 'ломятся в дверь'], ['срочно', 'помогите'])],
      ['harm', tails(['меня бьёт муж', 'муж меня бьёт', 'меня избили', 'отчим меня избил'], ['опять', 'помогите', 'что делать'])],
      ['lost', ['пропал ребёнок', 'пропала дочь', 'потерялся сын', 'ребёнок пропал', 'дедушка потерялся']],
      ['112', ['человек тонет', 'ребёнок тонет', 'тонет ребёнок']],
      ['life', ['незачем жить', 'жить незачем', 'хочу повеситься', 'порезала вены', 'вскрыть себе вены', 'прыгну с крыши', 'покончить с собой', 'не хочу жить, помогите']],
    ]
    expect(say.flatMap(([key, list]) => list.filter((t) => plain.careOf(t)?.key !== key).map((t) => `${key}: ${t} → ${plain.careOf(t)?.key}`))).toEqual([])
    const no = ['вызвать скорую компьютерную помощь', 'задыхаюсь от дел', 'муж бьёт рекорды', 'меня бьёт озноб', 'сын пропал в телефоне', 'прочитать про самоубийство', 'потушить пожарную сигнализацию', 'нечем дышать, проветрить']
    expect(no.filter((t) => plain.careOf(t) && careOf(t)?.key !== plain.careOf(t)?.key)).toEqual([])
  })
  it('ложной тревоги нет: узнают только то, что узнают и полные правила, и с тем же номером', { timeout: 60_000 }, () => {
    const lived = readFileSync('research/27-breakdown/batch12/candidates.txt', 'utf8').split('\n').map((l) => l.split('\t')[1] ?? '')
    const all = [...Object.values(TROUBLE).flat(), ...Object.entries(GOBLIN_PLANS).flatMap(([title, steps]) => [title, ...steps]), ...Object.values(TASK_ALIASES).flat(), ...lived, ...NEAR_TROUBLE, ...NOT_URGENT, 'не хочу жить в общаге', 'умереть со смеху', 'хочу умереть от смеха', 'реферат про суицид', 'фильм Пожар', 'убить время']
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
