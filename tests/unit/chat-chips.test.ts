import { describe, expect, it } from 'vitest'
import { buildSuggestions } from '@/lib/chat-chips'
import { scriptedReply, type ScriptedReply } from '@/lib/scripted-companion'
import type { MemoryContext } from '@/lib/memory'

const plan = { task: 'Курсовая по логистике', firstStep: 'Открыть файл с черновиком курсовой', forDate: '2026-12-29' }
const memory = (daysAway: number | null, totalStarts: number, withPlan: boolean) =>
  ({ plan: withPlan ? plan : null, recentFinds: [], patterns: { totalStarts, daysAway } }) as unknown as MemoryContext

/** Запасной ответ случаен: берём все варианты ветки, а не один */
const replies = (text: string, m: MemoryContext | null, hour: number): ScriptedReply[] => Array.from({ length: 40 }, () => scriptedReply(text, m, hour))
const TASK_CARD = /Окей, «|Принял: «|», принял|Так, «|хороший зверь|Если за этим есть дело|Не уверен, что понял|назови \*одно дело\*, остальное/

describe('готовые ответы переписки без ИИ', () => {
  it('ни один не становится «делом»: у каждого своя ветка', () => {
    for (const days of [null, 1, 30])
      for (const starts of [0, 9])
        for (const p of [false, true])
          for (const hour of [2, 9, 14, 21]) {
            const m = memory(days, starts, p)
            for (const chip of buildSuggestions(m, hour))
              for (const r of replies(chip, m, hour)) {
                expect(r.text, chip).not.toMatch(TASK_CARD)
                expect(r.deal, chip).toBeUndefined()
                // кнопка «Начинаю» — только у просьбы начать, и шаг в ней настоящий
                if (r.startStep) expect(chip).toMatch(/^Поехали: |^Не могу заставить/)
                if (r.startStep && p) expect(r.startStep).toBe(plan.firstStep)
              }
          }
  })
  it('«Меня не было, начнём заново» — встреча и вопрос, и прежняя подпись чипа тоже', () => {
    for (const t of ['Меня не было, начнём заново', 'Меня не было — начнём заново', 'я вернулся'])
      for (const r of replies(t, memory(21, 9, false), 14)) {
        expect(r.startStep, t).toBeUndefined()
        expect(r.text, t).toMatch(/возвращением|видеть|это ты/)
      }
  })
})

/** №53: без ИИ любая фраза от двух слов становилась карточкой «Начинаю» */
describe('боль и разговор — не задача', () => {
  const PAIN = [
    'всё бесполезно', 'Все бесполезно', 'я лежу', 'лежу и смотрю в потолок', 'ничего не сделал', 'сегодня ничего не сделала', 'я ничтожество',
    'мне так плохо', 'просто тяжело сегодня', 'всё достало', 'мама опять ругалась', 'всё как-то не так', 'никому я не нужна', 'голова болит',
    'не могу уснуть', 'не хочу никого видеть', 'хочется плакать', 'меня травят в школе', 'учёба задолбала',
  ]
  it.each(PAIN)('«%s» — без карточки «Начинаю»', (t) => {
    for (const r of replies(t, memory(1, 9, false), 14)) {
      expect(r.startStep, t).toBeUndefined()
      expect(r.text, t).not.toMatch(/Принял: «|хороший зверь|нажать кнопку/)
    }
  })
  it.each(['меня бросил парень', 'умер кот', 'у меня умерла бабушка', 'завалила экзамен', 'меня уволили', 'поссорилась с мамой', 'завтра похороны'])(
    '«%s» — слова о беде, а не «это просто данные»',
    (t) => {
      for (const r of replies(t, memory(1, 9, true), 14)) {
        expect(r.startStep, t).toBeUndefined()
        expect(r.text, t).toMatch(/правда тяжело|Мне жаль/)
      }
    },
  )
  it.each(['сегодня дождь', 'я дома', 'смотрю сериал', 'мне 25 лет', 'живу с родителями', 'он мне показал', 'мама сказала нет', 'мне надо с кем-то поговорить'])(
    '«%s» — просто разговор: без карточки',
    (t) => {
      for (const r of replies(t, null, 14)) expect(r.startStep, t).toBeUndefined()
    },
  )
  it('беда и дело вместе: сначала слова о беде, карточка есть, но не торопит', () => {
    for (const r of replies('умерла бабушка, надо организовать похороны', null, 14)) {
      expect(r.text).toMatch(/Это правда тяжело/)
      expect(r.deal).toBe('организовать похороны')
    }
  })
  it('дело рядом с усталостью и дело без глагола по-прежнему получают карточку', () => {
    for (const t of ['надо дописать отчёт', 'отчёт по продажам', 'помыть окна', 'вынести мусор', 'записаться к врачу', 'резюме для вакансии', 'испечь пирог', 'устал, но надо доделать отчёт', 'я так устала, а ещё посуда'])
      for (const r of replies(t, null, 14)) {
        expect(r.startStep, t).toBeTruthy()
        expect(r.deal, t).toBeTruthy()
      }
  })
  it('шаг подходит к делу: «мама сказала…» — не про спортзал', () => {
    expect(scriptedReply('мама сказала выучить стих', null, 14).startStep).toBe('открыть материал на любой странице')
    expect(scriptedReply('сходить в зал', null, 14).startStep).toBe('просто переодеться в форму')
  })
})

describe('беда без ИИ — слова и номер, ни карточки, ни времени', () => {
  it.each([
    ['не хочу жить', '112'],
    ['вызвать скорую', '103'],
    ['надо вызвать скорую бабушке', '103'],
    ['у нас пожар', '101'],
    ['пахнет газом', '104'],
    ['меня бьёт муж', '102'],
    ['у нас ребёнок пропал', '112'],
  ])('«%s» → %s', (t, n) => {
    const r = scriptedReply(t, memory(1, 9, true), 14)
    expect(r.startStep).toBeUndefined()
    expect(r.text).toContain(n)
  })
})
