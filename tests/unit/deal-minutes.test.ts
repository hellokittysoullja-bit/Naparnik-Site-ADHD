import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { calibratePlan } from '@/lib/ai/agents/step-time'

/**
 * Что написано в файлах дел, то человек и видит (02.01). Приложение сжимает руки и не трогает ожидание, а tools/stored.mts кладёт в базу
 * минуты с обратной поправкой. Пока ожидание угадывали по первому слову шага, «закрыть окна на сутки» становились двумя сутками.
 */
const DIR = 'research/27-breakdown/live-01-01/plans'
const key = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim()
const plans = GOBLIN_PLANS as Record<string, string[]>

describe('минуты готовых дел', () => {
  const real = new Map(Object.keys(plans).map((k) => [key(k), k]))
  const deals = ['deals', 'deals-top', 'deals-freq', 'deals-rows'].flatMap((f) =>
    readFileSync(`${DIR}/${f}.txt`, 'utf8').split('\n').flatMap((l) => {
      const m = /^= ([^|:]+?)(?: \|[^:]*)?: (.+)$/.exec(l)
      return m ? [{ title: m[1], mins: m[2].split(';').map((s) => +/(\d+)\s*$/.exec(s.trim())![1]) }] : []
    }),
  )
  test('дел в файлах столько, сколько переписано руками', () => expect(deals.length).toBeGreaterThan(5000))
  test('шаг виден ровно с тем временем, которое написано', () => {
    let steps = 0
    const off: string[] = []
    for (const { title, mins } of deals) {
      const t = real.get(key(title))
      expect(t, title).toBeDefined()
      const seen = calibratePlan(plans[t!], GOBLIN_MINUTES[t!])
      mins.forEach((m, i) => {
        steps++
        // сетка красивых чисел: 33 встаёт в 30, у дел на сутки — ближайшее деление
        if (Math.abs(m - seen[i]) > Math.max(1, m * 0.15)) off.push(`${t}: ${plans[t!][i]} — ${m}, видно ${seen[i]}`)
      })
    }
    expect(off.length / steps, off.slice(0, 20).join('\n')).toBeLessThan(0.005)
  })
})
