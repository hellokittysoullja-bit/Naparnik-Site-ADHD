import { breakable, nameless, TASK_MAX } from './break-task'
import { trimLabel } from './utils'

/**
 * Шаги «Не могу начать» (29.12, №28, 64). С названным делом — «дело: окончание», как было. Без дела шаг написан целой
 * фразой: раньше вместо дела стояло слово «Дело» («Дело: 5 минут нарочно криво»), кот запускал на него таймер и даже
 * разламывал само слово. Разломать можно только названное дело, поэтому без него «непонятно» кончается просьбой назвать.
 */
export type StuckKind = 'fear' | 'unclear' | 'tired' | 'bored' | 'big'
/** `go` — чем шаг кончается: сразу старт, разбивка дела или пустой Фокус, где кот просит назвать дело */
export type StuckStep = { text: string; minutes: number; go: 'start' | 'break' | 'name' }

/** «Курсовая: …» — так начинается любой шаг отсюда, пока дело названо. Это подход к делу, а не новое дело рядом с ним
 *  (30.12: в «Делах» появлялась вторая карточка «Курсовая: 5 минут нарочно криво»). Длинное название — до слова и «…»,
 *  чтобы окончание не ушло за край адреса */
export const tryOf = (title: string): string => `${trimLabel(title.trim(), 80)}: `

/** «х», «...» и «дело» делом не считаются (то же правило, что у разбивки): шаг тогда — целая фраза */
const isDeal = (t: string) => breakable(t) && !nameless(t)

export function stuckStep(kind: StuckKind, task: string, word = ''): StuckStep {
  const deal = isDeal(task) ? task.trim() : ''
  const said = word.trim()
  // слова человека, как в «Делах» и на полене: только первая буква заглавная
  const own = said.charAt(0).toUpperCase() + said.slice(1)
  const start = (tail: string, whole: string, minutes: number): StuckStep => ({ text: deal ? tryOf(deal) + tail : whole, minutes, go: 'start' })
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
      return start('только одна минута', 'Одна минута того, что откладывается', 1)
    case 'bored':
      return start('15 минут и стоп', '15 минут того, что откладывается, и стоп', 15)
    case 'big':
      // кусок назвал сам человек — это и есть шаг, целиком
      if (!isDeal(own)) return start('первые 5 минут', 'Первые 5 минут того, что откладывается', 5)
      return tryOf(deal).length + said.length > TASK_MAX ? { text: own, minutes: 5, go: 'start' } : start(said, own, 5)
  }
}
