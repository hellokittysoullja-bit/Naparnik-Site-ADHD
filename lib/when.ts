import { Quick, recall } from './quick'
import { isNight, nextDay, plusDays, wallKey, wallOf } from './plan-when'

/**
 * Когда — из слов человека (30.12). Дни и часы читает только этот файл: кнопки финала, кот в переписке, просьба «напомни» и
 * бот. Раньше у каждого был свой словарь: просьба не знала «5 числа», день не знал «через месяц», и бот ставил напоминание на
 * сегодня. Правило: понял день — назвал его; назван, но не понятен («после праздников», «31 февраля») — `sure: false`, и бот
 * спрашивает, а не ставит наугад.
 *
 * Файл зовут и телефон, и сервер бота. Новое слово о времени — строка в WORDS, а не проверка рядом.
 */
export type When = {
  /** ГГГГ-ММ-ДД; null — день не назван. При `sure: false` — догадка: сайту годится, обещать по ней нельзя */
  day: string | null
  sure: boolean
  /** час по суткам, 0–23; null — не назван */
  hour: number | null
  minute: number
  /** «в 5» без «утра» и «вечера»: какой из двух — по словам не понять */
  loose: boolean
  /** «утром», «вечером» без часа */
  part: Part | null
  /** «через 20 минут» — сколько минут до этого */
  inMinutes: number | null
  /** day — «каждый день», «по утрам»; week — «каждую пятницу», «раз в неделю»; other — другой ритм: «по будням», «каждый час» */
  every: 'day' | 'week' | 'other' | null
  /** «каждый день до пятницы»: последний день; без ритма «до пятницы» — просто день */
  until: string | null
  /** час не назван, но понятно какой примерно: «после работы» — часов в семь. Обещать молча по нему нельзя, предложить — можно */
  guess: number | null
}
export type Part = 'утро' | 'день' | 'вечер' | 'ночь'
type Found = {
  day?: (wall: Date) => string | null
  /** день назван неточно: `day` — догадка или ничего */
  vague?: boolean
  dow?: number
  /** «следующий», «на следующей неделе» — день недели из следующей недели; «этот» — сегодня тоже годится */
  turn?: 'next' | 'this'
  /** «через неделю» рядом с «в пятницу» — пятница той недели */
  weeks?: number
  h?: number
  m?: number
  loose?: boolean
  part?: Part
  mins?: number
  /** «за час до …»: на столько минут раньше названного */
  lead?: number
  guess?: number
  every?: When['every']
  /** сегодня, завтра, послезавтра */
  near?: boolean
  /** в перечислении сказано коротко («5 и 6 января», «в 9, 14 и 20») — то же полностью: «5 января», «в 14» */
  full?: string
}
/** кусок текста про время: где стоит и что значит. due — срок самого дела («к пятнице», «до 10»), а не время зова; till — «до» */
export type TimePiece = { from: number; to: number; due: boolean; till: boolean; found: Found }

/** ближайший такой день: в этом году или уже в следующем; год назван — ровно он. Нет такого дня — null */
function dateOf(wall: Date, month: number, day: number, year?: number): string | null {
  const now = wallKey(wall)
  for (const y of year ? [year] : [wall.getUTCFullYear(), wall.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, month, day))
    if (day > 0 && d.getUTCMonth() === month && wallKey(d) >= now) return wallKey(d)
  }
  return null
}
/** ближайшее такое число: в этом месяце или в одном из следующих («31-го» в феврале — это 31 марта) */
function dayOfMonth(wall: Date, day: number): string | null {
  const now = wallKey(wall)
  for (let i = 0; day > 0 && day < 32 && i < 4; i++) {
    const d = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + i, day))
    if (d.getUTCDate() === day && wallKey(d) >= now) return wallKey(d)
  }
  return null
}
function plusMonths(wall: Date, n: number): string {
  const last = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + n + 1, 0))
  return wallKey(new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(wall.getUTCDate(), last.getUTCDate()))))
}
/** понедельник — 1, воскресенье — 7 */
const iso = (wall: Date) => wall.getUTCDay() || 7
function weekday(wall: Date, dow: number, turn?: 'next' | 'this'): string {
  const near = (dow - wall.getUTCDay() + 7) % 7
  if (turn === 'this') return plusDays(wall, near)
  // «в следующую пятницу» — пятница следующей недели; если это завтра, человек сказал бы «завтра»
  if (turn === 'next') return plusDays(wall, near === 1 ? 8 : 8 - iso(wall) + ((dow || 7) - 1))
  // «во вторник», сказанное во вторник, — следующий: про сегодня говорят «сегодня». Ночью вторник ещё впереди
  return plusDays(wall, near || (isNight(wall) ? 0 : 7))
}

// ——— слова ———
const EDGE = '(?![\\p{L}\\d])'
const NUMBER: Record<string, number> = { пол: 0.5, полтора: 1.5, полторы: 1.5, 'пару-тройку': 2, пару: 2, двое: 2, трое: 3, пяток: 5, десяток: 10, один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, пятнадцать: 15, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50 }
const TENS = 'двадцать|тридцать|сорок|пятьдесят'
const TEEN = 'одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать|восемнадцать|девятнадцать'
const N = `\\d{1,4}(?:[.,]5)?|(?:${TENS})\\s+(?:один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять)|${TEEN}|${Object.keys(NUMBER).join('|')}`
/** «через 2-3 часа», «минут через пять-десять», «через час или два»: по меньшему, чтобы не опоздать */
const RANGE = `(?:(?:\\s?[-–—]\\s?|\\s+или\\s+)(?:${N}))?`
/** «двадцать пять» — 25: телефон, когда диктуешь, пишет и так */
const num = (s: string): number => {
  const [tens, ones] = s.split(/\s+/)
  if (ones) return NUMBER[tens] + NUMBER[ones]
  const teen = TEEN.split('|').indexOf(s)
  return teen >= 0 ? 11 + teen : (NUMBER[s] ?? Number(s.replace(',', '.')))
}

const ORDINAL = 'перв|втор|трет|четверт|пят|шест|седьм|восьм|девят|десят|одиннадцат|двенадцат|тринадцат|четырнадцат|пятнадцат|шестнадцат|семнадцат|восемнадцат|девятнадцат|двадцат'.split('|')
const ORD = `(?:(?:двадцать|тридцать)\\s+)?(?:${ORDINAL.join('|')}|тридцат)(?:ого|ьего|ое|ье|ому|ьему)`
const DAY_NUM = `\\d{1,2}(?:\\s?-?\\s?(?:го|ого|е|ое|му|ому))?|${ORD}`
function ordinal(s: string): number {
  if (/^\d/.test(s)) return parseInt(s, 10)
  const last = s.split(/\s+/).at(-1)!.replace(/(?:ого|ьего|ое|ье|ому|ьему)$/, '')
  return (/^двадцать\s/.test(s) ? 20 : /^тридцать\s/.test(s) ? 30 : 0) + (last === 'тридцат' ? 30 : ORDINAL.indexOf(last) + 1)
}

