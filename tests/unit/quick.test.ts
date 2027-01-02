import { describe, expect, it, vi } from 'vitest'

/**
 * Быстрые выражения (lib/quick.ts, 01.01): правило собирается, только когда в тексте есть кусок, без которого оно сработать не может, а для
 * обычного текста — с коротким набором букв. Здесь каждое правило сайта сверяется с обычным RegExp на живых фразах: ответ обязан совпасть
 */
const rules = vi.hoisted(() => new Map<string, [string, string]>())
vi.mock('@/lib/quick', async (original) => {
  const real = await original<typeof import('@/lib/quick')>()
  const note = (source: string, flags = '') => rules.set(`/${source}/${flags}`, [source, flags])
  class Noted extends real.Quick {
    constructor(source: string, flags = '') {
      super(source, flags)
      note(source, flags)
    }
  }
  return { ...real, Quick: Noted, lazy: (source: string, flags = '') => new Noted(source, flags), lazyOf: (re: RegExp) => new Noted(re.source, re.flags) }
})
import { answerWithoutModel } from '@/lib/ai/agents/breakdown-base'
import { talkReply } from '@/lib/brain/answer'
import { lazy, needs, recall, shorter } from '@/lib/quick'
import { remindIn } from '@/lib/remind-ask'
import { GOLDEN } from '../fixtures/breakdown-golden'
import { TROUBLE } from '../fixtures/trouble'
import { URGENT_PHRASES } from '../fixtures/urgent'
import { WHEN } from '../fixtures/when'

const every = <T,>(list: readonly T[], n: number) => list.filter((_, i) => i % n === 0)
const ODD = [
  '', ' ', 'ПОМЫТЬ ПОСУДУ', 'Помыть\nпосуду\n\nи пол', 'помыть посуду 🐈 в 10:30', 'қазақ тілін үйрену', 'über die Brücke gehen', 'купити їжу коту', 'помыть «кружку» № 5 — срочно…',
  'e-mail: a@b.ru, +7 (999) 123-45-67', 'съесть 1½ яблока', '10² шагов', '２０ минут', 'é́то ударе́ние', 'взломать аккаунт', 'подделать справку', 'в пятницу в 10', 'через пол часа', 'ноль‑ноль', '👨‍👩‍👧 день рождения', '\u200bпозвонить маме',
]
const phrases = [...ODD, ...every(GOLDEN.map(([t]) => t), 2), ...every(Object.values(TROUBLE).flat(), 9), ...every(Object.values(URGENT_PHRASES).flat(), 9), ...every(WHEN.trim().split('\n').map((l) => `позвонить маме ${l.split(' | ')[0]}`), 3)]

describe('быстрые выражения отвечают так же, как обычные', () => {
  it('каждое правило сайта — на живых фразах и на необычных буквах', () => {
    // правила записываются при первом вопросе
    for (const task of ['помыть посуду', 'разукрасить лоб', 'взять лыжи напрокат', 'позвонить завтра маме', 'меня сократили, надо встать на биржу']) {
      answerWithoutModel({ task })
      talkReply({ said: task, turns: [], now: Date.UTC(2027, 0, 1, 12), tz: 180 })
      remindIn(task)
    }
    expect(rules.size).toBeGreaterThan(900)
    const wrong: string[] = []
    for (const [name, [source, flags]] of rules) {
      const real = new RegExp(source, flags)
      const quick = lazy(source, flags)
      for (const text of phrases) {
        const same =
          JSON.stringify(text.match(real)) === JSON.stringify(text.match(quick)) &&
          text.replace(real, '<$&>') === text.replace(quick, '<$&>') &&
          real.test(text) === quick.test(text) &&
          real.lastIndex === quick.lastIndex
        if (!same) wrong.push(`${name.slice(0, 90)} ← «${text}»`)
      }
    }
    expect(wrong).toEqual([])
  }, 120_000)

  it('флаги g, y и вызовы по кругу: lastIndex, matchAll, split, функция в replace', () => {
    for (const [source, flags] of [['(\\p{L}+)\\s+(\\d+)', 'giu'], ['кот', 'g'], ['кот', 'y'], ['\\s*[,;]\\s*', 'u'], ['(а|б)?в', 'gi']] as const) {
      const real = new RegExp(source, flags)
      const quick = lazy(source, flags)
      for (const text of ['кот 5, кот 7; собака 10', 'кот', 'Собака', 'ав бв в', 'қазақ 5']) {
        for (let i = 0; i < 4; i++) {
          expect(quick.exec(text)?.[0], `${source} ${text}`).toBe(real.exec(text)?.[0])
          expect(quick.lastIndex).toBe(real.lastIndex)
        }
        expect(text.split(quick)).toEqual(text.split(real))
        expect(text.search(quick)).toBe(text.search(real))
        if (flags.includes('g')) expect([...text.matchAll(quick)].map((m) => [m.index, ...m])).toEqual([...text.matchAll(real)].map((m) => [m.index, ...m]))
        expect(text.replace(quick, (m, a) => `${m}|${a}`)).toBe(text.replace(real, (m, a) => `${m}|${a}`))
      }
    }
  })

  it('какие куски обязаны быть в тексте', () => {
    expect(needs('взлом(?:ать|аю)\\s+аккаунт')).toEqual(['аккаунт'])
    expect(needs('(?:кош|соба)к[ауи]')).toEqual(['кошка', 'кошку', 'кошки', 'собака', 'собаку', 'собаки'])
    expect(needs('Взломать', 'i')).toEqual(['взломать'])
    // чего угодно может не быть, отрицание ничего не обещает, обратные ссылки не читаем
    expect(needs('\\p{L}*')).toBeNull()
    expect(needs('(?:кот)?')).toBeNull()
    expect(needs('(?!кот)')).toBeNull()
    expect(needs('(кот)\\1')).toEqual(['кот'])
    expect(needs('\\u043a')).toBeNull()
    expect(needs('кот|.')).toBeNull()
  })

  it('об одном и том же тексте не думаем дважды, а забыли — думаем заново', () => {
    const asked: string[] = []
    const size = recall((t) => (asked.push(t), t.length || null))
    expect([size('кот'), size(''), size('кот'), size('')]).toEqual([3, null, 3, null])
    expect(asked).toEqual(['кот', ''])
    for (let i = 0; i < 300; i++) expect(size('а'.repeat(i + 4))).toBe(i + 4)
    expect(size('кот')).toBe(3)
    expect(asked.filter((t) => t === 'кот')).toHaveLength(2)
  })

  it('короткий набор букв: только целиком \\p{L} и \\p{N}', () => {
    expect(shorter('(?<!\\p{L})кот[\\p{L}\\p{N}-]*\\p{Lu}\\[\\p{L}]')).toBe('(?<![а-яёА-ЯЁa-zA-Z])кот[а-яёА-ЯЁa-zA-Z0-9-]*\\p{Lu}\\[[а-яёА-ЯЁa-zA-Z]]')
  })
})
