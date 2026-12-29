import { splitMinutes } from '../ai/agents/wait-steps'
import { postButtons } from './post-buttons'
import { SPHERES, STEPS, FIRST_MINUTES, type Sphere } from '@/lib/onboarding'
import { shortDuration } from '@/lib/deals'
import { startOf, stepHref } from '@/lib/break-task'
import { careOf, careText, CARE, type Care } from '@/lib/care'
import { checkInput } from '@/lib/ai/guards/input'
import { scriptedReply } from '@/lib/scripted-companion'
import { urgentPlan } from '@/lib/urgent'
import type { RemindAsk } from '@/lib/remind-ask'
import { idleCommands } from './ready'
import { plainText } from '@/lib/emphasis'
import { EMPTY_SNAPSHOT } from '@/lib/ai/memory/provider'
import { linkCode } from './link'
import { planDay, saidDay, wallAt, wallKey } from '@/lib/plan-when'
import { HISTORY_MAX, HISTORY_TTL_MS, LINK_TTL_S, type LinkPayload, type Store, type TgUser, type Tone } from './store'

/**
 * Логика бота «Напарник» без сети: на вход апдейт Telegram, на выход вызовы API через `send`. Так её можно
 * проверить тестами, а маршруты /api/tg и /api/tg/tick только подставляют настоящие хранилище и Telegram.
 *
 * Правила (research/07–08, CLAUDE.md §1 и §3):
 * - голос кота: тепло, без стыда, без «ты пропустил» и «серия сгорела»; в первой строке напоминания
 *   (её видно на экране блокировки) нет слов боли;
 * - не больше одного напоминания в день, в выбранный человеком час, ночью (22–9) тишина;
 * - без ответа бот пишет реже: после 3 подряд — раз в 3 дня, после 7 — раз в неделю; через 21 день тишины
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
}>

/**
 * Просьба разбить дело (владелец 20.11): «Разбей помыть посуду», «разбить: курсовая», «помоги раздробить уборку»,
 * «разломай на шаги отчёт», /break посуда. Возвращает дело ('' — просьба без дела), null — это не просьба.
 * «Разложить …» сюда не входит: в базе это настоящие дела («Разложить вещи по местам»).
 */
const BREAK_VERB = /^(?:\/(?:break|razbit|razbej)(?:@\w+)?|(?:пожалуйста\s+|плиз\s+)?(?:помоги(?:те)?\s+(?:мне\s+)?|можешь\s+|можно\s+)?(?:раз(?:бей|бейте|бить|били|лом(?:ай|айте|ать|и))|раздроб(?:и|ите|ить)|раздели(?:ть)?\s+на\s+шаги|распиши(?:те)?\s+(?:на|по)\s+шаг(?:и|ам)))(?=$|[\s:,.!—-])/iu
const BREAK_TAIL = /^(?:\s*(?:мне|пожалуйста|плиз|дело|задачу|на\s+(?:шаги|шажки|шажочки|кусочки|кусоч?ки|части|этапы|микрошаги)|по\s+шагам))+/iu
export function breakCommand(text: string): string | null {
  const m = BREAK_VERB.exec(text.trim())
  if (!m) return null
  let rest = text.trim().slice(m[0].length).replace(/^[\s:,.!—-]+/u, '')
  rest = rest.replace(BREAK_TAIL, '').replace(/^[\s:,.!—-]+/u, '')
  // хвост «… на шаги» после дела и кавычки вокруг дела
  rest = rest.replace(/\s+(?:на\s+(?:шаги|шажки|шажочки|кусочки|части|этапы|микрошаги)|по\s+шагам)\s*[.!?]*$/iu, '')
  rest = rest.replace(/^[«"'„“]+|[»"'“”]+$/gu, '').replace(/[.!?]+$/u, '').trim()
  return startOf(rest)
}

/** Текст человека или модели в сообщении с разметкой HTML: <, > и & — как текст, а не теги */
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const dur = (m: number) => shortDuration(m).replace(/ /g, '\u00a0')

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
    const time = m ? `${MIN_SEP}<b>${dur(m)}</b>` : ''
    // жирный только первый шаг, перед ним палец (владелец 13.12)
    return i === 0 ? `${POINT}<b>1. ${esc(s)}</b>${FIRST}${time}` : `${i + 1}. ${esc(s)}${time}`
  })
  // долгое ожидание (сохнет ночь, ждать решения) — не твоё время: отдельно, и «управишься к» тогда не обещаем
  const total = timing
    ? timing.wait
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
    let step = m[2].replace(/ · [\d\u00a0 чмин]+$/u, '')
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
export type Converse = (u: TgUser, text: string, opts?: { forwarded?: boolean }) => Promise<CatReply | null>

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