const MONTH = 'янв(?:ар[ьяюе])?|фев(?:рал[ьяюе])?|мар(?:т[ауе]?)?|апр(?:ел[ьяюе])?|ма[йяюе]|июн[ьяюе]?|июл[ьяюе]?|авг(?:уст[ауе]?)?|сен(?:т(?:ябр[ьяюе])?)?|окт(?:ябр[ьяюе])?|ноя(?:бр[ьяюе])?|дек(?:абр[ьяюе])?'
const month = (s: string) => ['янв', 'фев', 'мар', 'апр', 'ма', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'].findIndex((m) => s.startsWith(m))

const DOW = 'понедельник(?:а|у|ом|ам)?|вторник(?:а|у|ом|ам)?|сред(?:а|у|ы|ой|ам)|(?<=к )среде|четверг(?:а|у|ом|ам)?|пятниц(?:а|у|ы|е|ей|ам)|суббот(?:а|у|ы|е|ой|ам)|воскресен(?:ье|ья|ью|ьем|ьям|ие)|пн|вт|ср|чт|пт|сб|вс'
const dow = (s: string) => ['вос|вс', 'пон|пн', 'вт', 'ср', 'че|чт', 'пя|пт', 'су|сб'].findIndex((p) => new RegExp(`^(?:${p})`).test(s))
const TURN = 'эт(?:от|у|о|и|их|ой|им|ом)|ближайш\\p{L}+|следующ\\p{L}+|след|будущ\\p{L}+|той'
const turn = (s?: string): Found['turn'] => (!s ? undefined : /^(?:эт|ближ)/.test(s) ? 'this' : 'next')

/** «к десяти», «до двух» */
const TEENS = ['тринадцат', 'четырнадцат', 'пятнадцат', 'шестнадцат', 'семнадцат', 'восемнадцат', 'девятнадцат']
const HOUR_WORD = `дв(?:а|ух|ум)|тр(?:и|ех|ем)|четыр(?:е|ех|ем)|пят[ьи]|шест[ьи]|сем[ьи]|вос(?:емь|ьми)|девят[ьи]|десят[ьи]|одиннадцат[ьи]|двенадцат[ьи]|(?:${TEENS.join('|')})[ьи]|двадцат[ьи](?:\\s+(?:один|одного|одному|дв(?:а|ух|ум)|тр(?:и|ех|ем))(?!\\p{L}))?`
function hourWord(s: string): number {
  const teen = TEENS.findIndex((p) => s.startsWith(p))
  if (teen >= 0) return 13 + teen
  if (s.startsWith('двадцат')) return 20 + Math.max(0, ['\\sод', '\\sдв', '\\sтр'].findIndex((p) => new RegExp(p).test(s)) + 1)
  return ['час', 'дв(?!ен)', 'тр', 'че', 'пя', 'ше', 'се', 'во', 'дев', 'дес', 'од', 'двен'].findIndex((p) => new RegExp(`^${p}`).test(s)) + 1
}
const MINUTE_WORD: Record<string, number> = { пять: 5, десять: 10, пятнадцать: 15, двадцать: 20, 'двадцать пять': 25, тридцать: 30, 'тридцать пять': 35, сорок: 40, 'сорок пять': 45, пятьдесят: 50, 'пятьдесят пять': 55, 'ноль ноль': 0, 'ноль-ноль': 0 }
const MW = Object.keys(MINUTE_WORD).sort((a, b) => b.length - a.length).join('|')
const PART_OF = '(?:\\s+(утра|дня|вечера|ночи))?'
const partOf: Record<string, Part> = { утра: 'утро', дня: 'день', вечера: 'вечер', ночи: 'ночь' }
/** «в 10 минут», «к 5 числу», «на 2 этаже», «в 7 классе», «в 3 захода» — не час; «в 10 урок», «в 10 приём» — час */
const NOT_HOUR = `(?!\\s*[%№]|\\s*(?:${[
  'мин(?:ут\\p{L}*)?|сек(?:унд\\p{L}*)?|дн(?:ей|и|ям|ями|ях)|ден(?:ь|ек|ька)|сут(?:ок|ки)|недел\\p{L}*|месяц\\p{L}*|год\\p{L}*|лет|раз(?:а|ик)?|числ[ауо]|человек\\p{L}*|шт\\p{L}*|руб\\p{L}*|процент\\p{L}*|км|кг|м|л|гр?|литр\\p{L}*|метр\\p{L}*|тыс\\p{L}*|дел(?:а|ах)?|мест(?:а|е|ах)?',
  '(?:этаж|урок|подъезд|кабинет|класс|курс|прием|этап|заход|подход|магазин|город|банк|пункт|вариант|корпус|вагон|том|номер|шаг|балл|ряд|градус|раздел)(?:а|е|у|ов|ах|ам|ом|ей)|дом(?:е|у|ов|ах)|сло(?:я|е|ев|ях)',
  '(?:групп|школ|квартир|комнат|палат|пар|глав|страниц|сери|очеред|част|рук|стран|точк|задач|аудитори|окн)(?:ы|и|е|у|ю|ах|ях|ам|ей)',
  MONTH,
].join('|')})(?![\\p{L}\\d]))`

/** «зайти в среду разработки» — не день недели */
const NOT_DAY = '(?!\\s+(?:разработ|обитан|программ|выполн|исполн|общен|обучен|тестир|запуск)\\p{L}*)'
/** без предлога день недели — время, только если стоит отдельно: «пятница, 10:00», «врач вторник в 15», а «отработать субботу» — дело */
function bareDay(m: RegExpMatchArray): Found | null {
  const [t, word] = [m.input!, m[2]]
  const before = t.slice(0, m.index).trimEnd()
  const found = { dow: dow(word), turn: turn(m[1]) }
  // «следующая пятница», «пт 10:00»; «вечером пятницы»
  if (m[1] || word.length === 2) return found
  if (/(?:а|ы|ья)$/.test(word) && !/^(?:сред|пятниц|суббот)а$/.test(word)) return /(?:утр|вечер|ноч)\p{L}*$/u.test(before) ? found : null
  const alone = !before || /[,.;:!?(\n—–-]$/.test(before)
  const timed = /^\s*(?:$|[,.;:!?)\n—–-]|(?:в|к|на|до|с|после|утром|днем|вечером|ночью)(?!\p{L})|\d)/u.test(t.slice(m.index! + m[0].length))
  if (/^(?:пятниц|суббот)а$/.test(word)) return found
  // «окружающая среда», «настроить среду», «освободить вторник»
  if (/^(?:пятниц|суббот|сред)у$/.test(word)) return alone && timed ? found : null
  if (word === 'среда') return timed && !/ая$/.test(before) ? found : null
  return alone || (timed && !/(?:ть|ться|ти|чь)$/.test(before)) ? found : null
}

/** слова после часа, а не то, что считают: «20 и», «20 выпить», «20 про таблетки», «20 напоминай» — но не «20 яиц» */
const AFTER_HOUR = 'и|про|об?|насчет|чтобы?|что|пожалуйста|плиз|завтра|сегодня|каждый|ежедневно|\\p{L}+(?:ть|ться|ти|чь)|(?:напом|поз|раз)?(?:ни|най|инай|буди|ови|вони)(?:те)?|(?:на)?пиши(?:те)?|присылай(?:те)?|пин?н?и|пинай'
/** перед числом назван день: «завтра 15», «в пятницу 18» */
const AFTER_DAY = new RegExp(`(?:^|[\\s,])(?:сегодня|(?:после)?завтра|утром|днем|вечером|ежедневно|кажд\\p{L}+\\s+(?:день|вечер|утро)|(?:${DOW})|\\d{1,2}\\s+(?:${MONTH})|числа)[\\s,]+$`, 'u')
/** перед числом уже стоит час: «в 9, » … «14», «в 9, 14 и » … «20» */
const MORE_HOURS = /(?<![\p{L}\d])(?:в|на|к)\s+\d{1,2}(?:[:.]\d{2})?(?:\s*(?:,|и|,\s*и)\s*\d{1,2}(?:[:.]\d{2})?)*\s*(?:,|и|,\s*и)\s*$/u

/** слова, которые начинают срок самого дела: «сдать к пятнице», «билеты на завтра» */
const DUE = /^(?:к|ко|до|на|перед|под|за|от)\s/

const HALVED = 'час(?:а|ов)?|день|дня|дней|недел\\p{L}*|месяц(?:а|ев)?'
const MANY = 'минут(?:ок|очек)?|час(?:а|ов|ика|иков)|дня|дней|денька|недел(?:и|ь|ьки)|месяц(?:а|ев)'
const UNIT = 'минут\\p{L}*|мин|час(?:а|ов|ик|ика|иков|ок|очек)?|ч|день|дня|дней|ден[её]к|денька|сут(?:ки|ок)|недел\\p{L}*|месяц(?:а|ев)?|месяцок|мес|год(?:а|ик)?|лет'
/** «час-полтора», «часик-другой», «неделю или две»: тоже по меньшему */
const OR_MORE = '(?:(?:\\s?[-–—]\\s?|\\s+или\\s+)(?:друг(?:ой|ую)|дв[ае]|полтор[аы]|три|час)(?:\\s+час(?:а|ов))?)?'
/** Сколько времени — всё, что понимаем после «через»: «20 минут», «минут 10-15», «час с половиной», «1 час 30 минут», «часик-другой». Тем же словам верит и «отложи на …» (lib/tg/move.ts) */
export const SPAN = [
  `(?:${MANY})\\s+(?:на\\s+)?(?:${N})${RANGE}`,
  `(?:(?:${N})\\s+)?(?:(?:${HALVED})\\s+с\\s+половин(?:ой|кой)|с\\s+половин(?:ой|кой)\\s+(?:${HALVED}))`,
  `(?:(?:${N})\\s*)?(?:час(?:а|ов)?|ч)\\s*(?:и\\s+)?(?:${N})(?:\\s*(?:минут\\p{L}*|мин)(?!\\p{L})|(?=\\s*(?:$|[,.;!?)])))`,
  '(?:три\\s+)?четверт[ьи]\\s+часа',
  `(?:${N})${RANGE}\\s*-?\\s*(?:${UNIT})${OR_MORE}`,
  `(?:час(?:ик|ок|очек)?|день(?!\\s+рожд)|ден[её]к|сутки|недел(?:ю|ьку)|месяц(?:ок)?)${OR_MORE}`,
].join('|')
/** [как написано, что значит]. Порядок важен: длинное раньше короткого */
const WORDS: [string, (m: RegExpMatchArray) => Found | null][] = [
  // ——— дата ———
  ['(\\d{4})-(\\d{2})-(\\d{2})', (m) => ({ day: (w) => dateOf(w, +m[2] - 1, +m[3], +m[1]) })],
  [
    `(?:(?:на|к|ко|до|с|со|от|за)\\s+)?(${DAY_NUM})\\s+(${MONTH})(?!\\.\\p{L})(?:\\s+(20\\d{2})(?:\\s*(?:года|год|г)(?!\\p{L})\\.?)?)?`,
    (m) => ({ day: (w) => dateOf(w, month(m[2]), ordinal(m[1]), m[3] ? +m[3] : undefined) }),
  ],
  // «5 и 6 января», «5, 12 и 19 числа»
  [
    `(?:(?:на|к|ко|до|с|со)\\s+)?(${DAY_NUM})(?=\\s*(?:,|и)\\s*(?:(?:${DAY_NUM})\\s*(?:,|и)\\s*){0,8}(?:${DAY_NUM})\\s+(?:(${MONTH})(?!\\.\\p{L})|числ(?:а|у|о))${EDGE})`,
    (m) => ({ day: (w) => (m[2] ? dateOf(w, month(m[2]), ordinal(m[1])) : dayOfMonth(w, ordinal(m[1]))), full: `${m[1]} ${m[2] ?? 'числа'}` }),
  ],
  [`(?:(?:на|к|ко|до|с|со)\\s+)?(${DAY_NUM})\\s+числ(?:а|у|о)`, (m) => ({ day: (w) => dayOfMonth(w, ordinal(m[1])) })],
  ['числ(?:а|у)\\s+(\\d{1,2})(?!\\d|[:.]\\d)', (m) => ({ day: (w) => dayOfMonth(w, +m[1]) })],
  // «в начале восьмого», «в десять минут девятого»: час, а не восьмое число
  [`(?:в|к|ко|до|после)\\s+(начал|конц)\\p{L}\\s+(${ORDINAL.slice(0, 12).join('|')})(?:ого|ьего)(?!\\s+(?:класс|этап|раунд|тайм|век|месяц|семестр)\\p{L}*)${PART_OF}`, (m) => clock(ORDINAL.indexOf(m[2]) || 12, m[1] === 'начал' ? 0 : 45, m[3])],
  [`(?:в\\s+)?(\\d{1,2}|${MW})\\s+минут[ыу]?\\s+(${ORDINAL.slice(0, 12).join('|')})(?:ого|ьего)${PART_OF}`, (m) => clock(ORDINAL.indexOf(m[2]) || 12, /^\d/.test(m[1]) ? +m[1] : MINUTE_WORD[m[1]], m[3])],
  ['(?:(?:на|к|ко|до|с|со)\\s+)?(\\d{1,2})\\s?-?\\s?(?:го|ому|му)', (m) => ({ day: (w) => dayOfMonth(w, +m[1]) })],
  // «пятого» само по себе — число, только если дальше время, глагол или конец: «пятого ученика» — нет
  [`(${ORD})(?=\\s*(?:$|[,.!?]|(?:в|утром|днем|вечером)(?!\\p{L})|\\p{L}+(?:ть|ться|ти|чь)(?!\\p{L})))`, (m) => ({ day: (w) => dayOfMonth(w, ordinal(m[1])) })],
  [
    '(?:(в|на|к|ко|с|со|до|после|от|за)\\s+)?(\\d{1,2})([./])(\\d{1,2})(?:[./](\\d{4}|\\d{2}))?(?![\\d:]|[.,]\\d|\\s*(?:%|км|кг|м|л|р|руб\\p{L}*|тыс|млн)(?!\\p{L}))',
    (m) => {
      const [d, mo] = [+m[2], +m[4]]
      if (d < 1 || d > 31 || mo < 1 || mo > 12 || (!m[5] && m[4].length < 2)) return null
      // «в 10.12» — время; «на 10.10», «к 9.30» и голое «10.10» — тоже: минуты у часа круглые. «на 05.12», «к 10.12» — дата
      const round = mo % 5 === 0 && d > 6 && d < 24
      if (!m[5] && m[3] === '.' && (m[1] === 'в' || (round && (m[1] || m[0] === m.input?.trim())))) return null
      return { day: (w) => dateOf(w, mo - 1, d, m[5] ? +m[5] + (m[5].length < 3 ? 2000 : 0) : undefined) }
    },
  ],
  // ——— через сколько ———
  // «через минут двадцать», «часа через два»
  [`через\\s+(${MANY})\\s+(${N})${RANGE}`, (m) => span(m[2], m[1])],
  [`(${MANY})\\s+через\\s+(${N})${RANGE}`, (m) => span(m[2], m[1])],
  // «через час с половиной», «через два с половиной часа»
  [`(?:через|спустя)\\s+(?:(${N})\\s+)?(?:(${HALVED})\\s+с\\s+половин(?:ой|кой)|с\\s+половин(?:ой|кой)\\s+(${HALVED}))`, (m) => span(String((m[1] ? num(m[1]) : 1) + 0.5), m[2] ?? m[3])],
  // «через 1 час 30 минут», «через час и 20 минут», «через час двадцать», «через четверть часа»
  [`(?:через|спустя)\\s+(?:(${N})\\s*)?(?:час(?:а|ов)?|ч)\\s*(?:и\\s+)?(${N})(?:\\s*(?:минут\\p{L}*|мин)(?!\\p{L})|(?=\\s*(?:$|[,.;!?)])))`, (m) => ({ mins: (m[1] ? num(m[1]) : 1) * 60 + num(m[2]) })],
  ['(?:через|спустя)\\s+(три\\s+)?четверт[ьи]\\s+часа', (m) => ({ mins: m[1] ? 45 : 15 })],
  // «через час-полтора», «через день-два»: по меньшему
  [`(?:через|спустя)\\s+(?:(${N})${RANGE}\\s*-?\\s*)?(${UNIT})${OR_MORE}`, (m) => span(m[1], m[2])],
  ['в\\s+(?:течение\\s+час|ближайш(?:ий|ие)\\s+(?:пол)?час)\\p{L}*', () => ({ mins: 45 })],
  // «за час до вылета», «за 2 дня до экзамена»: раньше на столько же
  [`за\\s+(?:(${N})\\s*)?(минут\\p{L}*|мин|час(?:а|ов|ик|ика)?|ч|день|дня|дней|сут(?:ки|ок)|недел\\p{L}*)\\s+до`, (m) => lead(m[1], m[2])],
  // «скажи, когда пройдёт час», «когда будет 5» — те же «через час» и «в 5»
  [`когда\\s+(?:пройд[уе]т|истеч[уе]т|выйд[уе]т)\\s+(?:(${N})\\s*)?(минут\\p{L}*|мин|час(?:а|ов|ик)?|полчаса)`, (m) => (m[2] === 'полчаса' ? { mins: 30 } : span(m[1], m[2]))],
  [`когда\\s+(?:будет|станет|наступит)\\s+(\\d{1,2})(?:[:.](\\d{2}))?(?!\\d)${NOT_HOUR}(?:\\s*(?:часов|часа|час|ч)(?!\\p{L}))?${PART_OF}`, (m) => clock(+m[1], +(m[2] ?? 0), m[3])],
  // «когда приду домой», «как проснусь», «как только освобожусь»: часов тут нет, но примерно понятно
  [
    '(?:когда|как(?:\\s+только)?)\\s+(?:я\\s+)?(?:(просн|встан|высп|позавтрака)\\p{L}+|(пообеда)\\p{L}+|(поужина)\\p{L}+|(?:буду\\s+|пойду\\s+)?(?:ложиться(?:\\s+спать)?|лягу|спать)|(?:при|вер|до|буд|ока|зай|вый|пой|по|осво|закон|доде|сяд|отдох)\\p{L}*[ую](?:сь)?)(?:\\s+(домой|дома|с\\s+(?:работы|учебы|пар|смены))|\\s+(?:(?:в|на|из|от|к|до|с|со)\\s+\\p{L}+|спать|работать|работу|дела|есть))?',
    (m) => {
      const sleep = /(?:лож|ляг|спать)/.test(m[0])
      const guess = m[1] ? 9 : m[2] ? 14 : m[3] ? 20 : sleep ? 21 : m[4] ? 19 : undefined
      return guess ? { guess } : {}
    },
  ],
  ['когда\\s+(?:время|таймер)\\s+(?:выйдет|закончится|истечет|пройдет|прозвенит)', () => ({})],
  // ——— каждый раз ———
  // «с понедельника по пятницу», «каждый рабочий день»: такого ритма нет ни у кого, но и делом эти слова не станут
  [`(?:с|со)\\s+(?:${DOW})\\s+(?:по|до)\\s+(?:${DOW})|(?:по|в|кажд\\p{L}+)\\s+(?:рабоч|будн)\\p{L}+\\s+д(?:ень|ни|ням)`, () => ({ every: 'other' })],
  // раз в год и раз в месяц — в какой день? Не сказано — спросим
  [`кажд\\p{L}+\\s+(?:год\\p{L}*|месяц\\p{L}*)|(?:(?:один\\s+|1\\s+)?раз\\s+в\\s+)(?:год|месяц)|ежегодно|ежемесячно`, () => ({ every: 'other', vague: true })],
  [`кажд\\p{L}+\\s+(?:${ORDINAL.join('|')})\\p{L}+\\s+(?:день|недел\\p{L}*|месяц)`, () => ({ every: 'other' })],
  [`кажд\\p{L}+\\s+(${DAY_NUM})\\s+числ(?:о|а)`, (m) => ({ every: 'other', day: (w) => dayOfMonth(w, ordinal(m[1])) })],
  [
    `кажд\\p{L}+\\s+(?:(${N})\\s+)?(день|дн(?:я|ей)|утро|вечер|ночь|обед|недел\\p{L}*|месяц\\p{L}*|час\\p{L}*|минут\\p{L}*|полчаса|будн\\p{L}*|выходн\\p{L}*|${DOW})`,
    (m) => often(m[2], Boolean(m[1])),
  ],
  ['ежедневно|(?:один\\s+|1\\s+)?раз\\s+в\\s+(?:день|сутки)', () => ({ every: 'day' })],
  // «по вторникам и четвергам»: у второго «по» нет, а ритм тот же
  [`(?:по\\s+)?(утрам|вечерам|ночам|будням|понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям)|по\\s+(дням|выходным)`, (m) => ({ ...often(m[1] ?? m[2]), full: `по ${m[1] ?? m[2]}` })],
  ['еженедельно|(?:один\\s+|1\\s+)?раз\\s+в\\s+недел(?:ю|ьку)', () => ({ every: 'week' })],
  [`ежечасно|регулярно|(?:дважды|трижды)\\s+в\\s+(?:день|сутки|недел\\p{L}*|месяц)|(?:(?:${N}|несколько)\\s+)?раза?\\s+в\\s+(?:(?:${N})\\s+)?(?:день|дн(?:я|ей)|недел\\p{L}*|месяц\\p{L}*|час\\p{L}*)`, () => ({ every: 'other' })],
  // ——— дни недели ———
  [
    `(?:(?:в|во|на|к|ко|до|с|со|после)\\s+)?(?:(${TURN})\\s+)?выходн(?:ые|ых|ым|ой|ому)`,
    (m) => (/^после/.test(m[0]) ? { vague: true, day: (w) => plusDays(w, 8 - iso(w)) } : { day: (w) => (turn(m[1]) === 'next' ? plusDays(w, 13 - iso(w)) : saturday(w)) }),
  ],
  // чёрная пятница и чистый четверг бывают раз в году: какое это число, спросим
  [`(?:(?:в|во|на|к|ко|до|после|перед)\\s+)?(?:черн|страстн|чист|велик|вербн|прощен|светл)\\p{L}+\\s+(?:${DOW})`, () => ({ vague: true })],
  [`(?:в|во|на|к|ко|до|с|со|от|за|под|перед|после)\\s+(?:(${TURN})\\s+)?(${DOW})${NOT_DAY}`, (m) => ({ dow: dow(m[2]), turn: turn(m[1]), ...(/^после/.test(m[0]) ? { vague: true } : {}) })],
  [`(?:(${TURN})\\s+)?(${DOW})${NOT_DAY}`, bareDay],
  [`(?:на|к|до)\\s+(${TURN})\\s+недел\\p{L}*|на\\s+недел(?:ьк)?е`, (m) => (turn(m[1]) === 'next' ? { turn: 'next', vague: true, day: (w) => plusDays(w, 8 - iso(w)) } : { vague: true })],
  // ——— сегодня и рядом ———
  ['(?:начиная\\s+)?с\\s+сегодняшнего\\s+дня|сегодня(?:\\s+же)?', () => ({ near: true, day: wallKey })],
  ['(?:прямо\\s+)?сейчас', () => ({ day: wallKey })],
  ['(?:на\\s+|до\\s+|с\\s+)?послепослезавтра', () => ({ day: (w) => plusDays(w, isNight(w) ? 2 : 3) })],
  ['(?:на\\s+|до\\s+|к\\s+|с\\s+)?после\\s?завтра', () => ({ near: true, day: (w) => plusDays(w, isNight(w) ? 1 : 2) })],
  ['(?:начиная\\s+)?с\\s+завтрашнего\\s+дня|(?:на\\s+|до\\s+|к\\s+|(?:начиная\\s+)?с\\s+)?(?:завтра|завтро|завта|зафтра|завтар|звтра)', () => ({ near: true, day: (w) => plusDays(w, isNight(w) ? 0 : 1) })],
  // ——— назван, но какой именно — не понять ———
  [
    `(?:(?:в|во|к|ко|до|с|со|после|ближе\\s+к|на)\\s+)?(?:сам\\p{L}+\\s+)?(начал|середин|конц|конец)\\p{L}?\\s+(?:(${TURN})\\s+)?(дня|рабочего\\s+дня|недели|месяца|года|весны|лета|осени|зимы|${MONTH})`,
    (m) => (/дня$/.test(m[3]) ? { guess: m[1] === 'начал' ? 9 : m[1] === 'середин' ? 13 : m[3] === 'дня' ? 18 : 17 } : { vague: true, day: around(m[1], m[3], turn(m[2]) === 'next') }),
  ],
  [`(?:в|во|на|к|до|с|со)\\s+(${TURN})\\s+(месяц\\p{L}*|год[ау]?)`, (m) => ({ vague: true, ...(turn(m[1]) === 'next' ? { day: (w: Date) => (/^мес/.test(m[2]) ? inMonth(w, 1, 1) : dateOf(w, 0, WORKS, w.getUTCFullYear() + 1)) } : {}) })],
  [`(?:в|во|к|ко|до|с|со|после)\\s+(${MONTH})(?!\\.\\p{L})`, (m) => ({ vague: true, day: (w) => (month(m[1]) === w.getUTCMonth() ? null : dateOf(w, month(m[1]), 1)) })],
  [`(?:(?:${TURN})\\s+)?(лет|зим|весн|осен)(?:ом|ой|ью)|(?:к|до|после)\\s+(лет[ау]|зим[еы]|весн[еы]|осени)`, (m) => ({ vague: true, day: season(m[1] ?? m[2], /^после/.test(m[0])) })],
  // после новогодних и майских — первый рабочий день; «к Новому году» — накануне
  ['(в|во|на|к|ко|под|до|после|перед)\\s+(?:(нов)\\p{L}+\\s+год\\p{L}*|(?:всеми\\s+|этих\\s+|новогодн\\p{L}+\\s+|майск\\p{L}+\\s+)?(?:праздник|каникул)\\p{L}*)', (m) => ({ vague: true, day: holidays(m[1], Boolean(m[2])) })],
  ['(?:в|во|на|к|ко|под|до|после|перед)\\s+(?:рождеств\\p{L}*|пасх\\p{L}*|отпуск\\p{L}*|зарплат\\p{L}*|сесси\\p{L}*|экзамен\\p{L}*|(?:день|дня|дню|днем)\\s+рождени\\p{L}*|др)', () => ({ vague: true })],
  ['на\\s+днях|вчера|позавчера|в\\s+(?:ближайшие\\s+(?:\\p{L}+\\s+)?д(?:ни|ня)|ближайш\\p{L}+\\s+недел\\p{L}+|течение\\s+(?:недел|месяц)\\p{L}*)', () => ({ vague: true })],
  // ——— час ———
  [`(?:(?:в|к|ко|до|после|на)\\s+)?пол(?:овин[еуы])?\\s*-?\\s*(${ORDINAL.slice(0, 12).join('|')})(?:ого|ьего)${PART_OF}`, (m) => clock((ORDINAL.indexOf(m[1]) || 12), 30, m[2])],
  [`(?:в\\s+)?четверть\\s+(${ORDINAL.slice(0, 12).join('|')})(?:ого|ьего)${PART_OF}`, (m) => clock((ORDINAL.indexOf(m[1]) || 12), 15, m[2])],
  [`без\\s+(\\d{1,2}|пяти|десяти|пятнадцати|двадцати|четверти)(?:\\s+минут)?\\s+(\\d{1,2}|час|${HOUR_WORD})${PART_OF}`, (m) => clock((/^\d/.test(m[2]) ? +m[2] : hourWord(m[2])) - 1 || 12, 60 - (/^\d/.test(m[1]) ? +m[1] : { пяти: 5, десяти: 10, двадцати: 20 }[m[1]] ?? 15), m[3])],
  ['(до|после)\\s+полудня', (m) => ({ guess: m[1] === 'до' ? 11 : 13 })],
  ['(?:в|к)\\s+(?:полдень|полудню)', () => ({ h: 12, m: 0 })],
  ['(?:в|к|до|после)\\s+(?:полночь|полуночи)', () => ({ h: 0, m: 0 })],
  [`(?:в|к|ко|до|после|около)\\s+(\\d{1,2})\\s*(?:час(?:а|ов)?|ч)\\s*(?:(\\d{1,2})\\s*(?:минут\\p{L}*|мин)|(\\d{2})(?!\\d))${PART_OF}`, (m) => clock(+m[1], +(m[2] ?? m[3]), m[4])],
  [`(?:(?:часов|часиков|где-то|примерно)\\s+)?(?:(?:в|к|ко|около)\\s+(\\d{1,2})\\s?[-–—]\\s?(\\d{1,2})|между\\s+(\\d{1,2})\\s+и\\s+(\\d{1,2}))(?!\\d|[.,:/-]\\d)${NOT_HOUR}${PART_OF}`, (m) => {
    const [a, b] = [+(m[1] ?? m[3]), +(m[2] ?? m[4])]
    // «в 10-30» — минуты, «в 10-11» — от десяти до одиннадцати
    return a < b && b < 25 && (m[3] || b === a + 1 || b % 5) ? clock(a, 0, m[5]) : null
  }],
  [
    `(?:(?:часов|часиков|где-то|примерно)\\s+)?(?:в|к|ко|на|с|со|до|после|около|от|не\\s+поз(?:же|днее))\\s+(\\d{1,2})(?:\\s?[:.-]\\s?(\\d{2})(?!\\d)|\\s(00|05|15|30|45|ноль[\\s-]+ноль)(?!\\d|\\s*мин))?(?!\\d|[.,:/-]\\d)${NOT_HOUR}(?:\\s*(?:часов|часиков|часа|час|ч)(?!\\p{L}))?${PART_OF}`,
    // «на 3 дня» — срок, а не три часа дня
    (m) => (m[4] === 'дня' && /^на\s/.test(m[0]) ? null : clock(+m[1], +(m[2] ?? m[3] ?? 0) || 0, m[4], /^0\d|\d:\d/.test(m[0].replace(/^\D+/, '')))),
  ],
  [`(\\d{1,2}):(\\d{2})(?::\\d{2})?${PART_OF}`, (m) => clock(+m[1], +m[2], m[3], true)],
  // «в 9, 14 и 20 выпить таблетку»: второе и третье число — тоже часы
  [
    `(\\d{1,2})(?:[:.](\\d{2}))?(?!\\d|[.,:/-]\\d)${NOT_HOUR}(?:\\s*(?:часов|часа|час|ч)(?!\\p{L}))?${PART_OF}(?=\\s*(?:$|[,.;:!?)]|(?:${AFTER_HOUR})(?!\\p{L})))`,
    (m) => {
      const f = MORE_HOURS.test(m.input!.slice(0, m.index)) ? clock(+m[1], +(m[2] ?? 0), m[3]) : null
      return f && { ...f, full: `в ${m[0]}` }
    },
  ],
  // «3 часа дня»; «3 дня» без предлога — срок
  [`(\\d{1,2})(?:[.](\\d{2}))?(?:\\s*(?:часов|часа|час|ч)\\s+(дня)|(?:\\s*(?:часов|часа|час|ч))?\\s+(утра|вечера|ночи))`, (m) => clock(+m[1], +(m[2] ?? 0), m[3] ?? m[4])],
  // голое «10», «10.30», «10 часов» — час, только если больше ничего не сказано
  ['(?<=^[\\s,.—–-]*)(\\d{1,2})(?:[.\\s-](\\d{2}))?(?:\\s*(?:часов|часа|час|ч))?(?=\\s*[.!)]*\\s*$)', (m) => clock(+m[1], +(m[2] ?? 0), undefined, m[2] !== undefined)],
  // «завтра 15», «в пятницу 18 позвонить»: число сразу после дня — час
  [`(\\d{1,2})(?:[.](\\d{2}))?(?!\\d|[.,:/-]\\d)(?=\\s*(?:$|[,.;!?)]|(?:${AFTER_HOUR})(?!\\p{L})))`, (m) => (AFTER_DAY.test(m.input!.slice(0, m.index)) ? clock(+m[1], +(m[2] ?? 0)) : null)],
  [
    `(?:(?:часов|часиков|где-то|примерно)\\s+)?(?:в|к|ко|до|после|около|не\\s+поз(?:же|днее))\\s+(${HOUR_WORD})(?:\\s+(?:часов|часа)(?!\\p{L}))?(?:\\s+(${MW})(?:\\s+минут)?)?${NOT_HOUR}(?:\\s+(?:часов|часа)(?!\\p{L}))?${PART_OF}`,
    (m) => clock(hourWord(m[1]), m[2] ? MINUTE_WORD[m[2]] : 0, m[3]),
  ],
  // «на пятнадцать часов», «на семь тридцать», «врача на семь»; «на пять минут» и «на пять частей» — не час
  [`на\\s+(${HOUR_WORD})(?:\\s+часов(?!\\p{L})(?:\\s+(${MW}))?|\\s+(${MW})|(?=\\s*[.!?)]*\\s*$))(?!\\p{L}|\\s+(?:минут|час|дн|недел)\\p{L}*)`, (m) => clock(hourWord(m[1]), MINUTE_WORD[m[2] ?? m[3]] ?? 0)],
  // «девять вечера», «час дня»; одно слово «девять» — час, только если больше ничего не сказано
  [`(час|${HOUR_WORD})(?:\\s+часов|\\s+часа)?(?:\\s+(${MW}))?\\s+(утра|дня|вечера|ночи)`, (m) => (m[3] === 'дня' && !/час/.test(m[0]) ? null : clock(hourWord(m[1]), m[2] ? MINUTE_WORD[m[2]] : 0, m[3]))],
  [`(?<=^[\\s,.—–-]*)(${HOUR_WORD})(?:\\s+часов|\\s+часа)?(?:\\s+(${MW}))?(?=\\s*[.!)]*\\s*$)`, (m) => clock(hourWord(m[1]), m[2] ? MINUTE_WORD[m[2]] : 0)],
  [`(?:в\\s+час(?!\\s+(?:пик|икс))|(?:к|до|после|около)\\s+час[ау])${PART_OF}`, (m) => clock(1, 0, m[1])],
  // ——— часть дня ———
  ['(?:(?:рано|поздно|ближе\\s+к|под|к|с|на|до)\\s+)?(утр(?:ом|а|у|о|ечком|ечка)|вечер(?:ом|а|у|ок|ком|ку|очком)|ноч(?:ью|и|ь))(?:\\s+(?:пораньше|попозже))?', (m) => ({ part: part(m[1]) })],
  ['поутру|спозаранку|на\\s+рассвете|с\\s+утреца|(?:в|к)\\s+первой\\s+половин[еы]\\s+дня', () => ({ part: 'утро' })],
  ['(?:под|на)\\s+вечер|на\\s+закате', () => ({ part: 'вечер' })],
  ['днем|(?:во|ко)\\s+второй\\s+половин[еы]\\s+дня', () => ({ part: 'день' })],
  // существительное, а не прилагательное: «на школьный спектакль», «на обеденный стол», «после учебного года» — не о времени
  [
    '(в(?:\\s+районе|\\s+время)?|на|ближе\\s+к|к|до|около|после|перед)\\s+(обед|завтрак|ужин)(?:(?!енн)\\p{L}*|енн\\p{L}+\\s+(?:перерыв|врем)\\p{L}*)|(до|после|перед|на|по\\s+пути\\s+с)\\s+(?:(работ|смен)(?!н|щ|ающ|одат|яг)\\p{L}+|(?:школьн\\p{L}+\\s+)?(учеб|школ|садик|урок)(?!н|ьн)\\p{L}*|(пар)(?:ами)?|(сн)(?:а|ом)|тренировк\\p{L}+)|в\\s+течение\\s+дня|на\\s+день',
    (m) => {
      const after = /^по/.test(m[1] ?? m[3] ?? '')
      if (m[2]) return { guess: { обед: after ? 14 : /^(?:[вн]|около)/.test(m[1]) ? 13 : 11, завтрак: 9, ужин: after ? 20 : 19 }[m[2]] }
      if (m[4]) return { guess: after ? 19 : 9 }
      if (m[5] || m[6]) return { guess: after ? 16 : 9 }
      return m[7] ? { guess: after ? 9 : 21 } : {}
    },
  ],
]

/** n-й месяц от этого, такое-то число */
const inMonth = (w: Date, n: number, day: number) => wallKey(new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth() + n, day)))
/** «в начале недели», «в середине декабря», «в конце месяца»: день примерно — предложить можно, обещать молча нельзя */
function around(edge: string, of: string, next: boolean): Found['day'] {
  const i = /^нач/.test(edge) ? 0 : /^сер/.test(edge) ? 1 : 2
  const date = [1, 15, 28][i]
  if (of === 'недели') return (w) => weekday(w, [1, 3, 5][i], next ? 'next' : 'this')
  if (of === 'месяца') return (w) => (next ? inMonth(w, 1, date) : dayOfMonth(w, date))
  if (of === 'года') return (w) => dateOf(w, [0, 5, 11][i], [WORKS, 1, 25][i], next ? w.getUTCFullYear() + 1 : undefined)
  const n = SEASONS.findIndex((s) => of.startsWith(s))
  if (n >= 0) return (w) => dateOf(w, (11 + n * 3 + i) % 12, date)
  return (w) => dateOf(w, month(of), date)
}
const SEASONS = ['зим', 'весн', 'лет', 'осен']
/** «летом» — с первого июня; сказано летом — какой день, не понять */
function season(word: string, after: boolean): Found['day'] {
  const n = SEASONS.findIndex((s) => word.startsWith(s)) + (after ? 1 : 0)
  return (w) => (!after && Math.floor(((w.getUTCMonth() + 1) % 12) / 3) === n ? null : dateOf(w, (11 + n * 3) % 12, 1))
}
/** первый рабочий день января */
const WORKS = 9
function holidays(prep: string, newYear: boolean): Found['day'] {
  return (w) => {
    const [mo, d] = [w.getUTCMonth(), w.getUTCDate()]
    if (/^(?:к|ко|под|до|перед)$/.test(prep)) return newYear ? dateOf(w, 11, 30) : null
    if (newYear || mo > 9 || (mo === 0 && d < WORKS)) return dateOf(w, 0, WORKS)
    return prep === 'после' && ((mo === 3 && d > 20) || (mo === 4 && d < 12)) ? dateOf(w, 4, 12) : null
  }
}

