import { describe, expect, it } from 'vitest'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { talkReply } from '@/lib/brain/answer'
import { ANSWERS } from '@/lib/brain/answers.generated'
import { APP_QUESTIONS, NOT_APP } from '../fixtures/brain-app'

/**
 * Вопросы о самом приложении (31.12, второй круг). Судья: 31 плохой ответ из 75, и в 16 случаях верная карточка была, её
 * не нашли. Теперь у карточек есть ключи; здесь проверяется, что они находят своё и не хватают чужое
 */
const now = Date.parse('2026-12-31T11:20:00Z')
const ask = (said: string) => talkReply({ said, turns: [], now, tz: 180, memo: null, where: { place: 'site', calls: false } })!

describe('вопросы о приложении', () => {
  it.each(APP_QUESTIONS)('«%s» → %s', (said, want) => {
    const r = ask(said)
    expect(want.split(' '), `${r.kind}: ${r.text}`).toContain(r.key)
  })

  it('вопросы о жизни теми же словами в карточки о приложении не попадают', () => {
    expect(NOT_APP.filter((x) => ask(x).kind === 'app')).toEqual([])
  })

  it('живая формулировка карточки находит свою карточку', () => {
    // беда, срочное, «напомни», дата и разговор раньше карточки: у них ответ о том же, но точнее
    const other = new Set(['care', 'urgent', 'remind', 'date', 'fact', 'chat'])
    const lost = ANSWERS.filter((c) => c.part === 'app').flatMap((c) => c.ask.flatMap((a) => {
      const r = ask(a)
      return r.key === c.id || other.has(r.kind) ? [] : [`${c.id} ← «${a}» → ${r.kind}:${r.key}`]
    }))
    expect(lost).toEqual([])
  })

  it('«как» и любое дело из базы — это о деле, а не о приложении', () => {
    // дела, которые и правда живут на этих экранах: поставить таймер, напоминание, почистить кеш
    const ours = /таймер|напомина|уведомлен|кеш|кэш|статистик|расписани|план|перерыв|аккаунт|сайт|приложени|виджет|поддержк|багрепорт|файл|фото|данные|шаблон|задач|мысл|беспокоить|тест|программ|пароль|обои|заметк|паузу|памят/iu
    const wrong = Object.keys(GOBLIN_PLANS)
      .filter((t, i) => i % 9 === 0 && !ours.test(t))
      .filter((t) => ask(`как ${t[0].toLowerCase()}${t.slice(1)}`).kind === 'app')
    expect(wrong).toEqual([])
  }, 60_000)
})
