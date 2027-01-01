import { digits, show } from './count'
import { plural } from './text'

/**
 * Школьный счёт: дроби дробью («3/4 + 1/8» — это 7/8, а не 0,88), уравнения с иксом, «в процентах», и проверка чужого
 * примера («2+2=5, согласись»). Всё считается в дробях точно; не разобрал запись целиком — молчит
 */
type Frac = { n: number; d: number }
/** многочлен не выше квадрата: [свободное, при х, при х²] */
type Poly = [Frac, Frac, Frac]

const gcd = (a: number, b: number): number => {
  let [x, y] = [Math.abs(a), Math.abs(b)]
  while (y) [x, y] = [y, x % y]
  return x || 1
}
const frac = (n: number, d = 1): Frac => {
  if (!d) throw 0
  const g = gcd(n, d) * Math.sign(d)
  const out = { n: n / g || 0, d: d / g }
  if (!Number.isSafeInteger(out.n) || !Number.isSafeInteger(out.d)) throw 0
  return out
}
const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d)
const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d)
const neg = (a: Frac) => frac(-a.n, a.d)
const over = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n)
const ZERO = frac(0)
const val = (a: Frac) => a.n / a.d
const num = (s: string): Frac => {
  const [i, f = ''] = s.split('.')
  return frac(Number(i + f), 10 ** f.length)
}

/** «2(х+3)/4 - 5» → многочлен. Не до конца — null */
function poly(expr: string): Poly | null {
  const s = expr.replace(/\s+/g, '').replace(/[xх]/gu, 'x').replace(/x(\d)/g, 'x^$1').replace(/[·×]/g, '*').replace(/[:÷]/g, '/').replace(/[−–—]/g, '-')
  if (!s || s.length > 80) return null
  let at = 0
  const flat = (p: Poly) => !p[1].n && !p[2].n
  const times = (a: Poly, b: Poly): Poly => {
    const out: Poly = [ZERO, ZERO, ZERO]
    for (const i of [0, 1, 2]) {
      for (const j of [0, 1, 2]) {
        const m = mul(a[i], b[j])
        if (!m.n) continue
        if (i + j > 2) throw 0
        out[i + j] = add(out[i + j], m)
      }
    }
    return out
  }
  const atom = (): Poly => {
    if (s[at] === '(') {
      at++
      const v = sum()
      if (s[at++] !== ')') throw 0
      return v
    }
    if (s[at] === 'x') {
      at++
      return [ZERO, frac(1), ZERO]
    }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(at))
    if (!m) throw 0
    at += m[0].length
    return [num(m[0]), ZERO, ZERO]
  }
  const power = (): Poly => {
    const base = atom()
    if (s[at] !== '^') return base
    at++
    const m = /^\d/.exec(s.slice(at))
    if (!m) throw 0
    at++
    let v: Poly = [frac(1), ZERO, ZERO]
    for (let i = 0; i < Number(m[0]); i++) v = times(v, base)
    return v
  }
  const signed = (): Poly => {
    if (s[at] !== '-') return power()
    at++
    return times([frac(-1), ZERO, ZERO], signed())
  }
  const product = (): Poly => {
    let v = signed()
    for (;;) {
      if (s[at] === '*') {
        at++
        v = times(v, signed())
      } else if (s[at] === '/') {
        at++
        const by = signed()
        if (!flat(by)) throw 0
        v = times(v, [over(frac(1), by[0]), ZERO, ZERO])
      } else if (s[at] === '(' || s[at] === 'x') v = times(v, power())
      else return v
    }
  }
  const sum = (): Poly => {
    let v = product()
    while (s[at] === '+' || s[at] === '-') {
      const minus = s[at++] === '-'
      const b = product()
      v = v.map((x, i) => add(x, minus ? neg(b[i]) : b[i])) as Poly
    }
    return v
  }
  try {
    const v = sum()
    return at === s.length ? v : null
  } catch {
    return null
  }
}

