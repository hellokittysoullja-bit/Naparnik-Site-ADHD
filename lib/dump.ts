import type { ClipboardEvent } from 'react'
import { nameless, startOf } from './break-task'
import { careOf, feelingOf, isFeeling, type CareKey } from './care'

/**
 * Слова человека → записи в «Дела» (29.12, №65–68). Правило одно на весь продукт: написанное не пропадает. Каждая строка
 * либо становится делом, либо ложится как написана; не ложатся только чувства, приветствия и беда — на них отвечает кот.
 *
 * Здесь — то, что работает прямо в телефоне, без сети: деление по знакам (`splitDump`) и общий вход (`readDump`), который
 * держит правило для любого разбора. Точнее делит сервер (lib/ai/agents/compile.ts), вход у него тот же.
 */

/** Сколько знаков разбираем за раз. Длиннее — хвост остаётся в поле (`cutDump`), а не обрезается молча */
export const DUMP_MAX = 4000

/** Значки и номера в начале строки списка: «•», «☐», «[x]», «3)», «🛒» — оформление, а не слова дела */
export const LIST_MARK = /^(?:\s*(?:[•▪◦●○■□‣⁃∙·*—–☐☑✓✔✅❌-]+(?!\d)|\[[ xхXХ✓]?\]|\d{1,3}[.)](?!\d)|\p{Extended_Pictographic}[\u200D\uFE0F\u{1F3FB}-\u{1F3FF}\p{Extended_Pictographic}]*))+\s*/u

/** приветствия и благодарности: ни дело, ни его часть */
export const HELLO =
  /^(?:привет(?:ик)?|всем привет|здравствуй(?:те)?|добрый (?:день|вечер)|добр(?:ое|ого) утр[оа]|спасибо(?: большое)?|заранее спасибо|ок|окей|хорошо|ладно|понял[аи]?|и|а|но|да|нет|ну|вот|так|эх|ох|блин|короче)$/i

/** запись словами человека: без значка списка, с заглавной буквы. Ссылка, почта и «eSIM», «iPhone» остаются как есть */
export function asWritten(line: string): string {
  const t = line.replace(LIST_MARK, '').replace(/\s+/g, ' ').trim()
  return /^(?:[a-z0-9.+-]*(?::\/\/|@|\.[a-z])|[a-z]+[A-Z])/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1)
}

/**
 * «1. хлеб 2. молоко 3. яйца» одной строкой (поле склеило переносы) — те же три строки. Режем только по порядку номеров:
 * «встреча в 14. Позвонить» — не список
 */
export function unfold(text: string): string {
  if (!/^\s*1[.)]\s*\D/.test(text) || text.includes('\n')) return text
  let out = ''
  let rest = text
  for (let n = 2; ; n++) {
    const at = rest.search(new RegExp(`\\s${n}[.)]\\s*\\D`))
    if (at < 0) return n > 2 ? out + rest : text
    out += `${rest.slice(0, at)}\n`
    rest = rest.slice(at + 1)
  }
}

/**
 * Список, вставленный в поле для одного дела (Дом, Фокус): однострочное поле само склеивает строки пробелом, и десять дел
 * становились одним. Между строками встаёт «;» — разбор снова видит каждую
 */
export const inOneLine = (text: string) =>
  unfold(text.trim())
    .split(/[\r\n]+/)
    .map((l) => l.replace(LIST_MARK, '').trim())
    .filter(Boolean)
    .join('; ')

/** Вставка в однострочное поле: список остаётся списком, обычный текст вставит сам браузер (null) */
export function pastedList(said: string, value: string, from: number | null, to: number | null): string | null {
  if (!/\S\s*[\r\n]\s*\S/.test(said)) return null
  return value.slice(0, from ?? value.length) + inOneLine(said) + value.slice(to ?? value.length)
}
/** Обработчик вставки для полей «одно дело»: Дом, Фокус, знакомство */
export function pasteInto(e: ClipboardEvent<HTMLInputElement>, set: (v: string) => void): void {
  const { value, selectionStart, selectionEnd } = e.currentTarget
  const list = pastedList(e.clipboardData.getData('text'), value, selectionStart, selectionEnd)
  if (list === null) return
  e.preventDefault()
  set(list)
}
/** Что лежит в таком поле: первое дело — сейчас, остальные ждут в «Делах» (№67) */
export const listOf = (text: string): string[] => {
  const all = text.split(/;\s+/).map((t) => t.trim()).filter(Boolean)
  const deals = all.filter((t) => !isFeeling(t))
  return deals.length ? deals : all.slice(0, 1)
}
/** Реплика кота, когда в поле несколько дел */
export const takeLine = (n: number) => `Возьму *первое*. Остальное (${n - 1}) положу в *Дела*.`