const saturday = (w: Date) => plusDays(w, Math.max(0, 6 - iso(w)))
/** «каждую пятницу», «по утрам», «каждые выходные»; skip — «каждые 2 недели»: такой ритм — другой */
function often(s: string, skip = false): Found {
  const n = dow(s)
  const daily = /^(?:день|дням|утр|вечер|ноч|обед)/.test(s)
  return { every: skip ? 'other' : daily ? 'day' : n >= 0 || /^недел/.test(s) ? 'week' : 'other', ...(n >= 0 ? { dow: n } : /^вых/.test(s) ? { day: saturday } : {}), ...(/^(?:утр|вечер|ноч)/.test(s) ? { part: part(s) } : {}) }
}
function part(s: string): Part {
  return /^утр/.test(s) ? 'утро' : /^веч/.test(s) ? 'вечер' : 'ночь'
}
function span(n: string | undefined, unit: string): Found {
  const k = n ? num(n) : 1
  if (/^м(?!ес)/.test(unit)) return { mins: k }
  if (/^ч/.test(unit)) return { mins: k * 60 }
  if (/^(?:мес|г|л)/.test(unit)) {
    const months = k * (/^мес/.test(unit) ? 1 : 12)
    return { day: (w) => (Number.isInteger(months) ? plusMonths(w, months) : plusDays(w, Math.round(months * 30))) }
  }
  const week = /^нед/.test(unit)
  return { day: (w) => plusDays(w, Math.ceil(k * (week ? 7 : 1))), ...(week && Number.isInteger(k) ? { weeks: k } : {}) }
}
function lead(n: string | undefined, unit: string): Found {
  const k = n ? num(n) : 1
  return { lead: k * (/^м/.test(unit) ? 1 : /^ч/.test(unit) ? 60 : /^нед/.test(unit) ? 7 * 1440 : 1440) }
}
/** exact — «09:00» по суткам, а не «в 9» */
function clock(h: number, m: number, of?: string, exact = false): Found | null {
  if (h > 24 || m > 59) return null
  return { h: h % 24, m, part: of ? partOf[of] : undefined, loose: !of && !exact && h > 0 && h < 12 }
}

