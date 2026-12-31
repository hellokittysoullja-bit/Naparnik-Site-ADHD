import { complains } from './break-task'
import { isClause } from './hangs'
import { isPast, startsWithVerb } from './infinitive'

/**
 * Строка списка → куски для разбора (29.12, №61, 67, 68). «Аптека: нурофен, бинт» — одна запись; «Завтра: врач в 10,
 * созвон в 12» — два дела, и у каждого «завтра»; «Маша: скинуть макет, ответить на письмо» — два дела, и у каждого «Маша».
 * Раньше слово перед двоеточием становилось чужим делом («Аптечка» → «Разобрать аптечку», «Маме: цветы» → «Полить цветы»),
 * а список под заголовком терял заголовок. Правило одно на телефон (lib/dump.ts) и сервер (lib/ai/agents/compile.ts).
 */
export type Part = {
  /** одна строка: разбирается как обычно */
  text: string
  /** запись целиком, ровно так */
  whole?: true
  /** день, часть дня или час, общие для всех дел куска: «завтра», «в понедельник» */
  day?: string
  /** чьё это или о чём: «Маша: », «Лена — » — стоит перед каждым делом куска */
  label?: string
}

/** Значки и номера в начале строки списка: «•», «☐», «[x]», «3)», «🛒», «>» цитаты — оформление, а не слова дела */
export const LIST_MARK = /^(?:\s*(?:[•▪◦●○■□‣⁃∙·*—–☐☑✓✔✅❌-]+(?!\d)|\[ {0,3}[xхXХ✓]? {0,3}\]|\d{1,3}[.)](?!\d)|>+(?=\s)|\p{Extended_Pictographic}[\u200D\uFE0F\u{1F3FB}-\u{1F3FF}\p{Extended_Pictographic}]*))+\s*/u

/**
 * Список, склеенный в одну строку, — те же строки: «1. хлеб 2. молоко», «- хлеб - молоко», «☐ хлеб ☐ молоко». Номера режем
 * только по порядку: «встреча в 14. Позвонить» — не список
 */
export function unfold(text: string): string {
  if (text.includes('\n')) return text
  const mark = text.match(/^\s*([•▪◦●○■□‣*—–☐☑✓✔✅-]|\[[ xхXХ✓]?\])\s+\S/u)?.[1]
  if (mark) return text.replace(/\s+(?:[•▪◦●○■□‣*—–☐☑✓✔✅-]|\[[ xхXХ✓]?\])(?=\s+\S)/gu, (m) => (m.trim()[0] === mark[0] ? `\n${m.trim()}` : m))
  if (!/^\s*1[.)]\s*\D/.test(text)) return text
  let out = ''
  let rest = text
  for (let n = 2; ; n++) {
    const at = rest.search(new RegExp(`\\s${n}[.)]\\s*\\D`))
    if (at < 0) return n > 2 ? out + rest : text
    out += `${rest.slice(0, at)}\n`
    rest = rest.slice(at + 1)
  }
}

/** «ещё» начинает новое дело: «хлеб, ещё молоко». «Ещё вчера», «ещё раз», «ещё не купил» — нет */
export const MORE =
  '(?:ещё|еще)(?!\\s+(?:вчера|позавчера|раз|раза|один|одну|одно|два|две|три|пару|не|нет|утром|вечером|днём|днем|ночью|летом|зимой|весной|осенью|недавно|давно|пока|немного|несколько|чуть|больше|меньше|лучше|хуже|быстрее|как|бы|какой-то|какие-то|полчаса|час|минут|неделю|неделе|месяц|год|\\d+)(?![а-яё]))'

/** «купить книгу «Мастер и Маргарита»», «Купить продукты (хлеб, молоко)», «[важно, срочно]» — одно целое: внутри не режем и не переставляем */
const GROUP = /«[^«»\n]{2,90}»|"[^"\n]{2,90}"|“[^“”\n]{2,90}”|„[^„“\n]{2,90}“|\([^()\n]{2,160}\)|\[(?=[^[\]\n]*[а-яёa-z\d])[^[\]\n]{2,160}\]/gi
/** кавычки или скобки вокруг всей строки со списком — просто оформление */
const WRAPPED = /^([^\S\n]*)(?:«([^«»\n]*[,;:][^«»\n]*)»|"([^"\n]*[,;:][^"\n]*)"|\(([^()\n]*[,;:][^()\n]*)\))[^\S\n]*$/gm
/** «устал :( надо помыть посуду»: смайлик кончает фразу */
const SMILE = /\s*(?<!\d)(?:[:;=]-?[()]+|\){3,}|\({3,})(?=\s|$)|(?<!\([^()\n]*)\){2}(?=\s|$)/g
/** точка внутри сокращения («ул. Ленина») на время разбора — этот знак (lib/dump.ts, hideDots) */
export const DOT = '\uF8FE'
/** Адрес — тоже одно слово: «ул. Ленина, д. 5, кв. 8», «Ленина 15, кв 8» */
const PLACE = `(?:д|дом|корп|корпус|к|стр|строение|кв|квартира|подъезд|под|эт|этаж|оф|офис|домофон)${DOT}?\\s*\\d+[а-яё]?(?![а-яё\\d])`
const ADDRESS = new RegExp(
  `(?<![а-яё])(?:(?:г|ул|улица|улице|улицу|пр|просп|проспект|проспекте|пер|переулок|переулке|наб|набережная|набережной|пл|площадь|площади|бульвар|бульваре|б-р|шоссе|ш)${DOT}?\\s+[а-яёА-ЯЁ\\d][а-яёА-ЯЁ\\d-]*(?:\\s+[А-ЯЁ][а-яё-]+)?(?:,?\\s*(?:${PLACE}|\\d+[а-яё]?(?![а-яё\\d.]|:\\d)))+|[А-ЯЁ][а-яё-]+(?:\\s+[А-ЯЁ][а-яё-]+)?,?\\s+\\d+[а-яё]?(?:,?\\s*${PLACE})+)`,
  'g',
)
/** то, что разбирать нельзя, прячется под один знак (`hide`); смайлики становятся концом фразы. Точки сокращений уже спрятаны */
export const hideGroups = (text: string, hide: (m: string) => string) =>
  text
    .replace(SMILE, '. ')
    .replace(WRAPPED, (_, gap: string, a?: string, b?: string, c?: string) => gap + (a ?? b ?? c ?? ''))
    .replace(GROUP, hide)
    .replace(ADDRESS, hide)

