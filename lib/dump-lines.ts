import { startOf } from './break-task'
import type { CareKey } from './care-lines'

/** Лёгкая часть разбора записей: слова кота и пределы, без правил (они в lib/dump.ts и едут следом за экраном, lib/words.ts) */

/** Сколько знаков разбираем за раз. Длиннее — хвост остаётся в поле (`cutDump`), а не обрезается молча */
export const DUMP_MAX = 4000

/** Реплика кота, когда в поле несколько дел */
export const takeLine = (n: number) => `Возьму *первое*. Остальное (${n - 1}) положу в *Дела*.`

export type Dump = {
  items: string[]
  /** слова кота: текст — чувство, беда или приветствие, класть нечего (или рядом с делами стоит беда) */
  reply?: string
  /** беда: рядом с ответом — кнопки звонка */
  care?: CareKey
  /** слова о беде: делом они не станут, но и не пропадут — остаются в поле */
  left?: string
}
/** Класть нечего, а текст есть: кот говорит почему, а не прячет кнопку */
export const NO_DEALS = 'Слышу тебя. Дела тут пока *нет*, и это нормально. Появится, пиши сюда.'

/**
 * Длинный текст — по частям: что разбираем сейчас и что останется в поле после «Положить». Граница — конец строки или фразы
 */
export function cutDump(text: string): [now: string, later: string] {
  if (text.length <= DUMP_MAX) return [text, '']
  const head = text.slice(0, DUMP_MAX)
  const at = Math.max(head.lastIndexOf('\n'), head.search(/[.,;!?]\s[^.,;!?]*$/))
  const cut = at > DUMP_MAX / 2 ? at + 1 : startOf(text, DUMP_MAX).length
  return [text.slice(0, cut), text.slice(cut).replace(/^\s+/, '')]
}