let atoms: [Quick, (m: RegExpMatchArray) => Found | null][] | undefined
/** ё → е и маленькие буквы: длина та же, места в тексте не съезжают */
const low = (t: string) => t.toLowerCase().replace(/ё/g, 'е')

/** Всё про время в тексте, по порядку */
export const timeIn: (text: string) => readonly TimePiece[] = recall((text) => {
  atoms ??= WORDS.map(([re, read]) => [new Quick(`(?:${re})${EDGE}`, 'uy'), read])
  const t = low(text)
  const live = atoms.filter(([re]) => re.may(t))
  const out: TimePiece[] = []
  for (const w of t.matchAll(/[\p{L}\d]+/gu)) {
    if (w.index < (out.at(-1)?.to ?? 0)) continue
    for (const [re, read] of live) {
      re.lastIndex = w.index
      const m = re.exec(t)
      const found = m && read(m)
      if (!found) continue
      out.push({ from: w.index, to: w.index + m[0].length, due: DUE.test(m[0]), till: /^до\s/.test(m[0]), found })
      break
    }
  }
  return out
})

/** Соседние куски — одно «когда»: «завтра, в 10», «в пятницу вечером», «завтра и послезавтра» */
export function runsIn(text: string): { from: number; to: number; pieces: TimePiece[] }[] {
  const out: ReturnType<typeof runsIn> = []
  for (const p of timeIn(text)) {
    const last = out.at(-1)
    if (last && /^[\s,]*(?:и\s+)?$/iu.test(text.slice(last.to, p.from))) {
      last.pieces.push(p)
      last.to = p.to
    } else out.push({ from: p.from, to: p.to, pieces: [p] })
  }
  return out
}