/**
 * Сообщения, скопированные из переписки: «[29.12.2026, 10:15] Лена: купи хлеба» (WhatsApp), «Лена, [29.12.2026 10:15]» и текст
 * строкой ниже (Telegram). Время отправки дописал мессенджер — делом оно не станет, а кто просил, останется меткой: «Лена: купи
 * хлеба». На время разбора сообщение — этот знак, имя до конца строки, ниже текст. Время без даты («[10:15] Лена») — слова человека
 */
const SAYS = '\uF8FF'
const SENT_DAY = '(?:\\d{1,4}[./-]\\d{1,2}(?:[./-]\\d{2,4})?|\\d{1,2} (?:янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)[а-я]*\\.?(?: \\d{4})?(?: ?г\\.?)?)'
const SENT_AT = '\\d{1,2}[:.]\\d{2}(?:[:.]\\d{2})?(?: ?[ap]\\.?m\\.?)?'
const SENT = `\\[ ?(?:${SENT_DAY},? (?:в )?${SENT_AT}|${SENT_AT},? ${SENT_DAY}) ?\\]`
const MESSAGE = new RegExp(`(?:^|[ \\n])${SENT} ?~? ?([^:\\n[\\]]{1,60}?):(?!\\d)|^ ?([^\\n[\\]]{1,60}?), ?${SENT}:?`, 'gim')
/** «[ Фотография ]», «<Без медиафайлов>», «Сообщение удалено», «[Переслано от …]» — строки, которые дописал мессенджер */
const SERVICE = /^ ?(?:<[^<>\n]+>|\[ [^[\]\n]+ \]|\[(?:переслано|в ответ) [^[\]\n]*\]|(?:(?:данное|это) )?сообщение удалено|(?:изображение|видео|аудиофайл|документ|стикер) (?:отсутствует|пропущено?))\.? ?$/gim
export function markMessages(text: string): string {
  const t = text.replace(/[\uE000-\uF8FF]|\r/g, '')
  if (!/\[[^[\]\n]*\d[:.]\d\d[^[\]\n]*\]/.test(t)) return t
  const even = t.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/[^\S\n]+/g, ' ')
  const out = even.replace(MESSAGE, (_, a?: string, b?: string) => `\n${SAYS}${(a ?? b ?? '').trim()}\n`)
  return out === even ? t : out.replace(SERVICE, '')
}
export const isMarked = (text: string) => text.includes(SAYS)

const low = (t: string) => t.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

/** слова, которые сами ни о чём не говорят: «Дела на сегодня:», «Срочно:», «По работе:», «Вот что надо сделать:» */
const WRAP = new Set(
  'а и но ну да так вот это все короче блин в на по о об для у с меня мне мои мой моя наши еще также потом затем сначала сейчас итак значит общем итого дела дел дело делишки задачи задача план планы цель цели список туду todo to do чек-лист чеклист заметки работа работе работы учеба учебе учебы дом дома дому семья семье быт быту личное личные бытовое домашнее рабочее учебное хозяйство разное прочее остальное мелочи срочно срочное срочные важно важное важные главное обязательно надо нужно необходимо хочу хочется планирую собираюсь решил решила понял поняла вспомнил вспомнила думаю осталось навалилось куча столько много всего что сделать успеть сегодня день неделю неделя неделе месяц год этой эту первое второе третье четвертое пятое во-первых во-вторых в-третьих'.split(
    ' ',
  ),
)

