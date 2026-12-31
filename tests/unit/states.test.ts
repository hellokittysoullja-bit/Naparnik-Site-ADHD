import { describe, expect, it } from 'vitest'
import { answerWithoutModel, knownPlan } from '@/lib/ai/agents/breakdown-base'
import { careOf } from '@/lib/care'

/**
 * Что случилось с вещью вместо дела (31.12, lib/ai/agents/states.ts): «волосы отросли» — подстричься, «батарейка села» — поменять.
 * Раньше такие фразы получали «Записать одной строкой, что случилось», а «молния на куртке разошлась» — слова о расставании.
 */
const SAME: Readonly<Record<string, readonly string[]>> = {
  'подстричься': ['волосы отросли', 'опять оброс, волосы лезут в глаза'],
  'подстричь ногти': ['ногти отросли'],
  'починить кран': ['кран капает на кухне', 'течёт кран'],
  'починить бачок': ['бачок течет'],
  'пришить пуговицу': ['пуговица оторвалась', 'отлетела пуговица'],
  'починить молнию': ['молния на куртке разошлась', 'разошлась молния'],
  'зашить штаны': ['штаны порвались'],
  'вынести мусор': ['мусор воняет', 'мусорка переполнена'],
  'полить цветы': ['цветы вянут', 'цветы засохли'],
  'поменять батарейку': ['батарейка села'],
  'поменять лампочку': ['лампочка перегорела', 'свет не горит'],
  'поменять постельное белье': ['постель несвежая'],
  'вычесать собаку': ['собака линяет'],
  'почистить обувь': ['обувь воняет'],
  'приклеить плитку': ['плитка отвалилась'],
  'наточить ножи': ['ножи тупые', 'ножи не режут'],
}

describe('состояние вещи — это дело', () => {
  for (const [deed, said] of Object.entries(SAME))
    it(`${said.join(', ')} → ${deed}`, () => {
      const steps = knownPlan(deed)?.steps
      expect(steps, deed).toBeTruthy()
      for (const s of said) expect(knownPlan(s)?.steps, s).toEqual(steps)
    })

  it('название дела остаётся словами человека', () => {
    const r = answerWithoutModel({ task: 'волосы отросли' })
    expect(r.kind === 'steps' && r.title).toBe('Волосы отросли')
  })

  it('разошлась молния — не расставание, а «мы разошлись» — оно', () => {
    for (const s of ['молния на куртке разошлась', 'разошлась молния', 'шов на штанах разошелся']) {
      expect(careOf(s), s).toBeNull()
      expect(answerWithoutModel({ task: s }).kind, s).toBe('steps')
    }
    for (const s of ['мы разошлись', 'разошлась с мужем', 'расстались с парнем']) expect(answerWithoutModel({ task: s }).kind, s).toBe('care')
  })

  it('машина не заводится — она стоит: никакой обочины', () => {
    const r = answerWithoutModel({ task: 'машина не заводится' })
    expect(r.kind === 'steps' && r.steps.join(' ')).not.toMatch(/обочин|знак авар/)
    const stopped = answerWithoutModel({ task: 'заглохла машина' })
    expect(stopped.kind === 'steps' && stopped.steps.join(' ')).toMatch(/обочин/)
  })
})