/** между двумя временами — только эти слова: второе время — поправка к первому, продолжение или выбор */
const LINK_WORD = 'и|а|ой|ну|нет|не|да|или|либо|лучше|давай|хотя|точнее|вернее|скорее|пожалуй|вс[её]-таки|передумал[аи]?|потом|затем|ещ[её]|также|плюс|снова'
const LINKED = new RegExp(`^[\\s,.—–-]*(?:(?:${LINK_WORD})(?![\\p{L}])[\\s,.—–-]*)*$`, 'iu')
/** «в 10, нет, лучше в 12», «в 10 или в 11», «в 10 и в 18»: где кончается всё это «когда», которое началось в from */
export function whenEnds(text: string, run: { to: number }): number {
  let { to } = run
  for (const r of runsIn(text)) if (r.from >= to && LINKED.test(text.slice(to, r.from))) to = r.to
  return to
}
/** «в 10, нет, лучше в 12» → «в 12»; «не завтра, а в пятницу в 10» → «в пятницу в 10»; «в 10 или в 11» → «в 10» */
export function corrected(text: string): string {
  if (!/(?<!\p{L})(?:не|нет|или|либо|лучше|хотя|точнее|вернее|скорее|передумал)/iu.test(text)) return text
  const runs = runsIn(text)
  const cuts: { from: number; to: number }[] = []
  for (const [i, next] of runs.entries()) {
    const was = runs[i - 1]
    const gap = was ? text.slice(was.to, next.from) : ''
    if (!was || !LINKED.test(gap)) continue
    const not = /(?<!\p{L})не\s+$/iu.exec(text.slice(0, was.from))
    const either = /(?<!\p{L})(?:или|либо)(?!\p{L})/iu.test(gap)
    if (!not && !either && !/(?<!\p{L})(?:нет|лучше|хотя|точнее|вернее|скорее|передумал)/iu.test(gap)) continue
    // из отменённого уходит только то, что назвали заново: «завтра в 10, нет, в 12» — всё ещё завтра
    const [drop, keep] = either ? [next, was] : [was, next]
    for (const p of drop.pieces) if ((saysDay(keep.pieces) && saysDay([p])) || (saysHour(keep.pieces) && saysHour([p]))) cuts.push(p)
    cuts.push({ from: was.to, to: next.from })
    if (not) cuts.push({ from: not.index, to: was.from })
  }
  let out = text
  for (const c of cuts.sort((a, b) => b.from - a.from)) out = `${out.slice(0, c.from)} ${out.slice(c.to)}`
  return out.replace(/\s+/g, ' ').trim()
}