const MONTHS: [string, string][] = [['январ', 'в январе'], ['феврал', 'в феврале'], ['март', 'в марте'], ['апрел', 'в апреле'], ['май', 'в мае'], ['июн', 'в июне'], ['июл', 'в июле'], ['август', 'в августе'], ['сентябр', 'в сентябре'], ['октябр', 'в октябре'], ['ноябр', 'в ноябре'], ['декабр', 'в декабре']]
const OF_MONTH = 'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря'
const WEEKDAY: [string, string][] = [['понедельник|пон|пн', 'в понедельник'], ['вторник|вт', 'во вторник'], ['среда|среду|ср', 'в среду'], ['четверг|чт', 'в четверг'], ['пятница|пятницу|пт', 'в пятницу'], ['суббота|субботу|сб', 'в субботу'], ['воскресенье|воскресение|вс', 'в воскресенье']]
const CLOCK = '\\d{1,2}[:.]\\d{2}'
/** «05.01» — пятое января, а «10.30» — половина одиннадцатого */
const DATED = '(?:0?[1-9]|[12]\\d|3[01])\\.(?:0[1-9]|1[0-2])(?:\\.\\d{2,4})?'
/** из чего складывается срок; второе — как он звучит в записи (пусто — как написан) */
const WHEN: [RegExp, string][] = (
  [
    [`(?:до|ко?|после|перед) (?:${OF_MONTH}|обед[ау]|завтрак[ау]|ужин[ау]|вечер[ау]|утр[ау]|ноч[иь]|работы|работой|пар|учебы|школы|сна|сном|завтра|послезавтра|понедельник[ау]|вторник[ау]|сред[ые]|четверг[ау]|пятниц[ыеу]|суббот[ыеу]|воскресень[яю]|выходных|праздников|отпуска|зарплаты|нового года|(?:конца|концу) (?:дня|недели|месяца|года)|\\d{1,2} (?:${OF_MONTH})|${CLOCK}|\\d{1,2})`, ''],
    [`\\d{1,2}(?:-?го)? (?:${OF_MONTH})(?: \\d{4})?`, ''],
    [DATED, ''],
    [`в ${CLOCK}|в \\d{1,2}(?: (?:утра|дня|вечера|ночи|часов|часа|час))?`, ''],
    [`${CLOCK} ?[-–—] ?${CLOCK}`, ''],
    [CLOCK, 'в $&'],
    ['(?:сегодня|завтра|послезавтра)', ''],
    ...WEEKDAY.map(([w, to]) => [`(?:во? )?(?:${w})`, to]),
    ['(?:с )?утр(?:о|ом|а)', 'утром'],
    ['день|днем', 'днём'],
    ['вечер(?:ом)?', 'вечером'],
    ['ноч(?:ь|ью)', 'ночью'],
    ['(?:в )?обед', 'в обед'],
    ['(?:в )?выходны[ехй]', 'в выходные'],
    ['следующ(?:ая|ей|ую) недел[яюе]', 'на следующей неделе'],
    ...MONTHS.map(([m, to]) => [`(?:в )?${m}(?:ь|е|й|т)?`, to]),
  ] as [string, string][]
).map(([re, to]) => [new RegExp(`^(?:${re})(?![\\p{L}\\d])`, 'u'), to])

/** «Дела на завтра» → «завтра», «Понедельник, 5 января» → «в понедельник 5 января», «10:00» → «в 10:00»; не срок — null */
export function whenOf(label: string): string | null {
  let rest = low(label.replace(/[().,]+(?=\s|$)/g, ' '))
  // «День:» — часть дня, а «план на день» — просто обёртка
  if (rest !== 'день') while (rest) {
    const first = rest.split(' ')[0]
    if (!WRAP.has(first) || first === 'сегодня' || (/^(?:в|на|с)$/.test(first) && WHEN.some(([re]) => re.test(rest)))) break
    rest = rest.slice(first.length).trim()
  }
  const out: string[] = []
  while (rest) {
    const hit = WHEN.find(([re]) => re.test(rest))
    if (!hit && out.length && rest.startsWith('и ')) {
      rest = rest.slice(2)
      continue
    }
    if (!hit) return null
    const m = rest.match(hit[0])?.[0] ?? ''
    out.push(hit[1] ? hit[1].replace('$&', m) : m)
    rest = rest.slice(m.length).trim()
  }
  // «сегодня» в записи не нужно: дело и так на сейчас
  if (!out.length || out.join() === 'сегодня') return null
  // «Вт, чт: зал» → «во вторник и в четверг»
  const day = (w?: string) => WEEKDAY.some(([, to]) => to === w)
  return out.reduce((all, w, i) => `${all}${day(w) && day(out[i - 1]) ? (day(out[i + 1]) ? ', ' : ' и ') : ' '}${w}`)
}
/** «разбей на шаги: …», «помоги разобраться: …» — слова коту, «голова кругом: …» — о себе: делом такой заголовок не становится */
const TO_CAT = /^(?:(?:кот|котик|напарник|пожалуйста|плиз|слушай|привет|а|и|ну|вот) )*(?:раз(?:бей|дроби|ложи|бери|ломай)|распиши|помоги|подскажи|составь|сделай|дай)(?:те)?(?: (?:мне|нам|пожалуйста|плиз|это|все|всё|на|по|из|с|со|этим|этого|шаги|шагам|полочкам|пункты|пунктам|кусочки|задачи|дела|делами|план|список|начать|чего|как|успеть|разобрать(?:ся)?|разгрести|распланировать|спланировать|составить|сделать|разбить|понять))*$/u
const isWrap = (label: string) => low(label).split(/[\s,]+/).every((w) => WRAP.has(w)) || TO_CAT.test(low(bare(label)).replace(/[^\p{L}\s]+/gu, '').trim()) || complains(bare(label))