const DAY = 86_400_000
const MSK = 180
/** Можно звать с 9 до 21 по местному времени: тихие часы 22–9 */
export const HOUR_MIN = 9
export const HOUR_MAX = 21
const PROMPT_HOURS = [9, 13, 19]

export function newUser(id: number, now: number): TgUser {
  return { id, createdAt: now, tz: MSK, ignored: 0, lastActive: now, variant: 0 }
}

/** Местный час для смещения tz (минуты) */
function localHour(ms: number, tz: number) {
  return new Date(ms + tz * 60_000).getUTCHours()
}

/** Следующее «часа H» по местному времени строго после `from`, плюс (days − 1) суток */
export function nextAt(hour: number, tz: number, from: number, days = 1): number {
  const local = new Date(from + tz * 60_000)
  let at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour) - tz * 60_000
  if (at <= from) at += DAY
  return at + (days - 1) * DAY
}

/** Реже, если не отвечает: 1 → 3 → 7 дней */
export function intervalDays(ignored: number) {
  return ignored >= 7 ? 7 : ignored >= 3 ? 3 : 1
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

const hh = (h: number) => `${h}:00`

// ——— тексты ———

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
  remindSet: (h: number, tz: number) =>
    `Договорились: напишу в ${hh(h)} ${tzLabel(tz)}. Если у тебя другой часовой пояс, жми /time.`,
  askHour: `Напиши час, когда звать, от ${HOUR_MIN} до ${HOUR_MAX}. Например, 10 или 20.`,
  badHour: `Мне нужен час от ${HOUR_MIN} до ${HOUR_MAX}: ночью не беспокою. Например, 10. Или выбери кнопкой: /remind.`,
  noRemind: 'Хорошо, без напоминаний. Захочешь вернуть, жми /remind.',
  askTone: 'И последнее: как мне с тобой говорить?',
  toneSet: { soft: 'Принято. Буду мягко.', short: 'Принято. Коротко.', humor: 'Принято. Без шуток не обойдётся.' } as Record<Tone, string>,
  timeSet: (tz: number) => `Понял, время ${tzLabel(tz)}.`,
  badTime: 'Не понял время. Напиши так: 14:30.',
  skip: 'Принято. Остров никуда не денется.',
  pause: (until: string) => `Пауза до ${until}. Потом напишу сам, или раньше, если позовёшь.`,
  stop: 'Больше не пишу. Захочешь вернуть, жми /remind.',
  farewell: 'Я замолчу, чтобы не мешать. Напиши «привет», когда захочешь. Остров ждёт.',
  help:
    'Я помогаю начать дело за 2 минуты.\n\nНапиши, что висит, и разломаю на маленький шаг.\nВесь план сразу: «Разбей …» и дело, например «Разбей помыть посуду».\n/step новый шаг\n/remind когда звать\n/tone как говорить\n/time твой часовой пояс\n/pause пауза на неделю\n/stop без напоминаний\n/unlink отвязать сайт\n/forget стереть всё, что я о тебе знаю',
  timeAsk: 'Сколько у тебя сейчас времени? Напиши, например, 14:30.',
  // привязка сайта (lib/tg/link.ts)
  linked: 'Готово, мы на связи: сайт и этот чат теперь вместе.',
  linkedPlan: (step: string, h: number, tz: number, day = '') => `Готово, мы на связи. Напишу ${day}в ${hh(h)} ${tzLabel(tz)} и позову на шаг «${step}».`,
  linkedStep: (step: string) => `Готово, мы на связи. Твой шаг: «${step}».`,
  linkExpired: 'Эта ссылка уже не работает: она живёт 15 минут и срабатывает один раз. Открой сайт и нажми «Напоминать в Telegram» ещё раз.',
  linkAsk: (step?: string) =>
    `Связать этот чат с сайтом, где открыт Напарник?${step ? ` Оттуда придёт шаг «${step}», и я буду звать на него.` : ''} Нажимай «Да», только если эту кнопку на сайте нажал ты сам.`,
  linkNo: 'Хорошо, не связываю. Здесь всё осталось как было.',
  unlinked: 'Готово, сайт отвязан: планы оттуда сюда больше не приходят. Напоминания выключает /stop.',
  notLinked: 'Этот чат и так не связан с сайтом.',
  planSaved: (step: string, h: number, tz: number, day = '') => `Записал. Напишу ${day}в ${hh(h)} ${tzLabel(tz)} и позову на шаг «${step}».`,
  planSavedNoHour: (step: string) => `Записал шаг «${step}». Скажи, во сколько позвать?`,
  /** память и расписание на сервере не подключены: первым бот не напишет, и обещать этого нельзя (№165) */
  noCalls: 'Писать первым я пока не умею. Напиши мне в любое время, и сядем за дело вместе.',
  noCallsOff: 'Первым я и так не пишу, только отвечаю. Напиши в любое время, я тут.',
  remindNoCalls: 'Напомнить сам я пока не умею. Поставь будильник, так надёжнее. А начать помогу в любую минуту, просто напиши.',
  remindWhat: 'О чём напомнить и когда? Напиши одной фразой, например: напомни завтра в 10 позвонить врачу.',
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

function greeting(hour: number) {
  return hour < 12 ? 'Утро' : hour < 17 ? 'День' : 'Вечер'
}

export function reminderText(u: TgUser, now: number) {
  const list = u.tone && Object.hasOwn(REMIND, u.tone) ? REMIND[u.tone] : REMIND.soft
  return list[u.variant % list.length](currentStep(u), greeting(localHour(now, u.tz)))
}

function currentStep(u: TgUser) {
  // план с сайта или из разговора важнее шагов по сфере: о нём человек договорился сам
  return u.plan?.firstStep ?? u.steps?.[u.stepIdx ?? 0] ?? (u.sphere ? STEPS[u.sphere][0] : STEPS.unsure[0])
}

const DAYPART = '(?:\\s*(утра|дня|вечера|ночи))?'
const CLOCK = new RegExp(`(?<![\\d.:])(\\d{1,2}):(\\d{2})(?![\\d:])${DAYPART}`, 'i')
const AT_HOUR = new RegExp(`(?<![\\p{L}\\d])(?:в|к|на)\\s+(\\d{1,2})(?:[.](\\d{2}))?(?![\\d.:])(?:\\s*(?:час(?:ов|а)?|ч\\.?))?${DAYPART}(?!\\s*(?:минут|мин\\b|секунд|дн|недел|январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр))`, 'iu')
const BARE_HOUR = new RegExp(`^\\s*(\\d{1,2})(?:[.](\\d{2}))?(?:\\s*(?:час(?:ов|а)?|ч\\.?))?${DAYPART}\\s*$`, 'i')

/**
 * «09:00», «завтра в 10», «в 9 вечера», «15.11 в 18:00» → час напоминания, если он в разрешённых пределах.
 * «10 минут», «через 2 часа», «после обеда», «в 10 вечера» (ночь) → null: бот переспросит, а не поставит час наугад.
 * Минуты отбрасываются: напоминание приходит в начале часа, и бот называет это время сам («напишу в 9:00»).
 */
export function hourOf(startTime: string | undefined): number | null {
  if (!startTime) return null
  const m = startTime.match(CLOCK) ?? startTime.match(AT_HOUR) ?? startTime.match(BARE_HOUR)
  if (!m) return null
  let h = Number(m[1])
  if (m[2] !== undefined && Number(m[2]) > 59) return null
  const part = m[3]?.toLowerCase()
  if (part === 'ночи') return null
  if (part === 'вечера' && h < 12) h += 12
  if (part === 'дня' && h <= 6) h += 12
  if (part === 'утра' && h >= 12) return null
  return h >= HOUR_MIN && h <= HOUR_MAX ? h : null
}

/** Свежая часть разговора с котом: не больше HISTORY_MAX реплик и не старше суток */
export function recentHistory(u: TgUser, now: number) {
  return (u.history ?? []).filter((h) => now - h.at < HISTORY_TTL_MS).slice(-HISTORY_MAX)
}

function remember(u: TgUser, who: 'user' | 'cat', text: string, now: number) {
  u.history = [...recentHistory(u, now), { who, text: text.slice(0, 600), at: now }].slice(-HISTORY_MAX)
}

/** кнопки сайта «Завтра утром», «Сегодня вечером» → час: те же, что в знакомстве (components/onboarding/after-first.tsx) */
const PARTS: [RegExp, number][] = [
  [/^завтра утром$/i, 9],
  [/^(?:сегодня|завтра) вечером$/i, 19],
]

/**
 * Час плана с сайта. Там переспросить некому: «Завтра утром» раньше не понималось вовсе, и бот звал в прежний час.
 * «Сегодня вечером», нажатое в восемь вечера, — ближайший целый час, а не прошедшие семь
 */
function siteHour(startTime: string | undefined, forDate: string | undefined, now: number, tz: number): number | null {
  const part = PARTS.find(([re]) => re.test((startTime ?? '').trim()))
  if (!part) return null
  const wall = wallAt(now, tz)
  const hour = forDate === wallKey(wall) ? Math.max(part[1], wall.getUTCHours() + 1) : part[1]
  return hour <= HOUR_MAX ? hour : null
}

/** день плана принимаем, только если он рядом: битая дата не должна отложить напоминание на годы */
const PLAN_AHEAD = 60 * DAY
/** полночь дня плана по часам человека, мс UTC; 0 — дня нет или он прошёл */
function planOpens(u: TgUser, now: number): number {
  const day = u.callFrom ? Date.parse(`${u.callFrom}T00:00:00Z`) : NaN
  if (!Number.isFinite(day)) return 0
  const at = day - u.tz * 60_000
  return at > now && at - now <= PLAN_AHEAD ? at : 0
}

/** Когда бот напишет в следующий раз: не раньше дня плана и не раньше конца паузы (№2: «завтра в 14» звало сегодня) */
export function nextCall(u: TgUser, now: number): number {
  const from = Math.max(now, u.pausedUntil ?? 0, planOpens(u, now) - 1)
  return nextAt(u.hour!, u.tz, from, intervalDays(u.ignored))
}

/** «сегодня », «завтра » — по настоящему расписанию, а не по словам: что сказано, то и придёт */
function callDay(u: TgUser, now: number): string {
  const day = wallKey(wallAt(nextCall(u, now), u.tz))
  const wall = wallAt(now, u.tz)
  if (day === wallKey(wall)) return 'сегодня '
  if (day === wallKey(new Date(wall.getTime() + DAY))) return 'завтра '
  return `${Number(day.slice(8))}.${day.slice(5, 7)} `
}

/** План (с сайта или из разговора) → дело, шаг, день и, если время понятно, час напоминания */
/** «напомни завтра в 10 позвонить врачу» без ИИ: ставим напоминание сами, а не умеем — говорим прямо (№165) */
async function remindMe(d: Deps, u: TgUser, text: string, ask: RemindAsk) {
  if (calls(d)) {
    const step = ask.what ?? u.plan?.firstStep
    if (step) return void (await catSays(d, u, text, { text: '', plan: { task: ask.what ?? u.plan?.task ?? step, firstStep: step, startTime: ask.when } }))
    const h = hourOf(ask.when)
    if (h !== null) return void (await setHour(d, u, h))
  }
  // «разбуди меня в 7» — ночью и рано утром не пишем: час переспросим, а не поставим другой молча
  const early = calls(d) && !ask.what && /\d/.test(ask.when)
  if (early) u.awaiting = 'hour'
  await d.store.saveUser(u)
  await say(d, u.id, !calls(d) ? T.remindNoCalls : early ? T.badHour : T.remindWhat)
}

export function applyPlan(
  u: TgUser,
  plan: { task?: string; firstStep?: string; startTime?: string; forDate?: string },
  opts: { now: number; resume?: boolean; site?: boolean },
): number | null {
  if (!plan.firstStep) return null
  // день не прислали (разговор в чате, старая версия сайта) — берём из самих слов: «завтра в 10», «в пятницу в 12»
  const forDate = plan.forDate ?? planDay(plan.startTime, wallAt(opts.now, u.tz)) ?? undefined
  u.plan = { task: startOf(plan.task ?? plan.firstStep), firstStep: startOf(plan.firstStep), startTime: plan.startTime?.slice(0, 40) }
  u.callFrom = forDate
  u.task = u.plan.task
  u.steps = undefined
  u.stepIdx = 0
  const hour = hourOf(plan.startTime) ?? (opts.site ? siteHour(plan.startTime, forDate, opts.now, u.tz) : null)
  if (hour !== null) {
    u.hour = hour
    // «Стоп» и паузу снимает только сам человек в боте (привязка, разговор, /remind): план, молча присланный сайтом,
    // не вправе снова включить сообщения, которые человек выключил
    if (opts.resume !== false) {
      u.stopped = false
      u.pausedUntil = undefined
    }
  }
  return hour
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
  const hour = applyPlan(u, payload, { now: d.now(), site: true })
  await d.store.saveUser(u)
  await d.store.bindDevice(payload.device, u.id)
  await reschedule(d, u)
  if (u.plan && hour !== null) return say(d, u.id, T.linkedPlan(u.plan.firstStep, hour, u.tz, callDay(u, d.now())), stepKeyboard(d, u))
  if (u.plan) {
    await say(d, u.id, T.linkedStep(u.plan.firstStep), stepKeyboard(d, u))
    if (u.hour == null) await say(d, u.id, T.askRemind, remindKeyboard())
    return
  }
  await say(d, u.id, T.linked)
  if (u.hour == null) await say(d, u.id, T.askRemind, remindKeyboard())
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
function goUrl(d: Deps, u: TgUser) {
  const step = startOf(currentStep(u), GO_STEP)
  const q = new URLSearchParams({ c: String(u.id), t: d.sign(String(u.id)), s: step })
  return `${d.site}/api/tg/go?${q.toString()}`
}

/**
 * Главная кнопка (владелец 22.11): «Сесть с Котиком», синяя, на всю ширину. Стрелку ↗ в углу Telegram рисует сам у
 * кнопок-ссылок. Старые приложения Telegram цвет не знают и рисуют кнопку серой
 */
export const SIT = 'Сесть с Котиком 🐈‍⬛'
const sit = (d: Deps, u: TgUser): Button => ({ text: SIT, url: goUrl(d, u), style: 'primary' })

function stepKeyboard(d: Deps, u: TgUser): Keyboard {
  // у шага из плана «другого» нет: о нём человек договорился сам
  if (u.plan) return [[sit(d, u)]]
  // план из разбивки — шаги по порядку: «Сесть с Котиком» большой, под ним «След шаг» и «Оценить время» (владелец 22.11)
  if (u.task) return [[sit(d, u)], [{ text: '⏭️ След. шаг', callback_data: 'nx' }, { text: '⏱ Оценить время', callback_data: 'est' }]]
  return [[sit(d, u)], [{ text: 'Другой шаг', callback_data: 'nx' }]]
}

function remindKeyboard(): Keyboard {
  return [
    PROMPT_HOURS.map((h) => ({ text: `${h < 12 ? 'Утро' : h < 17 ? 'День' : 'Вечер'} · ${hh(h)}`, callback_data: `rm:${h}` })),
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

function reminderKeyboard(d: Deps, u: TgUser): Keyboard {
  return [
    [
      sit(d, u),
      { text: 'Не сегодня', callback_data: 'skip' },
    ],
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
function touch(u: TgUser, now: number) {
  u.lastActive = now
  u.ignored = 0
  u.quiet = false
  u.history = recentHistory(u, now)
  if (u.pendingLink && now - u.pendingLink.at > LINK_TTL_S * 1000) u.pendingLink = undefined
}

export async function reschedule(d: Pick<Deps, 'store' | 'now'>, u: TgUser) {
  const now = d.now()
  if (u.stopped || u.quiet || u.hour == null) return d.store.schedule(u.id, null)
  return d.store.schedule(u.id, nextCall(u, now))
}

const calls = (d: Deps) => d.calls !== false
/** справка — только о том, что бот сейчас правда умеет */
const helpText = (d: Deps) => {
  const off = idleCommands(calls(d), d.keeps !== false)
  return T.help.split('\n').filter((l) => !off.some((c) => l.startsWith(`/${c} `))).join('\n')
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
  if (!u) return
  await reschedule(d, u)
}

async function onMessage(msg: TgUpdate['message'], d: Deps): Promise<void> {
  if (!msg || (msg.chat.type && msg.chat.type !== 'private')) return
  const chat = msg.chat.id
  const now = d.now()
  // фото с подписью — подпись и есть сообщение
  const text = (msg.text ?? msg.caption ?? '').trim()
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
  if (u.awaiting === 'task' && breakTask === null && !text.startsWith('/') && text.length >= 2) {
    u.awaiting = null
    return void (await breakAndOffer(d, u, startOf(text), true))
  }
  if (u.awaiting === 'task') u.awaiting = null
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
  } else if (!calls(d) && (cmd === '/remind' || u.awaiting === 'hour')) {
    u.awaiting = null
    await d.store.saveUser(u)
    await say(d, chat, T.noCalls)
  } else if (cmd === '/remind') {
    u.stopped = false
    u.pausedUntil = undefined
    await d.store.saveUser(u)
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
    u.awaiting = null
    await d.store.saveUser(u)
    await reschedule(d, u)
    await say(d, chat, T.timeSet(tz))
  } else if (u.awaiting === 'hour' && /\d/.test(text)) {
    const h = hourOf(text)
    if (h === null) {
      await d.store.saveUser(u)
      await say(d, chat, T.badHour)
      return
    }
    u.awaiting = null
    // «завтра в 10» в ответ на «во сколько позвать?»: день — тоже часть ответа, иначе в восемь утра звало бы сегодня
    u.callFrom = planDay(text, wallAt(d.now(), u.tz)) ?? u.callFrom
    await setHour(d, u, h)
  } else if (text.length >= 2 && !text.startsWith('/')) {
    // бот ждал время, а человек написал словами о другом: вопрос снят, разговор идёт дальше (а не «мне нужен час» по кругу)
    u.awaiting = null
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
  const reply = d.converse ? await d.converse(u, text.slice(0, 2000), { forwarded }).catch(() => null).finally(typing) : (typing(), null)
  // пока кот думал, человек мог стереть себя (/forget): поздний ответ не должен вернуть запись
  if (!isNew && !(await d.store.getUser(chat))) return
  if (reply) return void (await catSays(d, u, text, reply))
  // Модели не ответили или разговора нет: отвечает тот же запасной кот, что на сайте (lib/scripted-companion.ts). Делом
  // считается только дело: раньше ломался на шаги любой текст, и «мне плохо», и «меня бросил парень» (29.12, №53)
  if (forwarded) {
    await d.store.saveUser(u)
    return void (await say(d, chat, T.forwardedNoAi))
  }
  const plan = u.plan ? { task: u.plan.task, firstStep: u.plan.firstStep, forDate: '', startTime: u.plan.startTime } : null
  const own = scriptedReply(text, { ...EMPTY_SNAPSHOT, plan }, localHour(d.now(), u.tz), false, urgentPlan)
  if (own.remind) return void (await remindMe(d, u, text, own.remind))
  if (own.deal) return void (await breakAndOffer(d, u, own.deal, false))
  await catSays(d, u, text, { text: plainText(own.text), ...(own.startStep ? { startFocus: { firstStep: own.startStep, minutes: own.minutes } } : {}) })
}

/** Беда: слова кота с номером, больше ничего. Вопрос, который задал бот, снят */
async function sayCare(d: Deps, u: TgUser, text: string, care: Care) {
  u.awaiting = null
  remember(u, 'user', text, d.now())
  remember(u, 'cat', careText(care), d.now())
  await d.store.saveUser(u)
  await say(d, u.id, careText(care))
}

/** Дробление дела (то же, что на сайте: база готовых планов, понимание и опечатки, потом модель) → шаг или весь план */
async function breakAndOffer(d: Deps, u: TgUser, task: string, whole: boolean) {
  const chat = u.id
  // просьба разбить — с полоской «котик разбивает задачу…», которая потом сама становится планом (владелец 20.11)
  // дробление стартует сразу, полоска рисуется параллельно
  const job = d.breakdown(task).catch((): Awaited<ReturnType<Breakdown>> => ({ steps: [], fallback: true }))
  const progress = whole ? await startProgress(d, chat) : null
  const { steps, care, fallback, title, simple } = progress ? await progress.run(job) : await job
  // заготовка («Открыть то, что нужно для дела») — не план: честно просим ещё раз, а не выдаём её за шаги
  if (care || steps.length === 0 || fallback) {
    await d.store.saveUser(u)
    const text = care ?? T.aiDown
    if (progress && (await progress.become(text))) return
    return void (await say(d, chat, text))
  }
  const name = title || task
  if (whole) remember(u, 'user', task, d.now())
  u.task = name
  u.plan = undefined
  u.callFrom = undefined
  u.steps = steps
  u.stepIdx = 0
  const msg = whole ? planText(name, steps) + (simple ? `\n\n${T.simplePlan}` : '') : T.stepFromTask(name, steps[0])
  // ответ остаётся в переписке: «а второй шаг какой?» кот поймёт из истории
  if (whole) remember(u, 'cat', plain(msg), d.now())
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
    // день — из слов человека, если модель оставила от «давай завтра в десять» только «10:00»: иначе бот звал сегодня (№2)
    const wall = wallAt(now, u.tz)
    const forDate = planDay(reply.plan.startTime, wall) ?? saidDay(userText, wall) ?? undefined
    const hour = applyPlan(u, { ...reply.plan, forDate }, { now })
    // «записал, напишу в 10» говорит код по тому, что действительно сохранено, а не модель по своему ощущению
    const saved = !calls(d) ? T.planNoCalls(u.plan!.firstStep) : hour !== null ? T.planSaved(u.plan!.firstStep, hour, u.tz, callDay(u, now)) : T.planSavedNoHour(u.plan!.firstStep)
    text = text ? `${text}\n\n${saved}` : saved
    if (hour === null && calls(d)) u.awaiting = 'hour'
    if (!calls(d)) keyboard = [[sit(d, u)]]
  }
  if (reply.startFocus) {
    // план, сохранённый этой же репликой, остаётся: кнопка ведёт на его шаг, и напоминание будет о нём же
    // и прежний план — тоже, если кот зовёт на его же шаг
    if (!reply.plan && reply.startFocus.firstStep !== u.plan?.firstStep) {
      u.plan = undefined
      u.callFrom = undefined
      u.steps = [startOf(reply.startFocus.firstStep)]
      u.stepIdx = 0
    }
    keyboard = [[sit(d, u)]]
    text ||= T.step(reply.startFocus.firstStep)
  }
  if (!text) text = T.aiDown
  remember(u, 'cat', text, now)
  await d.store.saveUser(u)
  await reschedule(d, u)
  await say(d, u.id, text, keyboard)
}

async function setHour(d: Deps, u: TgUser, h: number) {
  const askTone = u.tone === undefined
  u.hour = h
  u.stopped = false
  // человек сам назвал час — пауза снята («или раньше, если позовёшь»)
  u.pausedUntil = undefined
  await d.store.saveUser(u)
  await reschedule(d, u)
  await say(d, u.id, T.remindSet(h, u.tz))
  if (askTone) await say(d, u.id, T.askTone, toneKeyboard())
}

async function pause(d: Deps, u: TgUser) {
  if (!calls(d)) return void (await say(d, u.id, T.noCallsOff))
  const now = d.now()
  u.pausedUntil = now + 7 * DAY
  await d.store.saveUser(u)
  await reschedule(d, u)
  const until = new Date(u.pausedUntil + u.tz * 60_000)
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
  await say(d, u.id, T.pause(`${until.getUTCDate()} ${months[until.getUTCMonth()]}`))
}

async function stop(d: Deps, u: TgUser) {
  u.stopped = true
  await d.store.saveUser(u)
  await d.store.schedule(u.id, null)
  await say(d, u.id, calls(d) ? T.stop : T.noCallsOff)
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
    u.callFrom = undefined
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
      u.callFrom = undefined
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
    await d.store.saveUser(u)
    await say(d, chat, u.task ? T.planStep(k + 1, steps.length, steps[k]) : T.step(steps[k]), stepKeyboard(d, u))
  } else if (data.startsWith('rm:')) {
    const v = data.slice(3)
    if (!calls(d)) {
      await d.store.saveUser(u)
      await say(d, chat, v === 'none' ? T.noCallsOff : T.noCalls)
    } else if (v === 'none') {
      u.hour = null
      await d.store.saveUser(u)
      await reschedule(d, u)
      await say(d, chat, T.noRemind)
    } else if (v === 'own') {
      u.awaiting = 'hour'
      await d.store.saveUser(u)
      await say(d, chat, T.askHour)
    } else {
      const h = Number(v)
      if (h >= HOUR_MIN && h <= HOUR_MAX) await setHour(d, u, h)
    }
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
  } else if (data === 'skip') {
    await d.store.saveUser(u)
    await reschedule(d, u)
    await say(d, chat, T.skip)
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
    if (step.length >= GO_STEP - 1 && currentStep(u).startsWith(step)) whole = currentStep(u)
    touch(u, d.now())
    u.clicks = (u.clicks ?? 0) + 1
    await d.store.saveUser(u)
    await reschedule(d, u)
  })
  return d.site + stepHref(whole, { d: FIRST_MINUTES, src: 'tg' })
}

/** Раз в 15 минут (QStash): разослать тем, кому пора. Возвращает, сколько сообщений ушло. */
export async function tick(d: Deps, limit = 100): Promise<number> {
  const now = d.now()
  const ids = await d.store.due(now, limit)
  let sent = 0
  // пачками по 10: сбой на одном человеке (битая запись, сеть) не останавливает остальных, а сотня не идёт гуськом
  for (let i = 0; i < ids.length; i += 10) {
    const results = await Promise.allSettled(ids.slice(i, i + 10).map((id) => remindOne(d, id, now)))
    for (const [k, r] of results.entries()) {
      if (r.status === 'fulfilled') sent += r.value
      else {
        console.error('[tg] tick', r.reason)
        // не оставляем человека первым в очереди: иначе каждый следующий запуск спотыкался бы о него же
        await d.store.schedule(ids[i + k], now + 3_600_000).catch(() => {})
      }
    }
  }
  return sent
}

async function remindOne(d: Deps, id: number, now: number): Promise<number> {
  // человек прямо сейчас пишет боту (чат занят): напоминание не нужно и не должно затереть его запись — через 10 минут
  const token = await d.store.lock(id, LOCK_TTL_MS)
  if (!token) {
    await d.store.schedule(id, now + 600_000)
    return 0
  }
  try {
    return await remindLocked(d, id, now)
  } finally {
    await d.store.unlock(id, token).catch(() => {})
  }
}

async function remindLocked(d: Deps, id: number, now: number): Promise<number> {
  const u = await d.store.getUser(id)
  if (!u || u.stopped || u.quiet || u.hour == null) {
    await d.store.schedule(id, null)
    return 0
  }
  if (u.pausedUntil && u.pausedUntil > now) {
    await reschedule(d, u)
    return 0
  }
  if (now - u.lastActive >= 21 * DAY) {
    u.quiet = true
    await d.store.saveUser(u)
    await d.store.schedule(id, null)
    await say(d, id, T.farewell)
    return 1
  }
  // сначала переносим на следующий раз, потом пишем: повторный или параллельный запуск не пришлёт второе сообщение
  await d.store.schedule(id, nextAt(u.hour, u.tz, now, intervalDays(u.ignored + 1)))
  await say(d, id, reminderText(u, now), reminderKeyboard(d, u))
  // пока сообщение шло, человек мог нажать «Стоп» или стереть себя: счётчики кладём в свежую запись, а не поверх неё
  const fresh = await d.store.getUser(id)
  if (!fresh) {
    await d.store.schedule(id, null)
    return 1
  }
  fresh.ignored += 1
  fresh.lastSent = now
  fresh.variant += 1
  fresh.history = recentHistory(fresh, now)
  await d.store.saveUser(fresh)
  if (fresh.stopped || fresh.hour == null) await d.store.schedule(id, null)
  return 1
}
