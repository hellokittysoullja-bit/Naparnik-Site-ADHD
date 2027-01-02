import { plain, plural } from './text'
import { lazy } from '@/lib/quick'

/** Счёт: примеры, проценты, деньги, доли. Считает сам, без сети. Не понял запись целиком — молчит, а не угадывает */

const UNITS: Record<string, number> = {
  ноль: 0, нуль: 0, один: 1, одна: 1, одну: 1, одного: 1, два: 2, две: 2, двух: 2, три: 3, трех: 3, четыре: 4, четырех: 4, пять: 5, пяти: 5, шесть: 6, шести: 6,
  семь: 7, семи: 7, восемь: 8, восьми: 8, девять: 9, девяти: 9, десять: 10, десяти: 10, одиннадцать: 11, двенадцать: 12, двенадцати: 12, тринадцать: 13,
  четырнадцать: 14, пятнадцать: 15, пятнадцати: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, двадцати: 20, тридцать: 30, тридцати: 30,
  сорок: 40, сорока: 40, пятьдесят: 50, пятидесяти: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90, сто: 100, ста: 100, двести: 200, триста: 300,
  четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900,
}
const SCALE: Record<string, number> = { тысяча: 1e3, тысячи: 1e3, тысяч: 1e3, тысячу: 1e3, тыс: 1e3, тыща: 1e3, тыщи: 1e3, тыщ: 1e3, тыщу: 1e3, миллион: 1e6, миллиона: 1e6, миллионов: 1e6, млн: 1e6, лям: 1e6, ляма: 1e6, лямов: 1e6, миллиард: 1e9, миллиарда: 1e9, миллиардов: 1e9, млрд: 1e9 }
const ORDINAL: Record<string, number> = { второй: 2, вторую: 2, третьей: 3, третью: 3, четвертой: 4, четвертую: 4, пятой: 5, пятую: 5, шестой: 6, седьмой: 7, восьмой: 8, девятой: 9, десятой: 10, десятую: 10, двенадцатой: 12, двадцатой: 20 }

/** «двадцать три» → «23», «100 тысяч» → «100000», «1,5 млн» → «1500000», «10 000» → «10000» */
export function digits(text: string): string {
  let t = plain(text)
    .replace(/(\d)[\s\u00a0](?=\d{3}(?!\d))/g, '$1')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)\s*к(?!\p{L})/gu, (_, d) => `${d}000`)
    .replace(/полтор[аы]\s+тысяч\p{L}*/gu, '1500')
    .replace(/полтор[аы]\s+миллион\p{L}*/gu, '1500000')
    .replace(/полтор[аы](?!\p{L})/gu, '1.5')
  const parts = t.split(/(\s+|[^\p{L}\p{N}.]+)/u)
  const out: string[] = []
  let sum: number | null = null
  let part = 0
  let gap = ''
  const flush = () => {
    if (sum !== null || part) out.push(String((sum ?? 0) + part))
    sum = null
    part = 0
    out.push(gap)
    gap = ''
  }
  let open = false
  for (const p of parts) {
    if (p === '') continue
    if (/^\s+$/.test(p) && open) {
      gap = p
      continue
    }
    const n = UNITS[p]
    const s = SCALE[p]
    if (n !== undefined && !(open && part % 10 !== 0 && n < 100)) {
      if (open && part && n >= part && part < 100) flush()
      part += n
      open = true
      gap = ''
    } else if (s !== undefined && (open || /^[\d.]+$/.test(out.at(-1)?.trim() || out.at(-2) || ''))) {
      if (!open) {
        while (out.length && !/^[\d.]+$/.test(out.at(-1)!)) out.pop()
        part = Number(out.pop())
      }
      sum = Math.round(((sum ?? 0) + part * s) * 1e6) / 1e6
      part = 0
      open = true
      gap = ''
    } else {
      if (open) flush()
      open = false
      if (n !== undefined) {
        part = n
        open = true
      } else out.push(p)
    }
  }
  if (open) flush()
  t = out.join('')
  return t.replace(/\s+/g, ' ').trim()
}

/** 1234567.5 → «1 234 567,5» */
export function show(x: number, places = 2): string {
  const r = Math.round((x + Number.EPSILON * Math.sign(x)) * 10 ** places) / 10 ** places
  const [i, f] = Math.abs(r).toFixed(places).split('.')
  const frac = (f ?? '').replace(/0+$/, '')
  const whole = i.length > 4 ? i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : i
  return `${r < 0 ? 'минус ' : ''}${whole}${frac ? `,${frac}` : ''}`
}

