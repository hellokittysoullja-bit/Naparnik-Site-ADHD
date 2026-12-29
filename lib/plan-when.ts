/**
 * День и время плана — из слов человека (29.12). «Сегодня вечером» ложилось на завтра, утром кот говорил «в Завтра утром»,
 * а бот знал только час и звал в ближайший такой: днём «завтра в 14» звало сегодня же (№2). День теперь считается в одном
 * месте — для кнопок финала, для кота в переписке и для бота.
 *
 * Без зависимостей: файл зовут и память на устройстве, и сервер бота.
 */

const pad = (n: number) => String(n).padStart(2, '0')

/** день по часам устройства: ГГГГ-ММ-ДД */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * «Настенные часы» человека, сложенные в UTC-поля даты: так один и тот же счёт годится и в браузере (местные часы), и на
 * сервере бота (смещение человека от UTC в минутах), и летнее время ничего не сдвигает
 */
const wallOf = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()))
export const wallAt = (ms: number, tzMinutes: number) => new Date(ms + tzMinutes * 60_000)
/** день «настенных часов»: ГГГГ-ММ-ДД */
export const wallKey = (wall: Date) => wall.toISOString().slice(0, 10)

const plusDays = (wall: Date, n: number) => wallKey(new Date(wall.getTime() + n * 86_400_000))

/** ночью человек ещё не ложился: его «завтра» — это наступающее утро, то есть уже сегодня по календарю */
const NIGHT_UNTIL = 5
const isNight = (wall: Date) => wall.getUTCHours() < NIGHT_UNTIL

/** граница слова по-русски: \b кириллицу не знает */
const w = (body: string) => new RegExp(`(?<!\\p{L})(?:${body})(?!\\p{L})`, 'iu')

const WEEKDAYS = ['воскресень[ея]', 'понедельник', 'вторник', 'сред[ау]', 'четверг', 'пятниц[ау]', 'суббот[ау]'].map(w)
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'ма[йя]', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const DATE_WORD = w(`(\\d{1,2})\\s+(${MONTHS.join('|')})\\p{L}*`)
// «15.11», но не время «10.30»: месяц до двенадцати, и рядом нет «в/к/на … часов»
const DATE_DOT = /(?<![\d.:])(\d{1,2})\.(0[1-9]|1[0-2])(?:\.\d{2,4})?(?![\d:])/
const AT_TIME = w('в|к|на|с|до|после')

/** ближайший такой день месяца: в этом году или уже в следующем */
function nearestDate(wall: Date, month: number, day: number): string | null {
  if (day < 1 || day > 31) return null
  const today = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate())
  for (const y of [wall.getUTCFullYear(), wall.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, month, day))
    if (d.getUTCMonth() === month && d.getTime() >= today) return wallKey(d)
  }
  return null
}

/** «через полчаса», «через 2 часа», «через 3 дня» → когда это по часам человека */
function afterSpan(when: string, wall: Date): string | null {
  const m = when.match(/(?<!\p{L})через\s+(?:(\d{1,3})\s*|(пол|пару|один|одну)\s*)?(мин|час|ч(?!\p{L})|дн|ден|день|недел)/iu)
  if (!m) return null
  const n = m[1] ? Number(m[1]) : m[2] === 'пару' ? 2 : m[2] === 'пол' ? 0.5 : 1
  const unit = m[3].toLowerCase()
  const ms = unit.startsWith('мин') ? 60_000 : unit.startsWith('ч') ? 3_600_000 : unit.startsWith('недел') ? 7 * 86_400_000 : 86_400_000
  return wallKey(new Date(wall.getTime() + n * ms))
}

/** День, который человек назвал словами; null — не назвал («в 10», «утром», «после обеда») */
export function planDay(when: string | undefined, wall: Date): string | null {
  const t = (when ?? '').trim()
  if (!t) return null
  if (w('сегодня|сейчас|прямо сейчас').test(t)) return wallKey(wall)
  if (w('послезавтра').test(t)) return plusDays(wall, isNight(wall) ? 1 : 2)
  if (w('завтра').test(t)) return plusDays(wall, isNight(wall) ? 0 : 1)
  const span = afterSpan(t, wall)
  if (span) return span
  const word = t.match(DATE_WORD)
  if (word) {
    const month = MONTHS.findIndex((x) => new RegExp(`^${x}`, 'i').test(word[2]))
    return nearestDate(wall, month, Number(word[1]))
  }
  const dot = t.match(DATE_DOT)
  if (dot && !AT_TIME.test(t.slice(0, dot.index).slice(-4))) return nearestDate(wall, Number(dot[2]) - 1, Number(dot[1]))
  const dow = WEEKDAYS.findIndex((re) => re.test(t))
  if (dow >= 0) return plusDays(wall, (dow - wall.getUTCDay() + 7) % 7 || 7)
  return null
}

/**
 * День из живой фразы: «давай завтра в десять», «напомни сегодня в шесть». Только если он назван один: в «сегодня устал,
 * давай завтра» и «завтра экзамен, сегодня повторю» какой из двух — день плана, по словам не понять
 */
export function saidDay(text: string | undefined, wall: Date): string | null {
  const days = new Set([...(text ?? '').matchAll(/(?<!\p{L})(?:сегодня|завтра|послезавтра)(?!\p{L})/giu)].map((m) => m[0].toLowerCase()))
  return days.size === 1 ? planDay([...days][0], wall) : null
}

/**
 * На какой день лёг план: из названного времени, иначе из фразы человека (`said`), иначе на завтра (ночью — на наступающее
 * утро)
 */
export function planDate(when: string | undefined, now = new Date(), said?: string): string {
  const wall = wallOf(now)
  return planDay(when, wall) ?? saidDay(said, wall) ?? plusDays(wall, isNight(wall) ? 0 : 1)
}

const ON_WEEKDAY = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу']
const OF_MONTH = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
/** «план на …»: завтра, пятницу, 15 января. План на пятницу раньше тоже назывался планом на завтра (№2) */
export function onDay(forDate: string, now = new Date()): string {
  const wall = wallOf(now)
  const at = Date.parse(`${forDate}T00:00:00Z`)
  const days = Math.round((at - Date.parse(`${wallKey(wall)}T00:00:00Z`)) / 86_400_000)
  if (!Number.isFinite(days) || days === 1) return 'завтра'
  if (days === 0) return 'сегодня'
  if (days === 2) return 'послезавтра'
  const d = new Date(at)
  return days > 0 && days < 7 ? ON_WEEKDAY[d.getUTCDay()] : `${d.getUTCDate()} ${OF_MONTH[d.getUTCMonth()]}`
}

const DAY_WORD = /^(?:сегодня|завтра|послезавтра|(?:во?\s+)?(?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье))(?!\p{L})[\s,]*/iu

/** в сам день плана: « утром», « в 09:00», « после обеда»; без слов о времени — пусто */
export function whenToday(startTime?: string): string {
  const t = (startTime ?? '').trim().replace(DAY_WORD, '')
  // «через час» было сказано вчера или утром: сейчас это уже неправда
  if (!t || /^через(?!\p{L})/iu.test(t)) return ''
  return /^\d/.test(t) ? ` в ${t}` : ` ${t.charAt(0).toLowerCase()}${t.slice(1)}`
}

/** варианты «Когда следующий раз?»: после девяти вечера и ночью «сегодня вечером» уже прошло */
export const nextTimes = (now = new Date()): string[] => [
  ...(now.getHours() < 21 && now.getHours() >= NIGHT_UNTIL ? ['Сегодня вечером'] : []),
  'Завтра утром',
  'Завтра вечером',
  'Пока не знаю',
]