/** Деталь дела, а не новое дело: срок, день, количество, номер, адрес — «презентация, 10 слайдов, до завтра» */
const DAY = '(?:сегодня|завтра|послезавтра|утром|днём|днем|вечером|ночью|(?:в|во|до|к|ко)\\s+(?:завтра|послезавтра|сегодня|конц[аеу]|понедельник|вторник|сред|четверг|пятниц|суббот|воскресень)[а-яё]*)'
const DETAIL = new RegExp(
  `^(?:${DAY}(?:\\s.*\\d.*|\\s+${DAY})?|(?:до|к|ко|в|с|от|на)\\s+\\d.*|(?:не\\s+)?(?:менее|более|меньше|больше|раньше|позже)\\s.*|(?:номер|тел|телефон|кв|квартира|дом|д|корпус|корп|подъезд|этаж|домофон|код|пароль|кабинет|каб)[\\s.\\uF8FE]+.*\\d.*|\\+?\\d[\\d\\s.,:()–-]*(?:\\s?[а-яё%₽]+\\.?)?)$`,
  'i',
)
/** ссылка и почта — одно слово, что бы ни стояло внутри */
export const LINK =
  /(?:https?:\/\/|www\.|t\.me\/)\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?<![\w.@-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ru|com|org|net|io|me|app|dev|su|info|рф)(?![\wа-яё])(?:\/\S*)?/gi