/** «завтра вечером в 8» → завтра, 20:00. Два разных дня — какой из них, по словам не понять */
export function readWhen(text: string | undefined, wall: Date): When {
  const out: When = { day: null, sure: true, hour: null, minute: 0, loose: false, part: null, inMinutes: null, every: null, until: null, guess: null }
  let pieces = timeIn(corrected(text ?? ''))
  // «каждый день до пятницы»: пятница — последний день, а не первый
  const end = pieces.some((p) => p.found.every) ? pieces.find((p) => p.till && isDay(p.found)) : undefined
  if (end) {
    pieces = pieces.filter((p) => p !== end)
    const { day, dow: n, turn: t, vague } = end.found
    out.until = vague ? null : n !== undefined ? weekday(wall, n, t) : (day?.(wall) ?? null)
  }
  const all = pieces.map((p) => p.found)
  // «в среду на следующей неделе», «через две недели в пятницу»: неделя уточняет день, а не спорит с ним
  const weeks = all.find((f) => f.weeks)?.weeks ?? (all.some((f) => f.vague && f.turn === 'next') ? 1 : 0)
  const named = all.some((f) => f.dow !== undefined)
  const exact = named || all.some((f) => f.day && !f.vague)
  for (const f of all) {
    if (f.every) out.every ??= f.every
    if (f.part) out.part ??= f.part
    out.guess ??= f.guess ?? null
    if (f.h !== undefined && out.hour === null) Object.assign(out, { hour: f.h, minute: f.m ?? 0, loose: f.loose ?? false })
    if (f.mins !== undefined && out.inMinutes === null) {
      const at = new Date(wall.getTime() + f.mins * 60_000)
      Object.assign(out, { inMinutes: f.mins, day: wallKey(at), hour: at.getUTCHours(), minute: at.getUTCMinutes(), loose: false })
    }
    if (f.dow === undefined && ((f.vague && exact) || (f.weeks && named) || (!f.day && !f.vague))) continue
    const day = f.dow === undefined ? (f.day?.(wall) ?? null) : weeks ? weekday(new Date(wall.getTime() + (weeks - 1) * 7 * 86_400_000), f.dow, 'next') : weekday(wall, f.dow, f.turn)
    if (f.vague || !day) out.sure = false
    if (out.day && day && out.day !== day) {
      // «в понедельник 5 января»: день недели — пояснение к числу; не сошлись — спросить
      out.sure = false
      if (f.dow === undefined && named) out.day = day
    } else out.day ??= day
  }
  if (out.hour !== null && out.part) {
    // «вечером в 8», «в 3 дня», «в 2 ночи»
    const h = out.hour % 12
    if (out.part === 'вечер' && out.hour < 12) out.hour = h + 12
    if (out.part === 'день' && h > 0 && h < 7) out.hour = h + 12
    if (out.part === 'ночь' && out.hour <= 12) out.hour = h > 8 ? h + 12 : h
    if (out.part === 'утро' && out.hour > 11) out.hour = h
    out.loose = false
  }
  const early = all.find((f) => f.lead)?.lead
  if (early) {
    // «за день до» считается от дня, «за час до» — от часа; не названо, от чего, — придётся спросить
    const days = early >= 1440
    if (!out.day && (days || out.hour === null)) out.sure = false
    if (out.day && days) out.day = plusDays(new Date(`${out.day}T00:00:00Z`), -early / 1440)
    if (!days && out.hour !== null) {
      const at = new Date(Date.parse(`${out.day ?? wallKey(wall)}T00:00:00Z`) + (out.hour * 60 + out.minute - early) * 60_000)
      if (out.day) out.day = wallKey(at)
      Object.assign(out, { hour: at.getUTCHours(), minute: at.getUTCMinutes() })
    }
  }
  return out
}

