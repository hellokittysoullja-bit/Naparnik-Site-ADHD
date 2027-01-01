import { FRAME_CODES, FRAME_SEPS, FRAME_SIZES, FRAME_WORDS } from './frames-pack'
import { END_PLAN, END_STEP, readPieces, unpackWords } from './pack'

/**
 * Строки рамок (frames-*.ts) лежат в собранном файле номерами слов, как и база планов (pack.ts): читаемые исходники — 9 МБ кириллицы, и в телефоне
 * они занимали бы вдвое больше места, чем всё остальное. Заголовки («= глагол, синоним») читаются сразу, строки блока — когда до него дошло дело.
 */
export type Frame = { head: string; read: () => string }
let dict: string[] | undefined
function words(): string[] {
  if (dict) return dict
  const all: string[] = []
  unpackWords(FRAME_WORDS, all)
  // «_12» — знаки между словами («, =», «; »): в упаковке слов им места нет
  return (dict = all.map((w) => (w.charCodeAt(0) === 95 ? FRAME_SEPS[Number(w.slice(1))] : w)))
}
/** блоки одного исходника; live — строки из живых фраз (frames-rows-e.ts), их видит только второй заход */
export const FRAME_FILES = FRAME_CODES.length
export function framesOf(file: number): Frame[] {
  const code = FRAME_CODES[file]
  const d = words()
  const out: Frame[] = []
  for (let i = 0; i < code.length; ) {
    let mid = i
    while (code.charCodeAt(mid) !== END_STEP) mid++
    let end = mid + 1
    while (code.charCodeAt(end) !== END_PLAN) end++
    const from = mid + 1
    const to = end
    out.push({ head: readPieces(code, i, mid, d, FRAME_SIZES), read: () => readPieces(code, from, to, d, FRAME_SIZES) })
    i = end + 1
  }
  return out
}
