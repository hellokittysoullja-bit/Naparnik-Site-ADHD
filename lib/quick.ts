/**
 * Быстрое выражение (01.01). У базы сотни больших выражений («взломать аккаунт», «в пятницу в 10», «подделать справку»), и телефон собирает
 * каждое при первой встрече: на это уходила треть запуска базы. А в обычной фразе нет ни одного слова, которое такому выражению нужно. Здесь из
 * самого выражения вынимаются куски, без которых оно сработать не может; ни одного нет в тексте — ответ «нет» сразу, без сборки.
 * Ответ всегда тот же, что у обычного RegExp: проверка только отсеивает заведомое «нет» (сверка — tests/unit/quick.test.ts)
 */

/** all — все строки, которым кусок может быть равен; need — одна из них обязана быть в тексте. null — не сказать */
type Part = { all: readonly string[] | null; need: readonly string[] | null }

/** больше вариантов перебирать дороже, чем запустить само выражение */
const MANY = 64
const ANY: Part = { all: null, need: null }
const NOTHING: Part = { all: [''], need: null }

/** сильнее тот набор, где самый короткий кусок длиннее: «взлом» отсеет больше, чем «в» */
function better(a: readonly string[] | null, b: readonly string[] | null): readonly string[] | null {
  if (!a || !b) return a ?? b
  return power(b) > power(a) ? b : a
}
function power(list: readonly string[]): number {
  let least = 99
  for (const s of list) if (s.length < least) least = s.length
  return least * 1000 - list.length
}
/** буква, цифра, пробел — сами по себе, без особого смысла */
const isPlain = (c: number) => c > 127 || c === 32 || (c > 47 && c < 58) || (c > 64 && c < 91) || (c > 96 && c < 123)
const isRepeat = (c: number) => c === 42 || c === 43 || c === 63 || c === 123
const wanted = (p: Part): readonly string[] | null => better(p.need, p.all?.every(Boolean) ? p.all : null)

class Reader {
  private at = 0
  constructor(private readonly s: string) {}

  /** «а|б|в» до конца или до закрывающей скобки */
  either(): Part {
    const ways = [this.chain()]
    while (this.s[this.at] === '|') {
      this.at++
      ways.push(this.chain())
    }
    if (ways.length === 1) return ways[0]
    const all = ways.every((w) => w.all) ? [...new Set(ways.flatMap((w) => w.all!))] : null
    const needs = ways.map(wanted)
    const need = needs.every(Boolean) ? [...new Set(needs.flatMap((n) => n!))] : null
    return { all: all && all.length <= MANY ? all : null, need: need && need.length <= MANY * 4 ? need : null }
  }

  private chain(): Part {
    let run: readonly string[] = ['']
    let whole = true
    let need: readonly string[] | null = null
    const close = () => {
      if (run.every(Boolean)) need = better(need, run)
      run = ['']
    }
    while (this.at < this.s.length && this.s[this.at] !== '|' && this.s[this.at] !== ')') {
      // слово подряд — одним куском; «собак?» — последняя буква отдельно
      let to = this.at
      while (to < this.s.length && isPlain(this.s.charCodeAt(to))) to++
      if (to > this.at && to < this.s.length && isRepeat(this.s.charCodeAt(to))) to--
      if (to > this.at) {
        const word = this.s.slice(this.at, to)
        run = run.length === 1 ? [run[0] + word] : run.map((a) => a + word)
        this.at = to
        continue
      }
      const p = this.repeated(this.atom())
      need = better(need, p.need)
      if (p.all && run.length * p.all.length <= MANY) run = run.flatMap((a) => p.all!.map((b) => a + b))
      else {
        close()
        whole = false
        if (p.all) run = p.all
      }
    }
    const all = whole ? run : null
    close()
    return { all, need }
  }

