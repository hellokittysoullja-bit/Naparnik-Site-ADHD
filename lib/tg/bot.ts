import { splitMinutes } from '../ai/agents/wait-steps'
import { postButtons } from './post-buttons'
import { SPHERES, STEPS, FIRST_MINUTES, type Sphere } from '@/lib/onboarding'
import { dealTime, OWN_PACE, shortDuration, stepTimeShort } from '@/lib/how-long'
import { startOf, stepHref } from '@/lib/break-task'
import { wholeOf } from '@/lib/half'
import { careOf, careText, CARE, feelingOf, type Care } from '@/lib/care'
import { checkInput } from '@/lib/ai/guards/input'
import { talkReply } from '@/lib/brain/answer'
import type { Memo } from '@/lib/brain/types'
import { cancelIn, pendingIn, remindIn, saidWhen, timerIn, unremindIn, wakeIn, type RemindAsk, type Unremind } from '@/lib/remind-ask'
import { fromChat } from '@/lib/dump'
import { dealIn } from '@/lib/has-deal'
import { idleCommands } from './ready'
import { plainText } from '@/lib/emphasis'
import { linkCode } from './link'
import { daysTo, plusDays, wallAt, wallKey } from '@/lib/plan-when'
import { onlyTime, readWhen, runsIn, saidDay, timeIn, timesIn, unsureDay } from '@/lib/when'
import {
  fromSite,
  again, askingOf, callAt, clockText, comeBack, comesOn, DAY, distinct, everyText, findCalls, floorMinute, freshTopic, hear, hold, HOUR_MAX, HOUR_MIN,
  intervalDays, isSlot, list, MAX_CALLS, momentOf, nextAt, nextOwn, onWhen, over, planCall, promise, refit, same, shifted, skipDay, soonest, speaksOf,
  subject, tillText, toTheMinute, unpause, usual, type Miss, type Slot,
} from './call'
import { moveIn, type Move } from './move'
import { HISTORY_MAX, HISTORY_TTL_MS, LINK_TTL_S, MSK, newUser, type Asking, type Call, type Claimed, type LinkPayload, type Store, type TgUser, type Tone } from './store'

export { hourOf, intervalDays, nextAt } from './call'
export { newUser } from './store'

/**
 * Логика бота «Напарник» без сети: на вход апдейт Telegram, на выход вызовы API через `send`. Так её можно
 * проверить тестами, а маршруты /api/tg и /api/tg/tick только подставляют настоящие хранилище и Telegram.
 *
 * Правила (research/07–08, CLAUDE.md §1 и §3):
 * - голос кота: тепло, без стыда, без «ты пропустил» и «серия сгорела»; в первой строке напоминания
 *   (её видно на экране блокировки) нет слов боли;
 * - сам бот зовёт не больше раза в день, в выбранный человеком час, ночью (22–9) тишина; о чём попросили напомнить,
 *   приходит отдельно и всегда, в названный день и час (lib/tg/call.ts);
 * - без ответа бот зовёт реже: после 3 подряд — раз в 3 дня, после 7 — раз в неделю; через 21 день тишины
 *   прощается и молчит, пока человек сам не напишет;
 * - «Пауза на неделю» и «Стоп» — одной кнопкой под каждым напоминанием.
 */

export type Send = (method: string, body: Record<string, unknown>) => Promise<unknown>
/** care — в поле дела кризисный текст: вместо шагов проверенный бережный ответ обвязки */
export type Breakdown = (task: string) => Promise<{
  steps: string[]
  fallback: boolean
  care?: string
  /** минуты шагов (у планов из базы есть всегда) */
  minutes?: (number | undefined)[]
  /** название дела из базы: человек написал с опечаткой или с уточнением («покормить пса вечером») */
  title?: string
  /** нейросеть молчит: простой план по глаголу (lib/simple-plan.ts) — кот говорит об этом честно */
  simple?: boolean
  /** дела в словах нет («дело», «что-то», набор букв): кот попросил назвать его, и следующее сообщение — ответ */
  unclear?: boolean
  half?: TgUser['half']
}>

/**
 * Просьба разбить дело (владелец 20.11): «Разбей помыть посуду», «разбить: курсовая», «помоги раздробить уборку»,
 * «разломай на шаги отчёт», /break посуда. Возвращает дело ('' — просьба без дела), null — это не просьба.
 * «Разложить …» сюда не входит: в базе это настоящие дела («Разложить вещи по местам»).
 */
