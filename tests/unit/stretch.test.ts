import { describe, expect, it } from 'vitest'
import { answerWithoutModel, knownPlan } from '@/lib/ai/agents/breakdown-base'
import { careOf } from '@/lib/care'
import { even, unstretch } from '@/lib/stretch'

describe('растянутые слова и слова по буквам (31.12)', () => {
  it('становятся обычными, а свои тройные буквы остаются', () => {
    expect(unstretch('купиииить молокооо')).toBe('купить молоко')
    expect(unstretch('ПОМЫЫЫЫТЬ ПОЛЫЫЫ!!!')).toBe('ПОМЫТЬ ПОЛЫ!!!')
    expect(unstretch('п о л и т ь   ц в е т ы')).toBe('полить цветы')
    for (const t of ['реферат про СССР', 'зарегистрировать ООО', 'ааа', 'длинношеее животное', 'я и ты', 'сдать А и Б', 'купить хлеб\nпомыть пол', 'www.site.ru']) expect(unstretch(t), t).toBe(t)
    expect(even('ссора, касса, длинная')).toBe('ссора, касса, длинная')
  })
  it('база отвечает на них как на обычные', () => {
    for (const [said, title] of [['купиииить молокооо', 'Купить молоко'], ['помыыыть посудууу', 'Помыть посуду'], ['п о л и т ь   ц в е т ы', 'Полить цветы'], ['ааа диплооом', 'Диплом'], ['ремоооонт', 'Ремонт']]) {
      expect(knownPlan(said)?.title, said).toBe(title)
      expect(answerWithoutModel({ task: said }), said).toMatchObject({ kind: 'steps', source: 'library' })
    }
  })
  it('беда узнаётся и так', () => {
    for (const [said, key] of [['сердцеее болииит оченььь', '103'], ['не могу дышатььь', '103'], ['хочу умеретьььь', 'life'], ['вызвать скоруууую', '103']] as const) expect(careOf(said)?.key, said).toBe(key)
    expect(careOf('ураааа, купилаааа платьеее')).toBeNull()
  })
})

it('просьба о спасении без знаков — помощь, а просьба помочь с делом — нет (31.12)', () => {
  for (const t of ['помогите мне плохо', 'мне плохо помогите', 'помогите мне плохооо']) expect(careOf(t)?.key, t).toBe('life')
  for (const t of ['помоги мне начать', 'мне плохо даётся математика помоги', 'помогите мне с плохой оценкой']) expect(careOf(t), t).toBeNull()
})