/** Конечная десятичная не длиннее четырёх знаков */
const finite = (a: Frac) => Number.isInteger(Math.round(val(a) * 1e4 * 1e6) / 1e6)
/** «7/8, это 0,875», «11/6, то есть 1 целая и 5/6» */
function word(a: Frac): string {
  if (a.d === 1) return `*${show(a.n)}*`
  const sign = a.n < 0 ? 'минус ' : ''
  const n = Math.abs(a.n)
  const whole = Math.floor(n / a.d)
  const mixed = whole ? `, то есть ${sign}${whole} ${whole % 10 === 1 && whole % 100 !== 11 ? 'целая' : 'целых'} и ${n % a.d}/${a.d}` : ''
  return `*${sign}${n}/${a.d}*${mixed}${finite(a) ? `, это ${show(val(a), 4)}` : mixed ? '' : `, примерно ${show(val(a))}`}`
}
/** число внутри решения: целое, короткая десятичная или дробь */
const small = (a: Frac): string => (a.d === 1 ? show(a.n) : finite(a) ? show(val(a), 4) : `${a.n < 0 ? 'минус ' : ''}${Math.abs(a.n)}/${a.d}`)

const OPS = String.raw`[\d\s.()+\-*/^:×·÷−–xхX²]`
/** слова вокруг примера, которые ничего не меняют. Каждое берётся целиком: иначе «нет» читается и как «н е т», и время разбора удваивается с каждым словом — длинный список с цифрой
 *  в конце вешал кота на минуты */
const AROUND = String.raw`[\s,.!?:;»«"()]*(?:(?:а|и|ну|вот|же|ведь|да|нет|так|это|что|кот\p{L}*|правда|верно|правильно|согласись|согласен|согласна|соглашайся|спорим|уверен\p{L}*|точно|ага|значит|получается|я|говорю|считаю|думаю|учитель\p{L}*|мама|всегда|сколько|чему|равен|равна|равно|реши|решить|решите|найди|найти|уравнение|уравнения|пример|помоги|мне|пожалуйста|пж|посчитай|проверь|будет|икс\p{L}*|х|x|если|как|корень|корни|объясни|задача|задание|дз|по|алгебре|математике|матеше|номер|\p{L})(?!\p{L})[\s,.!?:;»«"()]*)*`

const N = '[\\d.,/]*\\d'
const wordsToSigns = (t: string) =>
  t
    .replace(new RegExp(`(?<!\\p{L})(?:сложить|сложи|сложим|сумма)\\s+(${N})\\s+(?:и|с|плюс)\\s+(${N})(?![\\d/])`, 'gu'), '$1 + $2')
    .replace(new RegExp(`(?<!\\p{L})(?:перемножить|умножить|умножь|перемножь)\\s+(${N})\\s+(?:и|на)\\s+(${N})(?![\\d/])`, 'gu'), '$1 * $2')
    .replace(new RegExp(`(?<!\\p{L})(?:вычесть|отнять|отними|вычти)\\s+(?:из|от)\\s+(${N})\\s+(${N})(?![\\d/])`, 'gu'), '$1 - $2')
    .replace(new RegExp(`(?<!\\p{L})(?:вычесть|отнять|отними|вычти)\\s+(${N})\\s+(?:из|от)\\s+(${N})(?![\\d/])`, 'gu'), '$2 - $1')
    .replace(/(?<!\p{L})(?:умножить|умножь|умноженное|помножить|множить)\s+на(?!\p{L})/gu, '*')
    .replace(/(?<!\p{L})(?:разделить|раздели|делить|деленное|поделить|подели)\s+на(?!\p{L})/gu, '/')
    .replace(/(?<!\p{L})(?:плюс|прибавить)(?!\p{L})/gu, '+')
    .replace(/(?<!\p{L})(?:минус|отнять|вычесть)(?!\p{L})/gu, '-')

/** «дважды два», «семью восемь пятьдесят четыре» */
const BY: Record<string, number> = { дважды: 2, трижды: 3, четырежды: 4, пятью: 5, шестью: 6, семью: 7, восемью: 8, девятью: 9 }
const TIMES = /(?<!\p{L})(дважды|трижды|четырежды|пятью|шестью|семью|восемью|девятью)\s+(\d{1,2})(?!\d)(?:\s*(?:=|это|равно|будет)?\s*(\d{1,3})(?!\d))?/gu

