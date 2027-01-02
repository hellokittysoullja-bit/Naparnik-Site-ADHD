import { describe, expect, it } from 'vitest'
import { talkReply } from '@/lib/brain/answer'
import { INSIDE } from '@/lib/brain/inside.generated'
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

/**
 * Чувство посреди дела (02.01, живой сайт без нейросети): «мне сегодня грустно» после отчёта отвечало «Скучно, согласен.
 * Музыку погромче», «ничего не радует» — «Предупреди до срока», «я плачу» — про поминки. Проверяются все виды дел сразу:
 * строка, которой хватает одного «не» или «нет», ловит чужое в любом из них
 */
describe('чувство посреди дела', () => {
  const DEEDS = [...new Set([...INSIDE.filter((line) => line[0] === 'd').map((line) => line.slice(1)), 'Написать отчёт', 'Написать курсовую', 'Помыть посуду'])]
  const SAD = /под бок|Переезд \*тяжёлый\*/u
  const FEELINGS: readonly [string, RegExp][] = [
    ['мне сегодня грустно', SAD],
    ['печально как-то', SAD],
    ['тоскливо', SAD],
    ['мне плохо', SAD],
    ['хочется плакать', SAD],
    ['я плачу', /^Плачь, это \*можно\*/u],
    ['мне обидно', /^\*Обидно\*/u],
    ['мне одиноко', /^Я \*рядом\*/u],
    ['ничего не радует', /недель/u],
    ['нет настроения', /^Настроение/u],
  ]
  for (const [said, want] of FEELINGS) {
    it(said, () => {
      expect(DEEDS.length).toBeGreaterThan(15)
      const told = DEEDS.map((deed) => [deed, played([deed, said])[1].text])
      expect(told.filter(([, text]) => !want.test(text))).toEqual([])
      // человеку плохо — о деле не напоминают. «Переезд тяжёлый» — ответ о самом деле
      if (said !== 'нет настроения') expect(told.filter(([, text]) => text.includes('И обратно') && !text.includes('Переезд'))).toEqual([])
    })
  }
})

/**
 * «Не могу начать писать отчёт» посреди посуды (02.01): кот отвечал «собрать всю грязную посуду», хотя названо другое дело.
 * Своё дело другими словами или его первый шаг — не другое: «не могу взяться за уборку» у «Убраться дома»
 */
describe('«не могу начать …» посреди другого дела', () => {
  const OTHER: readonly [string, string, string][] = [
    ['помыть посуду', 'не могу начать писать отчёт', 'отчёт'],
    ['помыть посуду', 'никак не начну готовиться к экзамену', 'экзамен'],
    ['надо записаться к врачу', 'не могу взяться за уборку', 'уборк'],
    ['написать курсовую', 'не могу заставить себя помыть посуду', 'посуду'],
    ['убраться дома', 'не могу начать письмо клиенту', 'письмо'],
    ['мне грустно', 'не могу начать писать отчёт', 'отчёт'],
  ]
  for (const [first, said, about] of OTHER) {
    it(`${first} → ${said}`, () => {
      const [was, now] = played([first, said])
      expect(now.kind, now.text).toBe('deal')
      expect(now.deal?.toLowerCase()).toContain(about)
      if (was.deal) expect(now.text).toContain(`А «${was.deal[0].toLowerCase()}${was.deal.slice(1)}» я придержу`)
    })
  }
  const SAME: readonly [string, string][] = [
    ['помыть посуду', 'не могу начать мыть посуду'],
    ['помыть посуду', 'не могу начать мыть'],
    ['убраться дома', 'не могу взяться за уборку'],
    ['убраться дома', 'не могу начать мыть полы'],
    ['написать курсовую', 'не могу заставить себя открыть файл'],
    ['написать курсовую', 'не могу сесть за введение'],
    ['сделать зарядку', 'не могу заставить себя встать'],
  ]
  for (const [first, said] of SAME) {
    it(`${first} → ${said}: о том же`, () => {
      const now = played([first, said])[1]
      expect(now.text).not.toContain('придержу')
      expect(now.kind, now.text).not.toBe('deal')
    })
  }
})
