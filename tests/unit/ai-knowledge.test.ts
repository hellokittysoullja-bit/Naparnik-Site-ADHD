import { describe, expect, it } from 'vitest'
import { KNOWLEDGE } from '@/lib/ai/knowledge/catalog'
import { renderKnowledge, selectKnowledge } from '@/lib/ai/knowledge/select'
import type { KnowledgeCard } from '@/lib/ai/knowledge/types'
import { assemble } from '@/lib/ai/prompt/assemble'

// карточки-образцы для проверки механизма (настоящий каталог — content/cat/knowledge)
const card = (id: string, cues: string[], strength: 1 | 2 | 3): KnowledgeCard => ({ id, title: id, cues, text: `текст ${id}`, strength })
const SAMPLE = [card('A', ['начать', 'не могу'], 2), card('B', ['не могу'], 3), card('C', ['уборк'], 1)]

describe('слой знаний (Hermes skills: индекс + загрузка по требованию)', () => {
  it('включены ровно карточки, проверенные на живой модели (09.12, research/33-adhd-agent-science/cards-verdict.md)', () => {
    expect(KNOWLEDGE.map((c) => c.id).sort()).toEqual(
      ['CP108', 'CP110', 'CP36', 'CP51', 'ID17', 'ID28', 'PK26', 'Q20', 'RT70', 'RT89', 'SS01', 'SS14', 'SS25', 'SS26', 'SS27', 'SS28', 'ST67'].sort(),
    )
    // болтовня не получает ничего — ни одного лишнего токена
    // ревью 09.12, раунд 2: сигнал «чем» (из «дольше, чем») ловил «чемодан» и «а ты чем занят?»
    for (const t of ['привет', 'ок', 'спасибо, котик', 'как дела?', 'пойду спать', 'сделал первый шаг!', 'чем заняться сегодня?', 'а ты чем занят?', 'чемодан не собран, завтра улетаю', 'я на чемпионате']) {
      expect(renderKnowledge(selectKnowledge(KNOWLEDGE, [t]))).toBeUndefined()
    }
  })
  it('отбор: больше совпадений → выше; при равенстве — сильнее доказательства; не больше двух', () => {
    expect(selectKnowledge(SAMPLE, ['Не могу НАЧАТЬ отчёт']).map((c) => c.id)).toEqual(['A', 'B'])
    expect(selectKnowledge(SAMPLE, ['не могу']).map((c) => c.id)).toEqual(['B', 'A'])
    expect(selectKnowledge(SAMPLE, ['привет'])).toEqual([])
  })
  it('знания идут сообщением перед последней репликой, не в систему', () => {
    const k = renderKnowledge(selectKnowledge(SAMPLE, ['уборка']))!
    const r = assemble({ taskSystem: 'X', knowledge: k, situation: 'S', conversation: [{ role: 'user', content: 'уборка' }] })
    expect(r.instructions).not.toContain('текст C')
    expect(r.messages.map((m) => m.content)).toEqual([k, 'S', 'уборка'])
  })
})