/** между двумя временами — перечисление, а не поправка («в 10, нет, лучше в 12») */
const AND = /^\s*(?:,|(?:,\s*)?(?:и|плюс|а\s+(?:потом|также|ещ[её]|затем)|потом|затем)(?:\s+(?:потом|ещ[её]|снова))?)\s*$/iu
/**
 * «завтра в 10 и в 18», «в 9, 14 и 20», «во вторник и в четверг в 12», «утром и вечером»: несколько времён в одной просьбе —
 * отдельной фразой каждое. Одно время — как есть. Раньше второе молча пропадало
 */
export function timesIn(said: string): string[] {
  const when = corrected(said)
  const all = timeIn(when)
  const gaps = all.map((p, i) => (i ? when.slice(all[i - 1].to, p.from) : ''))
  if (all.length < 2 || gaps.some((g) => g.trim() && !AND.test(g))) return [when]
  // «через час и через три часа»
  if (all.every((p) => p.found.mins !== undefined)) return all.map((p) => when.slice(p.from, p.to))
  if (all.some((p) => p.found.mins !== undefined || p.found.lead || p.found.weeks || p.found.turn)) return [when]
  type Group = { day: string[]; time: string[]; dow?: boolean }
  const groups: Group[] = [{ day: [], time: [] }]
  for (const [i, p] of all.entries()) {
    const f = p.found
    const text = f.full ?? when.slice(p.from, p.to)
    const timed = f.h !== undefined || (Boolean(f.part) && !f.every)
    if (!timed && !isDay(f) && !f.every) return [when]
    let g = groups.at(-1)!
    // «в понедельник, 5 января» — один день, названный дважды; «завтра и в пятницу» — два
    const twice = !g.time.length && !f.every && g.dow !== (f.dow !== undefined) && !/и/iu.test(gaps[i])
    const again = timed ? g.time.length > 0 : g.day.length > 0 && !twice
    if (again && gaps[i].trim()) groups.push((g = { day: [], time: [] }))
    if (timed) g.time.push(text)
    else {
      // «каждый вторник и четверг»
      const every = groups.at(-2)?.day[0]?.match(/^кажд\p{L}+/iu)?.[0]
      g.day.push(every && f.dow !== undefined && !f.every ? `${every} ${text}` : text)
      g.dow = f.dow !== undefined
    }
  }
  if (groups.length < 2) return [when]
  // день, названный раз, — для всех часов после него («завтра в 10 и в 18»), час — для всех дней перед ним
  const near = (i: number, key: 'day' | 'time', back: number[]) => back.map((k) => groups[i + k]?.[key] ?? []).find((x) => x.length) ?? []
  const steps = groups.map((_, k) => k + 1)
  const out = groups.map((g, i) => [
    ...(g.day.length ? g.day : near(i, 'day', [...steps.map((k) => -k), ...steps])),
    ...(g.time.length ? g.time : near(i, 'time', [...steps, ...steps.map((k) => -k)])),
  ].join(' '))
  return [...new Set(out)].slice(0, 6)
}

