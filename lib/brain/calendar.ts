import { digits } from './count'
import { type Now, spell } from './dates'
import { plain, plural } from './text'
import { lazy } from '@/lib/quick'

/**
 * Время и дни от слов самого человека: «если сегодня вторник, какой день через 10 дней», «встал в 7:45, пары в 9:20»,
 * «с 5 по 23 марта». Свой сегодняшний день кот берёт, только если человек не назвал другой. Обычные вопросы про даты — dates.ts
 */
const DAY = 86_400_000
const WEEK = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
const WD = 'воскресень\\p{L}*|понедельник\\p{L}*|вторник\\p{L}*|сред[аыуе]|средой|четверг\\p{L}*|пятниц\\p{L}*|суббот\\p{L}*'
const REL: Record<string, number> = { позавчера: -2, вчера: -1, сегодня: 0, сейчас: 0, завтра: 1, послезавтра: 2 }
const REL_RE = 'позавчера|вчера|сегодня|сейчас|завтра|послезавтра'
const LINK = '(?:(?:(?:был\\p{L}*|будет|это|у\\s+нас|уже|только|типа|наступит|стоит)(?!\\p{L})|[-:,])\\s*)*'
const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма[йея]', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
const MONTH_RE = `(${MONTHS.map((m) => (m.includes('[') ? m : `${m}\\p{L}*`)).join('|')})(?!\\p{L})`
const monthOf = (w: string) => MONTHS.findIndex((m) => new RegExp(`^${m}`, 'u').test(w))
const wd = (w: string) => WEEK.findIndex((x) => x.slice(0, 4) === w.slice(0, 4))
const re = (s: string) => lazy(s.replaceAll('@W', WD).replaceAll('@R', REL_RE).replaceAll('@L', LINK).replaceAll('@M', MONTH_RE), 'u')
const mod = (a: number, b: number) => ((a % b) + b) % b
const days = (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const ANCHOR = [re('(?<!\\p{L})(@R)\\s+@L(@W)(?!\\p{L})'), re('(?<!\\p{L})(@W)\\s+@L(@R)(?!\\p{L})')]
const STEP = /(?<!\p{L})(через|спустя|назад|плюс|минус)?\s*(\d{1,5})\s*(дн\p{L}*|день|сут\p{L}*|недел\p{L}*)(?:\s+(назад|спустя|вперед|после))?/u

/** «сегодня вторник, какой день будет через 10 дней», «какой день был вчера, если завтра суббота» */
function weekday(t: string, today: number): string | null {
  const [a, b] = [ANCHOR[0].exec(t), ANCHOR[1].exec(t)]
  const m = a ?? b
  if (!m) return null
  const day = wd(a ? m[2] : m[1])
  const from = REL[a ? m[1] : m[2]]
  if (day < 0 || from === undefined) return null
  const rest = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`
  const zero = mod(day - from, 7)
  const step = STEP.exec(rest.replace(/(?<!\p{L})(через|спустя)\s+(?=недел)/gu, '$1 1 '))
  const rel = new RegExp(`(?<!\\p{L})(${REL_RE})(?!\\p{L})`, 'u').exec(rest)
  const asks = /(?<!\p{L})(?:как(?:ой|ое|им)|что|чё|че|сколько|когда|во?\s+что|угадай|скажи)(?!\p{L})/u.test(rest) || /\?/.test(t)
  if (step && asks && (step[1] || step[4])) {
    const back = step[1] === 'назад' || step[1] === 'минус' || step[4] === 'назад'
    const n = Number(step[2]) * (step[3].startsWith('недел') ? 7 : 1) * (back ? -1 : 1)
    const base = rel && REL[rel[1]] ? REL[rel[1]] : 0
    const w = WEEK[mod(zero + base + n, 7)]
    const weeks = Math.floor(Math.abs(n) / 7)
    const tail = Math.abs(n) > 7 && Math.abs(n) % 7 ? ` ${cap(days(Math.abs(n)))} это ${weeks} ${plural(weeks, 'неделя', 'недели', 'недель')} и ещё ${days(Math.abs(n) % 7)}.` : ''
    return `*${cap(w)}*.${tail}`
  }
  if (rel && asks) return `*${cap(WEEK[mod(zero + REL[rel[1]], 7)])}*.`
  // «сегодня же среда?» — сверяем с настоящим днём
  if (from >= -1 && from <= 1 && /\?|(?<!\p{L})(?:да|правда|верно|или\s+(?:нет|я))(?!\p{L})/u.test(t) && t.split(' ').length <= 6) {
    const real = mod(today + from, 7)
    const name = { [-1]: 'вчера', 0: 'сегодня', 1: 'завтра' }[from]!
    return real === day ? `Да, ${name} *${WEEK[real]}*.` : `Нет, ${name} *${WEEK[real]}*. Дни недели и меня путают.`
  }
  return null
}

const CLOCK = /(?<![\d.,])([01]?\d|2[0-4])[:.]([0-5]\d)(?![\d.])/g

export function calendar(said: string, { now, tz }: Now): string | null {
  const wall = now + tz * 60_000
  const date = new Date(wall)
  const year = date.getUTCFullYear()
  const t = digits(said.replace(/[–—]/g, '-')).replace(/ё/g, 'е')
  const many = /(?<!\p{L})(?:сколько|скок[оа]?|долго|длится|длиться|успею|успеваю|хватит)(?!\p{L})/u.test(t)
  let m: RegExpExecArray | null

  const w = weekday(t, date.getUTCDay())
  if (w) return w

  // «сколько четвергов в январе 2027»
  if (many && (m = re('сколько\\s+(?:\\p{L}+\\s+)?(воскресений|понедельников|вторников|сред|четвергов|пятниц|суббот|выходных|рабочих\\s+дней|будних\\s+дней|будней)\\s+(?:\\p{L}+\\s+)?в\\s+(?:@M|этом\\s+месяце)(?:\\s+(\\d{4}))?').exec(t))) {
    const mo = m[2] ? monthOf(m[2]) : date.getUTCMonth()
    // «в январе» без года — ближайший январь, а не прошедший
    const y = m[3] ? Number(m[3]) : mo < date.getUTCMonth() ? year + 1 : year
    const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()
    const all = Array.from({ length: last }, (_, i) => new Date(Date.UTC(y, mo, i + 1)).getUTCDay())
    const off = /^выходн/.test(m[1])
    const work = /рабоч|будн/.test(m[1])
    const day = wd(m[1])
    const on = all.flatMap((d, i) => ((off ? d === 0 || d === 6 : work ? d > 0 && d < 6 : d === day) ? [i + 1] : []))
    return `*${on.length}*${off ? ', если без праздников' : work ? ', если праздники не считать' : `: ${on.slice(0, -1).join(', ')} и ${on.at(-1)} числа`}.`
  }

  // «сколько лет прошло с 1945 года», «сколько лет назад был 2008»
  if (many && /сколько\s+(?:уже\s+)?лет/u.test(t) && (m = /(?:прошло|назад|минуло|с|от)\s+(?:\p{L}+\s+){0,2}?(1\d{3}|20\d{2})/u.exec(t)) && !/родил|рожд|исполн|стукн/u.test(t)) {
    const n = year - Number(m[1])
    if (n > 0) return `*${n}* ${plural(n, 'год', 'года', 'лет')}, если считать до ${year} года.`
    if (n < 0) return `Он ещё *впереди*, через ${-n} ${plural(-n, 'год', 'года', 'лет')}.`
  }
  // «маме 60, в каком году она родилась»
  if (/как(?:ого|ой|ом)\s+(?:\p{L}+\s+){0,2}?год(?:а|у)?\s+(?:\p{L}+\s+)?(?:рожд|родил)|год\s+рождения/u.test(t) && (m = /(?<!\d)(\d{1,3})(?!\d)/.exec(t)) && Number(m[1]) < 120 && Number(m[1]) > 0) {
    const y = year - Number(m[1])
    return `*${y}*, а если день рождения в этом году ещё впереди, то ${y - 1}.`
  }

  // «с 5 по 23 марта сколько дней», «отпуск с 28 декабря по 8 января»
  if ((m = re('(?<!\\p{L})(?:с|со|от)\\s*(\\d{1,2})(?:\\s+@M)?\\s*(?:по|до|-)\\s*(\\d{1,2})\\s+@M(?:\\s+(\\d{4}))?').exec(t)) && /сколько|скок|дней|дня|долго/u.test(t)) {
    const m2 = monthOf(m[4])
    const m1 = m[2] ? monthOf(m[2]) : m2
    const y = m[5] ? Number(m[5]) : year
    const n = Math.round((Date.UTC(m1 > m2 ? y + 1 : y, m2, Number(m[3])) - Date.UTC(y, m1, Number(m[1]))) / DAY)
    if (n > 0) return `*${days(n + 1)}*, если считать и первый, и последний. Без первого ${n}.`
  }

  // двое часов: «встал в 7:45, пары в 9:20, сколько у меня есть», «урок с 8:30 до 9:15»
  const at = [...t.matchAll(CLOCK)].map((x) => (Number(x[1]) % 24) * 60 + Number(x[2]))
  if (at.length === 2 && many && !/стоит|руб|₽|цен|спал|посп|лег|уснул|заснул|градус|км\s*\/|темп/u.test(t)) {
    const sooner = /(?:успею|успеваю|хватит)/u.test(t)
    // «поезд в 14:10, сейчас 12:50»: считать надо от «сейчас»
    const flip = new RegExp('(?:сейчас|щас|уже|на\\s+часах)\\s+(?:\\p{L}+\\s+)?\\d', 'u').exec(t)
    const second = [...t.matchAll(CLOCK)][1].index
    const [a, b] = flip && flip.index + flip[0].length >= second - 1 ? [at[1], at[0]] : at
    let gap = b - a
    if (gap <= 0) gap += 1440
    if (gap === 1440) return null
    return sooner ? `В запасе *${spell(gap)}*. Вычти дорогу и сборы, и будет видно.` : `*${cap(spell(gap))}*.`
  }
  return null
}

/** «сколько секунд в часе и двадцати минутах» → «в 1 часе и 20 минутах»: число у часа называют не всегда */
export function oneHour(said: string): string {
  return plain(said).replace(/(?<!\p{L})(в|во)\s+(час[еу]?|сутках|дне|неделе|минуте)\s+и\s+(?=\S)/gu, '$1 1 $2 и ')
}
