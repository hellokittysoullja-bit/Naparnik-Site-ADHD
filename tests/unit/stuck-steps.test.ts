import { describe, expect, it } from 'vitest'
import { stuckStep, type StuckKind } from '@/lib/stuck-steps'
import { breakable } from '@/lib/break-task'

/** «Не могу начать» (№28, 64): слова «Дело» вместо дела в шаге не бывает ни при какой комбинации ответов */
const KINDS: StuckKind[] = ['fear', 'unclear', 'tired', 'bored', 'big']
const WORDS = ['', '  ', 'курсовая', 'Hh', 'ок', '...', 'введение', 'дело', 'д'.repeat(500)]
const TASKS = ['', ' ', 'Курсовая', 'х', 'Собрать все документы на визу, сделать фото, заполнить анкету и записаться в визовый центр до пятницы']

describe('шаг «Не могу начать»', () => {
  it('без дела — целая фраза, с делом — его слова; заглушки «Дело:» нет', () => {
    for (const kind of KINDS)
      for (const task of TASKS)
        for (const word of WORDS) {
          const s = stuckStep(kind, task, word)
          const about = `${kind} / ${task} / ${word.slice(0, 12)}`
          expect(s.text.trim().length, about).toBeGreaterThan(2)
          if (word !== 'дело') expect(s.text, about).not.toMatch(/^дело(:|$)/i)
          expect(s.text, about).not.toMatch(/undefined|null|: $/)
          expect(s.minutes, about).toBeGreaterThanOrEqual(5)
          // разломать можно только то, что правда можно разломать
          if (s.go === 'break') expect(breakable(s.text), about).toBe(true)
        }
  })
  it('без дела «непонятно» кончается просьбой назвать его, а не разбивкой пустоты', () => {
    expect(stuckStep('unclear', '')).toMatchObject({ go: 'name' })
    expect(stuckStep('unclear', '', 'х')).toMatchObject({ go: 'name' })
    expect(stuckStep('unclear', '', 'курсовая')).toEqual({ text: 'Курсовая', minutes: 15, go: 'break' })
    expect(stuckStep('unclear', 'Диплом', 'что угодно')).toMatchObject({ text: 'Диплом', go: 'break' })
  })
  it('длинное дело сокращается по слову, а окончание шага остаётся', () => {
    const s = stuckStep('fear', TASKS[4])
    expect(s.text).toMatch(/…: 5 минут нарочно криво$/)
    expect(s.text.length).toBeLessThan(120)
  })
  it('кусок, который назвал сам человек, — это и есть шаг, целиком', () => {
    const long = 'открыть файл и найти место, где я остановился, а потом дописать одну фразу про методы исследования и сохранить'
    expect(stuckStep('big', 'Диплом', long).text).toBe(long.charAt(0).toUpperCase() + long.slice(1))
  })
})
