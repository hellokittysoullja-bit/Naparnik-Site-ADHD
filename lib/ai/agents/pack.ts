/**
 * Как база планов лежит в файле (31.12). Исходники остаются читаемыми (breakdown-goblin.ts, breakdown-aliases.ts,
 * breakdown-minutes.ts, breakdown-verb-forms.ts), а сайт, бот и телефон читают собранный из них base-pack.ts: общий словарь слов и
 * номера слов вместо текста. Раньше исходники разворачивались в 23 тысячи списков строк: треть секунды и 108 МБ памяти на каждом
 * холодном старте. Собирает scripts/build-base.mjs теми же функциями, что читают, — разойтись они не могут.
 *
 * Всё — обычные буквы ASCII: строка из них занимает в памяти байт на знак, а не два. «"» и «\» не встречаются нигде.
 */
const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюя'
const ASC = 'abcdefghijklmnopqrstuvwxyz{|}~_='
/** «^» — следующая буква заглавная, «`» — следующий знак как он есть, «@» — ё; А–Z — сколько букв взять у прежнего слова */
const TO = new Map<string, string>([...CYR].map((c, i): [string, string] => [c, ASC[i]]))
TO.set('ё', '@')
const FROM: string[] = []
for (const [c, a] of TO) FROM[a.charCodeAt(0)] = c
/** знаки, которых нет в ASCII: «`» и номер */
const RARE = '—–«»…№°×→“”­₽€’"'
const PLAIN = /[0-9\-+%.,:;!?()/&#<>*' ]/

export function toAscii(word: string): string {
  let out = ''
  for (const c of word) {
    const low = c.toLowerCase()
    const a = TO.get(low)
    if (a) out += low === c ? a : `^${a}`
    else if (PLAIN.test(c)) out += c
    else if (RARE.includes(c)) out += `\`${String.fromCharCode(35 + RARE.indexOf(c))}`
    else if (/[a-zA-Z=_@]/.test(c)) out += `\`${c}`
    else throw new Error(`в базе знак, которого упаковка не знает: ${JSON.stringify(c)} в «${word}»`)
  }
  return out
}

/** слова по алфавиту, у каждого — сколько букв оно берёт у прежнего; читается целиком, раз и навсегда */
export function packWords(words: readonly string[]): string {
  let prev = ''
  return words
    .map((w) => {
      let n = 0
      while (n < 25 && n < prev.length && n < w.length && prev[n] === w[n]) n++
      prev = w
      return String.fromCharCode(65 + n) + toAscii(w.slice(n))
    })
    .join('')
}
export function unpackWords(packed: string, into: string[]): void {
  const buf: number[] = []
  const end = packed.length
  let i = 0
  while (i < end) {
    buf.length = packed.charCodeAt(i++) - 65
    while (i < end) {
      let c = packed.charCodeAt(i)
      if (c >= 65 && c <= 90) break
      i++
      if (c === 96) {
        c = packed.charCodeAt(i++)
        // латиница и «@», «=», «_» — сами собой, остальное — номер редкого знака
        const itself = (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 61 || c === 95 || c === 64
        buf.push(itself ? c : RARE.charCodeAt(c - 35))
        continue
      }
      const up = c === 94
      if (up) c = packed.charCodeAt(i++)
      const letter = FROM[c]
      if (letter === undefined) buf.push(c)
      else {
        const code = letter.charCodeAt(0)
        buf.push(up ? (code === 0x451 ? 0x401 : code - 32) : code)
      }
    }
    into.push(String.fromCharCode.apply(null, buf))
  }
}

/** Знаки номеров: 91 штука, от «#» до «~» без «\». Пробел — конец шага, «!» — конец плана */
export const RADIX = 91
export const digit = (v: number): string => String.fromCharCode(v < 57 ? v + 35 : v + 36)
export const value = (c: number): number => (c < 92 ? c - 35 : c - 36)
export const END_STEP = 32
export const END_PLAN = 33

/** Номер слова: частые — одним знаком, реже — двумя, остальные — тремя. a и b — сколько первых знаков у коротких и средних */
export type Sizes = readonly [one: number, two: number]
export function wordCode(id: number, [a, b]: Sizes): string {
  if (id < a) return digit(id)
  let v = id - a
  if (v < b * RADIX) return digit(a + Math.floor(v / RADIX)) + digit(v % RADIX)
  v -= b * RADIX
  return digit(a + b + Math.floor(v / (RADIX * RADIX))) + digit(Math.floor(v / RADIX) % RADIX) + digit(v % RADIX)
}

/** знаки, которые прирастают к соседнему слову без пробела */
const LEFT = /^[,.;:!?)»…]$/
const RIGHT = /^[(«]$/
/** «следующее слово со строчной»: шаг и название начинаются с заглавной, а у синонимов бывает и так */
export const SMALL = '-'

/** фраза → слова словаря; первая буква хранится строчной, при чтении она снова заглавная */
export function tokens(text: string): string[] {
  const out: string[] = []
  for (const chunk of text.split(' ')) {
    const m = /^([(«]*)(.*?)([,.;:!?)»…]*)$/u.exec(chunk)!
    out.push(...m[1], ...(m[2] ? [m[2]] : []), ...m[3])
  }
  const first = out[0]
  const low = first.charAt(0).toLowerCase() + first.slice(1)
  if (first.charAt(0) === first.charAt(0).toUpperCase()) {
    // «Помыть» → «помыть»; «ЕГЭ» и «PDF» остаются как есть
    if (low.toLowerCase() === low) out[0] = low
  } else out.unshift(SMALL)
  if (phrase(out) !== text) throw new Error(`упаковка портит фразу: «${text}» → «${phrase(out)}»`)
  return out
}
export function phrase(words: readonly string[]): string {
  const small = words[0] === SMALL && words.length > 1
  let out = ''
  let glue = true
  for (let i = small ? 1 : 0; i < words.length; i++) {
    const w = words[i]
    out += glue || LEFT.test(w) ? w : ` ${w}`
    glue = RIGHT.test(w)
  }
  return small ? out : out.charAt(0).toUpperCase() + out.slice(1)
}

// ───────────────────────────── строки рамок ─────────────────────────────
/** слово или знаки между словами: «, =», «; », «: » тоже лежат в словаре; одиночный пробел не хранится — он между любыми двумя словами */
const PIECE = /[A-Za-zА-Яа-яёЁ0-9]+|[^A-Za-zА-Яа-яёЁ0-9]+/g
const WORDY = /^[A-Za-zА-Яа-яёЁ0-9]/
/** «следующий шаг начинается со строчной»: обычно после «: » и «; » слово с заглавной, и хранится оно строчным */
const LOW = '^'
/** текст строк рамок → слова словаря */
export function pieces(text: string): string[] {
  const out: string[] = []
  let prev = ''
  for (const x of text.match(PIECE) ?? []) {
    if (x === ' ') continue
    if (WORDY.test(x) && (prev === ': ' || prev === '; ')) {
      const low = x.charAt(0).toLowerCase() + x.slice(1)
      if (low === x && /[a-zа-яё]/.test(x.charAt(0))) out.push(LOW, x)
      else out.push(low.toLowerCase() === low ? low : x)
    } else out.push(x)
    prev = x
  }
  return out
}
/** номера слов → текст */
export function readPieces(code: string, from: number, to: number, dict: readonly string[], [a, b]: Sizes): string {
  let out = ''
  let word = false
  let up = false
  for (let i = from; i < to; ) {
    let v = value(code.charCodeAt(i++))
    if (v >= a + b) {
      v = a + b * RADIX + ((v - a - b) * RADIX + value(code.charCodeAt(i++))) * RADIX
      v += value(code.charCodeAt(i++))
    } else if (v >= a) v = a + (v - a) * RADIX + value(code.charCodeAt(i++))
    const w = dict[v]
    if (w === LOW) {
      up = false
      continue
    }
    const c = w.charCodeAt(0)
    const letter = (c > 1024 && c < 1106) || (c > 47 && c < 58) || (c > 64 && c < 91) || (c > 96 && c < 123)
    if (!letter) {
      out += w
      up = w === ': ' || w === '; '
      word = false
      continue
    }
    if (word) out += ' '
    out += up ? w.charAt(0).toUpperCase() + w.slice(1) : w
    word = true
    up = false
  }
  return out
}