  private repeated(p: Part): Part {
    const c = this.s[this.at]
    let min = 1
    let max = 1
    if (c === '*') [min, max] = [0, Infinity]
    else if (c === '+') max = Infinity
    else if (c === '?') min = 0
    else {
      const m = c === '{' ? /^\{(\d+)(,(\d*))?\}/.exec(this.s.slice(this.at, this.at + 12)) : null
      if (!m) return p
      min = +m[1]
      max = m[2] ? +(m[3] || Infinity) : min
      this.at += m[0].length - 1
    }
    this.at++
    if (this.s[this.at] === '?') this.at++
    if (min === 1 && max === 1) return p
    if (min > 0) return { all: null, need: wanted(p) }
    return max === 1 && p.all && p.all.length < MANY ? { all: [...new Set([...p.all, ''])], need: null } : ANY
  }

  private atom(): Part {
    const c = this.s[this.at++]
    if (c === '^' || c === '$') return NOTHING
    if (c === '.') return ANY
    if (c === '[') return this.letters()
    if (c === '(') return this.group()
    if (c === '\\') return this.escaped()
    return { all: [c], need: null }
  }

  private group(): Part {
    const open = /^\?(?:[:=!]|<[=!]|<[^>]+>)/.exec(this.s.slice(this.at, this.at + 40))?.[0] ?? ''
    this.at += open.length
    const p = this.either()
    this.at++
    if (open === '?!' || open === '?<!') return NOTHING
    return open === '?=' || open === '?<=' ? { all: [''], need: wanted(p) } : p
  }

  private escaped(): Part {
    const c = this.s[this.at++]
    if (c === 'b' || c === 'B') return NOTHING
    if (/[dDwWsS1-9xuck]/.test(c)) return ANY
    if (c === 'p' || c === 'P') {
      if (this.s[this.at] === '{') this.at = this.s.indexOf('}', this.at) + 1
      return ANY
    }
    const sign = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v', 0: '\0' }[c] ?? c
    return { all: [sign], need: null }
  }

  /** «[её]» — две буквы, «[а-я]» и «[^ ]» — что угодно */
  private letters(): Part {
    const from = this.at
    while (this.s[this.at] !== ']') this.at += this.s[this.at] === '\\' ? 2 : 1
    const inside = this.s.slice(from, this.at++)
    return /^\^|\\|[\s\S]-[\s\S]/.test(inside) || inside.length > 6 ? ANY : { all: [...inside], need: null }
  }
}

/** Куски, один из которых обязан быть в тексте, чтобы выражение сработало; null — сказать нельзя, нужно запускать */
export function needs(source: string, flags = ''): readonly string[] | null {
  // «\u0451», «\x41», «\cA» и обратные ссылки читать незачем: в правилах базы их нет
  if (/\\(?:u|x|c|k)/.test(source)) return null
  const need = wanted(new Reader(source).either())
  if (!need) return null
  return flags.includes('i') ? [...new Set(need.map((s) => s.toLowerCase()))] : need
}

/**
 * «Любая буква» (\p{L}) для движка — сотни диапазонов на каждое вхождение, и собирать такое правило вдесятеро дольше. В обычной фразе
 * других букв, кроме русских и латинских, нет — для неё правило и собирается с ними. Встретилась иная («қазақ», «über») — берётся полное
 */
const LETTERS = 'а-яёА-ЯЁa-zA-Z'
const USUAL = /^(?:[\x00-\x7f\u00a0А-Яа-яЁё«»„“”’‘…—–−×•№°\ufe0f\u200d]|\ud83c[\udf00-\udfff]|\ud83d[\udc00-\udfff]|\ud83e[\udd00-\uddff])*$/
export function shorter(source: string): string {
  let out = ''
  let inside = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (c === '\\') {
      const set = source.startsWith('\\p{L}', i) ? LETTERS : source.startsWith('\\p{N}', i) ? '0-9' : ''
      out += set ? (inside ? set : `[${set}]`) : c + source[i + 1]
      i += set ? 4 : 1
      continue
    }
    if (c === '[') inside = true
    else if (c === ']') inside = false
    out += c
  }
  return out
}