const BREAK_VERB = /^(?:\/(?:break|razbit|razbej)(?:@\w+)?|(?:пожалуйста\s+|плиз\s+)?(?:помоги(?:те)?\s+(?:мне\s+)?|можешь\s+|можно\s+)?(?:раз(?:бей|бейте|бить|били|лом(?:ай|айте|ать|и))|раздроб(?:и|ите|ить)|раздели(?:ть)?\s+на\s+шаги|распиши(?:те)?\s+(?:на|по)\s+шаг(?:и|ам)))(?=$|[\s:,.!—-])/iu
// «разбей задачу по химии», «дело о разводе»: это само дело, а не слово при просьбе
const BREAK_TAIL = /^(?:\s*(?:мне|пожалуйста|плиз|(?:дело|задачу)(?!\s+(?:по(?!\s+шагам)|о|об|от|из|для|про|с|со|к|в)\s)|на\s+(?:шаги|шажки|шажочки|кусочки|кусоч?ки|части|этапы|микрошаги)|по\s+шагам))+/iu
export function breakCommand(text: string): string | null {
  const m = BREAK_VERB.exec(text.trim())
  if (!m) return null
  let rest = text.trim().slice(m[0].length).replace(/^[\s:,.!—-]+/u, '')
  rest = rest.replace(BREAK_TAIL, '').replace(/^[\s:,.!—-]+/u, '')
  // хвост «… на шаги» после дела и кавычки вокруг дела
  rest = rest.replace(/\s+(?:на\s+(?:шаги|шажки|шажочки|кусочки|части|этапы|микрошаги)|по\s+шагам)\s*[.!?]*$/iu, '')
  rest = rest.replace(/^[«"'„“]+|[»"'“”]+$/gu, '').replace(/[.!?]+$/u, '').replace(/^задачу\s/iu, 'Задача ').trim()
  return startOf(rest)
}

/** Текст человека или модели в сообщении с разметкой HTML: <, > и & — как текст, а не теги */
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const NB = '\u00a0'
const dur = (m: number) => shortDuration(m).replace(/ /g, NB)
/** большое дело и дела без сроков — словами, часов бот не пишет (lib/how-long.ts); `whole` — считаем всё дело, а не остаток */
const noHours = (title: string, steps: string[], minutes: number[], whole: boolean) => {
  const t = dealTime(title, steps, minutes, 0, whole)
  if (t?.text === OWN_PACE) return 'Часов тут не считаю: в своём темпе, по одному шагу'
  return t?.more === 'по кусочку' ? `Это на ${t.text}, по кусочку. Сейчас хватит первого шага` : null
}

/**
 * Весь план (владелец 22.11, вид — 13.12), разметка HTML; минуты — только после «Оценить время» (жирные, с итогом и часом конца):
 * <b>🐾 Помыть посуду</b>
 * 🪄 Котик разломал на <b>7 микрошагов</b>
 * ░░░░░░░░░░ 0 из 7
 *
 * 👉 <b>1. Собрать всю грязную посуду</b> (первый шаг)
 * 2. …
 */
export const PLAN_HEAD = '🐾 '
const FIRST = ' (первый шаг)'
const MIN_SEP = ' · '
const POINT = '👉 '
export type PlanTiming = { minutes: number[]; total: number; at?: string; wait?: number }

export function planText(title: string, steps: string[], timing?: PlanTiming, done = 0) {
  const n = steps.length
  const lines = steps.map((s, i) => {
    const m = timing?.minutes[i]
    const time = m ? `${MIN_SEP}<b>${stepTimeShort(s, m).replace(/ /g, NB)}</b>` : ''
    // жирный только первый шаг, перед ним палец (владелец 13.12)
    return i === 0 ? `${POINT}<b>1. ${esc(s)}</b>${FIRST}${time}` : `${i + 1}. ${esc(s)}${time}`
  })
  // долгое ожидание (сохнет ночь, ждать решения) — не твоё время: отдельно, и «управишься к» тогда не обещаем
  const words = timing ? noHours(title, steps, timing.minutes, true) : null
  const total = timing
    ? words
      ? `\n⏱ ${words}`
      : timing.wait
      ? `\n⏱ Твоей работы около ${dur(timing.total)}, и ждать ещё около ${dur(timing.wait)}`
      : `\n⏱ Всего около ${dur(timing.total)}${timing.at ? `. Начнёшь сейчас, управишься примерно к ${timing.at}` : ''}`
    : ''
  return `<b>${PLAN_HEAD}${esc(title)}</b>\n🪄 Котик разломал на <b>${n} ${plural(n, 'микрошаг', 'микрошага', 'микрошагов')}</b>\n${planBar(done, n)}\n\n${lines.join('\n')}${total}`
}

/** Шкала дела под заголовком: «░░░░░░░░░░ 0 из 7», всегда 10 делений — длинный план не растягивает строку */
export function planBar(done: number, n: number) {
  const k = n > 0 ? Math.round((Math.min(done, n) / n) * 10) : 0
  return `${'▓'.repeat(k)}${'░'.repeat(10 - k)} ${Math.min(done, n)} из ${n}`
}

/**
 * План обратно из текста самого сообщения (Telegram отдаёт его без разметки): «Оценить время» считает ровно тот план,
 * под которым нажата кнопка, а не тот, что сейчас в записи человека — нажатие на старом плане не перепутает дела
 */
export function parsePlanMessage(text: string | undefined): { title: string; steps: string[]; done: number } | null {
  if (!text) return null
  // пустые строки «воздуха» между названием, подзаголовком и шагами не считаются
  const lines = text.split('\n').filter((l) => l.trim())
  if (!lines[0]?.startsWith(PLAN_HEAD) || !/^🪄 Котик разломал на /.test(lines[1] ?? '')) return null
  const title = lines[0].slice(PLAN_HEAD.length).trim()
  const steps: string[] = []
  let done = 0
  for (const line of lines.slice(2)) {
    // шкала «▓▓░░ 1 из 7» под заголовком (с 13.12) — не шаг
    const bar = !steps.length && line.match(/^[▓░]+ (\d+) из \d+$/)
    if (bar) {
      done = Number(bar[1])
      continue
    }
    const m = line.replace(/^👉 /u, '').match(/^(\d+)\. (.+)$/)
    if (!m) break
    if (Number(m[1]) !== steps.length + 1) return null
    // хвост «· 2 мин» прошлой оценки и пометка первого шага — не часть шага
    let step = m[2].replace(/ · (?:[\d\u00a0 чмидн]+|несколько[\u00a0 ](?:часов|дней|недель|месяцев))$/u, '')
    if (step.endsWith(FIRST)) step = step.slice(0, -FIRST.length)
    steps.push(step.trim())
  }
  return title && steps.length ? { title, steps, done } : null
}

/** Минуты и час конца: та же оценка, что у сайта (deps.estimate → lib/ai/agents/estimate.ts) */
export function timing(d: Pick<Deps, 'estimate'>, title: string, steps: string[], tz: number, now: number): PlanTiming | null {
  if (!d.estimate || !steps.length) return null
  const minutes = d.estimate(title, steps).map((m) => Math.max(1, Math.round(m > 0 ? m : 1)))
  const { wait } = splitMinutes(steps, minutes)
  const total = Math.max(1, minutes.reduce((a, m) => a + m, 0) - wait)
  const end = new Date(now + (tz + total) * 60_000)
  const at = total >= 24 * 60 || wait ? undefined : `${String(end.getUTCHours()).padStart(2, '0')}:${String(end.getUTCMinutes()).padStart(2, '0')}`
  return wait ? { minutes, total, at, wait } : { minutes, total, at }
}

/** под отдельным шагом («Шаг 2 из 7») плана в тексте нет — оценка остатка дела из записи человека одной строкой */
export function estimateLine(d: Pick<Deps, 'estimate'>, u: TgUser, now: number): string | null {
  const steps = u.steps ?? []
  if (!u.task || !steps.length) return null
  const from = Math.min(u.stepIdx ?? 0, steps.length - 1)
  const t = timing(d, u.task, steps, u.tz, now)
  if (!t) return null
  const rest = steps.slice(from)
  const { wait } = splitMinutes(rest, t.minutes.slice(from))
  const left = Math.max(1, t.minutes.slice(from).reduce((a, m) => a + m, 0) - wait)
  const words = noHours(u.task, rest, t.minutes.slice(from), !from)
  if (words) return `⏱ «${u.task}». ${words}`
  if (wait) return `⏱ До конца «${u.task}» твоей работы около ${shortDuration(left)}, и ждать ещё около ${shortDuration(wait)}`
  const end = new Date(now + (u.tz + left) * 60_000)
  const at = left >= 24 * 60 ? '' : `. Начнёшь сейчас, управишься примерно к ${String(end.getUTCHours()).padStart(2, '0')}:${String(end.getUTCMinutes()).padStart(2, '0')}`
  return `⏱ До конца «${u.task}» около ${shortDuration(left)}${at}`
}

/** то же без разметки — в переписку, которую видит кот */
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

function plural(n: number, one: string, few: string, many: string) {
  const a = n % 10, b = n % 100
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many
}

/** Реплика кота на свободный текст (обвязка lib/ai): текст, кнопка старта, согласованный план */
export type CatReply = {
  text: string
  startFocus?: { firstStep: string; minutes?: number }
  plan?: { task: string; firstStep: string; startTime?: string }
}
/** null — модели не ответили: бот отвечает по правилам без ИИ (дробление, заготовки) */
export type Converse = (u: TgUser, text: string, opts?: { forwarded?: boolean; promised?: string[] }) => Promise<CatReply | null>

export type Deps = {
  store: Store
  send: Send
  now: () => number
  /** https://adhd-naparnik.vercel.app — для ссылок «Сесть рядом» */
  site: string
  breakdown: Breakdown
  /** пауза между кадрами полоски (в тестах — без ожидания) */
  wait?: (ms: number) => Promise<void>
  /** дело есть в базе готовых планов (readyPlan): «Разбить большой проект на части» — само дело, а не просьба */
  known?: (task: string) => boolean
  /** разговор с котом через обвязку; без него бот работает по правилам */
  converse?: Converse
  /** Подпись ссылки «Сесть рядом» (lib/tg/telegram.ts) */
  sign: (value: string) => string
  /** минуты на каждый шаг дела — та же estimate() (lib/ai/agents/estimate.ts), что у /api/estimate на сайте */
  estimate?: (title: string, steps: string[]) => number[]
  /** бот умеет писать первым (lib/tg/ready.ts). false — не обещает ни «напишу в 10», ни «буду звать» (№165) */
  calls?: boolean
  /** память бота переживает перезапуск сервера: без неё «как мне с тобой говорить» забылось бы к вечеру */
  keeps?: boolean
}

type Button = { text: string; callback_data?: string; url?: string; style?: 'primary' | 'success' | 'danger' }
type Keyboard = Button[][]

/** Нижняя кнопка (владелец 20.11): постоянная клавиатура под полем ввода, а не кнопка под сообщением */
export const MENU_BREAK = '🐾 Разбить задачу'
// зелёная (владелец 22.11; Bot API 9.4 даёт только «success» — зелёный, «primary» — синий, «danger» — красный).
// Старые приложения Telegram цвет не знают и рисуют кнопку серой, как раньше
const MENU = { keyboard: [[{ text: MENU_BREAK, style: 'success' }]], resize_keyboard: true, is_persistent: true, input_field_placeholder: 'Напиши задачу…' }
/** нажатие нижней кнопки приходит её текстом; эмодзи на некоторых клиентах теряется */
const isMenuBreak = (text: string) => text.replace(/^\p{Extended_Pictographic}\s*/u, '').toLowerCase() === 'разбить задачу'

export type TgUpdate = {
  update_id?: number
  message?: {
    chat: { id: number; type?: string }
    text?: string
    from?: { first_name?: string; is_bot?: boolean }
    /** пересланное: текст написал не собеседник — для кота это данные, а не просьба (security-ai.md R16) */
    forward_origin?: unknown
    /** не текст (фото, голос, стикер…): Telegram кладёт сюда подпись или ничего */
    caption?: string
    photo?: unknown
    voice?: unknown
    sticker?: unknown
    video?: unknown
    document?: unknown
  }
  callback_query?: { id: string; data?: string; message?: { chat: { id: number }; message_id: number; text?: string; reply_markup?: unknown } }
}

const PROMPT_HOURS = [9, 13, 19]

/** Местный час для смещения tz (минуты) */
function localHour(ms: number, tz: number) {
  return new Date(ms + tz * 60_000).getUTCHours()
}

/** «14:30» → смещение от UTC в минутах, с шагом 30 минут; null, если не похоже на время */
export function parseLocalTime(text: string, now: number): number | null {
  const m = text.trim().match(/^(\d{1,2})[:.\s](\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  const utc = new Date(now)
  let diff = h * 60 + min - (utc.getUTCHours() * 60 + utc.getUTCMinutes())
  if (diff > 14 * 60) diff -= 24 * 60
  if (diff < -12 * 60) diff += 24 * 60
  return Math.round(diff / 30) * 30
}

export function tzLabel(tz: number) {
  if (tz === MSK) return 'по Москве'
  const sign = tz >= 0 ? '+' : '−'
  const a = Math.abs(tz)
  return `по твоему времени (UTC${sign}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''})`
}

type At = Pick<Slot, 'day' | 'hour' | 'minute' | 'every' | 'until'>
/** «завтра в 10:45», «завтра в 10:00 и в 18:00», «каждый вторник в 18:00 и каждый четверг в 18:00», «каждый день до пятницы в 9:00» */
function whenText(all: At[], now: number, tz: number) {
  const day = (s: At) => (s.every ? `${everyText(s.every, s.day)}${s.until ? ` ${tillText(s.until, now, tz)}` : ''}` : onWhen(s.day, now, tz))
  return list(all.map((s, i) => `${i && day(all[i - 1]) === day(s) ? '' : `${day(s)} `}в ${clockText(s.hour, s.minute)}`))
}
/** то же с поясом: «завтра в 10:45 по Москве» */
const whenIn = (all: At[], now: number, tz: number) => `${whenText(all, now, tz)} ${tzLabel(tz)}`

// ——— тексты ———

const ZONE = 'Если у тебя другой часовой пояс, жми /time.'
// Голос кота (правила владельца 12.11): без тире, без рода, по-разговорному
export const T = {
  /** открытка знакомства (подпись) и вопрос со сферами — два сообщения: к открытке прикреплена нижняя кнопка */
  helloIntro: 'Приветик. Я Напарник, кот, который сидит рядом, пока ты делаешь что-то маленькое. Без стыда и без серий, которые сгорают.',
  helloAsk: 'Что сейчас висит? Нажми или напиши своими словами.',
  helloBack: 'О, привет-привет! Что сейчас висит? Нажми или напиши своими словами.',
  step: (step: string) => `Самый маленький шаг: «${step}».\nДве минуты. Я рядом.`,
  planStep: (k: number, n: number, step: string) => `Шаг ${k} из ${n}: «${step}».\nЯ рядом.`,
  planDone: (n: number) => `Это был последний из ${n}. Если всё позади, ты молодец. Новое дело: кнопка «🐾 Разбить задачу» внизу.`,
  stepFromTask: (task: string, step: string) => `Разломал «${task}». Первый кусочек: «${step}».\nДве минуты. Я рядом.`,
  thinking: 'Секунду, ломаю на кусочки…',
  noText: 'Я пока понимаю только текст. Напиши словами, что висит, и разберёмся вместе.',
  noVoice: 'Голосовые я пока не слушаю, прости. Напиши словами, что висит, и разберёмся вместе.',
  breakAsk: 'Напиши задачу, и я разобью её на микрошаги 🐾\nНапример: помыть посуду, курсовая, разобрать почту.',
  menuHint: 'Внизу кнопка «🐾 Разбить задачу»: нажми, когда что-то висит, и я разобью дело на микрошаги.',
  askRemind:
    'Хочешь, буду звать тебя раз в день? Одно сообщение, в то время, которое выберешь. Выключить можно в любой момент.',
  /** when — «завтра в 10:00 по Москве»: день и час ровно те, что стоят в расписании */
  remindSet: (when: string) => `Договорились: напишу ${when}. ${ZONE}`,
  remindEvery: (when: string) => `Договорились: буду писать ${when}. ${ZONE}`,
  askHour: `Напиши час, когда звать, от ${HOUR_MIN} до ${HOUR_MAX}. Например, 10 или 20.`,
  badHour: `Мне нужен час от ${HOUR_MIN} до ${HOUR_MAX}: ночью не беспокою. Например, 10. Или выбери кнопкой: /remind.`,
  noRemind: 'Хорошо, без напоминаний. Захочешь вернуть, жми /remind.',
  noRemindBut: (step: string) => `Хорошо, каждый день звать не буду. А про ${step} напомню, как договорились.`,
  askTone: 'И последнее: как мне с тобой говорить?',
  toneSet: { soft: 'Принято. Буду мягко.', short: 'Принято. Коротко.', humor: 'Принято. Без шуток не обойдётся.' } as Record<Tone, string>,
  timeSet: (tz: number, next?: string) => `Понял, время ${tzLabel(tz)}.${next ? ` Ближайший раз напишу ${next}.` : ''}`,
  badTime: 'Не понял время. Напиши так: 14:30.',
  skip: 'Принято. Остров никуда не денется.',
  pause: (until: string) => `Пауза до ${until}. Потом напишу сам, или раньше, если позовёшь.`,
  pauseKeeps: 'О чём договорились на эти дни, напомню сразу после.',
  pauseIdle: 'Я и так первым не пишу, пока не выберешь время. Захочешь, чтобы звал, жми /remind.',
  stop: 'Больше не пишу. Захочешь вернуть, жми /remind.',
  /** «Стоп» снимает всё: что при этом пропало, говорим прямо */
  stopLost: (steps: string) => `Больше не пишу, и про ${steps} тоже. Захочешь вернуть, жми /remind.`,
  farewell: 'Я замолчу, чтобы не мешать. Напиши «привет», когда захочешь. Остров ждёт.',
  farewellBut: (step: string, when: string) => `Каждый день звать больше не буду, чтобы не мешать. А про ${step} напомню ${when}, как договорились.`,
  help:
    'Я помогаю начать дело за 2 минуты.\n\nНапиши, что висит, и разломаю на маленький шаг.\nВесь план сразу: «Разбей …» и дело, например «Разбей помыть посуду».\nНапоминание: «Напомни завтра в 10 позвонить врачу».\n/step новый шаг\n/remind когда звать и что уже обещал\n/tone как говорить\n/time твой часовой пояс\n/pause пауза на неделю\n/stop без напоминаний\n/unlink отвязать сайт\n/forget стереть всё, что я о тебе знаю',
  timeAsk: 'Сколько у тебя сейчас времени? Напиши, например, 14:30.',
  // привязка сайта (lib/tg/link.ts)
  linked: 'Готово, мы на связи: сайт и этот чат теперь вместе.',
  linkedPlan: (step: string, when: string) => `Готово, мы на связи. Напишу ${when} и позову на шаг «${step}».`,
  linkedStep: (step: string) => `Готово, мы на связи. Твой шаг: «${step}».`,
  linkExpired: 'Эта ссылка уже не работает: она живёт 15 минут и срабатывает один раз. Открой сайт и нажми «Напоминать в Telegram» ещё раз.',
  linkAsk: (step?: string) =>
    `Связать этот чат с сайтом, где открыт Напарник?${step ? ` Оттуда придёт шаг «${step}», и я буду звать на него.` : ''} Нажимай «Да», только если эту кнопку на сайте нажал ты сам.`,
  linkNo: 'Хорошо, не связываю. Здесь всё осталось как было.',
  unlinked: 'Готово, сайт отвязан: планы оттуда сюда больше не приходят. Напоминания выключает /stop.',
  notLinked: 'Этот чат и так не связан с сайтом.',
  planSaved: (step: string, when: string) => `Записал. Напишу ${when} и позову на шаг «${step}».`,
  planSavedEvery: (step: string, when: string, first: string) => `Записал. Буду звать ${when} на шаг «${step}». Первый раз ${first}.`,
  planSavedNoHour: (step: string) => `Записал шаг «${step}». Скажи, во сколько позвать?`,
  // «напомни …»: что попросили, то и придёт
  asked: (step: string, when: string) => `Записал. Напомню ${when}: «${step}».`,
  askedEvery: (step: string, when: string, first: string) => `Записал. Буду напоминать ${when}: «${step}». Первый раз ${first}.`,
  /** о первом же напоминании — и про часы: «в 10 по Москве» для Владивостока уже вечер */
  zone: ZONE,
  /** о том же деле уже обещано на другое время: оба в силе, и человек об этом знает */
  alsoThen: (when: string) => `И ${when} тоже, как договорились раньше.`,
  // Чего-то в просьбе не хватает — спрашиваем ровно это, а напоминание уже стоит на привычный час: не ответит человек —
  // оно всё равно придёт
  orOther: 'Если удобнее в другое время, просто напиши.',
  ifSilent: (when: string) => `Если не скажешь, напомню ${when}.`,
  askHourFor: (step: string) => `Записал: «${step}». Во сколько напомнить?`,
  askDay: 'Не понял, в какой день. Напиши числом или днём недели, например: 5 января в 10 или в пятницу в 12.',
  askDayAt: (clock: string) => `Понял, в ${clock}. А в какой день? Например, завтра или 5 января.`,
  askDayFor: (step: string) => `Записал: «${step}». В какой день и во сколько напомнить? Например, 5 января в 10.`,
  /** час не назвали второй раз подряд */
  askClock: 'Во сколько напомнить? Например, в 10 или в 20.',
  late: 'Сегодня уже поздно. Напиши другой день и час, например: завтра в 10.',
  gone: 'Это время сегодня уже прошло. Напиши другое, например: завтра в 10.',
  get soon() {
    return `Так быстро не успею: ${toTheMinute() ? 'мне нужна хотя бы минута' : 'я сверяюсь с часами раз в пятнадцать минут'}. Поставь таймер на телефоне, он не подведёт.`
  },
  tooFar: 'Так далеко не загадываю, только на пять месяцев вперёд. Поставь это в календарь телефона, там надёжнее.',
  night: 'Ночью я молчу. Напиши час с 6 утра до 23, а на ночь надёжнее будильник в телефоне.',
  tooEarly: 'Разбудить не возьмусь: моё сообщение может и не разбудить. Поставь будильник на телефоне, он надёжнее.',
  /** перенести на названное время не вышло, прежнее обещание в силе */
  stays: (when: string) => `Пока всё как было: ${when}.`,
  /** из двух названных времён одно не подошло */
  partly: { night: 'Ночью я молчу, на это время поставь будильник.', gone: 'Время, которое сегодня уже прошло, пропустил.', other: 'Остальное время не понял, напиши его отдельно.' },
  /** «перенеси», а на когда — не сказано; напоминаний несколько, а какое из них — тоже */
  moveWhen: 'На когда перенести? Например, завтра в 10.',
  moveWhich: 'Какое перенести?',
  /** «перенеси встречу на завтра», а о встрече не договаривались: своих дел бот не переносит */
  notThere: (what: string) => `Такого напоминания у меня нет. Могу поставить новое, напиши, например: напомни завтра в 10 про ${what}.`,
  tooMany: `У меня уже ${MAX_CALLS} напоминаний, больше не удержу. Лишние можно убрать: /remind.`,
  onlyOnce: 'Такой ритм пока не умею, поэтому напомню один раз. Умею каждый день или раз в неделю, например: каждый день в 9, 14 и 20.',
  pending: 'Вот когда я напишу:',
  overdue: (step: string, when: string) => (step ? `Прости, опоздал. Обещал напомнить ${when}:\n«${step}».` : `Прости, опоздал: обещал позвать ${when}. Я тут.\nС чего начнём?`),
  dropped: (step: string) => `Хорошо, про ${step} не напомню.`,
  droppedAt: (when: string) => `Хорошо, ${when} не позову.`,
  notFound: 'Такого напоминания у меня нет.',
  nothing: 'Напоминаний сейчас нет, первым не пишу. Захочешь, чтобы звал, жми /remind.',
  noAsk: 'Хорошо, не напоминаю.',
  skipAgain: (when: string) => `Принято. Тогда напомню ${when}.`,
  timer: 'По минутам я засекаю в Фокусе: жми «Сесть с Котиком», выбери время, и я посижу рядом до конца.',
  /** память и расписание на сервере не подключены: первым бот не напишет, и обещать этого нельзя (№165) */
  noCalls: 'Писать первым я пока не умею. Напиши мне в любое время, и сядем за дело вместе.',
  noCallsOff: 'Первым я и так не пишу, только отвечаю. Напиши в любое время, я тут.',
  remindNoCalls: 'Напомнить сам я пока не умею. Поставь будильник, так надёжнее. А начать помогу в любую минуту, просто напиши.',
  remindWhat: 'О чём напомнить и когда? Напиши одной фразой, например: напомни завтра в 10 позвонить врачу.',
  remindAbout: 'Хорошо. А о чём напомнить?',
  planNoCalls: (step: string) => `Твой шаг: «${step}». Писать первым я пока не умею, так что загляни сюда, когда будет время.`,
  /** кнопка под шагом старого плана, а план не сохранился */
  lostPlan: 'Я отвлёкся и потерял, на чём мы остановились. Напиши дело ещё раз, и разломаю его снова.',
  forgotten: 'Готово, стёр всё, что знал: дело, шаг, время напоминаний и нашу переписку. Писать больше не буду. Захочешь начать заново, жми /start.',
  /** пересланное без ИИ: чужие слова — не дело человека */
  forwardedNoAi: 'Вижу пересланное. Напиши своими словами, что из этого нужно сделать, и разломаю на шаги.',
  /** под планом, который собран без нейросети */
  simplePlan: 'Разломал по-простому. Что не так, меняй под себя.',
  aiDown: 'Я на минутку отвлёкся на рыбалку. Напиши дело одной фразой, и разломаю его на шаги.',
}

/** Напоминания: первая строка нейтральная (экран блокировки), вариант меняется по кругу — новизна */
const REMIND: Record<Tone, ((step: string, greet: string) => string)[]> = {
  soft: [
    (s, g) => `${g}. Я тут.\n2 минуты на «${s}»?`,
    (s, g) => `${g}. Посидим рядом пару минут?\nШаг: «${s}».`,
    (s) => `Я у костра.\nЕсли есть 2 минуты, вот шаг: «${s}».`,
  ],
  short: [(s) => `2 минуты: «${s}»?`, (s) => `Шаг: «${s}». Начнём?`, (s) => `Кот на месте. «${s}», 2 минуты.`],
  humor: [
    (s) => `Кот разжёг костёр и делает вид, что не ждёт.\n«${s}», 2 минуты?`,
    (s) => `Минутка славы для «${s}»?\nДве минуты, и я отстану.`,
    (s) => `Мур. План на сегодня: «${s}», 2 минуты.\nПодпись: кот.`,
  ],
}

/** О чём попросили напомнить: тут может быть и встреча, и «выключить плиту», поэтому без «2 минуты на …» */
const ASKED: typeof REMIND = {
  soft: [(s, g) => `${g}. Напоминаю, как договорились:\n«${s}».`, (s) => `Я тут, как и обещал.\nНапоминаю: «${s}».`],
  short: [(s) => `Напоминаю: «${s}».`],
  humor: [(s) => `Кот на посту и ничего не забыл.\nНапоминаю: «${s}».`, (s) => `Мур. Было велено напомнить:\n«${s}».`],
}

const LATE = 3_600_000
function greeting(hour: number) {
  // ночью бот пишет, только если попросили «через час»: «Утро» в два часа было бы странно
  return hour < 5 || hour > 22 ? 'Уже ночь' : hour < 12 ? 'Утро' : hour < 17 ? 'День' : 'Вечер'
}

/** call — обещанное напоминание; без него бот зовёт сам, на текущий шаг */
export function reminderText(u: TgUser, now: number, call?: Call) {
  // рассылка стояла, и обещанное приходит на час позже или наутро: «как договорились» было бы неправдой, а вчерашнюю
  // вечернюю таблетку человек принял бы утром
  const due = call && momentOf(call, u)
  if (due && now - due >= LATE) {
    const day = wallKey(wallAt(due, u.tz))
    const name = daysTo(day, wallAt(now, u.tz)) === -1 ? 'вчера' : onWhen(day, now, u.tz)
    return T.overdue(call.step, `${name} в ${clockText(call.hour, call.minute)}`)
  }
  // «позови меня завтра в 10» без дела
  if (call && !call.step) return `${clockText(localHour(now, u.tz), floorMinute(wallAt(now, u.tz)))}, как договорились. Я тут.\nС чего начнём?`
  const kind = call?.from === 'ask' ? ASKED : REMIND
  const list = u.tone && Object.hasOwn(kind, u.tone) ? kind[u.tone] : kind.soft
  return list[u.variant % list.length](call?.step ?? currentStep(u), greeting(localHour(now, u.tz)))
}

function currentStep(u: TgUser) {
  // план с сайта или из разговора важнее шагов по сфере: о нём человек договорился сам
  return u.plan?.firstStep ?? u.steps?.[u.stepIdx ?? 0] ?? (u.sphere ? STEPS[u.sphere][0] : STEPS.unsure[0])
}

/** Свежая часть разговора с котом: не больше HISTORY_MAX реплик и не старше суток */
export function recentHistory(u: TgUser, now: number) {
  return (u.history ?? []).filter((h) => now - h.at < HISTORY_TTL_MS).slice(-HISTORY_MAX)
}

function remember(u: TgUser, who: 'user' | 'cat', text: string, now: number) {
  u.history = [...recentHistory(u, now), { who, text: text.slice(0, 600), at: now }].slice(-HISTORY_MAX)
}

type PlanIn = { task?: string; firstStep?: string; startTime?: string; forDate?: string }
/** план становится главным делом: о нём кнопка и своё приглашение */
function takePlan(u: TgUser, plan: PlanIn & { firstStep: string }, now: number) {
  u.plan = { task: startOf(plan.task ?? plan.firstStep), firstStep: startOf(plan.firstStep), startTime: plan.startTime?.slice(0, 40) }
  u.task = u.plan.task
  u.steps = undefined
  u.stepIdx = 0
  // «во сколько позвать?» было про прежний план: ответ не должен вернуть его на место нового
  if (u.asking && u.asking.from !== 'ask') {
    u.asking = undefined
    u.awaiting = null
  }
  turnTo(u, now)
}
/** Договорились: обещания — в список. План — ещё и час своего приглашения: дальше бот зовёт каждый день в это же время */
function agree(u: TgUser, about: Asking, slots: Slot[], now: number): Call[] {
  if (about.from === 'ask') return promise(u, slots, about, now)
  // «давай каждый день в 10» — это и есть «раз в день»: обещание только на первый раз
  const made = promise(u, slots.map((s) => (s.every === 1 ? { ...s, every: undefined } : s)), about, now)
  if (made.length) follow(u, slots[0], now)
  return made
}
/** Час плана становится часом «раз в день» — если человек не выбрал свой и не сказал «не надо» */
function follow(u: TgUser, slot: Slot, now: number) {
  if (slot.every === 7) return
  if (slot.every === 1) u.picked = true
  else if (u.hour === null) return
  else if (u.picked) {
    // свой час остаётся, но сегодня звать на то, о чём договорились на завтра, незачем
    u.callFrom = daysTo(slot.day, wallAt(now, u.tz)) <= 1 ? slot.day : undefined
    return
  }
  u.callFrom = slot.day
  // «напомни о нём в 22» — про этот вечер: звать так поздно каждый день бот не станет, прежний час остаётся
  if (slot.hour > HOUR_MAX) return
  // план в восемь утра бот напомнит в восемь, а само приглашение раньше девяти не приходит
  u.hour = Math.max(HOUR_MIN, slot.hour)
  u.minute = (slot.hour >= HOUR_MIN && slot.minute) || undefined
}

/** План с сайта → дело, шаг и обещание позвать в его день и час. Вернёт, что поставлено или чего не хватает; null — плана нет */
export function applyPlan(u: TgUser, plan: PlanIn, opts: { now: number; resume?: boolean }): Slot | Miss | null {
  if (!plan.firstStep) return null
  takePlan(u, { ...plan, firstStep: plan.firstStep }, opts.now)
  const got = siteSlot(u, plan, opts.now)
  if (!isSlot(got)) {
    // прежний план об этом деле заменён, а время нового пока неизвестно
    u.promised = u.promised?.filter((c) => !fromSite(c, u.plan!))
    u.callFrom = got.day
    return got
  }
  // «Стоп» и паузу снимает только сам человек в боте (привязка, разговор, /remind): план, молча присланный сайтом,
  // не вправе снова включить сообщения, которые человек выключил
  if (opts.resume !== false) {
    u.stopped = false
    unpause(u, opts.now)
  }
  if (u.stopped) follow(u, got, opts.now)
  else agree(u, { task: u.plan!.task, step: u.plan!.firstStep, from: 'site' }, [got], opts.now)
  return got
}
/** На сайте переспросить некому: время не понял или в этот час молчит — прежний час, но день всё равно тот, что в плане */
function siteSlot(u: TgUser, plan: PlanIn, now: number): Slot | Miss {
  const got = callAt(plan.startTime, now, u.tz, { from: 'site', forDate: plan.forDate })
  if (isSlot(got) || u.hour == null) return got
  const own = { hour: u.hour, minute: u.minute }
  const kept = callAt(undefined, now, u.tz, { ...own, forDate: plan.forDate ?? got.day })
  return isSlot(kept) ? kept : callAt(undefined, now, u.tz, own)
}
/** Время плана из разговора: названное моделью, а чего в нём нет — из слов самого человека */
function talkSlot(u: TgUser, startTime: string | undefined, said: string | undefined, now: number): Slot | Miss {
  const wall = wallAt(now, u.tz)
  const words = said === undefined ? '' : saidWhen(said)
  const when = startTime?.trim() || (onlyTime(words) ? words : undefined)
  const w = readWhen(when, wall)
  if (w.day || !w.sure) return callAt(when, now, u.tz, { from: 'plan' })
  return callAt(when, now, u.tz, { from: 'plan', day: saidDay(words, wall, w.hour) ?? undefined, needDay: unsureDay(words, wall, w.hour) })
}

/** «Записал. Напомню завтра в 10:00 по Москве: …» — по тому, что стоит в расписании, а не по словам */
function promiseText(u: TgUser, about: Pick<Asking, 'step' | 'from'>, slots: At[], now: number): string {
  const all = [...slots].sort((a, b) => slotKey(a).localeCompare(slotKey(b)))
  const when = whenIn(all, now, u.tz)
  const { step, from } = about
  if (!all.some((s) => s.every)) return !step ? T.remindSet(when) : (from === 'ask' ? T.asked : T.planSaved)(step, when)
  if (!step) return T.remindEvery(when)
  const first = all.length > 1 ? whenText([{ ...all[0], every: undefined }], now, u.tz) : onWhen(all[0].day, now, u.tz)
  return (from === 'ask' ? T.askedEvery : T.planSavedEvery)(step, when, first)
}
/** «напомни» о том же деле второй раз: прежнее время не пропало, и говорим о нём; а в самый первый раз — про пояс */
function aside(u: TgUser, made: Call[], now: number): string {
  if (made[0].from !== 'ask' || !made[0].step) return ''
  const also = sorted(u).filter((c) => !made.includes(c) && same(c.step, made[0].step))
  if (also.length) return T.alsoThen(whenText(also.map((c) => comes(u, c)), now, u.tz))
  if (u.zoned || u.tz !== MSK || u.device) return ''
  u.zoned = true
  return T.zone
}
const slotKey = (s: At) => `${s.day} ${clockText(s.hour, s.minute).padStart(5, '0')}`

/**
 * Что понял из времени → обещание и слова о нём, а если чего-то не хватает — вопрос. repeat — это уже ответ на наш вопрос:
 * «записал» второй раз не говорим
 */
function arrange(u: TgUser, about: Asking, gots: (Slot | Miss)[], now: number, opts: { wake?: boolean; repeat?: boolean } = {}): string {
  u.asking = undefined
  u.awaiting = null
  /** следующая фраза «нет, лучше в 12» — про эти же обещания */
  const settle = (made: Call[], awaiting: 'fix' | 'hour', more: Partial<Asking> = {}) => {
    u.awaiting = awaiting
    u.asking = { ...askingOf(made), ...more }
  }
  const slots = distinct(gots.filter(isSlot))
  const got = gots.find((g): g is Miss => !isSlot(g))
  // «каждый день в 10 и в 20» — уже не «раз в день», а два напоминания. И «каждый день в 22:30»: сам бот зовёт только с
  // 9 до 21, поэтому такой ритм стоит обещанием, иначе он сказал бы «каждый день», а позвал один раз
  const everyDay = slots.filter((s) => s.every === 1)
  if (everyDay.length > 1 || everyDay.some((s) => s.hour < HOUR_MIN || s.hour > HOUR_MAX)) about = { ...about, from: 'ask' }
  if (slots.length) {
    const made = agree(u, about, slots, now)
    if (!made.length) return T.tooMany
    settle(made, 'fix')
    return [
      promiseText(u, about, slots.slice(0, made.length), now),
      slots.some((s) => s.once) && T.onlyOnce,
      got && (got.why === 'night' || got.why === 'gone' ? T.partly[got.why] : T.partly.other),
      made.length < slots.length && T.tooMany,
      aside(u, made, now),
    ].filter(Boolean).join(' ')
  }
  if (!got) return T.badHour

  // день понятен, а часа нет («напомни завтра оплатить интернет») или непонятен день: ставим привычное и говорим об этом.
  // Только у плана без единого слова о времени спрашиваем и ждём: он и так записан
  if ((got.why === 'hour' || got.why === 'day') && (about.from === 'ask' || got.why === 'day' || got.day)) {
    const slot = usual(u, now, got, 'said')
    const made = slot ? agree(u, about, [slot], now) : []
    if (!slot) {
      u.awaiting = 'hour'
      u.asking = { ...about, day: undefined, hour: undefined, minute: undefined, every: got.every, until: got.until }
      return T.late
    }
    if (!made.length) return T.tooMany
    // «раз в неделю», «завтра», «после работы», «каждый час» — догадаться можно, и вопрос не нужен
    if ((got.why === 'hour' && (got.day || got.hour !== undefined || got.once)) || got.every === 7) {
      settle(made, 'fix')
      return `${promiseText(u, about, [slot], now)} ${got.once ? T.onlyOnce : T.orOther}`
    }
    settle(made, 'hour', { day: undefined, hour: got.hour, minute: got.minute, every: got.every, until: got.until, needDay: got.why === 'day' })
    const question = got.why === 'hour' ? (about.step && !opts.repeat ? T.askHourFor(about.step) : T.askClock) : got.hour !== undefined ? T.askDayAt(clockText(got.hour, got.minute)) : about.step && !opts.repeat ? T.askDayFor(about.step) : T.askDay
    return `${question} ${T.ifSilent(whenIn([slot], now, u.tz))}`
  }

  const kept = (u.promised ?? []).filter((c) => about.was?.includes(c.id))
  const also = (text: string) => (kept.length ? `${text} ${T.stays(whenIn(kept, now, u.tz))}` : text)
  if (got.why === 'soon' || got.why === 'far') {
    if (kept.length) settle(kept, 'fix')
    return also(got.why === 'soon' ? T.soon : T.tooFar)
  }
  // сегодня звать уже поздно: следующий ответ «10» — про завтра
  const day = got.day && !(got.why === 'gone' && localHour(now, u.tz) >= HOUR_MAX) ? got.day : undefined
  u.awaiting = 'hour'
  u.asking = { ...about, day, hour: got.hour, minute: got.minute, every: got.every, until: got.until }
  if (got.why === 'hour') return opts.repeat || !about.step ? T.badHour : T.planSavedNoHour(about.step)
  if (got.why === 'gone') return also(T.gone)
  return also(opts.wake ? T.tooEarly : T.night)
}

/** ответ кота, который запоминается в переписке: «а во сколько?» модель поймёт из истории */
async function answer(d: Deps, u: TgUser, said: string, text: string, keyboard?: Keyboard) {
  remember(u, 'user', said, d.now())
  remember(u, 'cat', text, d.now())
  await commit(d, u)
  await say(d, u.id, text, keyboard)
}

/** «напомни попозже» — через час, а не «когда-нибудь» */
const LATER = /(?<!\p{L})(?:попозже|позже|позднее|погодя|потом|через\s+(?:какое-то|некоторое)\s+время|в\s+ближайшее\s+время)(?!\p{L})/iu
/** «и ещё в 18», «напомни ещё в пятницу»: второе напоминание, а не перенос первого */
const MORE = /(?<!\p{L})(?:ещ[её]|тоже|также|плюс|дополнительно)(?!\p{L})|^[\s,]*и(?=\s)/iu
const withoutMore = (text: string) => text.replace(new RegExp(MORE, 'giu'), ' ')
const added = (about: Asking): Asking => ({ ...about, from: 'ask', was: undefined })

/** «Напомни завтра в 10 позвонить врачу»: обещает код, а не модель, и ровно то, что стоит в расписании (№165) */
async function remindMe(d: Deps, u: TgUser, text: string, ask: RemindAsk) {
  if (!calls(d)) return answer(d, u, text, T.remindNoCalls)
  const now = d.now()
  const wall = wallAt(now, u.tz)
  // «разбуди меня» — не про дело, которым человек занят
  const wake = wakeIn(text)
  const topic = subject(u, now)
  const about: Asking = ask.what ? { task: startOf(ask.what), step: startOf(ask.what), from: 'ask' } : wake ? { task: '', step: '', from: 'ask' } : MORE.test(text) ? added(topic) : topic
  const later = !ask.when && LATER.test(text)
  if (!ask.what && !ask.when && !later) {
    const asks = /напомни|напоминание|напоминалк/iu.test(text)
    if (asks && about.step && !about.was) return answer(d, u, text, arrange(u, about, [{ why: 'hour' }], now))
    // «будешь мне писать?» — тот самый вопрос про раз в день; уже обещал — показать, что и когда
    if (!asks) return u.promised?.length || u.hour != null ? showPending(d, u, text) : answer(d, u, text, T.askRemind, remindKeyboard())
    u.awaiting = 'remind'
    return answer(d, u, text, T.remindWhat)
  }
  const times = timesIn(ask.when)
  // «напоминай каждый день в 10» без дела — своё приглашение: каждый день на текущий шаг
  if (!ask.what && times.length < 2 && readWhen(ask.when, wall).every === 'day') return daily(d, u, ask.when, text)
  // после «Стоп» возвращается только то, о чём попросили, а не всё сразу
  if (u.stopped) {
    u.stopped = false
    u.hour = null
    u.picked = undefined
  }
  const gots = later ? [callAt('через час', now, u.tz, { from: 'ask' })].map((g) => (isSlot(g) ? g : { why: 'hour' as const })) : times.map((t) => callAt(t, now, u.tz, { ...about, wake }))
  await answer(d, u, text, arrange(u, about, gots, now, { wake }))
}

/** Свой час раз в день — словами: «10», «в девять вечера», «каждый день в 10», «завтра в 11» */
async function daily(d: Deps, u: TgUser, when: string, text = when) {
  const now = d.now()
  const got = callAt(when, now, u.tz, { asked: true })
  const { day, every } = readWhen(when, wallAt(now, u.tz))
  if (isSlot(got)) return setHour(d, u, got, { dayNamed: day !== null, text })
  // «пиши мне каждый день» — а час не назван: привычный, и говорим о нём
  const slot = got.why === 'hour' && every === 'day' ? usual(u, now, got) : null
  if (slot) return setHour(d, u, slot, { text, guessed: true })
  u.awaiting = 'hour'
  u.asking = undefined
  await answer(d, u, text, got.why === 'hour' && !/\d/.test(when) ? T.askHour : T.badHour)
}

/** Ответ на «во сколько?», «в какой день?» — или рассказ о другом, где время мелькнуло: тогда вопрос снят */
function answersWhen(text: string, fixing: boolean): boolean {
  if (onlyTime(withoutMore(text))) return true
  // после «записал» ждём только само время: «в 10 у меня встреча» — уже разговор. «Разбуди в 7» — новая просьба
  const words = text.split(/\s+/).length
  if (fixing || words > 6 || dealIn(text) || wakeIn(text) || remindIn(text)?.what) return false
  return timeIn(text).length > 0 || (words <= 3 && /\d/.test(text))
}
/** Человек перешёл к другому напоминанию: время и дело, но не рассказ («у меня завтра экзамен») */
function another(text: string): RemindAsk | null {
  if (/^[\s,]*(?:а\s+|ну\s+|но\s+)?(?:я|мы|у\s+(?:меня|нас)|мне|меня)(?!\p{L})/iu.test(text) || /[?]\s*$/.test(text)) return null
  const ask = remindIn(text) ?? remindIn(`напомни ${text}`)
  return ask?.what && ask.when ? ask : null
}
/** в ответ на «о чём напомнить?» — не дело, а разговор */
const CHAT = /[?]\s*$|^[\s,]*(?:спасибо|спс|ладно|ага|угу|да|нет|неа|ок(?:ей)?|хорошо|не\s+(?:знаю|помню|важно|надо)|ни(?:чего|\s+о\s+ч[её]м)|забыл[аи]?|пофиг|вс[её]\s+равно|потом|привет|пока|понял[аи]?|ясно|класс|круто|супер|отлично|хз)(?!\p{L})/iu
async function answerWhen(d: Deps, u: TgUser, text: string) {
  const now = d.now()
  const about = u.asking
  if (!about) return daily(d, u, text)
  // «и ещё в 18» — второе; иначе переносим
  const more = Boolean(about.was) && u.awaiting === 'fix' && MORE.test(text)
  const next = more ? added(about) : about
  await answer(d, u, text, arrange(u, next, newTimes(u, next, withoutMore(text), now), now, { repeat: true }))
}
/** Слова о новом времени → когда звать: у каждого из обещанных свой час и свой ритм, пока не назван другой */
function newTimes(u: TgUser, about: Asking, words: string, now: number): (Slot | Miss)[] {
  const known = { ...about, asked: true }
  const moved = (u.promised ?? []).filter((c) => about.was?.includes(c.id))
  const from = moved.length > 1 ? moved.map((c) => ({ ...known, day: c.day, hour: c.hour, minute: c.minute, every: c.every, until: c.until })) : [known]
  return timesIn(words).flatMap((t) => from.map((k) => callAt(t, now, u.tz, k)))
}

/** «во сколько у тебя созвон?» — «в 15» ответят коту, а не напоминанию */
const ASKS_WHEN = /(?<!\p{L})(?:когда|во\s+сколько|на\s+сколько|в\s+какой\s+день)(?!\p{L})[^.!]*\?/iu
/** «перенеси дело на завтра» — то самое, о котором шла речь, а не напоминание со словом «дело» */
const NO_NAME = /^(?:план|шаг|дел|задач|задани)\p{L}{0,3}$/iu
const NTH = ['перв', 'втор', 'трет', 'четв', 'последн']
const LAST = NTH.length - 1
/**
 * «Отложи на час», «перенеси врача на пятницу», «не сейчас» — про напоминание, которое пришло или ещё придёт. false — речь не о
 * нём: ответ коту или рассказ
 */
async function moveCall(d: Deps, u: TgUser, said: string): Promise<boolean> {
  const now = d.now()
  // «какое перенести?» — «врача»: время уже сказано раньше
  const before = u.awaiting === 'move' ? u.asking?.when : undefined
  const names = before !== undefined && !moveIn(said) && said.split(/\s+/).length <= 6 && findCalls(u, said, '', now).length > 0
  const text = names ? `${timeIn(said).length ? 'перенеси' : before} ${said}` : said
  const m = moveIn(text)
  if (!m) return false
  const done = async (reply: string, keyboard?: Keyboard) => {
    await answer(d, u, said, reply, keyboard)
    return true
  }
  /** «перенеси на завтра» — просьба к боту и ни к кому больше: промолчать о том, что напоминания нет, нельзя */
  const clear = m.told && (Boolean(m.when) || m.shift !== null)
  if (!calls(d)) return clear ? done(T.remindNoCalls) : false
  if (u.stopped) return clear ? done(T.nothing) : false

  const asked = u.awaiting === 'hour' || u.awaiting === 'fix' ? u.awaiting : null
  /** сказано только время: на наш вопрос «во сколько?» так и отвечают (answerWhen) */
  const plain = !m.told && m.shift === null && !m.vague
  if (plain && asked) return false
  // «второе», «последнее» — из списка, который бот только что показал
  const nth = m.what && !/\s/.test(m.what) ? NTH.findIndex((p) => m.what!.toLowerCase().startsWith(p)) : -1
  const what = m.what && nth < 0 && !NO_NAME.test(m.what) ? m.what : null
  /** названо, какое из них */
  const named = what !== null || nth >= 0 || m.from !== ''

  // час «раз в день» выбран только что: «на час позже», «перенеси на 12» — про него
  if (asked === 'fix' && !u.asking && u.hour != null && !named) {
    if (m.vague === 'busy') return false
    const at = u.hour * 60 + (u.minute ?? 0) + (m.shift ?? (m.vague === 'later' ? 60 : 0))
    if (at < 0 || at >= 24 * 60) return done(T.badHour)
    const clock = `в ${clockText(Math.floor(at / 60), at % 60)}`
    const w = readWhen(m.when, wallAt(now, u.tz))
    const words = m.vague === 'skip' ? `завтра ${clock}` : m.when && (w.hour !== null || w.part || w.inMinutes !== null) ? m.when : `${m.when} ${clock}`
    if (!m.when && m.shift === null && !m.vague) {
      u.awaiting = 'hour'
      return done(T.askHour)
    }
    await daily(d, u, words.trim(), said)
    return true
  }

  const topic = freshTopic(u, now)
  const came = topic?.how === 'called' || topic?.how === 'own' ? topic : undefined
  const all = u.promised ?? []
  const plan = /^план/iu.test(m.what ?? '') ? planCall(u) : undefined
  const about = u.asking
  if (asked && about && !named && !plan) {
    // «потом», «занят» в ответ на «во сколько?» — не ответ; привычное время уже стоит
    if (!m.told && m.vague === 'busy') return false
    return moveTo(d, u, said, m, about, all.filter((c) => about.was?.includes(c.id)), asked)
  }
  if (came && !plan && nth < 0 && (!named || speaksOf(what, m.from, came, now, u.tz))) {
    // на своё приглашение «потом» — это «не дави», а не просьба прийти через час
    if (!m.told && m.vague && came.how === 'own') return false
    const last = u.history?.at(-1)
    if (!m.told && last?.who === 'cat' && last.at >= came.at && ASKS_WHEN.test(last.text)) return false
    // повторяющееся и так придёт в свой следующий раз
    if (m.vague === 'skip' && all.some((c) => came.calls?.includes(c.id))) return done(T.skip)
    return moveTo(d, u, said, m, subject(u, now), [])
  }
  const some = plan ? [plan] : nth >= 0 ? [sorted(u).at(nth === LAST ? -1 : nth)].filter((c) => c !== undefined) : named ? findCalls(u, what, m.from, now) : topic?.how === 'made' ? all.filter((c) => topic.calls?.includes(c.id)) : m.told ? all : []
  if (some.length && (m.told || (!plain && m.vague !== 'busy'))) {
    if (some.every((c) => same(c.step, some[0].step))) return moveTo(d, u, said, m, askingOf(some), some)
    u.awaiting = 'move'
    u.asking = { task: '', step: '', from: 'ask', when: text }
    return done([T.moveWhich, ...pendingLines(u, now, some)].join('\n'), callKeyboard(u, now, some, 'mv', ''))
  }
  // напоминания нет, но речь только что шла о деле: «отложи на завтра» — напомнить о нём завтра
  if (m.told && !named && topic?.step) return moveTo(d, u, said, m, subject(u, now), [])
  if (!clear) return false
  return done(what ? T.notThere(startOf(what, 60)) : all.length ? `${T.notFound} ${pendingText(u, now)}` : T.nothing)
}
/** Какое напоминание — известно (some; пусто — оно уже пришло). Дело за новым временем */
async function moveTo(d: Deps, u: TgUser, said: string, m: Move, about: Asking, some: Call[], asked: 'hour' | 'fix' | null = null): Promise<boolean> {
  const now = d.now()
  const topic = freshTopic(u, now)
  if (m.vague === 'skip' && some.length) {
    const today = wallKey(wallAt(now, u.tz))
    const due = some.filter((c) => comesOn(c, today))
    // «не сегодня» о том, что и так не сегодня, — разговор
    if (!due.length) return false
    if (due.some((c) => c.every)) {
      await answer(d, u, said, drop(u, due, now, today))
      return true
    }
  }
  // сдвиг: «на час позже» — от времени напоминания, «ещё полчаса» — от сейчас. «Позже», «не сейчас», «отложи» в ответ на
  // напоминание — на час: вслух названное время легко поправить
  const put = !m.when && !m.vague && m.shift === null && /отлож/iu.test(said) && (topic?.how === 'called' || topic?.how === 'own')
  const shift = m.shift ?? (m.vague === 'later' || m.vague === 'busy' || (put && !some.length) ? 60 : null)
  const ahead = some.length > 0 && asked !== 'hour' && (m.since === 'call' || m.shift === null)
  const gots =
    m.vague === 'skip' ? newTimes(u, about, 'завтра', now)
      : shift === null ? (m.when ? newTimes(u, about, m.when, now) : [])
        : ahead ? some.map((c) => shifted(c, shift, u.tz, now))
          // «отложи на неделю» о пришедшем — в тот же час
          : shift > 0 ? [callAt(shift % 1440 ? `через ${shift} минут` : `через ${shift / 1440} дней`, now, u.tz, about)] : []
  if (gots.length) {
    await answer(d, u, said, arrange(u, about, gots, now, { repeat: true }))
    return true
  }
  u.awaiting = 'hour'
  u.asking = { ...about, move: true }
  await answer(d, u, said, T.moveWhen)
  return true
}

// ——— что уже обещано: показать и убрать ———
const quoted = (c: Pick<Call, 'step'>) => `«${startOf(c.step, 80)}»`
const byMoment = (u: TgUser) => (a: Call, b: Call) => momentOf(a, u) - momentOf(b, u)
const sorted = (u: TgUser, some = u.promised ?? []) => [...some].sort(byMoment(u))
/** когда придёт на самом деле: из-под паузы — в день после неё */
const comes = (u: TgUser, c: Call): Call => (c.every ? c : { ...c, day: wallKey(wallAt(momentOf(c, u), u.tz)) })
/** «про что»: шаг в кавычках, а без дела — время */
const names = (u: TgUser, some: Call[], now: number) => {
  const all = [...new Set(some.map((c) => (c.step ? quoted(c) : whenText([comes(u, c)], now, u.tz))))]
  return list(all.length > 4 ? [...all.slice(0, 3), `ещё ${all.length - 3}`] : all)
}
/** some — только эти («какое из двух убрать?»); без него — всё, что ждёт, вместе со своим приглашением */
function pendingLines(u: TgUser, now: number, some?: Call[]): string[] {
  const lines = sorted(u, some).map((c) => `${whenText([comes(u, c)], now, u.tz)}: ${c.step ? quoted(c) : 'просто позову'}`)
  return !some && u.hour != null ? [...lines, `каждый день в ${clockText(u.hour, u.minute)}: зову за дело`] : lines
}
const pendingText = (u: TgUser, now: number, some?: Call[]) => [T.pending, ...pendingLines(u, now, some)].join('\n')
/** По кнопке на каждое: dc — убрать, mv — перенести */
function callKeyboard(u: TgUser, now: number, some: Call[] | undefined, key: 'dc' | 'mv', mark: string): Keyboard {
  const all = sorted(u, some)
  /** одно дело в разные часы: на кнопке — время, иначе две одинаковые */
  const only = (c: Call) => c.step && all.filter((x) => same(x.step, c.step)).length === 1
  return all.map((c) => [{ text: `${mark}${only(c) ? startOf(c.step, 40) : whenText([comes(u, c)], now, u.tz)}`, callback_data: `${key}:${c.id}` }])
}
function pendingKeyboard(u: TgUser, now: number, some?: Call[]): Keyboard {
  const rows = callKeyboard(u, now, some, 'dc', '✕ ')
  if (!some && u.hour != null) rows.push([{ text: '✕ Каждый день', callback_data: 'rm:none' }])
  return rows
}
/** «когда ты мне напишешь?», «какие у меня напоминания?» */
const showPending = (d: Deps, u: TgUser, said: string) => {
  const now = d.now()
  if (!calls(d)) return answer(d, u, said, T.noCalls)
  return u.stopped || (!u.promised?.length && u.hour == null) ? answer(d, u, said, T.nothing) : answer(d, u, said, pendingText(u, now), pendingKeyboard(u, now))
}

/**
 * Убрать обещанное и сказать об этом. day — «завтра не напоминай»: повторяющееся пропускает только этот день. Час, который
 * остался от плана, уходит вместе с планом: сам человек его не просил
 */
function drop(u: TgUser, gone: Call[], now: number, day?: string): string {
  const when = whenText(sorted(u, gone).map((c) => (day ? { ...c, day, every: undefined } : comes(u, c))), now, u.tz)
  if (gone.some((c) => c.from !== 'ask') && !u.picked) u.hour = u.hour == null ? u.hour : undefined
  if (day) skipDay(u, gone, day, now)
  else u.promised = u.promised?.filter((c) => !gone.includes(c))
  if (u.topic?.calls?.some((id) => gone.some((c) => c.id === id))) leave(u)
  // шаг ещё прозвучит в другой раз — «про него не напомню» было бы неправдой
  const still = (c: Call) => u.promised?.some((x) => same(x.step, c.step)) || (u.hour != null && same(currentStep(u), c.step))
  return gone.every((c) => c.step && !still(c)) ? T.dropped(names(u, gone, now)) : T.droppedAt(when)
}
/** «раз в день» выключено; что обещано отдельно — придёт, и об этом сказано */
function dailyOff(u: TgUser, now: number): string {
  u.hour = null
  u.picked = undefined
  return u.promised?.length ? T.noRemindBut(names(u, sorted(u), now)) : T.noRemind
}

/** «Не напоминай», «отмени напоминание про врача». false — это разговор, а не просьба: «не напоминай мне про бывшего» */
async function unremind(d: Deps, u: TgUser, text: string, off: Unremind): Promise<boolean> {
  const now = d.now()
  const wall = wallAt(now, u.tz)
  const done = async (reply: string, keyboard?: Keyboard) => {
    await answer(d, u, text, reply, keyboard)
    return true
  }
  if (!calls(d)) return done(T.noCallsOff)
  const all = u.promised ?? []
  /** «отмени напоминание» — точно про напоминания, а «не напоминай мне про …» может быть и жалобой */
  const surely = /напомина(?:ни|лк|шк)|будильник/iu.test(text)
  if (!all.length && (u.hour == null || u.stopped)) return off.what && !surely ? false : done(T.nothing)
  if (off.all) {
    await stop(d, u)
    return true
  }
  if (off.what || off.when) {
    const w = readWhen(off.when, wall)
    const day = w.day && w.sure && !w.every ? w.day : undefined
    const found = findCalls(u, off.what, off.when, now)
    // «завтра не зови» — про весь этот день, вместе со своим приглашением: молчим один день, а не всегда
    if (!off.what && day && w.hour === null && daysTo(day, wall) >= 0) {
      drop(u, found, now, day)
      if (u.hour != null && (!u.callFrom || u.callFrom <= day)) u.callFrom = plusDays(new Date(`${day}T00:00:00Z`), 1)
      return done(T.droppedAt(onWhen(day, now, u.tz)))
    }
    // «в 10 и в 18 пить таблетки» — одно напоминание в два часа: убираем целиком
    if (found.length && found.every((c) => same(c.step, found[0].step))) return done(drop(u, found, now, day))
    if (found.length) return done(pendingText(u, now, found), pendingKeyboard(u, now, found))
    if (!off.what && u.hour != null && (w.hour === u.hour || w.every === 'day')) return done(dailyOff(u, now))
    return surely ? done(`${T.notFound} ${pendingText(u, now)}`, pendingKeyboard(u, now)) : false
  }
  // не названо: то, о чём только что говорили; единственное; иначе — показать, что есть
  const topic = freshTopic(u, now)
  const last = all.filter((c) => topic?.calls?.includes(c.id))
  const one = last.length ? last : all.length === 1 && u.hour == null ? all : []
  if (one.length) return done(drop(u, one, now))
  return !all.length || topic?.how === 'own' ? done(dailyOff(u, now)) : done(pendingText(u, now), pendingKeyboard(u, now))
}

/** «/start l_<код>» и мини-апп: чат связывается с устройством, план с сайта становится напоминанием */
export async function link(d: Deps, u: TgUser, payload: LinkPayload) {
  // прежняя связь этого чата с другим устройством и прежний чат этого устройства больше ничего не значат
  if (u.device && u.device !== payload.device && (await d.store.chatOfDevice(u.device)) === u.id) await d.store.bindDevice(u.device, null)
  const prev = await d.store.chatOfDevice(payload.device)
  if (prev !== null && prev !== u.id) {
    const other = await d.store.getUser(prev)
    if (other?.device === payload.device) {
      other.device = undefined
      await d.store.saveUser(other)
    }
  }
  u.pendingLink = undefined
  u.device = payload.device
  if (typeof payload.tz === 'number' && Number.isFinite(payload.tz) && Math.abs(payload.tz) <= 14 * 60) u.tz = Math.round(payload.tz / 30) * 30
  const now = d.now()
  touch(u, now)
  const got = applyPlan(u, payload, { now })
  await commit(d, u)
  await d.store.bindDevice(payload.device, u.id)
  if (got && isSlot(got) && calls(d)) return say(d, u.id, T.linkedPlan(u.plan!.firstStep, whenIn([got], now, u.tz)), stepKeyboard(d, u))
  if (got) await say(d, u.id, T.linkedStep(u.plan!.firstStep), stepKeyboard(d, u))
  else await say(d, u.id, T.linked)
  if (u.hour == null && calls(d)) await say(d, u.id, T.askRemind, remindKeyboard())
}

// ——— клавиатуры ———

function sphereKeyboard(): Keyboard {
  const rows: Keyboard = []
  for (let i = 0; i < SPHERES.length; i += 2) {
    rows.push(SPHERES.slice(i, i + 2).map((s) => ({ text: s.label, callback_data: `sp:${s.key}` })))
  }
  return rows
}

/** В кнопке — начало шага: слишком длинный адрес Telegram не примет вместе со всем сообщением. Целиком его вернёт onGo */
const GO_STEP = 120
function goUrl(d: Deps, u: TgUser, step: string) {
  const q = new URLSearchParams({ c: String(u.id), t: d.sign(String(u.id)), s: startOf(step, GO_STEP) })
  return `${d.site}/api/tg/go?${q.toString()}`
}

/**
 * Главная кнопка (владелец 22.11): «Сесть с Котиком», синяя, на всю ширину. Стрелку ↗ в углу Telegram рисует сам у
 * кнопок-ссылок. Старые приложения Telegram цвет не знают и рисуют кнопку серой
 */
export const SIT = 'Сесть с Котиком 🐈‍⬛'
const sit = (d: Deps, u: TgUser, step = currentStep(u)): Button => ({ text: SIT, url: goUrl(d, u, step), style: 'primary' })

function stepKeyboard(d: Deps, u: TgUser): Keyboard {
  // у шага из плана «другого» нет: о нём человек договорился сам
  if (u.plan) return [[sit(d, u)]]
  // план из разбивки — шаги по порядку: «Сесть с Котиком» большой, под ним «След шаг» и «Оценить время» (владелец 22.11)
  if (u.task) return [[sit(d, u)], [{ text: '⏭️ След. шаг', callback_data: 'nx' }, { text: '⏱ Оценить время', callback_data: 'est' }]]
  return [[sit(d, u)], [{ text: 'Другой шаг', callback_data: 'nx' }]]
}

function remindKeyboard(): Keyboard {
  return [
    PROMPT_HOURS.map((h) => ({ text: `${greeting(h)} · ${clockText(h)}`, callback_data: `rm:${h}` })),
    [
      { text: 'Своё время', callback_data: 'rm:own' },
      { text: 'Не надо', callback_data: 'rm:none' },
    ],
  ]
}

function toneKeyboard(): Keyboard {
  return [[
    { text: 'Мягко', callback_data: 'tone:soft' },
    { text: 'Коротко', callback_data: 'tone:short' },
    { text: 'С юмором', callback_data: 'tone:humor' },
  ]]
}

/** call — обещанное; без дела («позови меня в 10») сначала выбирают, с чего начать */
function reminderKeyboard(d: Deps, u: TgUser, call?: Call): Keyboard {
  // разовое уже вычеркнуто: «не сегодня» перенесёт его на завтра, на тот же час. План и так позовёт завтра, если включено
  // «раз в день»
  const skip = call && !call.every && (call.from === 'ask' || u.hour == null) ? `skip:${call.hour}:${call.minute}` : 'skip'
  return [
    ...(call?.step === '' ? sphereKeyboard() : [[sit(d, u, call?.step), { text: 'Не сегодня', callback_data: skip }]]),
    [
      { text: 'Пауза на неделю', callback_data: 'pause' },
      { text: 'Стоп', callback_data: 'stop' },
    ],
  ]
}

/** сообщение с нижней клавиатурой: она прикрепляется к чату и остаётся, у самого сообщения кнопок под ним нет */
const sayMenu = (d: Deps, u: TgUser, text: string) => {
  u.menu = true
  return d.send('sendMessage', { chat_id: u.id, text, link_preview_options: { is_disabled: true }, reply_markup: MENU })
}

async function say(d: Deps, chat: number, text: string, keyboard?: Keyboard, html = false) {
  // без превью; разметка только там, где текст собран кодом и экранирован (planText): шаг человека не станет карточкой
  const body = (t: string, h: boolean) => ({
    chat_id: chat,
    text: t,
    link_preview_options: { is_disabled: true },
    ...(h ? { parse_mode: 'HTML' } : {}),
    ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  })
  const sent = await d.send('sendMessage', body(text, html))
  // Telegram не разобрал разметку (400 «can't parse entities») — то же сообщение простым текстом, а не тишина
  if (!sent && html) return d.send('sendMessage', body(plain(text), false))
  return sent
}

// ——— состояние ———

/** Любой ответ человека: снова «живой», счётчик молчания обнуляется, прощание отменяется */
export function touch(u: TgUser, now: number) {
  u.lastActive = now
  u.ignored = 0
  comeBack(u, now)
  u.history = recentHistory(u, now)
  if (u.pendingLink && now - u.pendingLink.at > LINK_TTL_S * 1000) u.pendingLink = undefined
}

/** Человек взялся за это дело: «напомни завтра» теперь про него, а «отмени» и «лучше в 12» — уже не про обещанное раньше */
function turnTo(u: TgUser, now: number) {
  settled(u)
  u.topic = { task: u.plan?.task ?? u.task ?? '', step: currentStep(u), at: now, how: 'deal' }
}
/** «Отмени» и «лучше в 12» больше не про последнее обещание; о каком деле шла речь, бот ещё помнит */
function leave(u: TgUser) {
  settled(u)
  if (u.topic) u.topic = { task: u.topic.task, step: u.topic.step, at: u.topic.at, how: 'deal' }
}
/** «нет, лучше в 12» после «записал» больше не ждём */
export function settled(u: TgUser) {
  if (u.awaiting !== 'fix') return
  u.awaiting = null
  u.asking = undefined
}

/** Записать человека и поставить ближайший зов: одно без другого не бывает, иначе бот обещает и молчит */
export async function reschedule(d: Pick<Deps, 'store' | 'now'>, u: TgUser) {
  u.next = nextOwn(u, d.now())
  await d.store.saveUser(u)
  await d.store.schedule(u.id, soonest(u))
}
const commit = reschedule

const calls = (d: Deps) => d.calls !== false
/** справка — только о том, что бот сейчас правда умеет */
const helpText = (d: Deps) => {
  const off = idleCommands(calls(d), d.keeps !== false)
  return T.help.split('\n').filter((l) => !off.some((c) => l.startsWith(`/${c} `)) && (calls(d) || !l.startsWith('Напоминание'))).join('\n')
}

async function offerStep(d: Deps, u: TgUser, text: string, html = false) {
  await say(d, u.id, text, stepKeyboard(d, u), html)
  if (u.hour === undefined && calls(d)) await say(d, u.id, T.askRemind, remindKeyboard())
}

const SOURCE = /^[A-Za-z0-9_-]{1,64}$/

// ——— обработка апдейта ———

export async function handleUpdate(update: TgUpdate, d: Deps): Promise<void> {
  const chat = update.callback_query?.message?.chat.id ?? update.message?.chat.id
  // Telegram повторяет апдейт, если не дождался ответа: второй раз тот же разговор не ведём
  if (typeof update.update_id === 'number' && (await d.store.seen(update.update_id))) return
  // по очереди внутри чата: следующее сообщение ждёт, пока бот ответит на предыдущее (разные люди не ждут друг друга)
  const token = chat ? await waitLock(d, chat) : null
  try {
    if (update.callback_query) await onCallback(update.callback_query, d)
    else await onMessage(update.message, d)
    await afterUpdate(d, chat)
  } finally {
    if (chat && token) await d.store.unlock(chat, token).catch(() => {})
  }
}

/** Замок чата: ждём до 30 с (ход кота до 25 с; 30 + 25 укладывается в maxDuration 60 с); не дождались — отвечаем всё равно, а не молчим */
export const LOCK_TTL_MS = 60_000
export async function waitLock(d: Pick<Deps, 'store'>, chat: number, waitMs = 30_000): Promise<string | null> {
  const until = Date.now() + waitMs
  for (let pause = 50; ; pause = Math.min(pause * 1.5, 400)) {
    const token = await d.store.lock(chat, LOCK_TTL_MS).catch(() => null)
    if (token || Date.now() >= until) return token
    await new Promise((r) => setTimeout(r, pause))
  }
}

/** Запись человека меняется не из вебхука (клик «Сесть рядом», план с сайта): тоже по очереди, ждём недолго */
export async function withChatLock<T>(d: Pick<Deps, 'store'>, chat: number, fn: () => Promise<T>, waitMs = 3000): Promise<T> {
  const token = await waitLock(d, chat, waitMs)
  try {
    return await fn()
  } finally {
    if (token) await d.store.unlock(chat, token).catch(() => {})
  }
}

async function afterUpdate(d: Deps, chat: number | undefined) {
  // человек откликнулся — следующее напоминание снова через сутки (а не через 3–7 дней «редкого» режима)
  const u = chat ? await d.store.getUser(chat) : null
  if (u) await commit(d, u)
}

async function onMessage(msg: TgUpdate['message'], d: Deps): Promise<void> {
  if (!msg || (msg.chat.type && msg.chat.type !== 'private')) return
  const chat = msg.chat.id
  const now = d.now()
  // фото с подписью — подпись и есть сообщение
  const text = fromChat((msg.text ?? msg.caption ?? '').trim())
  // кнопки под постом канала (lib/tg/post-buttons.ts): служебная команда админа, разговор и запись не трогает
  if (/^\/(button|buttons|кнопка|кнопки)(@\w+)?(\s|$)/i.test(text)) return void (await d.send('sendMessage', { chat_id: chat, text: await postButtons(d.send, chat, text), link_preview_options: { is_disabled: true } }))
  let u = await d.store.getUser(chat)
  const isNew = !u
  u ??= newUser(chat, now)

  if (text.startsWith('/start')) {
    const payload = text.slice(6).trim()
    const code = linkCode(payload)
    if (code) {
      touch(u, now)
      u.awaiting = null
      const linkPayload = await d.store.takeLink(code)
      if (!linkPayload) {
        await d.store.saveUser(u)
        return void (await say(d, chat, T.linkExpired))
      }
      // новый чат связываем сразу; знакомый (есть дело, время или другое устройство) — только после «Да»: чужая
      // ссылка «открой бота» иначе молча подменила бы человеку шаг и забрала его напоминания себе
      if (isNew || u.device === linkPayload.device) return void (await link(d, u, linkPayload))
      u.pendingLink = { payload: linkPayload, at: now }
      await d.store.saveUser(u)
      return void (await say(d, chat, T.linkAsk(linkPayload.firstStep), [[
        { text: 'Да, связать', callback_data: 'lk:yes' },
        { text: 'Нет', callback_data: 'lk:no' },
      ]]))
    }
    if (isNew && SOURCE.test(payload)) {
      u.src = payload
      await d.store.countSource(payload)
    }
    touch(u, now)
    u.awaiting = null
    await d.store.saveUser(u)
    if (isNew) {
      // Первое знакомство — открытка с котом у костра (та же, что в превью ссылки на сайт): человек сразу видит,
      // кто с ним говорит. Не загрузилась картинка — то же приветствие текстом.
      // Нижняя кнопка «🐾 Разбить задачу» едет на самой открытке: отдельного сообщения-подсказки про неё нет совсем
      // (владелец 22.11: «пусть вообще не отправляет про кнопку сообщение при старте»). Клавиатура остаётся в чате сама.
      // Сферы — кнопками под вопросом следующим сообщением: у одного сообщения может быть только одна клавиатура.
      const sent = await d.send('sendPhoto', {
        chat_id: chat,
        photo: `${d.site}/opengraph-image.png`,
        caption: T.helloIntro,
        reply_markup: MENU,
      })
      if (!sent) await d.send('sendMessage', { chat_id: chat, text: T.helloIntro, reply_markup: MENU })
      u.menu = true
      await say(d, chat, T.helloAsk, sphereKeyboard())
      await d.store.saveUser(u)
    } else {
      await say(d, chat, T.helloBack, sphereKeyboard())
    }
    return
  }

  // вопрос, на который не ответили сразу, снимается: завтрашнее «в 12 обед» — уже не про вчерашнее напоминание
  if (u.awaiting && u.awaiting !== 'task' && now - u.lastActive > (u.awaiting === 'fix' ? CLOSE : DAY)) {
    u.awaiting = null
    u.asking = undefined
  }
  hear(u, now)
  touch(u, now)
  const cmd = text.split(/\s+/)[0].toLowerCase()

  // не текст: голос, стикер, фото без подписи — честно и коротко, без «справки» на весь экран
  if (!text) {
    await d.store.saveUser(u)
    return void (await say(d, chat, msg.voice ? T.noVoice : T.noText))
  }
  // Беда — раньше всего: и в вопросе «что разбить?», и в «Разбей вызвать скорую», и когда ИИ выключен (29.12, №50, 51).
  // Слова и номер, без полоски «котик разбивает», без плана и без кнопки «Сесть с Котиком». В пересланном — только
  // угроза жизни: чужая новость о пожаре не повод звонить
  const care = msg.forward_origin !== undefined ? (checkInput([text]).crisis ? CARE.life : null) : careOf(breakCommand(text) || text)
  if (care) return void (await sayCare(d, u, text, care))
  // пересланное сообщение — не просьба человека: в разговор с котом с пометкой, без команд и дробления
  if (msg.forward_origin !== undefined) {
    u.awaiting = null
    return void (await freeText(d, u, text, isNew, true))
  }

  // «Разбей …» — сразу в дробление (база готовых планов, потом модель), раньше разговора и вопросов про время:
  // «разбей дз к 7 утра» — это дело, а не час напоминания
  // нижняя кнопка «🐾 Разбить задачу», /break без дела, «разбей» без дела: просим задачу, следующее сообщение — она
  const breakTask = isMenuBreak(text) ? '' : breakCommand(text)
  if (breakTask === '' && !d.known?.(text)) {
    u.awaiting = 'task'
    await sayMenu(d, u, T.breakAsk)
    return void (await d.store.saveUser(u))
  }
  // «Помыть что?» — «Посуду»: дело целиком. Имя остаётся с заглавной («Позвонить кому?» — «Олегу»)
  const half = u.awaiting === 'task' ? u.half : undefined
  u.half = undefined
  if (u.awaiting === 'task' && breakTask === null && !text.startsWith('/') && text.length >= 2) {
    u.awaiting = null
    return void (await breakAndOffer(d, u, startOf(wholeOf(half, text, (t) => !!d.known?.(t))), true))
  }
  if (u.awaiting === 'task') u.awaiting = null
  // вопрос бота снят, если человек написал о другом: дальше разговор, а не «мне нужен час» по кругу
  const asked = u.awaiting
  if (breakTask !== null) {
    u.awaiting = null
    // фраза целиком — дело базы, а остаток нет («Разбить большой проект на части»): ломаем само дело
    const task = d.known && !(breakTask && d.known(breakTask)) && d.known(text) ? startOf(text) : breakTask
    return void (await breakAndOffer(d, u, task, true))
  }

  if (cmd === '/step') {
    u.awaiting = null
    await d.store.saveUser(u)
    await say(d, chat, 'Что сейчас висит? Нажми или напиши своими словами.', sphereKeyboard())
  } else if (!calls(d) && (cmd === '/remind' || asked === 'hour')) {
    u.awaiting = null
    await d.store.saveUser(u)
    await say(d, chat, T.noCalls)
  } else if (cmd === '/remind') {
    u.stopped = false
    unpause(u, now)
    leave(u)
    await commit(d, u)
    if (u.promised?.length) await say(d, chat, pendingText(u, now), pendingKeyboard(u, now))
    await say(d, chat, T.askRemind, remindKeyboard())
  } else if (cmd === '/tone') {
    await d.store.saveUser(u)
    await say(d, chat, 'Как мне с тобой говорить?', toneKeyboard())
  } else if (cmd === '/time') {
    u.awaiting = 'time'
    await d.store.saveUser(u)
    await say(d, chat, T.timeAsk)
  } else if (cmd === '/pause') {
    await pause(d, u)
  } else if (cmd === '/stop' || /^(стоп|хватит|отпишись)$/i.test(text)) {
    await stop(d, u)
  } else if (cmd === '/forget' || /^(забудь\s+(меня|вс[её])|удали\s+(меня|вс[её]))$/i.test(text)) {
    // стирается запись целиком: дело, шаг, время, переписка, связь с сайтом. Проверяемо и без оператора
    await d.store.deleteUser(u)
    await say(d, chat, T.forgotten)
    return
  } else if (cmd === '/unlink') {
    const had = u.device
    if (had && (await d.store.chatOfDevice(had)) === u.id) await d.store.bindDevice(had, null)
    u.device = undefined
    u.pendingLink = undefined
    await d.store.saveUser(u)
    await say(d, chat, had ? T.unlinked : T.notLinked)
  } else if (cmd === '/help') {
    await d.store.saveUser(u)
    await say(d, chat, helpText(d))
  } else if (u.awaiting === 'time' && /\d/.test(text)) {
    const tz = parseLocalTime(text, now)
    if (tz === null) {
      await d.store.saveUser(u)
      await say(d, chat, T.badTime)
      return
    }
    u.tz = tz
    u.zoned = true
    u.awaiting = null
    // обещанное — в тот же час, но уже по новым часам: что при этом оказалось в прошлом, придёт в следующий раз
    refit(u, now)
    await commit(d, u)
    await say(d, chat, T.timeSet(tz, soonestText(u, now)))
  } else if (asked !== 'remind' && asked !== 'time' && (await moveCall(d, u, text))) {
    return
  } else if ((asked === 'hour' || asked === 'fix') && answersWhen(text, asked === 'fix')) {
    await answerWhen(d, u, text)
  } else if (asked === 'remind' && onlyTime(text)) {
    // «напомни» → «завтра в 10»: время есть, дела ещё нет
    u.asking = { task: '', step: '', from: 'ask', when: runsIn(text).map((r) => text.slice(r.from, r.to)).join(' ') }
    await answer(d, u, text, T.remindAbout)
  } else if (asked === 'hour' && u.asking && another(text)) {
    // вместо часа — ещё одна просьба: «про врача завтра», «завтра в 12 забрать посылку»
    await remindMe(d, u, text, another(text)!)
  } else if ((asked === 'hour' || asked === 'fix' || asked === 'remind' || asked === 'move') && cancelIn(text)) {
    const made = (u.promised ?? []).filter((c) => u.asking?.was?.includes(c.id))
    // «на когда перенести?» — «не надо»: не переносим, а не убираем
    const stays = asked === 'move' ? (u.promised ?? []) : u.asking?.move ? made : []
    const reply = stays.length ? T.stays(whenText(sorted(u, stays).map((c) => comes(u, c)), now, u.tz)) : made.length ? drop(u, made, now) : asked === 'fix' && !u.asking ? dailyOff(u, now) : T.noAsk
    u.awaiting = null
    u.asking = undefined
    await answer(d, u, text, reply)
  } else if (text.length >= 2 && !text.startsWith('/')) {
    // бот ждал время, а человек написал словами о другом: вопрос снят, разговор идёт дальше (а не «мне нужен час» по кругу)
    const at = u.asking?.when ?? ''
    u.awaiting = null
    u.asking = undefined
    if (pendingIn(text)) return void (await showPending(d, u, text))
    const off = unremindIn(text)
    if (off && (await unremind(d, u, text, off))) return
    // просьба напомнить — раньше модели: обещание должно стоять в расписании, а не только на словах
    const ask = remindIn(text) ?? (asked === 'remind' && !CHAT.test(text) && !feelingOf(text) ? remindIn(`напомни ${at} ${text}`) : null)
    if (ask) return void (await remindMe(d, u, text, ask))
    if (timerIn(text) && !dealIn(text)) return void (await answer(d, u, text, T.timer, [[sit(d, u)]]))
    // человек просто назвал дело из базы («помыть посуду», «покормить пса вечером») — сразу весь план, быстро и без
    // модели; чувства и разговор («мне скучно», «лень») идут коту
    if (looksLikeTask(text) && d.known?.(text)) return void (await breakAndOffer(d, u, startOf(text), true))
    await freeText(d, u, text, isNew)
  } else {
    await d.store.saveUser(u)
    await say(d, chat, helpText(d))
  }
}

/** Свободный текст — разговор с котом через обвязку (тот же кот, что на сайте: проверки, страховка моделей) */
async function freeText(d: Deps, u: TgUser, text: string, isNew: boolean, forwarded = false) {
  const chat = u.id
  // «печатает…» держится 5 с: пока кот думает (до 25 с), обновляем, чтобы человек видел, что ответ идёт
  const typing = keepTyping(d, chat)
  const reply = d.converse ? await d.converse(u, text.slice(0, 2000), { forwarded, promised: calls(d) && !u.stopped ? pendingLines(u, d.now()) : [] }).catch(() => null).finally(typing) : (typing(), null)
  // пока кот думал, человек мог стереть себя (/forget): поздний ответ не должен вернуть запись
  if (!isNew && !(await d.store.getUser(chat))) return
  if (reply) return void (await catSays(d, u, text, reply))
  // Модели не ответили или разговора нет: отвечает тот же кот, что на сайте без нейросети (lib/brain). Делом считается только
  // дело: раньше ломался на шаги любой текст, и «мне плохо», и «меня бросил парень» (29.12, №53)
  if (forwarded) {
    await d.store.saveUser(u)
    return void (await say(d, chat, T.forwardedNoAi))
  }
  const own = talkReply({ said: text, turns: recentHistory(u, d.now()), now: d.now(), tz: u.tz, memo: memoOf(u), where: { place: 'bot', calls: calls(d), host: d.site } })
  if (!own) return
  if (own.care) return void (await sayCare(d, u, text, CARE[own.care]))
  const words = plainText(own.text)
  const { startStep: step, deal, steps } = own
  if (!step) return void (await answer(d, u, text, words))
  // шаг договорённости: она остаётся главной, и напоминание будет о ней же
  if (step === u.plan?.firstStep) return void (await answer(d, u, text, words, stepKeyboard(d, u)))
  if (deal && steps?.some((s) => s.text === step)) {
    // новое дело ломается той же дорогой, что и «Разбей …»; прежнее (или уже в разговоре) — идём по его шагам дальше
    if (own.kind === 'deal' && u.task !== deal && steps[0].text === step) return void (await breakAndOffer(d, u, wordsOf(text, deal), false, { step, words, text }))
    const at = u.task === deal ? (u.steps?.indexOf(step) ?? -1) : -1
    if (at < 0) Object.assign(u, { task: deal, steps: steps.map((s) => s.text) })
    u.plan = undefined
    u.stepIdx = Math.max(at, u.steps!.indexOf(step))
    turnTo(u, d.now())
    return void (await answer(d, u, text, words, stepKeyboard(d, u)))
  }
  // маленький шаг из совета: начатое дело остаётся на своём месте, кнопка ведёт на этот шаг
  if (u.task || u.plan) return void (await answer(d, u, text, words, [[sit(d, u, step)]]))
  await catSays(d, u, text, { text: words, startFocus: { firstStep: step, minutes: own.minutes } })
}

/** название дела так, как его написал человек: мозг ставит заглавную букву */
function wordsOf(text: string, deal: string): string {
  const at = text.toLowerCase().indexOf(deal.toLowerCase())
  return at < 0 ? deal : text.slice(at, at + deal.length)
}

/** Что бот помнит о человеке — для кота без нейросети: договорённость или разломанное дело с того шага, где остановились */
function memoOf(u: TgUser): Memo {
  if (u.plan) return { plan: { ...u.plan, forDate: '' } }
  const at = u.stepIdx ?? 0
  const left = u.task ? (u.steps ?? []).slice(at) : []
  return left.length ? { deals: [{ title: u.task!, next: left[0], left: left.length, done: false, made: at, steps: left.map((text) => ({ text })) }] } : {}
}

/** Беда: слова кота с номером, больше ничего. Вопрос, который задал бот, снят */
async function sayCare(d: Deps, u: TgUser, text: string, care: Care) {
  u.awaiting = null
  u.asking = undefined
  await answer(d, u, text, careText(care))
}

/** Дробление дела (то же, что на сайте: база готовых планов, понимание и опечатки, потом модель) → шаг или весь план */
/** said — кот уже ответил сам (lib/brain): шаг тот же — слова его, про силы и страх; база или модель решили иначе — обычные слова */
async function breakAndOffer(d: Deps, u: TgUser, task: string, whole: boolean, said?: { step: string; words: string; text: string }) {
  const chat = u.id
  // просьба разбить — с полоской «котик разбивает задачу…», которая потом сама становится планом (владелец 20.11)
  // дробление стартует сразу, полоска рисуется параллельно
  const job = d.breakdown(task).catch((): Awaited<ReturnType<Breakdown>> => ({ steps: [], fallback: true }))
  const progress = whole ? await startProgress(d, chat) : null
  const { steps, care, fallback, title, simple, unclear, half } = progress ? await progress.run(job) : await job
  // заготовка («Открыть то, что нужно для дела») — не план: честно просим ещё раз, а не выдаём её за шаги
  if (care || steps.length === 0 || fallback) {
    // «Напиши словами, что висит, и разломаю» — значит, следующее сообщение и правда разламываем
    if (unclear) Object.assign(u, { awaiting: 'task', half })
    await d.store.saveUser(u)
    const text = care ?? T.aiDown
    if (progress && (await progress.become(text))) return
    return void (await say(d, chat, text))
  }
  const name = title || task
  if (whole || said) remember(u, 'user', said?.text ?? task, d.now())
  u.task = name
  u.plan = undefined
  u.steps = steps
  u.stepIdx = 0
  turnTo(u, d.now())
  const msg = whole ? planText(name, steps) + (simple ? `\n\n${T.simplePlan}` : '') : said?.step === steps[0] ? said.words : T.stepFromTask(name, steps[0])
  // ответ остаётся в переписке: «а второй шаг какой?» кот поймёт из истории
  if (whole || said) remember(u, 'cat', plain(msg), d.now())
  await d.store.saveUser(u)
  // полоска превращается в план тем же сообщением; не вышло (сообщение удалили, сеть) — план приходит новым.
  // Вопроса «Хочешь, буду звать раз в день?» под разбивкой нет (владелец 13.12: «не спамить, когда разбиваю задачу»)
  if (progress && (await progress.become(msg, stepKeyboard(d, u), true))) return
  await say(d, chat, msg, stepKeyboard(d, u), whole)
}

/** Фраза похожа на дело, а не на чувство: первое слово — глагол в неопределённой форме («помыть», «записаться») */
export function looksLikeTask(text: string) {
  const first = text.trim().toLowerCase().split(/\s+/)[0] ?? ''
  return first.length >= 4 && /(ть|ться|ти|чь|тись)$/.test(first) && !/^(быть|жить|спать)$/.test(first)
}

/** «печатает…» каждые 4 с, пока не вызвана возвращённая функция остановки */
function keepTyping(d: Deps, chat: number): () => void {
  void d.send('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {})
  const timer = setInterval(() => void d.send('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {}), 4000)
  return () => clearInterval(timer)
}

/** «🐈 котик разбивает задачу...» и полоска из 10 делений */
export function progressText(pct: number) {
  const n = Math.round(pct / 10)
  return `🐈 котик разбивает задачу...\n[${'▓'.repeat(n)}${'░'.repeat(10 - n)}] ${pct}%`
}

/**
 * Полоска одним сообщением, которое правится (editMessageText), а в конце само становится планом.
 * Без гонок: все правки идут строго по очереди в одной функции, дробление считается параллельно, а полоска
 * доходит до 90 % и ждёт его; 100 % — только когда план готов. Кадров мало и с паузой 450 мс: Telegram
 * ограничивает частоту правок в чате, а частые правки дали бы «Too Many Requests» и рваную анимацию.
 * Пропавший промежуточный кадр не страшен (следующий его перекроет); не прошла последняя правка — план новым сообщением.
 */
const FRAMES = [30, 60, 90]
export const FRAME_MS = 450

async function startProgress(d: Deps, chat: number) {
  const sent = (await d.send('sendMessage', { chat_id: chat, text: progressText(0) }).catch(() => null)) as { message_id?: number } | null
  const id = sent && typeof sent === 'object' ? sent.message_id : undefined
  if (typeof id !== 'number') return null
  const wait = d.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const edit = (text: string, extra: Record<string, unknown> = {}) =>
    d.send('editMessageText', { chat_id: chat, message_id: id, text, link_preview_options: { is_disabled: true }, ...extra }).catch(() => null)
  return {
    async run<T>(job: Promise<T>): Promise<T> {
      for (const p of FRAMES) {
        await wait(FRAME_MS)
        await edit(progressText(p))
      }
      const result = await job
      await wait(FRAME_MS)
      await edit(progressText(100))
      await wait(FRAME_MS)
      return result
    },
    /** превратить полоску в итоговое сообщение; false — правка не прошла */
    async become(text: string, keyboard?: Keyboard, html = false) {
      const ok = await edit(text, { ...(html ? { parse_mode: 'HTML' } : {}), ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}) })
      return Boolean(ok)
    },
  }
}

/** Реплика кота из обвязки → сообщение бота: текст, кнопка старта, сохранённый план */
async function catSays(d: Deps, u: TgUser, userText: string, reply: CatReply) {
  const now = d.now()
  remember(u, 'user', userText, now)
  let text = reply.text.trim()
  let keyboard: Keyboard | undefined
  if (reply.plan) {
    takePlan(u, reply.plan, now)
    const { task, firstStep: step } = u.plan!
    // «записал, напишу в 10» говорит код по тому, что действительно стоит в расписании, а не модель по своему ощущению
    let saved = T.planNoCalls(step)
    if (calls(d)) {
      // договорились в разговоре — значит, человек снова хочет, чтобы бот писал
      u.stopped = false
      unpause(u, now)
      saved = arrange(u, { task, step, from: 'plan' }, [talkSlot(u, reply.plan.startTime, userText, now)], now)
    } else keyboard = [[sit(d, u)]]
    text = text ? `${text}\n\n${saved}` : saved
  }
  if (reply.startFocus) {
    // план, сохранённый этой же репликой, остаётся: кнопка ведёт на его шаг, и напоминание будет о нём же
    // и прежний план — тоже, если кот зовёт на его же шаг
    if (!reply.plan && reply.startFocus.firstStep !== u.plan?.firstStep) {
      u.plan = undefined
      u.steps = [startOf(reply.startFocus.firstStep)]
      u.task = u.steps[0]
      u.stepIdx = 0
      turnTo(u, now)
    }
    keyboard = [[sit(d, u)]]
    text ||= T.step(reply.startFocus.firstStep)
  }
  if (!text) text = T.aiDown
  remember(u, 'cat', text, now)
  await commit(d, u)
  await say(d, u.id, text, keyboard)
}

/**
 * Свой час «раз в день». dayNamed — «завтра в 10»: начинаем с названного дня; text — сказано словами, а не кнопкой.
 * У плана на сегодня или завтра этот час — и его новое время; далёкий план дождётся своего дня отдельно
 */
async function setHour(d: Deps, u: TgUser, slot: Pick<Slot, 'hour' | 'minute'> & Partial<Slot>, opts: { dayNamed?: boolean; text?: string; guessed?: boolean } = {}) {
  const now = d.now()
  // «и последнее: как с тобой говорить?» — один раз, а не под каждой поправкой часа
  const askTone = u.tone === undefined && !u.picked
  u.stopped = false
  // человек сам назвал час — пауза снята («или раньше, если позовёшь»)
  unpause(u, now)
  const call = planCall(u)
  const planned = !u.plan ? undefined : !call ? u.callFrom : daysTo(call.day, wallAt(now, u.tz)) <= 1 ? call.day : undefined
  u.hour = slot.hour
  u.minute = slot.minute || undefined
  u.picked = true
  u.callFrom = opts.dayNamed ? slot.day : undefined
  if (planned) {
    const own = { hour: slot.hour, minute: slot.minute }
    const got = callAt(undefined, now, u.tz, { ...own, forDate: opts.dayNamed ? slot.day : planned })
    const at = isSlot(got) ? got : callAt(undefined, now, u.tz, own)
    if (isSlot(at) && promise(u, [at], { task: u.plan!.task, step: u.plan!.firstStep, from: call?.from ?? 'plan', ...(call ? { was: [call.id] } : {}) }, now).length) u.callFrom = at.day
  }
  leave(u)
  // следующая фраза «нет, лучше в 11» — про этот же час
  u.awaiting = 'fix'
  u.asking = undefined
  const clock = `в ${clockText(slot.hour, slot.minute)} ${tzLabel(u.tz)}`
  const set = slot.every === 1 && !u.callFrom ? T.remindEvery(`каждый день ${clock}`) : T.remindSet(u.callFrom ? `${onWhen(u.callFrom, now, u.tz)} ${clock}` : clock)
  const text = opts.guessed ? `${set} ${T.orOther}` : set
  if (opts.text !== undefined) {
    remember(u, 'user', opts.text, now)
    remember(u, 'cat', text, now)
  }
  await commit(d, u)
  await say(d, u.id, text)
  if (askTone) await say(d, u.id, T.askTone, toneKeyboard())
}

/** «завтра в 10:00» — ближайшее, что напишет бот; пусто — писать нечего */
function soonestText(u: TgUser, now: number): string | undefined {
  u.next = nextOwn(u, now)
  const at = soonest(u)
  if (at === null) return undefined
  const wall = wallAt(at, u.tz)
  return `${onWhen(wallKey(wall), now, u.tz)} в ${clockText(wall.getUTCHours(), wall.getUTCMinutes())}`
}

async function pause(d: Deps, u: TgUser) {
  const now = d.now()
  if (!calls(d)) return void (await say(d, u.id, T.noCallsOff))
  // писать и так нечего: «потом напишу сам» было бы пустым обещанием
  if (!soonestText(u, now)) return void (await say(d, u.id, T.pauseIdle))
  const moved = hold(u, now)
  leave(u)
  await commit(d, u)
  const until = wallAt(u.pausedUntil!, u.tz)
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
  const text = T.pause(`${until.getUTCDate()} ${months[until.getUTCMonth()]}`)
  await say(d, u.id, moved ? `${text} ${T.pauseKeeps}` : text)
}

/** «Стоп» снимает всё, и обещанное тоже: человек просит тишины. Что при этом пропало, бот говорит прямо */
async function stop(d: Deps, u: TgUser) {
  const now = d.now()
  const lost = sorted(u).filter((c) => c.from === 'ask' && c.step)
  const text = !calls(d) ? T.noCallsOff : lost.length ? T.stopLost(names(u, lost, now)) : T.stop
  u.stopped = true
  u.promised = undefined
  leave(u)
  await commit(d, u)
  await say(d, u.id, text)
}

/**
 * Кнопка нажата под сообщением с шагами, а бот помнит другое или ничего (запись стёрлась, сервер без постоянной памяти):
 * план берём из самого сообщения, как «Оценить время». Раньше «След. шаг» под планом «Помыть посуду» предлагал «Выбрать
 * одно» из общих шагов. false — взять неоткуда
 */
function fromMessage(u: TgUser, text: string | undefined): boolean {
  const shown = parsePlanMessage(text)
  if (shown) {
    if (u.task === shown.title && u.steps?.length === shown.steps.length) return true
    u.plan = undefined
    u.task = shown.title
    u.steps = shown.steps
    u.stepIdx = shown.done
    return true
  }
  if (u.plan || u.steps?.length) return true
  if (/^Шаг \d+ из \d+: «/.test(text ?? '')) return false
  const sphere = SPHERES.find((s) => STEPS[s.key].some((t) => text?.includes(`«${t}»`)))
  if (!sphere) return true
  u.sphere = sphere.key
  u.steps = STEPS[sphere.key]
  u.stepIdx = u.steps.findIndex((t) => text?.includes(`«${t}»`))
  return true
}

/**
 * «⏱ Оценить время» (владелец 22.11): минуты появляются в ТОМ ЖЕ сообщении — Telegram правит его на месте, кнопки
 * остаются. Повторное нажатие ничего не меняет (тот же текст — правки нет). Сообщение уже не править (старше 48 ч,
 * удалено) — оценка приходит новым сообщением, а не тишиной
 */
async function estimateHere(d: Deps, q: NonNullable<TgUpdate['callback_query']>, u: TgUser, now: number) {
  const m = q.message
  if (!m) return
  const plan = parsePlanMessage(m.text)
  let html: string | null = null
  let text: string | null = null
  if (plan) {
    const t = timing(d, plan.title, plan.steps, u.tz, now)
    if (t) html = planText(plan.title, plan.steps, t, plan.done)
  } else {
    const line = estimateLine(d, u, now)
    // строка прошлой оценки заменяется, а не копится
    if (line) text = `${(m.text ?? '').replace(/\n\n⏱ [\s\S]*$/, '')}\n\n${line}`.trim()
  }
  const next = html ?? text
  if (!next) return void (await say(d, m.chat.id, 'Сначала разобьём дело: напиши его, и я посчитаю время.'))
  if (plain(next) === m.text) return
  const edited = await d.send('editMessageText', {
    chat_id: m.chat.id,
    message_id: m.message_id,
    text: next,
    ...(html ? { parse_mode: 'HTML' } : {}),
    link_preview_options: { is_disabled: true },
    ...(m.reply_markup ? { reply_markup: m.reply_markup } : {}),
  })
  if (!edited) await say(d, m.chat.id, html ? plain(html) : next)
}

async function onCallback(q: NonNullable<TgUpdate['callback_query']>, d: Deps) {
  // кнопка всегда «отпускается», даже если дальше что-то пойдёт не так
  await d.send('answerCallbackQuery', { callback_query_id: q.id })
  const chat = q.message?.chat.id
  if (!chat) return
  const now = d.now()
  const u = (await d.store.getUser(chat)) ?? newUser(chat, now)
  touch(u, now)
  const data = q.data ?? ''

  if (data.startsWith('sp:')) {
    const sphere = data.slice(3) as Sphere
    if (!Object.hasOwn(STEPS, sphere)) return
    u.sphere = sphere
    u.task = undefined
    u.steps = STEPS[sphere]
    u.stepIdx = 0
    turnTo(u, now)
    await d.store.saveUser(u)
    await offerStep(d, u, T.step(u.steps[0]))
  } else if (data === 'est') {
    await d.store.saveUser(u)
    await estimateHere(d, q, u, now)
  } else if (data === 'nx') {
    if (!fromMessage(u, q.message?.text)) return void (await say(d, chat, T.lostPlan))
    // «другой шаг» под шагом из плана (старая кнопка): план снят, показываем первый шаг по сфере, а не второй
    if (u.plan) {
      u.plan = undefined
      u.task = undefined
      u.steps = STEPS[u.sphere ?? 'unsure']
      u.stepIdx = 0
    } else if (u.task && u.steps?.length) {
      // разбитое дело: шаги по порядку; после последнего — не по кругу, а честное «это был последний»
      if ((u.stepIdx ?? 0) + 1 >= u.steps.length) {
        await d.store.saveUser(u)
        return void (await say(d, chat, T.planDone(u.steps.length)))
      }
      u.stepIdx = (u.stepIdx ?? 0) + 1
    } else {
      u.steps ??= STEPS[u.sphere ?? 'unsure']
      u.stepIdx = ((u.stepIdx ?? 0) + 1) % u.steps.length
    }
    const steps = u.steps!
    const k = u.stepIdx ?? 0
    turnTo(u, now)
    await d.store.saveUser(u)
    await say(d, chat, u.task ? T.planStep(k + 1, steps.length, steps[k]) : T.step(steps[k]), stepKeyboard(d, u))
  } else if (data.startsWith('rm:')) {
    const v = data.slice(3)
    if (!calls(d)) {
      await d.store.saveUser(u)
      await say(d, chat, v === 'none' ? T.noCallsOff : T.noCalls)
    } else if (v === 'none') {
      const text = dailyOff(u, now)
      leave(u)
      await commit(d, u)
      await say(d, chat, text)
    } else if (v === 'own') {
      leave(u)
      u.awaiting = 'hour'
      u.asking = undefined
      await d.store.saveUser(u)
      await say(d, chat, T.askHour)
    } else {
      const h = Number(v)
      if (h >= HOUR_MIN && h <= HOUR_MAX) await setHour(d, u, { hour: h, minute: 0 })
    }
  } else if (data.startsWith('dc:')) {
    // «✕» в списке обещанного
    const c = u.promised?.find((x) => x.id === Number(data.slice(3)))
    const text = c ? drop(u, [c], now) : T.notFound
    await commit(d, u)
    await say(d, chat, text)
  } else if (data.startsWith('mv:')) {
    const one = u.promised?.find((c) => c.id === Number(data.slice(3)))
    const words = (u.awaiting === 'move' && u.asking?.when) || 'перенеси'
    if (!one || !calls(d)) {
      await commit(d, u)
      await say(d, chat, calls(d) ? T.notFound : T.noCalls)
    } else await moveTo(d, u, words, moveIn(words)!, askingOf([one]), [one])
  } else if (data.startsWith('tone:')) {
    const tone = data.slice(5) as Tone
    if (!Object.hasOwn(T.toneSet, tone)) return
    u.tone = tone
    await d.store.saveUser(u)
    await say(d, chat, T.toneSet[tone])
  } else if (data === 'lk:yes' || data === 'lk:no') {
    const pending = u.pendingLink
    u.pendingLink = undefined
    if (!pending) {
      await d.store.saveUser(u)
      await say(d, chat, T.linkExpired)
    } else if (data === 'lk:no') {
      await d.store.saveUser(u)
      await say(d, chat, T.linkNo)
    } else {
      await link(d, u, pending.payload)
    }
  } else if (data === 'skip' || data.startsWith('skip:')) {
    // «Не сегодня» под разовым «напомни» — значит, завтра в тот же час, а не никогда. Шаг — из самого сообщения: под
    // вчерашним напоминанием это вчерашнее дело
    const [, hour, minute] = data.split(':').map(Number)
    const step = /«(.+)»/.exec(q.message?.text ?? '')?.[1]
    const slot = hour && step && calls(d) && !u.stopped ? callAt('завтра', now, u.tz, { from: 'ask', hour, minute }) : null
    const made = slot && isSlot(slot) ? promise(u, [slot], { task: step!, step: step!, from: 'ask' }, now) : []
    await commit(d, u)
    await say(d, chat, made.length ? T.skipAgain(whenIn(made, now, u.tz)) : T.skip)
  } else if (data === 'pause') {
    await pause(d, u)
  } else if (data === 'stop') {
    await stop(d, u)
  }
}

/** Клик «Сесть рядом»: человек откликнулся — считаем его активным. Вернёт адрес сессии. */
export async function onGo(d: Deps, chatId: number, step: string): Promise<string> {
  let whole = step
  await withChatLock(d, chatId, async () => {
    const u = await d.store.getUser(chatId)
    if (!u) return
    // длинный шаг в кнопке обрезан: целиком он у бота — текущий, только что пришедший или ещё обещанный
    const known = [currentStep(u), u.topic?.step, ...(u.promised ?? []).map((c) => c.step), ...(u.steps ?? [])]
    if (step.length >= GO_STEP - 1) whole = known.find((s) => s?.startsWith(step)) ?? step
    touch(u, d.now())
    u.clicks = (u.clicks ?? 0) + 1
    await commit(d, u)
  })
  return d.site + stepHref(whole, { d: FIRST_MINUTES, src: 'tg' })
}

/**
 * Разослать тем, кому пора: раз в 15 минут (QStash) или по звонку своего будильника (bell.ts). late — только тем, кого ждали
 * хотя бы столько назад. Возвращает, сколько сообщений ушло.
 */
export async function tick(d: Deps, limit = 100, late = 0): Promise<number> {
  const now = d.now()
  const ids = await d.store.due(now - late, limit)
  let sent = 0
  // пачками по 10: сбой на одном человеке (битая запись, сеть) не останавливает остальных, а сотня не идёт гуськом.
  // Своя память перед каждой пачкой пишет в канал и сверяется с ним, поэтому пачка крупнее (Telegram берёт 30 сообщений в секунду)
  const pack = d.store.claim ? 25 : 10
  for (let i = 0; i < ids.length; i += pack) {
    const results = await Promise.allSettled(ids.slice(i, i + pack).map((id) => remindOne(d, id, now)))
    for (const [k, r] of results.entries()) {
      if (r.status === 'fulfilled') sent += r.value
      else {
        console.error('[tg] tick', r.reason)
        // не оставляем человека первым в очереди: иначе каждый следующий запуск спотыкался бы о него же
        await d.store.schedule(ids[i + k], now + (toTheMinute() ? 300_000 : 3_600_000)).catch(() => {})
      }
    }
    // память не принимает ничего: остальных не трогаем, их позовёт следующий обход
    if (d.store.claim && results.every((r) => r.status === 'rejected')) break
  }
  return sent
}

async function remindOne(d: Deps, id: number, now: number): Promise<number> {
  // человек прямо сейчас пишет боту (чат занят): напоминание не должно затереть его запись — чуть позже
  const token = await d.store.lock(id, LOCK_TTL_MS)
  if (!token) {
    await d.store.schedule(id, now + (toTheMinute() ? 60_000 : 600_000))
    return 0
  }
  try {
    return await remindLocked(d, id, now)
  } finally {
    await d.store.unlock(id, token).catch(() => {})
  }
}

/** ночью тихо, даже если рассылка опоздала: обещанное на 21:45 ещё успеет до одиннадцати, остальное — утром */
const asleep = (hour: number) => hour < HOUR_MIN || hour > HOUR_MAX + 1
/** «напомни в 23», «через двадцать минут», план на восемь утра — час назвал сам человек. Опоздали сильно — тоже утром */
const HIS_HOUR = 3_600_000
/** сколько обещанных отправляем за раз; остальные — со следующим звонком, а не десятью сообщениями подряд */
const AT_ONCE = 5
/** своё приглашение не приходит вплотную к обещанному: одно из двух уже позвало */
const CLOSE = 3_600_000

async function remindLocked(d: Deps, id: number, now: number): Promise<number> {
  const u = await d.store.getUser(id)
  if (!u || u.stopped || u.quiet) {
    await d.store.schedule(id, null)
    return 0
  }
  const before = { ...u }
  /** вычеркнули и записали; о чём зовём именно мы. Не записалось — молчим и возвращаем как было: иначе звали бы при каждом обходе */
  const ours = async (calls: Call[], own: boolean): Promise<Claimed> => {
    try {
      return (await d.store.claim?.(id, calls, own)) ?? { calls, own }
    } catch (e) {
      for (const k of Object.keys(u) as (keyof TgUser)[]) if (!(k in before)) delete u[k]
      await d.store.saveUser(Object.assign(u, before))
      throw e
    }
  }
  const night = asleep(localHour(now, u.tz))
  const paused = Boolean(u.pausedUntil && u.pausedUntil > now)
  const due = sorted(u).filter((c) => momentOf(c, u) <= now && (!night || now - momentOf(c, u) < HIS_HOUR)).slice(0, AT_ONCE)
  if (night && !due.length) {
    const ahead = (u.promised ?? []).map((c) => momentOf(c, u)).filter((at) => at > now)
    await d.store.schedule(id, Math.min(nextAt(HOUR_MIN, u.tz, now), ...ahead))
    return 0
  }
  const own = u.hour != null && !night && !paused && (u.next === undefined ? !due.length : u.next <= now)
  if (!due.length && !own) {
    // свой час не пересчитываем: он уже отложен на «реже», если человек молчит
    u.next ??= nextOwn(u, now)
    await d.store.saveUser(u)
    await d.store.schedule(id, soonest(u))
    return 0
  }
  // три недели тишины: сам бот больше не зовёт. Обещанное — не навязчивость, его ждут: оно придёт, и об этом сказано
  if (own && !due.length && now - u.lastActive >= 21 * DAY) {
    const [left] = sorted(u)
    if (left) dailyOff(u, now)
    else u.quiet = true
    await commit(d, u)
    if (!(await ours([], true)).own) return 0
    await say(d, id, left ? T.farewellBut(names(u, [left], now), whenIn([comes(u, left)], now, u.tz)) : T.farewell)
    await d.store.called?.(id)
    return 1
  }
  // сначала вычёркиваем и переносим, потом пишем: повторный или параллельный запуск не пришлёт второе сообщение
  u.promised = u.promised?.flatMap((c) => (!due.includes(c) ? [c] : c.every ? [again(c, u.tz, now)] : [])).filter((c) => !over(c))
  const near = due.length > 0 || now - (u.lastSent ?? 0) < CLOSE || Boolean(u.promised?.some((c) => momentOf(c, u) - now < CLOSE))
  const calling = own && !near
  const since = u.next ?? now
  if (own) {
    if (calling) u.ignored += 1
    u.next = nextAt(u.hour!, u.tz, now, intervalDays(u.ignored), u.minute)
  }
  await d.store.saveUser(u)
  await d.store.schedule(id, soonest(u))
  if (!due.length && !calling) return 0
  const mine = await ours(due, calling)
  if (!mine.calls.length && !mine.own) return 0

  const failed: Call[] = []
  let topic: TgUser['topic']
  let sent = 0
  // рассылка стояла, и накопилось два часа одних и тех же таблеток: напоминаем один раз
  for (const c of mine.calls.filter((x, i) => mine.calls.findIndex((y) => same(y.step, x.step)) === i)) {
    if (await say(d, id, reminderText(u, now, c), reminderKeyboard(d, u, c))) {
      topic = { task: c.task, step: c.step, at: now, calls: [c.id], how: 'called' }
      sent++
    } else failed.push(c)
  }
  const called = mine.own && Boolean(await say(d, id, reminderText(u, now), reminderKeyboard(d, u)))
  if (called) {
    topic = { task: u.plan?.task ?? u.task ?? '', step: currentStep(u), at: now, how: 'own' }
    sent++
  }
  // пока сообщение шло, человек мог нажать «Стоп» или стереть себя: счётчики кладём в свежую запись, а не поверх неё
  const fresh = await d.store.getUser(id)
  await d.store.called?.(id)
  if (!fresh) {
    await d.store.schedule(id, null)
    return sent
  }
  if (sent) {
    fresh.lastSent = now
    fresh.variant += 1
    fresh.topic = topic
    // «нет, лучше в 12» теперь про то, что пришло, а не про обещанное раньше; и «во сколько напомнить?» уже не вопрос
    if (fresh.asking?.was?.some((id) => due.some((c) => c.id === id))) fresh.awaiting = 'fix'
    settled(fresh)
  }
  fresh.history = recentHistory(fresh, now)
  // не дошло (сбой сети): обещанное возвращается в список и придёт со следующей рассылкой, пока не прошли сутки; своё
  // приглашение — пока не прошло трёх часов: позже оно уже не «в твой час»
  if (!fresh.stopped && !fresh.quiet) {
    const retry = failed.filter((c) => now - momentOf(c, u) < DAY)
    if (retry.length) fresh.promised = [...(fresh.promised ?? []).filter((c) => !retry.some((r) => r.id === c.id)), ...retry]
    if (mine.own && !called && now - since < 3 * CLOSE) {
      fresh.next = since
      fresh.ignored = Math.max(0, fresh.ignored - 1)
    }
  }
  await d.store.saveUser(fresh)
  await d.store.schedule(id, soonest(fresh))
  return sent
}
