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
          expect(s.text, about).not.toMatch(/^дело(:|$)/i)
          expect(s.text, about).not.toMatch(/undefined|null|: $/)
          expect(s.minutes, about).toBeGreaterThanOrEqual(1)
          // все слова о деле — в начале, подход к нему — после двоеточия: по этому началу дело узнаёт свой шаг
          if (s.go === 'start' && task.trim().length > 2 && word.length < 100) expect(s.text, about).toMatch(/: /)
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
  it('«нет сил» — одна минута, и подходит любому делу (30.12: «Помыть посуду: просто открыть и посмотреть», 5 минут)', () => {
    expect(stuckStep('tired', 'Помыть посуду')).toEqual({ text: 'Помыть посуду: только одна минута', minutes: 1, go: 'start' })
    expect(stuckStep('tired', '')).toMatchObject({ minutes: 1 })
  })
  it('кусок, который назвал сам человек, — это и есть шаг, целиком', () => {
    expect(stuckStep('big', '', 'открыть файл').text).toBe('Открыть файл')
    expect(stuckStep('big', 'Диплом', 'открыть файл').text).toBe('Диплом: открыть файл')
    // куска нет — не «Диплом» целиком: «Сделал» отметил бы весь диплом за пять минут
    expect(stuckStep('big', 'Диплом').text).toBe('Диплом: первые 5 минут')
    const long = 'открыть файл и найти место, где я остановился, а потом дописать одну фразу про методы исследования и сохранить'
    expect(stuckStep('big', 'Диплом', long).text).toBe(`Диплом: ${long}`)
    // не помещается вместе с названием — остаются слова человека, все до одного
    const longer = `${long}, `.repeat(3).trim()
    expect(stuckStep('big', 'Диплом', longer).text).toBe(longer.charAt(0).toUpperCase() + longer.slice(1))
  })
})
