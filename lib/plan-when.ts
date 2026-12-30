/**
 * День плана (29.12). «Сегодня вечером» ложилось на завтра, а бот знал только час и звал в ближайший такой: днём «завтра в
 * 14» звало сегодня же (№2). День считается в одном месте — для кнопок финала, для кота в переписке и для бота. Здесь только
 * счёт дней: он нужен памяти, то есть каждому экрану. Слова человека («через месяц», «5 числа») читает lib/when.ts.
 *
 * Без зависимостей: файл зовут и память на устройстве, и сервер бота.
 */

const pad = (n: number) => String(n).padStart(2, '0')
const DAY_MS = 86_400_000

/** день по часам устройства: ГГГГ-ММ-ДД */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * «Настенные часы» человека, сложенные в UTC-поля даты: так один и тот же счёт годится и в браузере (местные часы), и на
 * сервере бота (смещение человека от UTC в минутах), и летнее время ничего не сдвигает
 */
export const wallOf = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()))
export const wallAt = (ms: number, tzMinutes: number) => new Date(ms + tzMinutes * 60_000)
/** день «настенных часов»: ГГГГ-ММ-ДД */
export const wallKey = (wall: Date) => wall.toISOString().slice(0, 10)
export const plusDays = (wall: Date, n: number) => wallKey(new Date(wall.getTime() + n * DAY_MS))
/** сколько дней от сегодня до этого дня; NaN — это не день */
export const daysTo = (day: string, wall: Date) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${wallKey(wall)}T00:00:00Z`)) / DAY_MS)

/** ночью человек ещё не ложился: его «завтра» — это наступающее утро, то есть уже сегодня по календарю */
const NIGHT_UNTIL = 5
export const isNight = (wall: Date) => wall.getUTCHours() < NIGHT_UNTIL
/** день не назван — план на завтра (ночью — на наступающее утро) */
export const nextDay = (now = new Date()) => plusDays(wallOf(now), isNight(wallOf(now)) ? 0 : 1)

const ON_WEEKDAY = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу']
const OF_MONTH = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const dateOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`))
/** «пятницу»: в винительном падеже, для «в …», «на …», «каждую …» */
export const weekdayOf = (day: string): string => ON_WEEKDAY[dateOfDay(day).getUTCDay()]
/** «план на …»: завтра, пятницу, 15 января. План на пятницу раньше тоже назывался планом на завтра (№2) */
export const onDay = (forDate: string, now = new Date()): string => dayName(forDate, wallOf(now)) ?? 'завтра'
/** то же по часам человека; null — это не день */
export function dayName(day: string, wall: Date): string | null {
  const days = daysTo(day, wall)
  if (!Number.isFinite(days)) return null
  if (days >= 0 && days < 3) return ['сегодня', 'завтра', 'послезавтра'][days]
  return days > 0 && days < 7 ? weekdayOf(day) : `${dateOfDay(day).getUTCDate()} ${OF_MONTH[dateOfDay(day).getUTCMonth()]}`
}

/** Примерный час из слов плана: только чтобы утренняя договорённость шла раньше вечерней. Не сказано — днём */
export function hourIn(words = ''): number {
  const w = words.toLowerCase()
  const part = w.includes('утр') ? 9 : w.includes('вечер') ? 19 : w.includes('ноч') ? 23 : 13
  const said = /\d{1,2}/.exec(w)
  return !said ? part : Number(said[0]) < 12 && part >= 19 ? Number(said[0]) + 12 : Number(said[0])
}

const TONIGHT = 'Сегодня вечером'
/** варианты «Когда следующий раз?»: после девяти вечера и ночью «сегодня вечером» уже прошло */
export const nextTimes = (now = new Date()): string[] => [
  ...(now.getHours() < 21 && now.getHours() >= NIGHT_UNTIL ? [TONIGHT] : []),
  'Завтра утром',
  'Завтра вечером',
  'Пока не знаю',
]
/** день этих кнопок: слов тут три, и весь разбор времени ради них экрану Фокуса не нужен (совпадает с planDate — тест) */
export const nextTimeDay = (label: string, now = new Date()) => (label === TONIGHT ? dayKey(now) : nextDay(now))
