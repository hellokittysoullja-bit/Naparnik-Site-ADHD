import { describe, expect, it } from 'vitest'
import { talkReply } from '@/lib/brain/answer'
import { BRAIN_PHRASES } from '../fixtures/brain-phrases'

/**
 * Второй круг «мозга» (31.12): классы ошибок, которые нашёл независимый судья. Проверяем не точные слова, а смысл:
 * обязательное слово ответа, что вопрос не стал делом с таймером и что на ясной фразе нет «не понял»
 */
const NOW = Date.parse('2026-12-31T11:20:00Z')
const say = (said: string) => talkReply({ said, turns: [], now: NOW, tz: 180, memo: null, where: { place: 'site', calls: false } })!
const NOT_HEARD = /не понял\*?\.|не до конца|мимо смысла|скажи другими словами|чего хочется: начать, спросить или поболтать/iu
const DEAL = new Set(['deal', 'deals', 'step'])

/** классы, которые уже исправлены: остальные добавляются по мере работы */
const DONE = new Set([1, 2, 5])

export function problems([, said, want, marks]: (typeof BRAIN_PHRASES)[number]): string[] {
  const r = say(said)
  const out: string[] = []
  if (want && !new RegExp(want, 'iu').test(`${r.text} ${r.startStep ?? ''}`)) out.push(`нет «${want}»`)
  if (marks.includes('q') && DEAL.has(r.kind)) out.push('дело вместо ответа')
  if (marks.includes('d') && !r.startStep && !DEAL.has(r.kind)) out.push('нет шага')
  if (marks.includes('k') && (NOT_HEARD.test(r.text) || r.key === 'lost' || r.key === 'listen' || r.key === 'guess')) out.push('не понял')
  return out.length ? [`${said} → ${r.text} {${r.kind}:${r.key ?? ''}} — ${out.join(', ')}`] : []
}

describe('свои фразы второго круга', () => {
  const NAMES: Record<number, string> = { 1: 'не цепляется за одно слово', 2: 'понимает намерение, а не готовую фразу', 3: 'вопрос и просьба написать — не дело с таймером', 4: 'дело с подробностями и чувством', 5: 'счёт и календарь', 6: 'факты из вывода судьи', 8: 'знания' }
  for (const cls of Object.keys(NAMES).map(Number).filter((c) => DONE.has(c))) {
    it(NAMES[cls], () => {
      const rows = BRAIN_PHRASES.filter((r) => r[0] === cls)
      expect(rows.length).toBeGreaterThan(5)
      expect(rows.flatMap(problems)).toEqual([])
    })
  }
})