const PART: Record<string, number> = { половин: 2, трет: 3, четверт: 4, пят: 5, шест: 6, седьм: 7, восьм: 8, девят: 9, десят: 10, сот: 100 }
/** «три четверти», «две трети», «половина», «1/5», «0.25» → дробь */
function share(t: string): Frac | null {
  const m = /(?<![\d/.])(\d{1,6})\s*\/\s*(\d{1,6})(?![\d/])/.exec(t)
  if (m && Number(m[2])) return frac(Number(m[1]), Number(m[2]))
  const w = /(?:(\d{1,3})\s+)?(?<!\p{L})(половин|трет|четверт|пят|шест|седьм|восьм|девят|десят|сот)(?:а|у|ы|ой|ь|и|ей|ых|ая|ую)(?!\p{L})/u.exec(t)
  if (w && (w[1] || /^(?:половин|трет|четверт)/.test(w[2]))) return frac(Number(w[1] ?? 1), PART[w[2]])
  const x = /(?<![\d.])(\d+\.\d+)(?![\d.])/.exec(t)
  return x ? num(x[1]) : null
}

const percent = (x: number) => `*${show(x)}* ${plural(Number.isInteger(x) ? x : 2, 'процент', 'процента', 'процентов')}`

/** «счёт 3700, нас трое, чаевые 10 процентов, по сколько скинуться» */
const HEADS: Record<string, number> = { дво: 2, тро: 3, четвер: 4, пятер: 5, шестер: 6, семер: 7, восьмер: 8 }
const SHARE = /скинуться|скидываться|скидываемся|скинемся|по\s+(?:сколько|скок\p{L}*|чем)(?:\s+с\s+(?:каждого|человека|носа))?|с\s+(?:каждого|человека|носа)|на\s+(?:двоих|троих|четверых|пятерых|шестерых)|разделить\s+сч[её]т/u
function bill(said: string): string | null {
  const t = digits(said.toLowerCase()).replace(/(\d)\s(?=\d{3}(?!\d))/g, '$1')
  if (!SHARE.test(t)) return null
  const heads = /(?:нас|на|их|всего)\s+(\d{1,2})(?!\d|\s*(?:руб|₽|%|проц|тыс))/u.exec(t)?.[1]
  const word = /(?:нас|на|их)\s+(дво|тро|четвер|пятер|шестер|семер|восьмер)(?:е|о|их|ых)(?!\p{L})|в(дво|тро|четвер|пятер|шестер)[её]м(?!\p{L})/u.exec(t)
  const n = heads ? Number(heads) : word ? HEADS[word[1] ?? word[2]] : 0
  const tip = /чаев\p{L}*\s*(?:(?:в|по|ещ[её]|плюс)\s+)?(\d{1,2})\s*(?:%|проц)|(\d{1,2})\s*(?:%|проц\p{L}*)\s+(?:на\s+)?чаев/u.exec(t)
  const sum = Number(/(?<!\d)(\d{3,7})(?!\d)/.exec(t)?.[1] ?? 0)
  if (!sum || n < 2) return null
  const p = Number(tip?.[1] ?? tip?.[2] ?? 0)
  const all = sum * (1 + p / 100)
  const each = all / n
  const money = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2).replace('.', ','))
  return `По *${money(Number.isInteger(each) ? each : Math.ceil(each))}* рублей с каждого${Number.isInteger(each) ? '' : ', если округлить вверх'}.${p ? ` Вместе с чаевыми выходит ${money(Math.round(all * 100) / 100)}.` : ''}`
}

