import { describe, expect, it } from 'vitest'
import { talkReply } from '@/lib/brain/answer'
import type { Turn } from '@/lib/brain/types'
import { BRAIN_TALKS } from '../fixtures/brain-talks'

/**
 * Разговоры (31.12). Судья нашёл плохую реплику в каждом из тридцати: вопрос посреди дела кот глушил шаблоном «учту,
 * держимся за шаг», а «отбой» уговаривал. Вопрос посреди дела — это вопрос: ответить, потом одно слово о деле
 */
const NOW = Date.parse('2026-12-31T11:20:00Z')
const LOST = new Set(['lost', 'listen', 'guess', 'same'])
const EMPTY = /никуда не делось|держимся за шаг|часть той же истории|не до конца|мимо смысла/iu

function played(lines: readonly string[]) {
  const turns: Turn[] = []
  return lines.map((said) => {
    const r = talkReply({ said, turns, now: NOW, tz: 180, memo: null, where: { place: 'site', calls: false } })!
    turns.push({ who: 'user', text: said }, { who: 'cat', text: r.text })
    return r
  })
}

describe('разговор по нескольку реплик', () => {
  for (const talk of BRAIN_TALKS) {
    it(talk[0][0], () => {
      const replies = played(talk.map(([said]) => said))
      const wrong = replies.flatMap((r, i) => {
        const [said, want, mark = ''] = talk[i]
        const out: string[] = []
        if (want && !new RegExp(want, 'iu').test(`${r.text} ${r.startStep ?? ''}`)) out.push(`нет «${want}»`)
        if (LOST.has(r.key ?? '') || EMPTY.test(r.text)) out.push('не понял')
        if (mark.includes('!') && (r.kind === 'deal' || r.kind === 'deals')) out.push('вопрос стал новым делом')
        return out.length ? [`${said} → ${r.text} {${r.kind}:${r.key ?? ''}} — ${out.join(', ')}`] : []
      })
      expect(wrong).toEqual([])
    })
  }
})
