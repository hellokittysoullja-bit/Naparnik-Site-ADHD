import { FRAME_CODES, FRAME_SEPS, FRAME_SIZES, FRAME_WORDS } from './frames-pack'
import { END_PLAN, END_STEP, RADIX, readPieces, unpackWords, value } from './pack'

/**
 * Строки рамок (frames-*.ts) лежат в собранном файле номерами слов, как и база планов (pack.ts): читаемые исходники — 9 МБ, и в телефоне
 * они занимали бы вдвое больше места, чем всё остальное. Блок — одно действие: заголовок («помыть, вымыть (в, из)») и строки под ним.
 * Сразу запоминается только, где чей блок лежит и какие глаголы в его заголовке; сам заголовок и строки разворачиваются, когда до них
 * дошло дело. Упаковывает scripts/build-base.mjs, он же сверяет, что каждая строка вернулась буква в букву (01.01)
 */
let dict: string[] | undefined
function words(): string[] {
  if (dict) return dict
  const all: string[] = []
  unpackWords(FRAME_WORDS, all)
  // «_12» — знаки между словами («, =», «; »): в упаковке слов им места нет
  return (dict = all.map((w) => (w.charCodeAt(0) === 95 ? FRAME_SEPS[Number(w.slice(1))] : w)))
}
const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')

/** исходников; последний — строки из живых фраз (frames-rows-e.ts), их видит только второй заход */
export const FRAME_FILES = FRAME_CODES.length
type Places = { file: Uint8Array; from: Uint32Array; mid: Uint32Array; end: Uint32Array; /** с какого блока начинается каждый исходник, за последним — сколько их всего */ files: number[]; by: Map<string, number[]> }
let places: Places | undefined
const STEP = String.fromCharCode(END_STEP)
const PLAN = String.fromCharCode(END_PLAN)
/** где что лежит; by — первое слово действия → блоки, где такое есть, по порядку */
export function frameIndex(): Places {
  if (places) return places
  const spots: number[] = []
  const files: number[] = []
  FRAME_CODES.forEach((code, f) => {
    files.push(spots.length / 4)
    for (let from = 0; from < code.length; ) {
      const mid = code.indexOf(STEP, from)
      const end = code.indexOf(PLAN, mid)
      spots.push(f, from, mid, end)
      from = end + 1
    }
  })
  const size = spots.length / 4
  files.push(size)
  const pick = (k: number) => Uint32Array.from({ length: size }, (_, i) => spots[i * 4 + k])
  const out: Places = { file: Uint8Array.from(pick(0)), from: pick(1), mid: pick(2), end: pick(3), files, by: new Map() }
  for (let at = 0; at < size; at++) firstWords(FRAME_CODES[out.file[at]], out.from[at], out.mid[at], at, out.by)
  lists.length = 0
  return (places = out)
}
/** номер слова → список его блоков: слово одно и то же, искать его в словаре каждый раз незачем */
const lists: (number[] | undefined)[] = []
const [A, B] = FRAME_SIZES
const WORD = /^[A-Za-zА-Яа-яёЁ0-9]/
/** «помыть, вымыть (в, из)» → помыть, вымыть: слово в начале и после запятой вне скобок */
function firstWords(code: string, from: number, to: number, block: number, by: Map<string, number[]>): void {
  const d = words()
  const add = (list: number[]) => {
    if (list[list.length - 1] !== block) list.push(block)
  }
  const listOf = (w: string) => {
    const key = plain(w)
    let list = by.get(key)
    if (!list) by.set(key, (list = []))
    return list
  }
  let first = true
  let deep = false
  // «кое-что»: слово с дефисом — одно; own — последним было первое слово названия, glue — за ним дефис
  let own = ''
  let glue = false
  let id = -1
  const done = () => {
    if (!own) return
    add(id < 0 ? listOf(own) : (lists[id] ??= listOf(own)))
    own = ''
  }
  for (let i = from; i < to; ) {
    let v = value(code.charCodeAt(i++))
    if (v >= A + B) {
      v = A + B * RADIX + ((v - A - B) * RADIX + value(code.charCodeAt(i++))) * RADIX
      v += value(code.charCodeAt(i++))
    } else if (v >= A) v = A + (v - A) * RADIX + value(code.charCodeAt(i++))
    const w = d[v]
    if (WORD.test(w)) {
      if (glue) {
        own += `-${w}`
        id = -1
      } else {
        done()
        if (first && !deep) {
          own = w
          id = v
        }
      }
      glue = false
      first = false
      continue
    }
    glue = !!own && w === '-'
    if (!glue) done()
    for (const c of w) {
      if (c === '(') deep = true
      else if (c === ')') deep = false
      else if (c === ',' && !deep) first = true
    }
  }
  done()
}

const codeAt = (at: number) => FRAME_CODES[frameIndex().file[at]]
/** заголовок блока: «помыть, вымыть (в, из)» */
export const headAt = (at: number): string => readPieces(codeAt(at), frameIndex().from[at], frameIndex().mid[at], words(), FRAME_SIZES)
/** строки блока */
export const rowsAt = (at: number): string => readPieces(codeAt(at), frameIndex().mid[at] + 1, frameIndex().end[at], words(), FRAME_SIZES)