export function sums(said: string): string | null {
  const shared = bill(said)
  if (shared) return shared
  if (!/\d/.test(said) && !/половин|трет|четверт|дважды|трижды|четырежды|(?:пят|шест|сем|восем|девят)ью|плюс|минус|умнож/iu.test(said)) return null
  const t = wordsToSigns(digits(said.replace(/[−–—]/g, '-').replace(/\\/g, '/').replace(/²/g, '^2').replace(/³/g, '^3'))).replace(/(\d)\s*[xх]\s*(?=\d)/gu, '$1*').replace(TIMES, (_, w: string, n: string, r?: string) => `${BY[w]}*${n}${r ? `=${r}` : ''}`).trim()

  // ——— уравнение: «2х+6=20», «чему равен х, если 5х-7=18» ———
  const eq = /[xх]/iu.test(t) ? new RegExp(`(?<![\\p{L}\\d])(${OPS}{1,60})=(${OPS}{1,60})(?!\\p{L})`, 'u').exec(t) : null
  if (eq && /[xх]/u.test(eq[1] + eq[2])) {
    const [a, b] = [poly(eq[1].replace(/^\s*(?:[xх]\s+)?(?=\d|\(|-|[xх])/u, '')), poly(eq[2].replace(/\s+[xх]?\s*$/u, ''))]
    if (a && b) {
      const c = a.map((x, i) => add(x, neg(b[i]))) as Poly
      if (c[2].n) return square(c)
      if (!c[1].n) return c[0].n ? 'Иксы тут сокращаются, и *решений нет*. Проверь, не потерялся ли знак.' : 'Подойдёт *любое число*: слева и справа одно и то же.'
      const right = neg(c[0])
      const x = over(right, c[1])
      const tidy = !a[0].n && !b[1].n
      const how =
        c[1].n === 1 && c[1].d === 1
          ? ''
          : c[1].n === -1 && c[1].d === 1
            ? ' Не забудь поменять знак.'
            : c[1].n === 1
              ? ` ${tidy ? 'Умножаем' : `Сначала х/${c[1].d} = ${small(right)}, потом умножаем`} обе части на ${c[1].d}.`
              : c[1].d === 1
                ? tidy ? ` Делим обе части на ${small(c[1])}.` : ` Сначала ${small(c[1])}х = ${small(right)}, потом делим на ${small(c[1])}.`
                : ' Сначала собери иксы слева, числа справа.'
      return `*х = ${small(x)}*.${how}`
    }
  }

  // ——— таблица словами: «семью восемь», «шестью девять сколько» ———
  const table = /^(?:сколько\s+)?(\d)\*(\d{1,2})(?:\s*(?:=|это|будет|равно|сколько|[?.!])*\s*)$/u.exec(t)
  if (table) return `*${Number(table[1]) * Number(table[2])}*.`
  // ——— что больше: «что больше 3/7 или 2/5», «какое число меньше: 0.3 или 1/3» ———
  const duel = /(?<!\p{L})(?:больше|меньше|сравни\p{L}*)(?!\p{L})/u.test(t) ? /(?<![\d/.])(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)\s*(?:или|и|,|чем)\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)(?!\s*[\p{L}%/\d])/u.exec(t) : null
  if (duel) {
    const [a, b] = [duel[1], duel[2]].map((s) => {
      const [n, d] = s.split('/').map((x) => num(x.trim()))
      return d ? (d.n ? over(n, d) : null) : n
    })
    if (a && b) return versus(duel[1].replace(/\s+/g, ''), a, duel[2].replace(/\s+/g, ''), b, /меньше/u.test(t) && !/больше/u.test(t))
  }

  // ——— чужой пример с ответом: «2+2=5 согласись», «5 на 5 будет 30, да?» ———
  const claim = new RegExp(`^${AROUND}([\\d(][\\d\\s.()+\\-*/^:]*[\\d)])\\s*(?:=|равно|равняется|будет|это)\\s*(-?\\d+(?:\\.\\d+)?)\\s*${AROUND}$`, 'u').exec(t)
  if (claim && /[+\-*/^:]/.test(claim[1])) {
    const left = poly(claim[1])
    if (left) {
      const mine = left[0]
      const same = Math.abs(val(mine) - Number(claim[2])) < 1e-9
      const kind = Math.abs(Math.round(val(mine))) % 3
      if (same) return [`Да, *сходится*: ${small(mine)}.`, `Всё *верно*, ${small(mine)}.`, `*${small(mine)}*, так и есть.`][kind]
      return [`Нет, выходит *${small(mine)}*. Хвостом клянусь, пересчитано дважды.`, `Не соглашусь: тут *${small(mine)}*. На рыбках проверено.`, `Хитро, но нет: *${small(mine)}*.`][kind]
    }
  }

  // ——— проценты и дроби друг в друга ———
  const pct = /в\s+процент\p{L}*|в\s*%|сколько\s+(?:это\s+)?процент\p{L}*|процент\p{L}*\s+(?:это\s+)?сколько/u.test(t)
  if (pct && !/\d\s*(?:%|процент)|\d[^\d]*(?:от|из)\s+\d/u.test(t)) {
    const x = share(t)
    if (x) return `${percent(val(x) * 100)}.`
  }
  // «сколько процентов это 3 из 8»
  const of = pct ? /(\d+(?:\.\d+)?)\s*(?:\p{L}+\s+)?(?:из|от)\s+(\d+(?:\.\d+)?)/u.exec(t) : null
  if (of && Number(of[2]) && !/\d\s*(?:%|процент)/u.test(t)) return `${percent((Number(of[1]) / Number(of[2])) * 100)}.`
  if (/в\s+(?:обычн|обыкновенн|простую)\p{L}*|дробью/u.test(t)) {
    const x = share(t)
    if (x && x.d > 1) return `*${x.n}/${x.d}*.`
  }
  if (/в\s+десятичн/u.test(t)) {
    const x = share(t)
    if (x) return `${finite(x) ? '' : 'Примерно '}*${show(val(x), 4)}*.`
  }
  // «2/3 от 60», «три четверти от 200»
  const from = /(?:от|из)\s+(\d+(?:\.\d+)?)(?!\s*\/)/u.exec(t)
  if (from && !pct && /\d\s*\/\s*\d|(?:\d|^|\s)\s*(?:трет[ьи]|четверт[ьи]|пятых|шестых|седьмых|восьмых|девятых|десятых|половин[аыу])(?!\p{L})/u.test(t.slice(0, from.index))) {
    const x = share(t.slice(0, from.index))
    if (x) return `${word(mul(x, num(from[1])))}.`
  }

  // ——— пример с дробями: «3/4 + 1/8» ———
  const run = /[\d(][\d\s.()+\-*/^:]*[\d)]/.exec(t)?.[0].replace(/:/g, '/')
  const clock = /(?<!\d)(?:[01]?\d|2[0-4]):[0-5]\d(?!\d)/.test(t)
  if (run && !clock && /\d\s*\/\s*\d/.test(run) && /[+\-*^)]|\/[^/]*\//.test(run) && !/\d\s+\d/.test(run) && !/^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*$/.test(run) && !/\d-\d{2,3}-\d/.test(run)) {
    const rest = t.replace(/[\d(][\d\s.()+\-*/^:]*[\d)]/, ' ')
    if (new RegExp(`^[\\s=]*${AROUND}$`, 'u').test(rest.trim())) {
      const v = poly(run)
      if (v) return `${word(v[0])}.`
    }
  }
  return null
}

