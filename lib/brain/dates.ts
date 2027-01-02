import { digits } from './count'
import { cap, plural } from './text'
import { lazy } from '@/lib/quick'

/** Даты, дни недели, «сколько до», возраст и часы. Сегодня — по часам устройства, остальное считается */

const DAY = 86_400_000
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTH_RE = '(январ\\p{L}*|феврал\\p{L}*|март\\p{L}*|апрел\\p{L}*|ма[йяе](?!\\p{L})|июн\\p{L}*|июл\\p{L}*|август\\p{L}*|сентябр\\p{L}*|октябр\\p{L}*|ноябр\\p{L}*|декабр\\p{L}*)'
const monthOf = (w: string) => MONTHS.findIndex((m) => (w.startsWith('ма') && !w.startsWith('мар') ? m === 'мая' : m.startsWith(w.slice(0, 3))))
const WEEK = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
const WEEK_IN = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу']

type Day = { y: number; m: number; d: number }
const utc = ({ y, m, d }: Day) => {
  const t = new Date(Date.UTC(2000, m, d))
  t.setUTCFullYear(y, m, d)
  return t.getTime()
}
const dayOf = (ms: number): Day => {
  const t = new Date(ms)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }
}
const week = (day: Day) => new Date(utc(day)).getUTCDay()
export const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const last = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
const say = (day: Day, year = false) => `${day.d} ${MONTHS[day.m]}${year ? ` ${day.y} года` : ''}`
const days = (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`

/** Православная Пасха: расчёт Меёса по юлианскому календарю и 13 дней разницы (для 1900–2099) */
export function easter(y: number): Day {
  const d = (19 * (y % 19) + 15) % 30
  const e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7
  const m = Math.floor((d + e + 114) / 31)
  const day = ((d + e + 114) % 31) + 1
  return dayOf(utc({ y, m: m - 1, d: day }) + 13 * DAY)
}
/** n-й день недели месяца; n < 0 — с конца */
const nth = (y: number, m: number, wd: number, n: number): Day => {
  if (n > 0) return { y, m, d: 1 + ((wd - week({ y, m, d: 1 }) + 7) % 7) + 7 * (n - 1) }
  const l = last(y, m)
  return { y, m, d: l - ((week({ y, m, d: l }) - wd + 7) % 7) }
}

type Feast = { name: string; to: string; re: RegExp; on: (y: number) => Day }
const fixed = (m: number, d: number) => (y: number) => ({ y, m, d })
const FEASTS: Feast[] = [
  { name: 'Старый Новый год', to: 'Старого Нового года', re: /стар\p{L}+\s+нов\p{L}+\s+год/u, on: fixed(0, 14) },
  { name: 'Новый год', to: 'Нового года', re: /(?:нов\p{L}+\s+год|нг(?!\p{L}))/u, on: fixed(0, 1) },
  { name: 'Католическое Рождество', to: 'католического Рождества', re: /католич\p{L}*\s+рождеств/u, on: fixed(11, 25) },
  { name: 'Рождество', to: 'Рождества', re: /рождеств/u, on: fixed(0, 7) },
  { name: 'День святого Валентина', to: 'Дня святого Валентина', re: /валентин|дн\p{L}+\s+влюбл|день\s+влюбл/u, on: fixed(1, 14) },
  { name: '23 февраля', to: '23 февраля', re: /дн\p{L}+\s+защитник|день\s+защитник/u, on: fixed(1, 23) },
  { name: '8 марта', to: '8 марта', re: /женск\p{L}+\s+д(?:ень|ня)/u, on: fixed(2, 8) },
  { name: 'День смеха', to: 'Дня смеха', re: /д(?:ень|ня)\s+(?:смеха|дурака)/u, on: fixed(3, 1) },
  { name: 'День космонавтики', to: 'Дня космонавтики', re: /космонавтик/u, on: fixed(3, 12) },
  { name: 'Пасха', to: 'Пасхи', re: /пасх/u, on: easter },
  { name: 'Масленица', to: 'Масленицы', re: /маслениц/u, on: (y) => dayOf(utc(easter(y)) - 55 * DAY) },
  { name: 'Троица', to: 'Троицы', re: /троиц/u, on: (y) => dayOf(utc(easter(y)) + 49 * DAY) },
  { name: 'День Победы', to: 'Дня Победы', re: /д(?:ень|ня)\s+победы/u, on: fixed(4, 9) },
  { name: 'День защиты детей', to: 'Дня защиты детей', re: /защит\p{L}+\s+детей/u, on: fixed(5, 1) },
  { name: 'День России', to: 'Дня России', re: /д(?:ень|ня)\s+россии/u, on: fixed(5, 12) },
  { name: 'День знаний', to: 'Дня знаний', re: /д(?:ень|ня)\s+знаний/u, on: fixed(8, 1) },
  { name: 'День учителя', to: 'Дня учителя', re: /д(?:ень|ня)\s+учителя/u, on: fixed(9, 5) },
  { name: 'Хэллоуин', to: 'Хэллоуина', re: /х[эе]лл?оуин/u, on: fixed(9, 31) },
  { name: 'День народного единства', to: 'Дня народного единства', re: /народн\p{L}+\s+единств/u, on: fixed(10, 4) },
  { name: 'День матери', to: 'Дня матери', re: /д(?:ень|ня)\s+матери/u, on: (y) => nth(y, 10, 0, -1) },
  { name: 'лето', to: 'лета', re: /(?<!\p{L})лет[оа](?!\p{L})/u, on: fixed(5, 1) },
  { name: 'осень', to: 'осени', re: /(?<!\p{L})осен[ьи](?!\p{L})/u, on: fixed(8, 1) },
  { name: 'зима', to: 'зимы', re: /(?<!\p{L})зим[аы](?!\p{L})/u, on: fixed(11, 1) },
  { name: 'весна', to: 'весны', re: /(?<!\p{L})весн[аы](?!\p{L})/u, on: fixed(2, 1) },
]

const rx = (s: string, f = 'u') => lazy(s.replaceAll('@M', MONTH_RE), f)

/** Дата из слов: «5 января», «12 апреля 1961», «05.01.2027», «1 марта следующего года». Без года — ближайшая впереди */
function dateIn(t: string, today: Day, next = true): (Day & { year: boolean; from: number; to: number }) | null {
  const a = t.match(rx('(?<!\\d)(\\d{1,2})(?:-?(?:го|е|ое))?\\s+@M(?:\\s+(\\d{4}))?'))
  const b = a ? null : t.match(/(?<!\d)(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?!\d)/)
  const m = a ?? b
  if (!m) return null
  const month = a ? monthOf(a[2]) : Number(b![2]) - 1
  const d = Number(m[1])
  const rawYear = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null
  let y = rawYear ?? today.y
  if (month < 0 || month > 11 || d < 1 || d > last(y, month)) return null
  if (rawYear === null && next && utc({ y, m: month, d }) < utc(today)) y++
  return { y, m: month, d, year: rawYear !== null, from: m.index!, to: m.index! + m[0].length }
}

const hm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
/** Минуты словами: 95 → «1 час 35 минут» */
export function spell(min: number): string {
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = Math.round(min % 60)
  return [d && days(d), h && `${h} ${plural(h, 'час', 'часа', 'часов')}`, (m || (!d && !h)) && `${m} ${plural(m, 'минута', 'минуты', 'минут')}`].filter(Boolean).join(' ')
}
const WORD_HOUR: Record<string, number> = { полночь: 0, полночи: 0, полдень: 12, полудня: 12, час: 1 }
type Clock = { at: number; from: number; to: number; night: boolean; bare: boolean }
/** Часы в тексте: «14:30», «6.30», «в 7 утра», «час ночи», «полпервого». Минуты от полуночи */
function clocks(t: string): Clock[] {
  const out: Clock[] = []
  const r = /(?<![\d.])(?:(\d{1,2})[:.](\d{2})(?!\d)|(\d{1,2})(?:\s*час\p{L}*)?(?=\s*(?:утра|дня|вечера|ночи))|(?<=(?:^|\s)(?:в|до|с|со|к|после|на)\s)(\d{1,2})(?![\d:.%]|\s*(?:минут|мин|час|дн|человек|руб|степен|раз|год|лет|недел|месяц))|(?<!\p{L})(полночь|полночи|полдень|полудня|час)(?=\s*(?:ночи|дня)|(?!\p{L}|\s*(?:назад|спустя)))(?<!\d\s*час)|пол\s?-?(перв|втор|трет|четверт|пят|шест|седьм|восьм|девят|десят|одиннадцат|двенадцат)\p{L}*)\s*(утра|дня|вечера|ночи)?/gu
  const HALF = ['перв', 'втор', 'трет', 'четверт', 'пят', 'шест', 'седьм', 'восьм', 'девят', 'десят', 'одиннадцат', 'двенадцат']
  for (const m of t.matchAll(r)) {
    if (m[5] === 'час' && !m[7]) continue
    let h = m[1] !== undefined ? Number(m[1]) : m[3] !== undefined ? Number(m[3]) : m[4] !== undefined ? Number(m[4]) : m[5] ? WORD_HOUR[m[5]] : HALF.indexOf(m[6])
    const min = m[2] !== undefined ? Number(m[2]) : m[6] ? 30 : 0
    if (h > 24 || min > 59) continue
    const part = m[7]
    // «через три дня экзамен», «за два дня»: это срок, а не три часа дня
    if (part === 'дня' && /(?:через|за|уже|кажд\p{L}+|последн\p{L}+|эти|все|перв\p{L}+|остал\p{L}*|ещ[её]|по)\s*$/u.test(t.slice(0, m.index)) && !/час/u.test(m[0])) continue
    if (part === 'вечера' && h < 12) h += 12
    if (part === 'дня' && h < 7) h += 12
    if (part === 'ночи' && h === 12) h = 0
    out.push({ at: (h % 24) * 60 + min, from: m.index, to: m.index + m[0].length, night: part === 'ночи', bare: !part && m[2] === undefined })
  }
  return out
}

/** Сколько минут названо: «100 минут», «1 час 20 минут», «полтора часа», «полчаса» */
function spanIn(t: string): number | null {
  let min = 0
  let hit = false
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(минут\p{L}*|мин(?!\p{L})|час\p{L}*|ч(?!\p{L})|дн\p{L}*|день|сут\p{L}*|недел\p{L}*|секунд\p{L}*)/gu)) {
    const k = m[2].startsWith('мин') ? 1 : m[2].startsWith('ч') ? 60 : m[2].startsWith('сек') ? 1 / 60 : m[2].startsWith('нед') ? 10080 : 1440
    min += Number(m[1]) * k
    hit = true
  }
  if (/полчаса/.test(t)) {
    min += 30
    hit = true
  }
  if (!hit && /(?<!\p{L})(?:через|плюс|на|за)\s+час(?!\p{L})/u.test(t)) return 60
  return hit ? min : null
}

export type Now = { now: number; tz: number }

export function dates(said: string, { now, tz }: Now): string | null {
  const wall = now + tz * 60_000
  const today = dayOf(wall)
  const minute = Math.floor((wall % DAY) / 60_000)
  const t = digits(said).replace(/\s+/g, ' ')
  const q = /(?<!\p{L})(?:сколько|скок[оа]?|как(?:ой|ое|ая|ие)|когда|через|какого|скоро|который|чему|високосн\p{L}*|во?\s+сколько|долго)(?!\p{L})/u.test(t)
  let m: RegExpMatchArray | null

  // ——— сейчас ———
  if (/(?:который\s+час|сколько\s+(?:сейчас\s+)?врем(?:я|ени)(?:\s+сейчас)?\s*\??$|сколько\s+сейчас\s+врем|время\s+сколько|сколько\s+на\s+часах)/u.test(t)) return `Сейчас *${hm(Math.floor(minute / 60), minute % 60)}*, если часы на твоём устройстве не врут.`
  const ref = /послезавтра/.test(t) ? 2 : /завтра/.test(t) ? 1 : /позавчера/.test(t) ? -2 : /вчера/.test(t) ? -1 : 0
  const refName = { 2: 'Послезавтра', 1: 'Завтра', 0: 'Сегодня', [-1]: 'Вчера', [-2]: 'Позавчера' }[ref]!
  const refPast = ref < 0
  // «какое число в пятницу»: ближайшая пятница
  const on = /(?:какое|какая|какого)\s+(?:\p{L}+\s+){0,2}?(?:числ[оа]|дат[аы])(?!\p{L}).*?(?<!\p{L})(понедельник|вторник|сред[уы]|четверг|пятниц[уы]|суббот[уы]|воскресенье)/u.exec(t)
  if (on) {
    const to = WEEK.findIndex((w) => w.slice(0, 4) === on[1].slice(0, 4))
    const day = dayOf(wall + ((to - week(dayOf(wall)) + 7) % 7 || 7) * DAY)
    return `Это *${say(day)}*, ${WEEK[week(day)]}.`
  }
  if (/(?:какое|какая|какой|какого|что за|скажи|напомни)\s+(?:\p{L}+\s+){0,3}?(?<!\p{L})(?:числ|дат[ауые](?!\p{L}))|(?<!\p{L})(?:числ[оау]|дат[ауые])(?!\p{L})\s+(?:\p{L}+\s+){0,2}?(?:сегодня|завтра|сейчас|какое)|какой\s+(?:(?:сегодня|сейчас|щас|завтра|послезавтра|вчера|был|будет|это|у\s+нас|там|вообще|нынче)\s+)*день\s*\??$|день\s+недели\s+(?:сегодня|завтра|сейчас)|(?:сегодня|завтра|послезавтра|вчера)\s+(?:какой|что\s+за|какое)\s+(?:(?:это|у\s+нас|там|вообще|был|будет)\s+)?(?:день|число)(?:\s+недели)?\s*\??$|какой\s+(?:(?:у\s+нас|там|вообще|же|это)\s+){0,2}(?:сегодня|завтра|послезавтра|вчера)\s+день|какой\s+день\s+(?:недели\s+)?(?:сегодня|завтра|послезавтра|вчера|сейчас)/u.test(t) && !dateIn(t, today) && !/через|рожд/.test(t) && !FEASTS.some((f) => f.re.test(t))) {
    const day = dayOf(wall + ref * DAY)
    return `${refName} ${refPast ? 'было' : ref > 0 ? 'будет' : ''}${refPast || ref > 0 ? ' ' : ''}*${say(day)}* ${day.y} года, ${WEEK[week(day)]}.`
  }
  const beside = /какой\s+(?:\p{L}+\s+){0,2}?год\s+(?:\p{L}+\s+)?(следующ|будущ|прошл)|какой\s+(?:был\s+|будет\s+)?(следующ|будущ|прошл)\p{L}*\s+год(?!\p{L})/u.exec(t)
  if (beside && t.length < 45) {
    const past = (beside[1] ?? beside[2]) === 'прошл'
    return past ? `Прошлый год был *${today.y - 1}*.` : `Следующий год *${today.y + 1}*.`
  }
  if (/какой\s+(?:сейчас|щас)?\s*(?:месяц|год)(?!\p{L})(?!.*(?:осн|отмен|нача|был|родил))|како[йе]\s+(?:сейчас\s+)?время\s+года/u.test(t) && t.length < 45) {
    return /месяц/.test(t) ? `Сейчас *${['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'][today.m]}*.` : /время\s+года/.test(t) ? `Сейчас *${['зима', 'зима', 'весна', 'весна', 'весна', 'лето', 'лето', 'лето', 'осень', 'осень', 'осень', 'зима'][today.m]}*.` : `Сейчас *${today.y}* год.`
  }

  // ——— часы ———
  const at = clocks(t)
  const span = spanIn(t)
  // «легла в час ночи встала в 6.30 сколько спала», «с 9 до 18 сколько часов»
  if (at.length >= 2 && /(?:сколько|скок)/u.test(t) && /(?:спал\p{L}*|посп\p{L}*|час\p{L}*|врем\p{L}*|минут|прош\p{L}+|длил\p{L}*|получ\p{L}*|между|выходит|итого)/u.test(t)) {
    const [a, b] = at
    // «лёг в 11, встал в 7»: вечер, а не утро
    const slept = /лег|лёг|уснул|засну|спал|посп/u.test(t)
    let from = a.at
    if (slept && a.bare && from >= 7 * 60 && from < 12 * 60) from += 720
    let diff = b.at - from
    if (diff <= 0 && !slept && b.bare && b.at < 720 && b.at + 720 > from) diff = b.at + 720 - from
    if (diff <= 0) diff += 1440
    const tail = slept ? (diff < 420 ? ' Маловато, тело это заметит.' : ' Хороший сон.') : ''
    return `*${cap(spell(diff))}*.${tail}`
  }
  // «через 100 минут после 14:30», «14:30 плюс 100 минут», «если выйти в 18:20 и ехать 50 минут»
  if (at.length === 1 && span !== null && q && span < 14 * 1440) {
    const back = /(?:за|раньше|до|минус|чтобы|надо быть|успеть|вставать|встать|проснуться|подъем)/u.test(t) && !/(?:после|плюс|если\s+(?:выйти|выехать|лечь|начать)|через)/u.test(t)
    const x = (((at[0].at + (back ? -span : span)) % 1440) + 1440) % 1440
    return back ? `В *${hm(Math.floor(x / 60), x % 60)}*. ${/(?:лечь|ложи|уснуть|спать|просп)/u.test(t) ? 'А в кровать лучше чуть раньше: сон приходит не сразу.' : 'С запасом на сборы лучше минут на пятнадцать раньше.'}` : `Будет *${hm(Math.floor(x / 60), Math.round(x % 60))}*.`
  }
  // «через 40 минут это во сколько»
  if (!at.length && span !== null && /через/.test(t) && /(?:во?\s+сколько|сколько\s+(?:это\s+)?(?:будет|времени)|который|какое\s+время)/u.test(t) && span < 1440) {
    const x = (minute + span) % 1440
    return `Будет *${hm(Math.floor(x / 60), Math.round(x % 60))}*.`
  }
  // «сколько осталось до 18:00»
  if (at.length === 1 && /(?:сколько|скок|долго)/u.test(t) && /(?:до|остал)/u.test(t) && !dateIn(t, today) && !FEASTS.some((f) => f.re.test(t))) {
    let diff = at[0].at - minute
    if (diff <= 0 && at[0].bare && at[0].at < 720 && at[0].at + 720 > minute) diff = at[0].at + 720 - minute
    if (diff <= 0) diff += 1440
    return `Осталось *${spell(diff)}*.`
  }
  // «90 минут это сколько часов», «сколько минут в 3 часах», «200 минут в часы»
  if (span !== null && !at.length && /(?:сколько|скок|перевед|это|в\s+час|в\s+минут)/u.test(t) && !/через|остал|до\s|назад|спать|сделать|встать/u.test(t)) {
    const asks = t.match(/(?:сколько|скок[оа]?|в)\s+(?:это\s+|будет\s+)?(час|минут|секунд|дн|день|сут|недел)/u)?.[1] ?? (/минут/.test(t) && /(?:сколько|скок|перевед)/u.test(t) ? 'час' : null)
    const from = t.match(/\d+(?:\.\d+)?\s*(минут|мин|час|ч|секунд|дн|день|сут|недел)/u)?.[1]
    if (asks && from && !from.startsWith(asks.slice(0, 2))) {
      const n = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',')
      if (asks === 'час') return span === 90 ? '*Полтора часа*.' : span % 60 && span > 60 ? `*${cap(spell(span))}*.` : `*${n(span / 60)}* ${plural(Number.isInteger(span / 60) ? span / 60 : 2, 'час', 'часа', 'часов')}.`
      if (asks === 'минут') return `*${n(span)}* ${plural(Number.isInteger(span) ? span : 2, 'минута', 'минуты', 'минут')}.`
      if (asks === 'секунд') return `*${n(span * 60)}* ${plural(span * 60, 'секунда', 'секунды', 'секунд')}.`
      if (asks === 'недел') return `*${n(span / 10080)}* ${plural(Number.isInteger(span / 10080) ? span / 10080 : 2, 'неделя', 'недели', 'недель')}.`
      return `*${n(span / 1440)}* ${plural(Number.isInteger(span / 1440) ? span / 1440 : 2, 'день', 'дня', 'дней')}.`
    }
  }

  // ——— календарь ———
  if ((m = t.match(/високосн\p{L}*/u))) {
    const y = Number(t.match(/(\d{4})/)?.[1] ?? 0)
    if (y) return leap(y) ? `Да, ${y} *високосный*: в феврале 29 дней.` : `Нет, ${y} *не високосный*. Ближайший такой будет ${[1, 2, 3, 4, 5, 6, 7, 8].map((k) => y + k).find(leap)}.`
    if (/сколько\s+дн/.test(t)) return 'В високосном году *366* дней, лишний живёт в феврале.'
    if (/следующ|ближайш|когда/.test(t)) return `Ближайший високосный год: *${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => today.y + k).find(leap)}*.`
  }
  if ((m = t.match(rx('сколько\\s+(?:\\p{L}+\\s+)?дней\\s+(?:\\p{L}+\\s+)?в\\s+(?:\\p{L}+\\s+)?@M(?:\\s+(\\d{4}))?')))) {
    const y = m[2] ? Number(m[2]) : today.y
    const mo = monthOf(m[1])
    const n = last(y, mo)
    return mo === 1 && !m[2] ? `В феврале *28* дней, а в високосном году 29.` : `*${days(n)}*.`
  }
  if (/сколько\s+(?:\p{L}+\s+)?дней\s+в\s+(?:обычном\s+)?году/u.test(t)) return 'В обычном году *365* дней, в високосном 366.'
  if (/сколько\s+(?:\p{L}+\s+)?недель\s+в\s+году/u.test(t)) return 'В году *52* недели и ещё день.'

  // возраст: «я 1984 года рождения, сколько стукнет в 2027», «мне было 7 в 1998»
  if ((m = t.match(/(?:родил\p{L}*|рожден\p{L}*|года?\s+рожд\p{L}*|я|мне|ему|ей|мама|папа)\D{0,30}?((?:19|20)\d{2})/u)) && /(?:сколько|скок)/u.test(t) && /(?:лет|стукнет|исполн|годик|год)/u.test(t)) {
    const years = [...t.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d)/g)].map((x) => Number(x[1]))
    const born = Math.min(...years)
    const then = years.length > 1 ? Math.max(...years) : today.y
    const n = then - born
    if (n >= 0 && n < 130) return years.length > 1 ? `*${n}* ${plural(n, 'год', 'года', 'лет')}, когда пройдёт день рождения.` : `*${n}* ${plural(n, 'год', 'года', 'лет')}, если день рождения в этом году уже был. Если нет, пока ${n - 1}.`
  }

  const feast = FEASTS.find((f) => f.re.test(t))
  const named = dateIn(t, today)
  // «сегодня 1 марта» — точка отсчёта из слов человека
  const said1 = t.match(rx('(?:сегодня|если\\s+сегодня|сейчас)\\s+(?:уже\\s+)?(\\d{1,2}\\s+@M(?:\\s+\\d{4})?)'))
  const base = said1 ? dateIn(said1[1], today, false)! : today
  const target: { day: Day; to: string; name: string } | null = (() => {
    if (feast && !(named && !said1)) {
      const y = Number(t.match(/(?<!\d)(20\d{2})(?!\d)/)?.[1] ?? 0)
      let day = feast.on(y || base.y)
      if (!y && utc(day) < utc(base)) day = feast.on(base.y + 1)
      return { day, to: feast.to, name: feast.name }
    }
    const other = said1 ? dateIn(t.replace(said1[0], ' '), base) : named
    return other ? { day: other, to: say(other, other.y !== base.y), name: say(other, other.y !== base.y) } : null
  })()

  // два срока: «сколько дней между 1 марта и 15 апреля», «с 3 по 16 февраля сколько дней»
  if ((m = t.match(rx('с\\s*(\\d{1,2})(?:\\s+@M)?\\s*(?:по|до)\\s*(\\d{1,2})\\s+@M'))) && /сколько/.test(t)) {
    const m2 = monthOf(m[4])
    const m1 = m[2] ? monthOf(m[2]) : m2
    const n = Math.round((utc({ y: today.y + (m1 > m2 ? 1 : 0), m: m2, d: Number(m[3]) }) - utc({ y: today.y, m: m1, d: Number(m[1]) })) / DAY) + 1
    if (n > 0) return `*${days(n)}*, если считать оба крайних.`
  }
  if (/между/.test(t) && named) {
    const other = dateIn(t.slice(named.to), today)
    if (other) return `*${days(Math.abs(Math.round((utc(other) - utc(named)) / DAY)))}*.`
  }

  // «сколько часов до нового года»
  if (target && /(?:сколько|скок|через|долго|скоро|остал|когда|какого\s+числа)/u.test(t) && /(?:до|остал|через|скоро|когда|какого\s+числа)/u.test(t) && !/какой\s+(?:это\s+)?(?:был\s+|будет\s+)?день/u.test(t)) {
    const diff = Math.round((utc(target.day) - utc(base)) / DAY)
    if (/(?:час|минут)\p{L}*/u.test(t) && !said1) {
      const min = diff * 1440 - minute
      if (/минут/.test(t)) return `До ${target.to} *${min}* ${plural(min, 'минута', 'минуты', 'минут')}.`
      const h = Math.floor(min / 60)
      return `До ${target.to} ${h ? `*${h} ${plural(h, 'час', 'часа', 'часов')}*` : ''}${h && min % 60 ? ' и ' : ''}${min % 60 || !h ? `${h ? '' : '*'}${min % 60} ${plural(min % 60, 'минута', 'минуты', 'минут')}${h ? '' : '*'}` : ''}.`
    }
    if (/недел/.test(t)) {
      const w = Math.floor(diff / 7)
      const r = diff % 7
      return `${cap(target.name)} через *${w} ${plural(w, 'неделю', 'недели', 'недель')}*${r ? ` и ${days(r)}` : ''}.`
    }
    if (/месяц/.test(t)) return `До ${target.to} примерно *${Math.round(diff / 30.4)}* ${plural(Math.round(diff / 30.4), 'месяц', 'месяца', 'месяцев')}, точнее ${days(diff)}.`
    if (/(?:сколько|скок|через|скоро|остал|долго)/u.test(t)) return diff === 0 ? `Это *сегодня*!` : diff === 1 ? `Уже *завтра*!` : `До ${target.to} *${days(diff)}*. Это будет ${WEEK[week(target.day)]}.`
    // «когда 9 мая»: число названо, нужен день недели
    if (named && !feast) return `${cap(target.name)} будет *${WEEK[week(target.day)]}*. Осталось ${days(diff)}.`
    // «когда пасха»
    return `${cap(target.name)} ${/^(?:лето|осень|зима|весна)$/.test(target.name) ? 'начнётся' : 'будет'} *${say(target.day)}*${target.day.y !== today.y ? ` ${target.day.y} года` : ''}, ${WEEK[week(target.day)]}. Осталось ${days(diff)}.`
  }
  // день недели даты: «12 апреля 1961 какой был день недели», «5 января какой день»
  if (target && /(?:день|недел|выпадает|какой|попадает|дню)/u.test(t) && (q || /выпада|попада/.test(t))) {
    const w = week(target.day)
    const past = utc(target.day) < utc(today)
    if (feast && !named) return `${cap(target.name)}${target.day.y !== today.y ? ` ${target.day.y} года` : ''} ${past ? 'выпал' : 'выпадает'} на *${WEEK_IN[w]}*, ${say(target.day)}.`
    return `${cap(target.name)}${target.day.y !== today.y && !target.name.includes(String(target.day.y)) ? ` ${target.day.y} года` : ''} ${past ? (w === 0 ? 'было' : [3, 5, 6].includes(w) ? 'была' : 'был') : 'будет'} *${WEEK[w]}*.`
  }
  // «через 45 дней какое число», «какое число через 2 недели», «100 дней назад»
  if ((m = t.match(/(?:через\s+)?(\d+)\s*(дн\p{L}*|день|недел\p{L}*|месяц\p{L}*|год\p{L}*|лет)(\s+назад)?/u)) && /(?:через|назад)/u.test(t) && /(?:числ|дат|день|когда)/u.test(t)) {
    const n = Number(m[1]) * (m[3] ? -1 : 1)
    const day = m[2].startsWith('мес') ? dayOf(utc({ y: base.y, m: base.m + n, d: Math.min(base.d, last(base.y, base.m + n)) })) : /^(?:год|лет)/.test(m[2]) ? { ...base, y: base.y + n } : dayOf(utc(base) + n * (m[2].startsWith('нед') ? 7 : 1) * DAY)
    return `${m[3] ? 'Было' : 'Будет'} *${say(day)}*${day.y !== today.y ? ` ${day.y} года` : ''}, ${WEEK[week(day)]}.`
  }
  // «сколько дней до пятницы», «когда ближайшая суббота»
  if ((m = t.match(/(?:до|ближайш\p{L}+|следующ\p{L}+|когда)\s+(?:\p{L}+\s+)?(воскресень\p{L}*|понедельник\p{L}*|вторник\p{L}*|сред[аыу]|четверг\p{L}*|пятниц\p{L}*|суббот\p{L}*|выходн\p{L}*)/u)) && q && /(?:сколько|когда|скоро|долго|(?<!\p{L})числ|дат[аы]|дн(?:я|ей|и)|день|ближайш|следующ)/u.test(t)) {
    const w = m[1].startsWith('выходн') ? 6 : WEEK.findIndex((x) => x.slice(0, 4) === m![1].slice(0, 4))
    let diff = (w - week(today) + 7) % 7
    if (!diff) diff = 7
    if (m[1].startsWith('выходн') && [0, 6].includes(week(today))) return 'Так сегодня и есть *выходной*!'
    const day = dayOf(utc(today) + diff * DAY)
    return `${cap(m[1].startsWith('выходн') ? 'выходные начнутся' : 'это')} ${m[1].startsWith('выходн') ? `в ${WEEK_IN[w]}` : ''}${m[1].startsWith('выходн') ? ', ' : ' '}*${say(day)}*, через ${days(diff)}.`.replace('Это  ', 'Это ')
  }
  return null
}