const isDay = (f: Found) => Boolean(f.day || f.vague || f.dow !== undefined || f.weeks || f.mins !== undefined)
/** что сказано этими словами: день, час или и то и другое. «После обеда» — тоже про час, хоть он и не назван */
export const saysDay = (pieces: readonly TimePiece[]) => pieces.some((p) => isDay(p.found) || Boolean(p.found.every))
export const saysHour = (pieces: readonly TimePiece[]) => pieces.some((p) => p.found.h !== undefined || p.found.part || p.found.mins !== undefined || !(isDay(p.found) || p.found.every || p.found.lead))

/** День, который человек назвал словами; null — не назвал («в 10», «утром», «после обеда») или такого дня не бывает */
export const planDay = (when: string | undefined, wall: Date) => readWhen(when, wall).day

/** слова, с которыми отвечают на «во сколько?»: «давай лучше завтра в 10, хорошо?» */
const FILL =
  /(?<!\p{L})(?:а|и|ну|да|нет|не|ой|ага|ок(?:ей)?|ладно|хорошо|давай(?:те)?|лучше|можно|может|пусть|тогда|только|уже|где-то|примерно|ровно|часов|пожалуйста|плиз|пж|спасибо|мне|меня|напиши|пиши|позови|зови|будет|удобно|удобнее|нормально|подойд[её]т|подходит|вообще|наверное?|думаю|хочу|бы|же|вот)(?!\p{L})/giu
/** в тексте только время и слова вокруг него: это ответ «когда», а не рассказ, где время мелькнуло */
export function onlyTime(text: string): boolean {
  const pieces = timeIn(text)
  if (!pieces.length) return false
  let rest = text
  for (const p of [...pieces].reverse()) rest = `${rest.slice(0, p.from)} ${rest.slice(p.to)}`
  return (rest.replace(FILL, ' ').match(/[\p{L}\d]/gu)?.length ?? 0) < 2
}

/**
 * День из живой фразы: «давай завтра в десять», «напомни сегодня в шесть». Только если он назван один: в «сегодня устал,
 * давай завтра» и «завтра экзамен, сегодня повторю» какой из двух — день плана, по словам не понять. Дата и день недели
 * среди других слов — чаще день самого события («экзамен 15 января, надо начать»), кроме случая, когда рядом с ними стоит
 * тот же час, что у плана (`hour`): «в пятницу в десять сяду за отчёт»
 */
export function saidDay(text: string | undefined, wall: Date, hour: number | null = null): string | null {
  const t = text ?? ''
  if (onlyTime(t)) return planDay(t, wall)
  for (const r of hour === null ? [] : runsIn(t)) {
    const w = readWhen(t.slice(r.from, r.to), wall)
    if (w.day && w.sure && w.hour !== null && w.hour % 12 === hour! % 12) return w.day
  }
  const days = new Set(timeIn(t).flatMap((p) => (p.found.near ? [p.found.day!(wall)] : [])))
  return days.size === 1 ? [...days][0] : null
}

/** День назван рядом с часом плана, но какой это — не понять («после праздников в 10»): бот спросит, а не поставит ближайший */
export function unsureDay(text: string | undefined, wall: Date, hour: number | null = null): boolean {
  const t = text ?? ''
  if (onlyTime(t)) return !readWhen(t, wall).sure
  return runsIn(t).some((r) => {
    const w = readWhen(t.slice(r.from, r.to), wall)
    return !w.sure && w.hour !== null && hour !== null && w.hour % 12 === hour % 12
  })
}

/**
 * На какой день лёг план: из названного времени, иначе из фразы человека (`said`), иначе на завтра (ночью — на наступающее
 * утро)
 */
export function planDate(when: string | undefined, now = new Date(), said?: string): string {
  const wall = wallOf(now)
  const w = readWhen(when, wall)
  return w.day ?? saidDay(said, wall, w.hour) ?? nextDay(now)
}

/** в сам день плана: « утром», « в 09:00», « после обеда»; без слов о времени — пусто */
export function whenToday(startTime?: string): string {
  let t = startTime ?? ''
  // «через час» было сказано вчера или утром: сейчас это уже неправда
  for (const p of [...timeIn(t)].reverse()) if (isDay(p.found)) t = `${t.slice(0, p.from)} ${t.slice(p.to)}`
  t = t.replace(/^[\s,]+|[\s,]+$/g, '').replace(/\s+/g, ' ')
  if (!t) return ''
  return /^\d/.test(t) ? ` в ${t}` : ` ${t.charAt(0).toLowerCase()}${t.slice(1)}`
}