const HAS_DAY = new RegExp(`(?<!\\p{L})(?:сегодня|завтра|послезавтра|понедельник\\p{L}*|вторник\\p{L}*|сред[уые]|четверг\\p{L}*|пятниц\\p{L}*|суббот\\p{L}*|воскресень\\p{L}*|выходны\\p{L}*|${OF_MONTH})(?!\\p{L})`, 'iu')
const HOUR = /\s\(?(?:(?:в|во|к|ко|с|со|до|после|от)\s+\d{1,2}(?:[:.]\d{2})?|\d{1,2}[:.]\d{2})(?![\d\p{L}])/u
/** «врач в 10» + «завтра» → «врач завтра в 10»; день уже назван — как есть */
export function withDay(item: string, day: string): string {
  if (HAS_DAY.test(item) && !/\d/.test(day)) return item
  const hour = item.search(HOUR)
  if (hour > 0 && !/(?:^| )(?:в|к|до|после) \d|\d:\d/.test(day)) return `${item.slice(0, hour)} ${day}${item.slice(hour)}`
  // «Аптека: нурофен, бинт» — срок в конец, в скобках; «отчёт, 10 страниц» — к самому делу
  if (/:\s/.test(item)) return `${item} (${day})`
  const cut = item.search(/, | \(/)
  return cut < 0 ? `${item} ${day}` : `${item.slice(0, cut)} ${day}${item.slice(cut)}`
}

/** день и метка куска — к одной его записи */
export const dress = (p: Part, item: string) => `${p.label ?? ''}${p.day ? withDay(item, p.day) : item}`

/** запись о чём-то, а не список: «Идея: …», «Вопрос врачу: …» */
const THOUGHT = /^(?:иде[яию]|вопрос|мысл[ьи]|цитата|тема|рецепт\p{L}*|пример|совет|вывод|правило)(?:\s+\S+){0,3}$/u
/** глагол, которому нужен предмет: «Купить» одной строкой, а ниже — что. Предмет стоит в том же падеже: «Купить молоко, хлеб» */
const DIRECT_VERBS =
  'купить|докупить|закупить|прикупить|приобрести|заказать|взять|захватить|положить|упаковать|сложить|достать|принести|привезти|оплатить|забрать|получить|отправить|распечатать|скачать|сдать|вернуть|отнести|отвезти|выкинуть|выбросить|найти|собрать|разобрать|приготовить|подготовить|починить|поменять|заменить|сменить|обновить|установить|поставить|повесить|проверить|выбрать|прочитать|посмотреть|выучить|повторить|решить|сделать|доделать|дописать|закончить|выполнить|заполнить|оформить|помыть|вымыть|почистить|убрать|удалить|включить|выключить|вызвать|поздравить|пригласить|навестить|встретить|предупредить|попросить'
const DIRECT = new RegExp(`^(?:${DIRECT_VERBS})$`)
/** «Позвонить: мама» остаётся с двоеточием: «позвонить мама» не говорят */
const BARE = new RegExp(`^(?:${DIRECT_VERBS}|заплатить|отдать|позвонить|написать|ответить|записаться|спросить|узнать|обсудить)$`)
/** «купить, хлеб, молоко»: запятая после голого глагола — просто пауза в диктовке. «Распечатать» и «приготовить» бывают делом сами по себе */
const COLD = new RegExp(`(?<=^|[,;.!?…]\\s*)((?:(?:надо|нужно|мне|ещё|еще|не\\s+забыть|срочно)\\s+)*(?!распечатать|приготовить)(?:${BARE.source.slice(4, -2)}))\\s*,\\s+(?=([^,;.!?…]+))`, 'giu')
/** список вещей: столбик под такой строкой — одна запись, а не десять дел */
const THINGS = /(?<!\p{L})(?:купить|докупить|закупить|прикупить|приобрести|заказать|взять|захватить|положить|упаковать|собрать|магазин\p{L}*|аптек\p{L}*|аптечк\p{L}*|продукт\p{L}*|покупк\p{L}*|покупок|вещ(?:и|ей)|с собой|поездк\p{L}*|дорогу|чемодан|рюкзак|сумк\p{L}*|рецепт\p{L}*|ингредиент\p{L}*|состав|меню|озон|ozon|вб|wb|вайлдберриз|икея|пят[её]рочк\p{L}*|перекр[её]ст\p{L}*|вкусвилл|лента|ашан)(?!\p{L})/iu
/** «Не забыть: позвонить маме» — просто дело, а «Не забыть: паспорт, зарядку» — вещи с собой, одна запись */
const REMIND = /^(?:не забыть|не забудь(?:те)?|напоминание|напомнить|напомни(?:те)?(?: мне)?|помнить)$/
/** «Позвонить Лене — спросить про отчёт»: второе объясняет первое, дело одно */
const CONTACT = /^(?:позвонить|перезвонить|написать|связаться|созвониться|встретиться|увидеться|поговорить|сходить|съездить|зайти|заехать|заскочить|забежать|пойти|поехать)$/

const verb1 = (t: string) => low(t).split(' ')[0]
/** «надо купить», «что купить», «не забыть взять» → «купить», «взять» */
const bare = (label: string) => label.replace(/^(?:(?:а|и|ну|ещё|еще|что|мне|надо|нужно|не\s+забыть|обязательно|срочно|также)\s+)+(?=\p{L}+(?:ть|ти|чь)(?:с[яь])?(?:\s|$))/iu, '')

/** сборы и поручения: у таких глаголов список вещей — одно дело, а не пять */
const TAKE = /^(?:взять|брать|захватить|прихватить|положить|собрать|сложить|упаковать|достать|принести|отнести|привезти|отвезти|занести|забрать|распечатать)$/
const THING =
  /^(?:паспорт|снилс|инн$|полис|прав[ао]$|документ|справк|билет|ключ|телефон|наушник|зарядк|зарядное|ноут|планшет|деньг|налич|карт[ауы]|кошел|зонт|книг|учебник|тетрад|ручк|пенал|форм[ауы]|полотенц|одежд|обув|куртк|кофт|шапк|перчатк|бутылк|вод[ауы]|ед[ауы]$|перекус|термос|аптечк|лекарств|таблетк|салфетк|игрушк|памперс|подгузник|сменк|сумк|пакет|фото|копи[яию]|флешк|очк|щетк|расческ|анализ|фрукт|подар|вещи)/u
/** «воду», «тёплую куртку» — без глагола так не скажешь; «поеду», «возьму» — уже глагол */
const OBJECT = /^(?:\p{L}+ую )?(?!(?:по|при|за|до|вы|съ|пере|на)?(?:еду|йду|иду|бегу|могу|веду|везу|несу|беру|жду|живу|зову|кладу|возьму|сниму|займу|приму)$)\p{L}*[бвгдзкмпрст]у$/u
/** «взять полис, СНИЛС, анализы»: СНИЛС здесь берут с собой, а не получают в МФЦ — вещи остаются у своего глагола */
export function goesWith(record: string, piece: string): boolean {
  const t = low(piece)
  return TAKE.test(verb1(bare(record))) && t.split(' ').length < 4 && !startsWithVerb(t) && !/\d/.test(t) && (THING.test(t) || OBJECT.test(t))
}
export const takes = (verb: string) => TAKE.test(verb)

type Kind = 'wrap' | 'day' | 'thought' | 'verb' | 'phrase' | 'other' | 'story'
function kindOf(label: string): Kind {
  if (whenOf(label)) return 'day'
  if (isWrap(label)) return 'wrap'
  const l = bare(label)
  if (THOUGHT.test(low(l))) return 'thought'
  if (startsWithVerb(l)) return l.trim().includes(' ') ? 'phrase' : 'verb'
  // «мама звонила и просила: купить хлеб» — рассказ, его разберут как обычно
  return low(l).split(/[^\p{L}-]+/u).some(isPast) ? 'story' : 'other'
}

/** граница между вещами списка; между цифрами («1,5», «14:30») не режем */
const COMMA = new RegExp(`\\s*(?:,(?!\\d)|(?<!\\d),|;)\\s*|\\s+(?:и\\s+)?(?:${MORE}|потом|затем|плюс|а\\s+также|и)\\s+`, 'giu')
/** «хлеб, молоко, позвонить маме» → «хлеб, молоко» и «позвонить маме»: новое дело — глагол со своим предметом */
function untilVerb(rest: string): [string, string] {
  for (const m of rest.matchAll(COMMA)) {
    const next = rest.slice(m.index + m[0].length)
    const item = next.split(COMMA)[0]
    if (startsWithVerb(item) && /\S\s+\S/.test(bare(item))) return [rest.slice(0, m.index), next]
  }
  return [rest, '']
}
/** конец фразы: дальше — уже не этот список. «;» кончает список, только если внутри есть запятые */
function untilStop(rest: string): [string, string] {
  const at = rest.search(/[.!?…]+\s+\S/)
  const semi = /,/.test(rest) ? rest.search(/;\s*\S/) : -1
  const cut = [at, semi].filter((x) => x >= 0).sort((a, b) => a - b)[0]
  return cut === undefined ? [rest, ''] : [rest.slice(0, cut), rest.slice(cut).replace(/^[.!?…;]+\s*/, '')]
}

const trimEnds = (t: string) => t.replace(/^[\s,;]+|[\s,;:]+$/g, '').replace(/(?<=[^\s.])\.$/, '')
/** срок или «срочно» после тире: «отчёт — до пятницы» */
const isWhen = (t: string) => whenOf(t) !== null || isWrap(t)

/** один кусок «метка + остальное» в одну строку */
function emit(label: string, sep: ':' | '-', dash: string, rest: string, out: Part[]): void {
  const kind = kindOf(label)
  const sign = sep === ':' ? ': ' : ` ${dash} `
  const body = trimEnds(rest)
  if (!body) {
    if (kind !== 'wrap' && kind !== 'day') out.push({ text: label })
    return
  }
  if (kind === 'wrap' || (REMIND.test(low(label)) && startsWithVerb(body))) {
    // «Работа: 9:00-18:00» — без «Работа» от записи остались бы одни цифры
    if (whenOf(body) !== null || !/\p{L}{2}|[\uE000-\uF8FD]/u.test(body)) return void out.push({ text: `${label} ${body}`, whole: true })
    return void line(body, out)
  }
  if (kind === 'day') {
    const inner: Part[] = []
    line(body, inner)
    for (const p of inner) out.push({ ...p, day: p.day ? `${p.day} ${whenOf(label)}` : (whenOf(label) as string) })
    return
  }
  const usual = () => void out.push({ text: `${label}${sign}${body}` })
  // «Лена скинула макет: проверить, ответить»: без начала строки уже не понять, что проверить
  if (kind === 'story' && sep === ':' && body.split(COMMA).every((t) => /^\p{L}+$/u.test(t) && startsWithVerb(t))) return void out.push({ text: `${label}: ${body}`, whole: true })
  // длинное начало с тире — не метка, а фраза: тире остаётся внутри неё
  if (kind === 'story' || (sep === '-' && label.split(/\s+/).length > 4)) return usual()
  if (sep === '-' && isWhen(body)) return void out.push({ text: `${label} ${body}` })
  // «презентация — 10 слайдов»: число — деталь своего дела
  if (sep === '-' && kind === 'other' && /^\d[\d.,]*(?:\s+\S+)?$/.test(body)) return void out.push({ text: `${label}, ${body}` })
  const [here, after] = untilStop(body)
  const then = (t: string) => t && line(t, out)
  const verbs = startsWithVerb(here)
  if (kind === 'thought') {
    out.push({ text: `${label}${sign}${here}`, whole: true })
    return void then(after)
  }
  if (kind === 'phrase') {
    if (sep === '-' && verbs) {
      const [first, others] = untilVerb(here)
      if (CONTACT.test(verb1(bare(label)))) out.push({ text: `${label}${sign}${first}`, whole: true })
      else out.push({ text: label }, { text: first })
      then(others)
      return void then(after)
    }
    if (sep === '-') return usual()
  }
  if (verbs && (kind === 'verb' || kind === 'phrase')) {
    out.push({ text: `${label}${sign}${here}`, whole: true })
    return void then(after)
  }
  if (verbs) {
    out.push({ text: here, label: `${label}${sign}` })
    return void then(after)
  }
  const [things, deals] = untilVerb(here)
  out.push({ text: listed(label, sign, things), whole: true })
  // «Ребёнок: сменка, купить форму» — всё про ребёнка, а «Аптека: бинт, позвонить маме» — уже другое дело
  if (deals && kind === 'other' && !THINGS.test(label)) out.push({ text: deals, label: `${label}${sign}` })
  else then(deals)
  then(after)
}
/** «вода» просит «воду», а «яйца», «лекарства» — уже то, что надо купить */
const NOMINATIVE = /(?<!^(?:.*(?:ств|йц|енц|льц)|дров|письм|окн|одеял|масл|вин|слов|счет|паспорт|билет)а)(?<=[ая])$/u
/** «Купить: молоко, хлеб» — без двоеточия, если слова стоят в нужном падеже */
const listed = (label: string, sign: string, things: string) =>
  DIRECT.test(low(bare(label))) && !things.split(COMMA).some((t) => NOMINATIVE.test(low(t).split(' ')[0])) ? `${bare(label)} ${things}` : `${label}${sign}${things}`

/** начало куска: «слово:» или «слово — »; двоеточие в «14:30» и смайлик — не метка */
const MARKED = /(?<=^|[,;.!?…]\s*)((?:[^:,;.!?…]|(?<=\d)[:.](?=\d)|(?<=\p{L})\.(?=\p{L}))*?[^\s:,;.!?…])(?:\s*((?<!\d):|:(?!\d))(?![)(|/\\DP])|(?:(?<!\d)\s+([—–-])\s+(?=\S)|\s+([—–-])\s+(?=[^\s\d])))/gu

/** одна строка → куски: «купить хлеб, маме: цветы, торт» → «купить хлеб» и «маме: цветы, торт» */
function line(text: string, out: Part[]): void {
  const t = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(COLD, (m, verb: string, next: string) => (startsWithVerb(next) || whenOf(next.split(' ')[0]) || isClause(next, verb) ? m : `${verb} `))
  // «купить хлеб - позвонить маме - помыть посуду»: тире вместо запятых
  const chain = t.split(/\s+[—–-]\s+/u)
  if (chain.length > 2 && chain.every(startsWithVerb)) return chain.forEach((c) => line(c, out))
  const marks = [...t.matchAll(MARKED)].filter((m, i) => i === 0 || m[2] !== undefined || kindOf(m[1].trim()) !== 'phrase')
  if (!marks.length) {
    if (t) out.push({ text: t })
    return
  }
  const before = trimEnds(t.slice(0, marks[0].index))
  // «Решить, что подарить: книгу или цветы»: перед двоеточием не метка, а продолжение начатого
  const cut = Math.max(before.lastIndexOf(', '), before.search(/[.!?…;]\s+[^.!?…;]*$/)) + 1
  const start = before.slice(cut).trim()
  if (start && marks[0][2] !== undefined && isClause(marks[0][1], start)) {
    const [here, after] = untilStop(t.slice(marks[0].index))
    if (cut) line(trimEnds(before.slice(0, cut)), out)
    out.push({ text: `${start}, ${trimEnds(here)}`, whole: true })
    return void (after && line(after, out))
  }
  const names = before.split(/\s*,\s*/)
  // «Мама, папа, Лена: подарки» — метка из нескольких имён; «Пн, 5 января: врач» — один срок
  const joined =
    Boolean(before) && marks.length === 1 && ((isPerson(marks[0][1]) && names.every(isPerson)) || (whenOf(before) !== null && whenOf(marks[0][1]) !== null) || /^\d+$/.test(marks[0][1].trim()))
  // «Важно!!! Отчёт: до 18:00» — «Важно» само по себе не дело
  if (before && !joined && !isWrap(before.replace(/[.!?…]+/g, ' ').trim())) out.push({ text: before })
  marks.forEach((m, i) => {
    const end = marks[i + 1]?.index ?? t.length
    const label = joined ? `${before}, ${m[1].trim()}` : m[1].trim()
    emit(label, m[2] === undefined ? '-' : ':', m[3] ?? m[4] ?? '', t.slice(m.index + m[0].length, end), out)
  })
}
const isPerson = (w: string) => /^(?:\p{Lu}\p{Ll}+|(?:мам|пап|бабушк|дедушк|брат|сестр|муж|жен|сын|дочк|тёт|тет|дяд|друг|подруг|кот)\p{L}{0,3})$/u.test(w.trim())

const MARK_INSIDE = /(?<!\d):|:(?!\d)/
/** длиннее в одной записи не копим: столбик из сорока покупок — несколько записей, а не одна стена текста */
const LONG = 160

/** строка-заголовок списка: «Аптека:», «Понедельник», «Дом», «Купить» или короткая строка, под которой пошли значки списка */
function headOf(raw: string, next: string | undefined): string | null {
  const t = raw.replace(LIST_MARK, '').trim()
  const colon = t.match(/^(.+?)\s*(?::|\s[—–-])$/u)?.[1]
  if (colon) return colon
  if (!t || next === undefined || !next.trim() || t.split(/\s+/).length > 4) return null
  if (kindOf(t) === 'day' || (isWrap(t) && !isWrap(next.replace(LIST_MARK, ''))) || BARE.test(low(bare(t)))) return t
  if (LIST_MARK.test(next) && !LIST_MARK.test(raw) && !['phrase', 'story'].includes(kindOf(t)) && !/[.!?,;:]/.test(t)) return t
  return null
}

/**
 * Срок своей строкой под делом: «врач» и ниже «завтра», «созвон» и ниже «в 12:00» — это срок того, что стоит над ним.
 * «Понедельник» посреди списка, под которым идут дела, — заголовок для них
 */
function dueBelow(rows: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < rows.length; ) {
    if (!rows[i].trim()) {
      out.push(rows[i++])
      continue
    }
    let end = i
    while (end < rows.length && rows[end].trim()) end++
    const block = rows.slice(i, end)
    i = end
    const due = block.map((r) => r.length < 60 && !LIST_MARK.test(r) && !/:\s*$/.test(r) && low(r) !== 'сегодня' && whenOf(r) !== null)
    // дела и сроки через один: «зал», «понедельник», «бассейн», «вторник»
    const pairs = block.length % 2 === 0 && due.every((d, k) => d === (k % 2 === 1))
    block.forEach((row, k) => {
      const prev = out[out.length - 1]
      if (k && due[k] && !due[k - 1] && (k === block.length - 1 || pairs || /\d[:.]\d|^\s*(?:в|до|к|ко|после)\s/iu.test(row)) && !/[:—–-]\s*$/.test(prev)) {
        const dated = withDay(prev.replace(/[\s.,;]+$/, ''), whenOf(row) as string)
        // день в той строке уже назван — срок остаётся своей записью, а не пропадает
        if (dated !== prev.replace(/[\s.,;]+$/, '')) return void (out[out.length - 1] = dated)
      }
      out.push(row)
    })
  }
  return out
}

/** Весь текст → куски. Пустая строка кончает список под заголовком и остаётся пустым куском */
export function partsOf(text: string): Part[] {
  const [own, ...messages] = text.split(SAYS)
  if (messages.length) {
    const said = messages.flatMap((m) => {
      const [name, ...rows] = m.split('\n')
      return partsOf(rows.join('\n')).map((p) => (p.text ? { ...p, label: `${name}: ${p.label ?? ''}` } : p))
    })
    return own.trim() ? [...partsOf(own), ...said] : said
  }
  const out: Part[] = []
  const rows = dueBelow(unfold(text).split('\n'))
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i].replace(LIST_MARK, '').trim()
    if (!row) {
      out.push({ text: '' })
      continue
    }
    let below = i + 1
    // «Аптека:» и «Завтра» отдельной строкой — заголовок, даже если под ними пустая строка
    const open = /(?::|\s[—–-])\s*$/u.test(row) || whenOf(row) !== null
    while (open && below < rows.length && !rows[below].trim()) below++
    const head = headOf(rows[i], rows[below])
    if (!head) {
      line(row, out)
      continue
    }
    const marked = !LIST_MARK.test(rows[i]) && LIST_MARK.test(rows[below] ?? '')
    const items: string[] = []
    let j = below
    for (; j < rows.length && rows[j].trim(); j++) {
      if ((marked && !LIST_MARK.test(rows[j])) || (j > below && !marked && headOf(rows[j], rows[j + 1])) || (marked && /:\s*$/.test(rows[j]))) break
      items.push(trimEnds(rows[j].replace(LIST_MARK, '')).replace(/\.$/, ''))
    }
    if (!items.length) {
      emit(head, ':', '', '', out)
      continue
    }
    group(head, items, marked, out)
    i = j - 1
  }
  return out
}

