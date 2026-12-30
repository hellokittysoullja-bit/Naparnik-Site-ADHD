import type { ClipboardEvent } from 'react'
import { nameless, startOf } from './break-task'
import { careOf, feelingOf, isFeeling, type CareKey } from './care'
import { goesOn, hangs, leads } from './hangs'
import { startsWithVerb } from './infinitive'
import { DOT, LIST_MARK, MORE, dress, goesWith, hideGroups, isMarked, markMessages, partsOf } from './lines'

/**
 * Слова человека → записи в «Дела» (29.12, №65–68). Правило одно на весь продукт: написанное не пропадает. Каждая строка
 * либо становится делом, либо ложится как написана; не ложатся только чувства, приветствия и беда — на них отвечает кот.
 *
 * Здесь — то, что работает прямо в телефоне, без сети: деление по знакам (`splitDump`) и общий вход (`readDump`), который
 * держит правило для любого разбора. Точнее делит сервер (lib/ai/agents/compile.ts), вход у него тот же.
 */

/** Сколько знаков разбираем за раз. Длиннее — хвост остаётся в поле (`cutDump`), а не обрезается молча */
export const DUMP_MAX = 4000

/** приветствия и благодарности: ни дело, ни его часть */
export const HELLO =
  /^(?:привет(?:ик)?|всем привет|здравствуй(?:те)?|добрый (?:день|вечер)|добр(?:ое|ого) утр[оа]|ура|p[.\uF8FE]?\s?s|з[.\uF8FE]?ы|спасибо(?: большое)?|заранее спасибо|ок|окей|хорошо|ладно|понял[аи]?|и|а|но|да|нет|ну|вот|так|эх|ох|блин|короче)$/i

/** запись словами человека: без значка списка, с заглавной буквы. Ссылка, почта и «eSIM», «iPhone» остаются как есть */
export function asWritten(line: string): string {
  const t = line.replace(LIST_MARK, '').replace(/\s+/g, ' ').trim()
  return /^(?:[a-z0-9.+-]*(?::\/\/|@|\.[a-z])|[a-z]+[A-Z])/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1)
}

/**
 * Список, вставленный в поле для одного дела (Дом, Фокус): однострочное поле само склеивает строки пробелом, и десять дел
 * становились одним. Между строками встаёт «;» — разбор снова видит каждую
 */
export const inOneLine = (text: string) => rowsOf(markMessages(text.trim())).join('; ') || text.trim().replace(/\s+/g, ' ')
/** строки текста, у каждой — своя метка и срок; приветствия и «ок» уходят */
const rowsOf = (marked: string) =>
  partsOf(marked)
    .filter((p) => p.text && !HELLO.test(p.text))
    .map((p) => dress(p, p.text))
/** «[29.12, 10:15] Лена: купи хлеба» → «Лена: купи хлеба»; не переписка — текст как есть */
export function fromChat(text: string, joiner = '; '): string {
  const marked = markMessages(text)
  return isMarked(marked) ? rowsOf(marked).join(joiner) || text : text
}

/** Вставка в однострочное поле: список остаётся списком, обычный текст вставит сам браузер (null) */
export function pastedList(said: string, value: string, from: number | null, to: number | null): string | null {
  if (!/\S\s*\n\s*\S/.test(markMessages(said))) return null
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
  const all = fromChat(text).split(/;\s+/).map((t) => t.trim()).filter(Boolean)
  const deals = all.filter((t) => !isFeeling(t))
  return deals.length ? deals : all.slice(0, 1)
}
/** Реплика кота, когда в поле несколько дел */
export const takeLine = (n: number) => `Возьму *первое*. Остальное (${n - 1}) положу в *Дела*.`