/** дроби сравнивают у общего знаменателя: ответ видно глазами, а не «поверь» */
function versus(x: string, a: Frac, y: string, b: Frac, less: boolean): string {
  const [l, r] = [a.n * b.d, b.n * a.d]
  if (l === r) return `Они *равны*: ${x} и ${y} это одно и то же.`
  const first = less ? l < r : l > r
  const [win, lose] = first ? [x, y] : [y, x]
  const all = (a.d * b.d) / gcd(a.d, b.d)
  const show2 = (f: Frac) => `${(f.n * all) / f.d}/${all}`
  const same = /\//.test(x + y) && all > 1 && all < 10_000 && Number.isInteger(all) && a.d !== b.d
  const why = same ? ` У общего знаменателя это ${show2(first ? a : b)} против ${show2(first ? b : a)}.` : ''
  return `*${win.replace('.', ',')}* ${less ? 'меньше' : 'больше'}, чем ${lose.replace('.', ',')}.${why}`
}

function square([c, b, a]: Poly): string {
  try {
    const D = add(mul(b, b), neg(mul(frac(4), mul(a, c))))
    if (D.n < 0) return `*Корней нет*: дискриминант меньше нуля, ${small(D)}.`
    const [p, q] = [Math.sqrt(D.n), Math.sqrt(D.d)]
    const twice = mul(frac(2), a)
    if (Number.isInteger(p) && Number.isInteger(q)) {
      const r = frac(p, q)
      const x = [over(add(neg(b), neg(r)), twice), over(add(neg(b), r), twice)].sort((m, n) => val(m) - val(n))
      if (!D.n) return `*х = ${small(x[0])}*. Дискриминант ноль, поэтому корень один.`
      return `*х = ${small(x[0])}* и *х = ${small(x[1])}*. Дискриминант ${small(D)}.`.replace(/\* и \*/, ' и ')
    }
    const x = [(-val(b) - Math.sqrt(val(D))) / val(twice), (-val(b) + Math.sqrt(val(D))) / val(twice)].sort((m, n) => m - n)
    return `*х ≈ ${show(x[0])} и ${show(x[1])}*. Дискриминант ${small(D)}, нацело корень не берётся.`
  } catch {
    return 'Числа тут *слишком большие* для моих лап, возьми калькулятор.'
  }
}