/**
 * Список столбиком под заголовком. Строка — запись, и у каждой свой заголовок («Проект: макет»); вещи («Купить:», «Аптека:»,
 * «В поездку:») и части одного дела («Подготовиться к экзамену:») — одной записью
 */
function group(label: string, items: string[], marked: boolean, out: Part[]): void {
  const kind = kindOf(label)
  if (kind === 'day' || kind === 'wrap' || kind === 'story' || (REMIND.test(low(label)) && items.some(startsWithVerb))) {
    if (kind === 'story') out.push({ text: label })
    const day = kind === 'day' ? (whenOf(label) as string) : ''
    const inner: Part[] = []
    for (const t of items) line(t, inner)
    for (const p of inner) out.push(day ? { ...p, day: [p.day, day].filter(Boolean).join(' ') } : p)
    return
  }
  const all = items.join(', ')
  if (all.length <= LONG && (kind === 'thought' || (kind === 'phrase' && items.every(startsWithVerb)))) return void out.push({ text: `${label}: ${all}`, whole: true })
  const joined = kind === 'phrase' || THINGS.test(label) || REMIND.test(low(label))
  // без значков список вещей кончается на первом действии: «Купить:», «хлеб», «позвонить маме»
  const ends = !marked && (kind === 'verb' || joined) && !startsWithVerb(items[0])
  let over = false
  let run: string[] = []
  const flush = () => {
    if (run.length) out.push({ text: listed(label, ': ', run.join(', ')), whole: true })
    run = []
  }
  for (const t of items) {
    const act = startsWithVerb(t)
    if (act && ends) over = true
    if (over || (act && kind === 'verb')) {
      flush()
      line(t, out)
    } else if (act) {
      flush()
      out.push({ text: t, label: `${label}: ` })
    } else if (joined) {
      if (run.join(', ').length + t.length > LONG) flush()
      run.push(t)
    } else if (MARK_INSIDE.test(t)) line(t, out)
    else out.push({ text: listed(label, ': ', t), whole: true })
  }
  flush()
}