/** последний текст: правила идут по одной фразе подряд */
let said = ''
let low = ''
let usual = true
function look(text: string): void {
  said = text
  low = text.toLowerCase()
  usual = USUAL.test(text)
}

/** Ведёт себя как RegExp с тем же текстом и флагами (replace, match, matchAll, split — тоже), но собирается, только когда может сработать */
export class Quick {
  lastIndex = 0
  private re?: RegExp
  private full?: RegExp
  private pieces?: readonly string[] | null
  private readonly moves: boolean
  constructor(
    readonly source: string,
    readonly flags = '',
  ) {
    this.moves = /[gy]/.test(flags)
  }
  private made(text: string): RegExp {
    if (text !== said) look(text)
    if (usual) return (this.re ??= new RegExp(this.flags.includes('u') ? shorter(this.source) : this.source, this.flags))
    return (this.full ??= new RegExp(this.source, this.flags))
  }

  /** может ли выражение сработать на этом тексте; «нет» — точно нет */
  may(text: string): boolean {
    if (this.pieces === undefined) this.pieces = needs(this.source, this.flags)
    if (!this.pieces) return true
    let t = text
    if (this.flags.includes('i')) {
      if (text !== said) look(text)
      t = low
    }
    for (const s of this.pieces) if (t.includes(s)) return true
    return false
  }

  /** выполнить, как на обычном выражении: у «g» и «y» место, где остановились, хранится здесь; no — ответ, когда сработать не может */
  private on<T>(text: string, no: T, go: (re: RegExp) => T): T {
    if (!this.may(text)) {
      if (this.moves) this.lastIndex = 0
      return no
    }
    const re = this.made(text)
    if (!this.moves) return go(re)
    re.lastIndex = this.lastIndex
    const out = go(re)
    this.lastIndex = re.lastIndex
    return out
  }
  exec(text: string): RegExpExecArray | null {
    return this.on<RegExpExecArray | null>(text, null, (re) => re.exec(text))
  }
  test(text: string): boolean {
    return this.on(text, false, (re) => re.test(text))
  }
  [Symbol.match](text: string): RegExpMatchArray | null {
    return this.on(text, null, (re) => text.match(re))
  }
  [Symbol.matchAll](text: string): IterableIterator<RegExpMatchArray> {
    if (!this.may(text)) return [][Symbol.iterator]()
    const re = this.made(text)
    re.lastIndex = this.lastIndex
    return text.matchAll(re)
  }
  [Symbol.replace](text: string, to: string & ((...m: string[]) => string)): string {
    return this.on(text, text, (re) => text.replace(re, to))
  }
  [Symbol.search](text: string): number {
    return this.may(text) ? text.search(this.made(text)) : -1
  }
  [Symbol.split](text: string, limit?: number): string[] {
    return text.split(this.made(text), limit)
  }
}

/** то же самое, но для мест, где ждут обычный RegExp: там вызывают только то, что Quick умеет */
export const lazy = (source: string, flags = ''): RegExp => new Quick(source, flags) as unknown as RegExp
/** то же правило, записанное обычным выражением: «lazyOf(/…/iu)» */
export const lazyOf = (re: RegExp): RegExp => lazy(re.source, re.flags)

/**
 * Ответ о том же тексте — из памяти. Одну фразу база читает несколько раз подряд: обычными словами, словами живых фраз, по частям, — а время
 * и срочное в ней от этого не меняются (02.01). Только для того, что зависит от одного текста и чего никто потом не правит
 */
export function recall<T>(read: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>()
  return (text) => {
    if (known.has(text)) return known.get(text)!
    const said = read(text)
    if (known.size > 99) known.clear()
    known.set(text, said)
    return said
  }
}