/** Обычный калькулятор: + - * / ^ и скобки. Не разобрал до конца — null */
export function calc(expr: string): number | null {
  const s = expr.replace(/\s+/g, '')
  if (!s || s.length > 120) return null
  let at = 0
  const atom = (): number => {
    if (s[at] === '(') {
      at++
      const v = sum()
      if (s[at++] !== ')') throw 0
      return v
    }
    if (s[at] === '-') {
      at++
      return -atom()
    }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(at))
    if (!m) throw 0
    at += m[0].length
    return Number(m[0])
  }
  const power = (): number => {
    const base = atom()
    if (s[at] !== '^') return base
    at++
    return base ** power()
  }
  const product = (): number => {
    let v = power()
    while (s[at] === '*' || s[at] === '/') v = s[at++] === '*' ? v * power() : v / power()
    return v
  }
  const sum = (): number => {
    let v = product()
    while (s[at] === '+' || s[at] === '-') v = s[at++] === '+' ? v + product() : v - product()
    return v
  }
  try {
    const v = sum()
    return at === s.length && Number.isFinite(v) ? v : at === s.length ? NaN : null
  } catch {
    return null
  }
}

const N = String.raw`(\d+(?:\.\d+)?)`
const RUB = String.raw`(?:\s*(?:р(?:уб(?:л\p{L}*)?)?\.?|₽|шт(?:ук\p{L}*)?|долл\p{L}*|евро|грамм\p{L}*|кг|км|м(?:етр\p{L}*)?|л(?:итр\p{L}*)?|лет|год\p{L}*|человек\p{L}*|минут\p{L}*|час\p{L}*)(?!\p{L}))?`
const PCT = String.raw`\s*(?:%|процент\p{L}*)`
const rx = (s: string, f = 'u') => lazy(s.replaceAll('#', N).replaceAll('@', RUB).replaceAll('%%', PCT), f)

const money = (t: string) => (/(?<!\p{L})(?:р|руб\p{L}*|рубл\p{L}*|₽|зарплат\p{L}*|чаевы\p{L}*|скидк\p{L}*|цен\p{L}*|вклад\p{L}*|кредит\p{L}*|деньг\p{L}*)(?!\p{L})|₽/u.test(t) ? (n: number) => ` ${plural(Number.isInteger(Math.round(n * 100) / 100) ? n : 2, 'рубль', 'рубля', 'рублей')}` : () => '')

/** Просьба посчитать или голый пример: без неё «встреча 12 на 5 этаже» примером не считается */
const ASKS = /(?<!\p{L})(?:сколько|скок[оа]?|посчитай|сосчитай|подсчитай|вычисли|реши|раздели|умножь|прибавь|отними|вычти|сложи|равно|будет|пример|итого|сумм[аеу]|чему)(?!\p{L})/u
const FILLER =
  /(?<!\p{L})(?:а|и|ну|вот|сколько|скок[оа]?|будет|это|посчитай|сосчитай|подсчитай|вычисли|реши|мне|пожалуйста|равно|равняется|чему|пример|кот|котик|получится|выйдет|если|вечно|забываю|опять|забыл|забыла|всегда|скажи|напомни|быстро|итого|всего|в сумме|хочу|знать|помоги|посчитать|ответ|какой|нужно|надо|интересно|у меня|есть|рублей|рубля|руб|р)(?!\p{L})/gu

function expression(t: string): string {
  return t
    .replace(/(?<!\p{L})(?:умножить|умнож\p{L}*|помножить|помнож\p{L}*|множ\p{L}*)\s+на(?!\p{L})/gu, '*')
    .replace(/(?<!\p{L})(?:разделить|раздел\p{L}*|делить|делен\p{L}*|подели\p{L}*|дели\p{L}*)\s+на(?!\p{L})/gu, '/')
    .replace(/(?<!\p{L})(?:плюс|прибавить|прибав\p{L}*|добавить|сложить с)(?!\p{L})/gu, '+')
    .replace(/(?<!\p{L})(?:минус|отнять|отним\p{L}*|вычесть|вычти)(?!\p{L})/gu, '-')
    .replace(/(?<=[\d)])\s*[xх×·]\s*(?=[\d(])/gu, '*')
    .replace(/[:÷]/g, '/')
    .replace(/\*\*/g, '^')
}

/** Ответ цифрами: { text } — готовая фраза, value — само число */
export type Counted = { text: string; value: number }

