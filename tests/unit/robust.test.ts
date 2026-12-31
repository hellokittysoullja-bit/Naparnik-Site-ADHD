import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { answerWithoutModel } from '@/lib/ai/agents/breakdown-base'
import { compile } from '@/lib/ai/agents/compile'
import { talkReply } from '@/lib/brain/answer'
import { readDump } from '@/lib/dump'
import { squash } from '@/lib/stretch'

/**
 * Что бы ни написали, кот и база отвечают и не зависают (31.12). Случайные фразы нашли то, чего не видели тесты: слово «мята»
 * роняло базу, а список из 36 строк с цифрой в конце вешал кота на минуты.
 */
const now = Date.parse('2026-12-31T12:00:00Z')
const cat = (said: string) => talkReply({ said, turns: [], now, tz: 180 })
const took = (f: () => unknown): number => {
  const from = performance.now()
  f()
  return performance.now() - from
}

const LIST = `позвонить маме
купить хлеб и молоко
сдать отчёт
записаться к врачу
помыть полы
погулять с собакой
оплатить интернет
забрать посылку
купить подарок сестре
написать учителю
помыть посуду
разобрать шкаф
постирать шторы
купить корм
сходить в банк
починить кран
отвезти вещи
вынести мусор
полить цветы
пришить пуговицу
найти паспорт
купить билеты
собрать чемодан
проверить почту
ответить Свете
заказать очки
купить лампочки
сдать анализы
вернуть книгу
поменять масло
купить обои
вызвать мастера
съездить на дачу
позвонить в школу
помыть окна
купить батарейки 12`

const ABSURD = ['ахах'.repeat(450), `помыть ${'хаха'.repeat(450)} посуду`, '1 '.repeat(900), `не могу ${'0'.repeat(1900)} начать`, 'помыть '.repeat(260), `сколько${' '.repeat(1800)}?`, '('.repeat(1500), 'надо '.repeat(350), 'а\n'.repeat(700), 'допо'.repeat(400)]

describe('что бы ни написали, ответ есть и быстро', () => {
  it('слово «мята» и похожие не роняют базу', () => {
    for (const task of ['мята', 'мята и лимон', 'купить мяту', 'мятая рубашка', 'помятая', 'лимон', 'и', ' ', 'не', 'по'])
      expect(answerWithoutModel({ task }).kind, task).toMatch(/steps|unclear/)
  })

  it('длинный список с цифрой в конце кот читает сразу', () => {
    cat('привет')
    expect(took(() => cat(LIST))).toBeLessThan(2500)
    expect(cat(LIST)?.text).toBeTruthy()
  })

  it('бессмысленные повторы не вешают ни кота, ни базу, ни список', () => {
    cat('привет')
    answerWithoutModel({ task: 'привет' })
    for (const text of ABSURD) {
      const name = text.slice(0, 24)
      expect(took(() => cat(text)), name).toBeLessThan(2500)
      expect(took(() => answerWithoutModel({ task: text })), name).toBeLessThan(2500)
      expect(took(() => readDump(text, compile)), name).toBeLessThan(2500)
    }
  })

  it('сжатие повторов не меняет живой текст', () => {
    for (const text of [LIST, 'купить хлеб, хлеб, хлеб и молоко, а ещё позвонить +7 999 999 99 99 бабушке', 'СССР, ООО «Ромашка», длинношеее животное и 100000 рублей до пятницы, ну и ну!!!'])
      expect(squash(text)).toBe(text)
    expect(squash('помыть '.repeat(100)).trim()).toBe('помыть помыть помыть помыть')
    expect(squash(`купить${' '.repeat(80)}хлеб`)).toBe('купить хлеб')
  })

  it('случайные фразы: ни падений, ни пустых ответов', () => {
    // одно и то же зерно: сломается — сломается у всех одинаково
    let s = 20261231
    const next = () => {
      s ^= s << 13
      s ^= s >>> 17
      s ^= s << 5
      return (s >>> 0) / 4294967296
    }
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(next() * a.length)]
    const things = readFileSync('research/27-breakdown/batch13/nouns.txt', 'utf8')
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .flatMap((l) => (l.match(/^[^:]+: (.*)$/)?.[1] ?? '').split(',').map((x) => x.replace(/\[.*?\]/g, '').trim()))
      .filter(Boolean)
    const small = 'и в на с к по за от до из у о не ни нет а но или что как где когда чтобы если это мой мне меня я очень надо хочу могу пора блин ну опять срочно сегодня завтра утром вечером через час 10 минут два 25 1000 % № :) 😀 ... ??? ! — « » ( ) , . ; : / + помыть купить сделать позвонить написать убрать сил лень устал грустно'.split(' ')
    const phrase = () => Array.from({ length: 1 + Math.floor(next() * 8) }, () => pick(next() < 0.45 ? things : small)).join(' ')
    for (let i = 0; i < 700; i++) {
      const task = phrase()
      const got = answerWithoutModel({ task })
      if (got.kind === 'steps') expect(got.steps.filter((x) => !x.trim()), task).toEqual([])
      if (i % 3 === 0) expect(cat(task)?.text?.trim(), task).toBeTruthy()
    }
  })
})
