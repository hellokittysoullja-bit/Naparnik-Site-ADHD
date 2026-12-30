import { breakable, nameless } from './break-task'
import { trimLabel } from './utils'

/**
 * Шаги «Не могу начать» (29.12, №28, 64). С названным делом — «дело: окончание», как было. Без дела шаг написан целой
 * фразой: раньше вместо дела стояло слово «Дело» («Дело: 5 минут нарочно криво»), кот запускал на него таймер и даже
 * разламывал само слово. Разломать можно только названное дело, поэтому без него «непонятно» кончается просьбой назвать.
 */
export type StuckKind = 'fear' | 'unclear' | 'tired' | 'bored' | 'big'
/** `go` — чем шаг кончается: сразу старт, разбивка дела или пустой Фокус, где кот просит назвать дело */
export type StuckStep = { text: string; minutes: number; go: 'start' | 'break' | 'name' }

/** название дела внутри шага: длинное — до слова и «…», чтобы окончание («нарочно криво») не ушло за край адреса */
const IN_STEP = 80

/** «х», «...» и «дело» делом не считаются (то же правило, что у разбивки): шаг тогда — целая фраза */
const isDeal = (t: string) => breakable(t) && !nameless(t)

export function stuckStep(kind: StuckKind, task: string, word = ''): StuckStep {
  const deal = isDeal(task) ? task.trim() : ''
  const said = word.trim()
  // слова человека, как в «Делах» и на полене: только первая буква заглавная
  const own = said.charAt(0).toUpperCase() + said.slice(1)
  const short = trimLabel(deal, IN_STEP)
  const start = (tail: string, whole: string, minutes: number): StuckStep => ({ text: deal ? `${short}: ${tail}` : whole, minutes, go: 'start' })
  switch (kind) {
    case 'fear':
      return start('5 минут нарочно криво', 'Сделать первый кусок нарочно криво', 5)
    case 'unclear': {
      const named = deal || (isDeal(own) ? own : '')
      return named
        ? { text: named, minutes: 15, go: 'break' }
        : { text: 'Напиши, что висит, хотя бы парой слов', minutes: 15, go: 'name' }
    }
    case 'tired':
      return start('просто открыть и посмотреть', 'Открыть то, что откладывается, и просто посмотреть', 5)
    case 'bored':
      return start('15 минут и стоп', '15 минут того, что откладывается, и стоп', 15)
    case 'big':
      // кусок назвал сам человек — это и есть шаг
      return { text: (isDeal(own) && own) || deal || 'Первые 5 минут того, что откладывается', minutes: 5, go: 'start' }
  }
}