export function count(said: string): Counted | null {
  const t = digits(said).replace(/\?+/g, ' ').replace(/=\s*$/g, ' ').replace(/\s+/g, ' ').trim()
  const has = /\d/.test(t)
  const rub = money(t)
  const is = (n: number, tail = ''): Counted => ({ value: n, text: `*${show(n)}*${tail || rub(n)}.` })
  let m: RegExpMatchArray | null
  if (!has) return null

  // ——— проценты ———
  // вклад или кредит под проценты годовых, без капитализации, если не попросили иначе
  if ((m = t.match(rx('#@[^\\d]{0,40}?(?:под|по)\\s*#%%\\s*годов'))) ) {
    const [sum, pct] = [Number(m[1]), Number(m[2])]
    const months = Number(t.match(rx('(?:за|на)\\s*#\\s*месяц'))?.[1] ?? (/полгода/.test(t) ? 6 : 0)) || Number(t.match(rx('(?:за|на)\\s*#\\s*(?:год|лет)'))?.[1] ?? 1) * 12
    const plainInterest = (sum * pct * months) / 1200
    const capital = /капитализац/.test(t) && !/без\s+капитализац/.test(t)
    const x = capital ? sum * (1 + pct / 1200) ** months - sum : plainInterest
    return { value: x, text: `Набежит около *${show(x, 0)}* ${plural(Math.round(x), 'рубля', 'рублей', 'рублей')}${months === 12 ? ' за год' : ` за ${months} ${plural(months, 'месяц', 'месяца', 'месяцев')}`}. Это ${capital ? 'с ежемесячной капитализацией' : 'без капитализации'}, точные условия смотри в договоре.` }
  }
  // «было 80 стало 100», «с 80 до 100 на сколько процентов»
  if ((m = t.match(rx('(?:было|был|была|с|со|раньше)\\s*#@[^\\d]{0,20}(?:стало|стал|стала|до|теперь|сейчас)\\s*#'))) && /процент|%/.test(t)) {
    const [from, to] = [Number(m[1]), Number(m[2])]
    if (from) {
      const x = ((to - from) / from) * 100
      return { value: x, text: x === 0 ? 'Не изменилось: *0* процентов.' : `${x > 0 ? 'Выросло' : 'Уменьшилось'} на *${show(Math.abs(x), 1)}* ${plural(Number.isInteger(x) ? x : 2, 'процент', 'процента', 'процентов')}.` }
    }
  }
  // «сколько процентов 30 от 120», «30 это сколько процентов от 120»
  if ((m = t.match(rx('(?:сколько|какой)\\s+процент\\p{L}*\\s*(?:составляет\\s*|это\\s*|будет\\s*)?#@\\s*(?:от|из)\\s*#')) ?? t.match(rx('#@\\s*(?:это|составляет|будет)?\\s*(?:сколько|какой)\\s+процент\\p{L}*\\s*(?:от|из)\\s*#')))) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    if (b) return { value: (a / b) * 100, text: `*${show((a / b) * 100, 1)}* ${plural(Number.isInteger((a / b) * 100) ? (a / b) * 100 : 2, 'процент', 'процента', 'процентов')}.` }
  }
  // цепочка: «300 рублей минус 20 процентов и ещё минус 50»
  if (/процент|%|скидк/.test(t)) {
    const chain = [...t.matchAll(rx('(минус|плюс|скидк\\p{L}*|наценк\\p{L}*|дешевле|дороже|налог\\p{L}*|вычесть|прибавить|-|\\+)\\s*(?:на\\s*|в\\s*|еще\\s*)?#(%%)?', 'gu'))]
    const start = t.match(rx('^[^\\d]*#'))
    if (chain.length && start && chain[0].index! >= start[0].length - 1 && chain.some((c) => c[3])) {
      let x = Number(start[1])
      for (const c of chain) {
        const minus = /минус|скидк|дешевле|налог|вычесть|^-$/.test(c[1])
        const v = c[3] ? (x * Number(c[2])) / 100 : Number(c[2])
        x += minus ? -v : v
      }
      return is(x)
    }
    // «скидка 30 процентов на 4500», «цена 4500 скидка 30%»
    if ((m = t.match(rx('скидк\\p{L}*\\s*(?:в\\s*)?#%%[^\\d]{0,20}#')))) return { value: Number(m[2]) * (1 - Number(m[1]) / 100), text: `Выйдет *${show(Number(m[2]) * (1 - Number(m[1]) / 100))}*${money('руб')(Number(m[2]) * (1 - Number(m[1]) / 100))}, экономия ${show((Number(m[2]) * Number(m[1])) / 100)}.` }
    // «на 20 процентов больше 500»
    if ((m = t.match(rx('на\\s*#%%\\s*(больше|дороже|выше|меньше|дешевле|ниже)[^\\d]{0,12}#')))) {
      const k = /больше|дороже|выше/.test(m[2]) ? 1 : -1
      return is(Number(m[3]) * (1 + (k * Number(m[1])) / 100))
    }
    // «15 процентов от 2400», «от 2400 15 процентов», «чаевые 10 процентов от 1850»
    if ((m = t.match(rx('#%%\\s*(?:чаев\\p{L}*\\s*)?(?:от|с|со|из)?[^\\d]{0,24}#')))) return is((Number(m[1]) * Number(m[2])) / 100)
    if ((m = t.match(rx('(?:от|с|со|из)?\\s*#@(?!\\d)[^\\d]{1,24}#%%')))) return is((Number(m[1]) * Number(m[2])) / 100)
  }

  // ——— доли и степени ———
  if ((m = t.match(rx('(?<!\\p{L})(половин\\p{L}*|треть|четверть|десят\\p{L}+\\s+част\\p{L}*)\\s*(?:от|из)?\\s*#')))) {
    const k = m[1].startsWith('полов') ? 2 : m[1] === 'треть' ? 3 : m[1] === 'четверть' ? 4 : 10
    return is(Number(m[2]) / k)
  }
  if ((m = t.match(rx('(?:корень|корня|корню)\\s*(?:квадратн\\p{L}*)?\\s*(?:из|от)?\\s*#')))) return is(Math.sqrt(Number(m[1])))
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:в|во)\s+(\d+|\p{L}+)(?:-?(?:й|ой|ей))?\s*степен/u))) {
    const p = Number(m[2]) || ORDINAL[m[2]]
    if (p) return is(Number(m[1]) ** p)
  }
  if ((m = t.match(rx('#\\s*в\\s+(квадрат|куб)')))) return is(Number(m[1]) ** (m[2] === 'куб' ? 3 : 2))
  if ((m = t.match(rx('(?:квадрат|в квадрате)\\s*(?:числа)?\\s*#')))) return is(Number(m[1]) ** 2)
  // «в 3 раза больше 15»
  if ((m = t.match(rx('в\\s*#\\s*раз\\p{L}*\\s*(больше|меньше)[^\\d]{0,12}#')))) return is(m[2] === 'больше' ? Number(m[1]) * Number(m[3]) : Number(m[3]) / Number(m[1]))
  // среднее
  if (/средн/.test(t)) {
    const all = [...t.matchAll(rx('#', 'gu'))].map((x) => Number(x[1]))
    if (all.length > 1) return { value: all.reduce((a, b) => a + b, 0) / all.length, text: `В среднем *${show(all.reduce((a, b) => a + b, 0) / all.length)}*.` }
  }
  // поделить на людей: «3400 на пятерых», «скинуться по сколько 3400 на 5 человек»
  if ((m = t.match(rx('#@[^\\d]{0,30}?на\\s*#\\s*(?:человек\\p{L}*|чел|друз\\p{L}*|люд\\p{L}*|част\\p{L}*)')) ?? null)) {
    const x = Number(m[1]) / Number(m[2])
    if (Number(m[2])) return { value: x, text: `По *${show(x)}*${rub(x)} на каждого.` }
  }
  const crowd: Record<string, number> = { двоих: 2, троих: 3, четверых: 4, пятерых: 5, шестерых: 6, семерых: 7 }
  if ((m = t.match(/(\d+(?:\.\d+)?)[^\d]{0,30}?на\s+(двоих|троих|четверых|пятерых|шестерых|семерых)/u))) {
    const x = Number(m[1]) / crowd[m[2]]
    return { value: x, text: `По *${show(x)}*${rub(x)} на каждого.` }
  }

  // ——— покупки: «3 пачки по 89 рублей и хлеб за 45» ———
  const each = [...t.matchAll(rx('#\\s*(?:\\p{L}+\\s+){0,3}?по\\s*#\\s*(\\p{L}*)', 'gu'))]
  // «сделать 3 задания по 5 минут» — это дело, а не покупка: считаем, когда просят или речь о деньгах
  if (each.length && (rub(1) || ASKS.test(t) || /(?:за|стоит)\s*\d/u.test(t))) {
    let rest = t
    let total = 0
    for (const e of each) {
      total += Number(e[1]) * Number(e[2])
      rest = rest.replace(e[0], ' ')
    }
    for (const e of rest.matchAll(rx('(?:за|плюс|стоит|\\+)\\s*#', 'gu'))) total += Number(e[1])
    const unit = /^(?:минут|час|дн|день|грамм|метр|километр|литр|раз|страниц)/u.exec(each[0][3])?.[0]
    const forms: Record<string, [string, string, string]> = { минут: ['минута', 'минуты', 'минут'], час: ['час', 'часа', 'часов'], дн: ['день', 'дня', 'дней'], день: ['день', 'дня', 'дней'], грамм: ['грамм', 'грамма', 'граммов'], метр: ['метр', 'метра', 'метров'], километр: ['километр', 'километра', 'километров'], литр: ['литр', 'литра', 'литров'], раз: ['раз', 'раза', 'раз'], страниц: ['страница', 'страницы', 'страниц'] }
    const f = unit ? forms[unit] : rub(1) || !each[0][3] ? (['рубль', 'рубля', 'рублей'] as [string, string, string]) : null
    return is(total, f ? ` ${plural(total, ...f)}` : '')
  }
  // «хлеб 45 молоко 90 и сыр 320 сколько всего»
  if (!/всего\s+\d|всего\s+лишь|только/.test(t) && (/(?:вместе|итого|в сумме|общая сумма|сколько выйдет|сложи|сумм[аеу])/.test(t) || (/всего/.test(t) && /скок|сколько|\?\s*$/.test(t))) && !/[-+*/]/.test(t)) {
    const all = [...t.matchAll(rx('#', 'gu'))].map((x) => Number(x[1]))
    if (all.length > 1) return is(all.reduce((a, b) => a + b, 0))
  }

  // ——— обычный пример ———
  let e = expression(t)
  const bare = /^[\d\s.()+\-*/^]+$/.test(e)
  if (/раздели|подели|умножь|вычти|отними|прибавь|сложи/.test(t)) {
    if ((m = t.match(rx('(?:раздели|подели)\\s*#[^\\d]{0,10}на\\s*#')))) return is(Number(m[1]) / Number(m[2]))
    if ((m = t.match(rx('умножь\\s*#[^\\d]{0,10}на\\s*#')))) return is(Number(m[1]) * Number(m[2]))
    if ((m = t.match(rx('(?:вычти|отними)\\s*(?:из|от)\\s*#\\s*#')))) return is(Number(m[1]) - Number(m[2]))
    if ((m = t.match(rx('(?:вычти|отними)\\s*#\\s*(?:из|от)\\s*#')))) return is(Number(m[2]) - Number(m[1]))
    if ((m = t.match(rx('(?:прибавь|сложи)\\s*#\\s*(?:к|и|с|со)\\s*#')))) return is(Number(m[1]) + Number(m[2]))
  }
  if (!bare && !ASKS.test(t) && !/^\s*(?:а\s+)?\d+(?:\.\d+)?\s*(?:на|\*|\/|\+|-)\s*\d+(?:\.\d+)?\s*$/.test(e)) {
    // без просьбы посчитать пример узнаётся, только если кроме него почти ничего нет
    e = e.replace(FILLER, ' ')
    if (!/^[\d\s.()+\-*/^]+$/.test(e)) return null
  }
  e = e.replace(FILLER, ' ')
  // «17 на 23» — умножение, когда просят посчитать
  e = e.replace(/(\d)\s+на\s+(?=\d)/g, '$1*')
  if ((m = e.match(/^\s*(\d+(?:\.\d+)?)\s+и\s+(\d+(?:\.\d+)?)\s*$/))) e = `${m[1]}+${m[2]}`
  const run = e.match(/[\d(][\d\s.()+\-*/^]*[\d)]/)?.[0]
  if (!run || !/[+\-*/^]/.test(run) || e.replace(run, '').replace(/[\s.,!()]/g, '').length > 12) return null
  // телефон, дата и время — не пример
  if (/^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*$/.test(run) || /\d-\d{2,3}-\d/.test(run) || /\d\s+\d/.test(run)) return null
  const v = calc(run)
  if (v === null) return null
  if (Number.isNaN(v)) return { value: NaN, text: 'На ноль делить *нельзя*, тут даже лапы бессильны.' }
  return is(v)
}