/** Деталь дела, а не новое дело: срок, день, количество, номер, адрес — «презентация, 10 слайдов, до завтра» */
const DAY = '(?:сегодня|завтра|послезавтра|утром|днём|днем|вечером|ночью|(?:в|во|до|к|ко)\\s+(?:завтра|послезавтра|сегодня|конц[аеу]|понедельник|вторник|сред|четверг|пятниц|суббот|воскресень)[а-яё]*)'
const DETAIL = new RegExp(
  `^(?:${DAY}(?:\\s.*\\d.*|\\s+${DAY})?|(?:до|к|ко|в|с|от|на)\\s+\\d.*|(?:не\\s+)?(?:менее|более|меньше|больше|раньше|позже)\\s.*|(?:т[\\s\\uF8FE]+е[\\s\\uF8FE]|то есть\\s|а именно\\s|например\\s).*|(?:номер|тел|телефон|кв|квартира|дом|д|корпус|корп|подъезд|этаж|домофон|код|пароль|кабинет|каб)[\\s.\\uF8FE]+.*\\d.*|\\+?\\d[\\d\\s.,:()–-]*(?:\\s?[а-яё%₽]+\\.?)?|\\d+\\s?(?:на|х|x|×|\\*)\\s?\\d+(?:\\s?[а-яё]+)?)$`,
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
const SHORT = 'ул|пр|просп|пер|наб|пл|г|им|д|кв|корп|стр|тел|каб|эт|оф|обл|пос|под|ст|м|руб|тыс|млн|млрд|мин|сек|ч|шт|р|см|кг|гр|л|мл|экз|чел'
const AFTER_WORD = new RegExp(`(?<=^|[\\s,(])(?<!\\d\\s?)(${SHORT})\\.(?=\\s*[\\dА-ЯЁа-яё])`, 'gi')
const AFTER_NUMBER = new RegExp(`(?<=\\d\\s?)(${SHORT})\\.(?=\\s*[а-яё])`, 'g')
export const hideDots = (t: string) =>
  t
    .replace(/(^|\s)т\.\s?([дпке])\./gi, `$1т${DOT} $2${DOT}`)
    .replace(AFTER_WORD, `$1${DOT}`)
    .replace(AFTER_NUMBER, `$1${DOT}`)
    .replace(/(?<=[a-zа-яё0-9_-])\.(?=[a-z])/gi, DOT)

/** уточнение после точки: «Купить куртку. Тёплую» → «Купить куртку, тёплую» */
const lowerFirst = (t: string) => (/^[А-ЯЁ](?![А-ЯЁ])/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t)

/** Всё, что резать нельзя: ссылки, точки сокращений, адреса, названия в кавычках и скобки. Одно правило на телефон и сервер */
export const hideAll = (text: string, hide: (m: string) => string) =>
  hideGroups(
    hideDots(
      markMessages(text).replace(LINK, (m) => {
        const tail = linkTail(m)
        return hide(m.slice(0, m.length - tail.length)) + tail
      }),
    ),
    hide,
  )

/**
 * Разбор без сети: по запятой, точке с запятой, точке между фразами, новой строке и связкам «ещё», «потом». Между цифрами
 * не режем («14:30», «1,5», «31.12»), деталь остаётся у своего дела. Ничего не выбрасывает
 */
const CUT = new RegExp(`(,(?!\\d)|;+|\\.\\s+|[!?…]+\\s+|(?<!\\sили)\\s+(?:и\\s+)?(?:${MORE}|потом|а также|плюс)\\s+)`, 'i')
export function splitDump(text: string): string[] {
  const out: string[] = []
  // ссылки, названия в кавычках и скобки на время разбора — по одному служебному знаку
  const vault: string[] = []
  const hide = (m: string) => String.fromCharCode(0xe000 + vault.push(m) - 1)
  const masked = hideAll(text.slice(0, DUMP_MAX), hide)
  const show = (t: string): string => t.replace(/[\uE000-\uF8FD]/g, (c) => show(vault[c.charCodeAt(0) - 0xe000] ?? '')).replaceAll(DOT, '.')
  for (const p of partsOf(masked)) {
    const put = (t: string) => out.push(asWritten(show(dress(p, t))))
    if (p.whole) {
      put(p.text)
      continue
    }
    // деталь приклеивается к делу своей строки; стоит раньше дела («14:00, стоматолог», «когда придёт зарплата, …») — ждёт его
    let own = false
    let loose = false
    let hung = false
    let last = ''
    const cuts = p.text.split(CUT)
    for (let i = 0; i < cuts.length; i += 2) {
      const said = cuts[i].replace(/[\s.!…]+$/, '').trim()
      const t = said.replace(/^(?:(?:и|но|а|мне надо|мне нужно|надо|нужно|потом|затем|также|(?:ещё|еще)(?!\s+раз(?!\p{L})))\s+)+(?=[\p{L}\p{N}\uE000-\uF8FD])/iu, '')
      if (!/[\p{L}\p{N}\uE000-\uF8FD]/u.test(t) || HELLO.test(t)) continue
      const sep = cuts[i - 1] ?? ''
      // «купить куртку, тёплую», «узнать, какие анализы нужны» — то же дело; после «;» и с новой строки — всегда новое
      if (own && !loose && !/;/.test(sep) && !isFeeling(said)) {
        // «узнать, какие ещё анализы нужны»: «ещё» внутри вопроса
        const inside: boolean = hung && /^\s+(?:ещё|еще)/i.test(sep) && !startsWithVerb(t)
        const was = out[out.length - 1]
        hung = inside || hangs(said, was, undefined, /\./.test(sep)) || (/^,/.test(sep) && goesOn(said, was))
        if (hung) {
          out[out.length - 1] += inside ? `${sep}${show(said)}` : `, ${show(lowerFirst(said))}`
          continue
        }
      }
      hung = false
      const detail = DETAIL.test(t) || (!own && leads(t))
      // «Квартира: оплатить свет, газ, воду»: под одной меткой вещи остаются у своего глагола
      if (own && (detail || loose || (p.label && !startsWithVerb(t)) || goesWith(last, t))) out[out.length - 1] += `, ${show(t)}`
      else put((last = t))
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
    // в переписке у каждого сообщения впереди время и имя: сначала — по сообщениям, потом по знакам
    const parts = fromChat(t, '\n').split(/(?<=[\n.,;!?])/)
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