const PACK = /^(?:(?:список\s+)?вещ(?:и|ей)|(?:что\s+)?(?:взять\s+)?с собой|(?:в|на) (?:поездку|дорогу)|чемодан|рюкзак|сумк\p{L}*)(?!\p{L})/iu
/**
 * Дело внутри записи с меткой — чтобы у неё был свой план, а не «Не понял дело»: «Кухня: помыть плиту» → «помыть плиту»,
 * «Аптека: нурофен, бинт» → «Аптека», «Диплом (глава 2)» → «Диплом». Запись простая — пусто
 */
export function coresOf(task: string): string[] {
  const plain = task.replace(/\s*\([^()]*\)/g, '').trim()
  const out = plain && plain !== task.trim() ? [plain] : []
  const m = plain.match(/^(.{1,80}?)(?:\s*(?<!\d):\s*|\s+[—–-]\s+)(\S.*)$/u)
  if (!m) return out
  const [, label, rest] = m
  // «Подготовиться к экзамену: прочитать главу 2, решить задачи» — дело названо в начале, дальше его части
  if (startsWithVerb(label)) return [...out, label]
  if (startsWithVerb(rest)) return [...out, rest]
  if (PACK.test(label)) return [...out, label, 'Собрать вещи']
  return THINGS.test(label) ? [...out, label, `Купить ${rest}`] : out
}