/** точка в конце ссылки — уже конец фразы */
export const linkTail = (m: string) => m.match(/[.,;:!?)»"]+$/)?.[0] ?? ''
/**
 * Точка внутри сокращения («ул. Ленина», «д. 5», «и т. д.», «5 тыс. рублей») и имени файла — не конец дела; на время
 * разбора это знак DOT. После числа сокращение может кончать фразу: «за 2025 г. Позвонить маме» — два дела
 */
export const DOT = '\uF8FE'
const SHORT = 'ул|пр|просп|пер|наб|пл|г|им|д|кв|корп|стр|тел|каб|эт|оф|обл|пос|под|ст|м|руб|тыс|млн|млрд|мин|сек|ч|шт|р|см|кг|гр|л|мл|экз|чел'
const AFTER_WORD = new RegExp(`(?<=^|[\\s,(])(?<!\\d\\s?)(${SHORT})\\.(?=\\s*[\\dА-ЯЁа-яё])`, 'gi')
const AFTER_NUMBER = new RegExp(`(?<=\\d\\s?)(${SHORT})\\.(?=\\s*[а-яё])`, 'g')
export const hideDots = (t: string) =>
  t
    .replace(/(^|\s)т\.\s?([дпке])\./gi, `$1т${DOT} $2${DOT}`)
    .replace(AFTER_WORD, `$1${DOT}`)
    .replace(AFTER_NUMBER, `$1${DOT}`)
    .replace(/(?<=[a-zа-яё0-9_-])\.(?=[a-z])/gi, DOT)

/**
 * Разбор без сети: по запятой, точке с запятой, точке между фразами, новой строке и связкам «ещё», «потом». Между цифрами
 * не режем («14:30», «1,5», «31.12»), деталь остаётся у своего дела. Ничего не выбрасывает
 */
export function splitDump(text: string): string[] {
  const out: string[] = []
  const links: string[] = []
  const hidden = hideDots(
    text.slice(0, DUMP_MAX).replace(LINK, (m) => {
      const tail = linkTail(m)
      return `\uE000${links.push(m.slice(0, m.length - tail.length)) - 1}\uE001${tail}`
    }),
  )
  const show = (t: string) => t.replace(/\uE000(\d+)\uE001/g, (_, i) => links[Number(i)] ?? '').replaceAll(DOT, '.')
  for (const line of unfold(hidden).split('\n')) {
    // «Дела на сегодня:» над списком — заголовок, а не дело
    if (/^\s*(?:мои\s+)?(?:дела|задачи|план[ыа]?|список(?:\s+(?:дел|задач))?|заметки|to-?\s?do)(?:\s+на\s+(?:сегодня|день|неделю|завтра))?\s*:\s*$/i.test(line)) continue
    // деталь приклеивается к делу своей строки; стоит раньше дела («14:00, стоматолог») — ждёт его
    let own = false
    let loose = false
    for (const part of line.replace(LIST_MARK, '').split(/,(?!\d)|;+|\.\s+|[!?…]+\s+|\s+(?:и\s+)?(?:ещё|еще|потом|а также|плюс)\s+/i)) {
      const t = part.replace(/^\s*(?:(?:и|но|а|мне надо|мне нужно|надо|нужно)\s+)+(?=[\p{L}\p{N}\uE000])/iu, '').replace(/[\s.!…]+$/, '').trim()
      if (!/[\p{L}\p{N}\uE000]/u.test(t) || HELLO.test(t)) continue
      const detail = DETAIL.test(t)
      if (own && (detail || loose)) out[out.length - 1] += `, ${show(t)}`
      else out.push(asWritten(show(t)))
      loose = detail && (!own || loose)
      own = true
    }
  }
  return out
}

export type Dump = {
  items: string[]
  /** слова кота: текст — чувство, беда или приветствие, класть нечего (или рядом с делами стоит беда) */
  reply?: string
  /** беда: рядом с ответом — кнопки звонка */
  care?: CareKey
  /** слова о беде: делом они не станут, но и не пропадут — остаются в поле */
  left?: string
}
/** Класть нечего, а текст есть: кот говорит почему, а не прячет кнопку */
export const NO_DEALS = 'Слышу тебя. Дела тут пока *нет*, и это нормально. Появится, пиши сюда.'

/**
 * Один вход для любого разбора. Беда не становится делом, остальные дела из того же текста рядом остаются; чувство —
 * тёплая строка. Пустой список без слов кота невозможен: либо записи, либо понятно, почему их нет
 */
export function readDump(text: string, parse: (t: string) => string[] = splitDump): Dump {
  const t = text.slice(0, DUMP_MAX).trim()
  if (!/[\p{L}\p{N}]/u.test(t)) return { items: [] }
  const care = careOf(t)
  if (care) {
    const parts = t.split(/(?<=[\n.,;!?])/)
    const calm = parts.filter((p) => !careOf(p))
    // беда видна только во всём тексте целиком — не делим и ничего не кладём
    const whole = calm.length === parts.length
    const items = whole ? [] : parse(calm.join('').trim()).filter((i) => !careOf(i) && !isFeeling(i))
    const left = whole ? t : parts.filter((p) => careOf(p)).join('').trim().replace(/[,;]$/, '')
    return { items, reply: care.line, care: care.key, left }
  }
  const items = nameless(t) ? [] : parse(t).filter((i) => !isFeeling(i))
  // чувство: тёплая строка. Для «выгорания» или «ссоры с мамой» в базе есть план — он рядом, если человек захочет
  const mood = feelingOf(t)
  if (mood) return { items, reply: mood }
  return items.length ? { items } : { items: [], reply: NO_DEALS }
}

/**
 * Длинный текст — по частям: что разбираем сейчас и что останется в поле после «Положить». Граница — конец строки или фразы
 */
export function cutDump(text: string): [now: string, later: string] {
  if (text.length <= DUMP_MAX) return [text, '']
  const head = text.slice(0, DUMP_MAX)
  const at = Math.max(head.lastIndexOf('\n'), head.search(/[.,;!?]\s[^.,;!?]*$/))
  const cut = at > DUMP_MAX / 2 ? at + 1 : startOf(text, DUMP_MAX).length
  return [text.slice(0, cut), text.slice(cut).replace(/^\s+/, '')]
}
