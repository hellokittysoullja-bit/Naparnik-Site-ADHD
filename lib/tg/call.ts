import { dayName, daysTo, plusDays, wallAt, wallKey, weekdayOf } from '@/lib/plan-when'
import { readWhen, type Part } from '@/lib/when'
import { ownStore } from './config'
import type { Asking, Call, TgUser, Topic } from './store'

/**
 * Когда бот позовёт (30.12). Слова человека читает lib/when.ts, а здесь решается, что из них можно пообещать: в какой день и
 * час поставить напоминание или чего не хватает, чтобы спросить. Правило одно: бот называет ровно то, что стоит в расписании,
 * а непонятый день или час — вопрос, а не «сегодня в 12» наугад.
 *
 * Здесь же — список обещанного. Своё приглашение «раз в день» (`hour`) — отдельно: оно не чаще раза в день и уступает место
 * обещанному, а обещанное приходит всегда.
 */
const MIN = 60_000
const HOUR = 60 * MIN
export const DAY = 24 * HOUR
const QUARTER = 15 * MIN
/**
 * Как точно ходят часы бота. Свой будильник звонит в названную минуту (clock.ts), рассылка QStash — раз в четверть часа
 * (qstash.ts), и точнее обещать нельзя
 */
export const toTheMinute = ownStore
const grain = () => (toTheMinute() ? MIN : QUARTER)
/** Своё приглашение — с 9 до 21 по местному времени: тихие часы 22–9 */
export const HOUR_MIN = 9
export const HOUR_MAX = 21
/**
 * said — час, который назвал сам человек: план на сайте или в разговоре, просьба напомнить. Это его час, а не наша
 * навязчивость: «завтра в 8 открою файл», «в 22 выпить таблетку». Сайт показывает план на 22:00 и «Напомню в Telegram» — так
 * оно и будет. Глубокой ночью молчим всё равно: чаще всего туда ведёт чужой часовой пояс
 */
const WINDOW = { own: [HOUR_MIN, HOUR_MAX], said: [6, 23] } as const
type Whose = keyof typeof WINDOW
const inHours = (hour: number, whose: Whose = 'own') => hour >= WINDOW[whose][0] && hour <= WINDOW[whose][1]
/** «через двадцать минут» просит тот, кто не спит: до трёх часов вперёд ночь ни при чём */
const UP_NOW = 3 * 60
/** дальше не загадываем: запись о человеке живёт полгода после последнего касания */
export const FAR_DAYS = 150
/** «через 5 минут» рассылка не успеет, а свой будильник — да */
const soonMin = () => (toTheMinute() ? 1 : 10)
const PART: Record<Exclude<Part, 'ночь'>, readonly [number, number]> = { утро: [6, 11], день: [12, 17], вечер: [18, 23] }
/** «днём» — с часу, «вечером» — с семи: раньше человек ещё обедает и едет домой */
const FIRST: Record<Exclude<Part, 'ночь'>, number> = { утро: 9, день: 13, вечер: 19 }

export type Slot = Pick<Call, 'day' | 'hour' | 'minute' | 'every' | 'until'> & {
  /** просили другой ритм («по будням»), а бот так не умеет: позовёт один раз */
  once?: boolean
}
/**
 * чего не хватает: дня, часа; ночь; уже прошло; слишком скоро; слишком далеко. Рядом — что понятно; near — день примерно:
 * «на следующей неделе» — с понедельника
 */
export type Miss = Partial<Slot> & { why: 'day' | 'hour' | 'night' | 'gone' | 'soon' | 'far'; near?: string }
export const isSlot = (w: Slot | Miss | null): w is Slot => w !== null && !('why' in w)

type Known = Partial<Pick<Asking, 'from' | 'day' | 'hour' | 'minute' | 'every' | 'until' | 'needDay'>> & {
  /** день плана с сайта: человек его там видел, он важнее слов */
  forDate?: string
  /** ответ на «во сколько?»: «6» — шесть вечера, а не ближайшие шесть */
  asked?: boolean
  /** «разбуди»: «в 6» — это утро */
  wake?: boolean
}

const wallMs = (day: string, hour: number, minute = 0) => Date.parse(`${day}T00:00:00Z`) + (hour * 60 + minute) * MIN
const slotAt = (ms: number) => ({ day: wallKey(new Date(ms)), hour: new Date(ms).getUTCHours(), minute: new Date(ms).getUTCMinutes() })
/** день, до которого бот дождётся */
const near = (day: string, wall: Date) => daysTo(day, wall) >= 0 && daysTo(day, wall) <= FAR_DAYS

/** Слова о времени → когда позвать, или чего в них не хватает. known — что понятно из прошлых слов или с сайта */
export function callAt(words: string | undefined, now: number, tz: number, known: Known = {}): Slot | Miss {
  const wall = wallAt(now, tz)
  const [nowMs, today] = [wall.getTime(), wallKey(wall)]
  const w = readWhen(words, wall)
  const every = w.every === 'day' ? 1 : w.every === 'week' ? 7 : w.every ? undefined : known.every
  const until = every ? (w.until ?? (w.every ? undefined : known.until)) : undefined
  const rhythm = { ...(every ? { every } : {}), ...(until ? { until } : {}), ...(w.every === 'other' ? { once: true } : {}) } as const
  // будильником мы не работаем: «разбуди в 7» бот не обещает
  const whose: Whose = known.from && !known.wake ? 'said' : 'own'
  const awake = (hour: number) => inHours(hour, whose)

  if (w.inMinutes !== null) {
    if (w.inMinutes < soonMin()) return { why: 'soon' }
    let at = Math.round((nowMs + w.inMinutes * MIN) / grain()) * grain()
    // рассылка по четвертям раньше не успеет, а свой будильник зовёт в ближайшую минуту: «через минуту» — это не через две
    if (!toTheMinute() && at - nowMs < soonMin() * MIN) at += grain()
    const s = slotAt(at)
    return awake(s.hour) || (whose === 'said' && w.inMinutes <= UP_NOW) ? { ...s, ...rhythm } : { why: 'night', day: s.day, ...rhythm }
  }

  const part = w.part && w.part !== 'ночь' ? w.part : null
  // час уже назван раньше: «в 10» … «завтра утром» — те же десять; «завтра вечером» — уже нет
  const keeps = known.hour !== undefined && (!w.part || (part && known.hour >= PART[part][0] && known.hour <= PART[part][1]))
  const clock = w.hour !== null ? { hour: w.hour, minute: w.minute, loose: w.loose } : keeps ? { hour: known.hour!, minute: known.minute ?? 0, loose: false } : null
  /** «в 5» — пять вечера: в пять утра бот не пишет. «В 7» может быть и утром, и вечером — спросим */
  const pm = (h: number) => (clock?.loose && h < 7 && !known.wake ? h + 12 : h)

  const site = known.forDate && near(known.forDate, wall) ? known.forDate : undefined
  let day = site ?? (w.sure ? (w.day ?? known.day) : undefined)
  if (!site && (!w.sure || (!day && (known.needDay || every === 7)))) {
    // час запоминаем, если он понятен и без дня
    const h = clock ? pm(clock.hour) : part ? FIRST[part] : (w.guess ?? undefined)
    // «летом», сказанное зимой, — дальше, чем бот загадывает: спрашивать день незачем
    if (!w.sure && w.day && daysTo(w.day, wall) > FAR_DAYS) return { why: 'far' }
    const about = !w.sure && w.day && w.day > today ? { near: w.day } : {}
    return { why: 'day', ...(h !== undefined && awake(h) ? { hour: h, minute: clock?.minute ?? 0 } : {}), ...about, ...rhythm }
  }
  if (day && !near(day, wall)) return { why: daysTo(day, wall) < 0 ? 'gone' : 'far' }
  const kept = { ...(day ? { day } : {}), ...rhythm }

  if (!clock) {
    // «после работы» — часов в семь: предложим, но сами за человека не решаем
    if (!w.part) return { why: 'hour', ...(w.guess !== null ? { hour: w.guess, minute: 0 } : {}), ...kept }
    if (!part) return { why: 'night', ...kept }
    if (day && day !== today) return { day, hour: FIRST[part], minute: 0, ...rhythm }
    const next = Math.max(FIRST[part], wall.getUTCHours() + 1)
    if (next <= PART[part][1] && awake(next)) return { day: today, hour: next, minute: 0, ...rhythm }
    return day ? { why: 'gone', ...kept } : { day: plusDays(wall, 1), hour: FIRST[part], minute: 0, ...rhythm }
  }

  let { hour } = clock
  if (clock.loose && (known.asked || (day && day !== today))) hour = pm(hour)
  else if (clock.loose) {
    // «в 7», «в 11» — ближайшие, до которых время ещё не дошло. «В 11», сказанное в полдень, — завтра утром, а не в
    // одиннадцать ночи; сказанное в девять вечера — сегодня
    const at = (known.wake ? [hour, hour + 24] : [hour, hour + 12, hour + 24]).find((h) => wallMs(today, h, clock.minute) > nowMs)!
    const soon = at <= HOUR_MAX || wallMs(today, at, clock.minute) - nowMs <= UP_NOW * MIN
    if (at < 24 && ((awake(at) && soon) || hour < HOUR_MIN || day)) hour = at
    else {
      if (day) return { why: 'gone', ...kept }
      day = plusDays(wall, 1)
      hour = pm(hour)
    }
  }
  // «каждую пятницу в 18», сказанное в пятницу утром, — уже сегодня
  if (every === 7 && day === plusDays(wall, 7) && wallMs(today, hour, clock.minute) > nowMs) day = today
  if (!awake(hour)) return { why: 'night', ...kept }
  const exact = wallMs(day ?? today, hour, clock.minute)
  if (exact <= nowMs && day === today && !every) return { why: 'gone', ...kept }
  const named = exact <= nowMs ? exact + DAY : exact
  // округление не вправе ни увести в ночь, ни отправить в прошлое
  let at = Math.round(named / grain()) * grain()
  if (!awake(new Date(at).getUTCHours())) at -= grain()
  if (at <= nowMs) at += grain()
  return awake(new Date(at).getUTCHours()) ? { ...slotAt(at), ...rhythm } : { why: 'night', ...kept }
}

/**
 * «09:00», «завтра в 10», «в 9 вечера», «15.11 в 18:00» → час, если в этот час звать можно. «10 минут», «через 2 часа»,
 * «после обеда», «в 10 вечера» (ночь) → null
 */
export function hourOf(startTime: string | undefined): number | null {
  const w = readWhen(startTime, new Date(0))
  return w.inMinutes === null && w.hour !== null && inHours(w.hour) ? w.hour : null
}

/** Следующее «часа H» по местному времени строго после `from`, плюс (days − 1) суток */
export function nextAt(hour: number, tz: number, from: number, days = 1, minute = 0): number {
  let at = wallMs(wallKey(wallAt(from, tz)), hour, minute) - tz * MIN
  if (at <= from) at += DAY
  return at + (days - 1) * DAY
}
/** Реже, если не отвечает: 1 → 3 → 7 дней */
export function intervalDays(ignored: number) {
  return ignored >= 7 ? 7 : ignored >= 3 ? 3 : 1
}

/** полночь дня плана по часам человека, мс UTC; 0 — дня нет или он слишком далеко: битая дата не отложит зов на годы */
function planOpens(u: TgUser, now: number): number {
  const wall = wallAt(now, u.tz)
  return u.callFrom && near(u.callFrom, wall) && daysTo(u.callFrom, wall) > 0 ? wallMs(u.callFrom, 0) - u.tz * MIN : 0
}
/**
 * Своё приглашение «раз в день»: не раньше дня плана и не раньше конца паузы (№2: «завтра в 14» звало сегодня). В день, на
 * который о плане договорились отдельно, хватит и того зова: он про тот же шаг
 */
export function nextOwn(u: TgUser, now: number): number | undefined {
  if (u.hour == null || u.stopped || u.quiet) return undefined
  const at = nextAt(u.hour, u.tz, Math.max(now, u.pausedUntil ?? 0, planOpens(u, now) - 1), intervalDays(u.ignored), u.minute)
  const plan = planCall(u)
  return plan && dayAt(momentOf(plan, u), u.tz) === dayAt(at, u.tz) ? at + DAY : at
}
const dayAt = (ms: number, tz: number) => wallKey(wallAt(ms, tz))

// ——— обещанное ———
/** больше человек не заведёт, а запись о нём не распухнет */
export const MAX_CALLS = 30
export const PAUSE = 7 * DAY
/** сколько тема остаётся свежей: пообещал — час, напомнил — три, само дело — сутки */
const FRESH: Record<Topic['how'], number> = { made: HOUR, called: 3 * HOUR, own: 3 * HOUR, deal: DAY }

/** свой день и час этого обещания, мс UTC */
const natural = (c: Call, tz: number) => wallMs(c.day, c.hour, c.minute) - tz * MIN
/**
 * Когда придёт это напоминание: в свой час, а если его накрыла пауза — в тот же час сразу после неё (повторяющееся — в свой
 * следующий раз). О чём попросили уже во время паузы, приходит вовремя: пауза — про то, что было до неё
 */
export function momentOf(c: Call, u: Pick<TgUser, 'tz' | 'pausedUntil'>): number {
  const at = natural(c, u.tz)
  if (!c.held || !u.pausedUntil || at >= u.pausedUntil) return at
  return c.every ? natural(again(c, u.tz, u.pausedUntil - 1), u.tz) : nextAt(c.hour, u.tz, u.pausedUntil - 1, 1, c.minute)
}
/** ближайшее из всего, что бот должен написать сам; null — писать нечего */
export function soonest(u: TgUser): number | null {
  if (u.stopped || u.quiet) return null
  const all = [...(u.promised ?? []).map((c) => momentOf(c, u)), ...(u.next !== undefined ? [u.next] : [])]
  return all.length ? Math.min(...all) : null
}
const later = (day: string, days: number) => plusDays(new Date(`${day}T00:00:00Z`), days)
/** следующий раз: «каждый день», «каждую неделю», а у разового — в тот же час ближайшего дня */
export function again(c: Call, tz: number, now: number): Call {
  let next = c
  while (natural(next, tz) <= now || next.skip?.includes(next.day)) next = { ...next, day: later(next.day, c.every ?? 1) }
  const skip = next.skip?.filter((day) => day > next.day)
  return next.skip ? { ...next, skip: skip?.length ? skip : undefined } : next
}
/** все сроки прошли: «каждый день до пятницы», а уже суббота */
export const over = (c: Call) => Boolean(c.every && c.until && c.day > c.until)
/** напоминание приходит в этот день: разовое — его день, повторяющееся — любой по ритму, начиная с ближайшего */
export const comesOn = (c: Call, day: string) => {
  const days = daysTo(day, new Date(`${c.day}T00:00:00Z`))
  return !c.skip?.includes(day) && (days === 0 || (Boolean(c.every) && days > 0 && days % c.every! === 0 && !(c.until && day > c.until)))
}
/** «на час позже»: то же напоминание со сдвигом от своего времени */
export function shifted(c: Call, minutes: number, tz: number, now: number): Slot | Miss {
  const at = Math.round((wallMs(c.day, c.hour, c.minute) + minutes * MIN) / grain()) * grain()
  const rhythm = { ...(c.every ? { every: c.every } : {}), ...(c.until ? { until: c.until } : {}) }
  if (at - tz * MIN <= now) return { why: 'gone', day: c.day, ...rhythm }
  const s = slotAt(at)
  return inHours(s.hour, 'said') ? { ...s, ...rhythm } : { why: 'night', day: c.day, ...rhythm }
}
/** «завтра не напоминай»: разовое уходит, повторяющееся пропускает только этот день */
export function skipDay(u: TgUser, some: Call[], day: string, now: number) {
  u.promised = u.promised?.flatMap((c) => (!some.includes(c) ? [c] : c.every ? [again({ ...c, skip: [...(c.skip ?? []), day] }, u.tz, now)] : [])).filter((c) => !over(c))
}
/** У человека сменился пояс, он снял паузу или вернулся: что должно было прийти раньше, придёт в ближайший такой час */
export function refit(u: TgUser, now: number) {
  u.promised = u.promised?.map((c) => again(c, u.tz, now)).filter((c) => !over(c))
}
/** «Пауза на неделю»: вернёт, сколько разовых она сдвинула */
export function hold(u: TgUser, now: number): number {
  u.pausedUntil = now + PAUSE
  u.promised = u.promised?.map((c) => ({ ...c, held: true }))
  return (u.promised ?? []).filter((c) => !c.every && momentOf(c, u) !== natural(c, u.tz)).length
}
export function unpause(u: TgUser, now: number) {
  if (!u.pausedUntil) return
  u.pausedUntil = undefined
  u.promised = u.promised?.map((c) => ({ ...c, held: undefined }))
  refit(u, now)
}
/** Человек снова на связи после тишины (прощание, блокировка): разовое, чей день давно прошёл, уже ни к чему */
export function comeBack(u: TgUser, now: number) {
  if (!u.quiet) return
  u.quiet = false
  u.promised = u.promised?.filter((c) => c.every || natural(c, u.tz) > now - DAY)
  refit(u, now)
}

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** обещание из плана сайта о том же деле */
export const fromSite = (c: Call, about: { task: string }) => c.from === 'site' && same(c.task, about.task)
type Point = Pick<Slot, 'day' | 'hour' | 'minute'>
const sameTime = (a: Point, b: Point) => a.day === b.day && a.hour === b.hour && a.minute === b.minute
/** оба придут в один и тот же час: тот же день или день, на который приходится «каждый день», «каждую пятницу» */
const meets = (a: Slot, b: Slot) => a.hour === b.hour && a.minute === b.minute && (a.day === b.day || [a.every, b.every].some((n) => n && daysTo(a.day, new Date(`${b.day}T00:00:00Z`)) % n === 0))
/**
 * «нет, в пятницу в 12» про два часа сразу — одно время, а не два одинаковых. «Перенеси таблетки на 11», когда они каждый день
 * в 9 и сегодня ещё раз в 10, — каждый день в 11, начиная с сегодня
 */
export function distinct(slots: Slot[]): Slot[] {
  const left: Slot[] = []
  for (const s of slots) {
    const i = left.findIndex((x) => meets(x, s))
    if (i < 0) left.push(s)
    else left[i] = { ...(!left[i].every || (s.every && s.every < left[i].every!) ? s : left[i]), day: s.day < left[i].day ? s.day : left[i].day }
  }
  return left
}
/** Записать обещания. Вернёт записанные; пусто — их уже слишком много, прежние на месте */
export function promise(u: TgUser, slots: Slot[], about: Pick<Asking, 'task' | 'step' | 'from' | 'was'>, now: number): Call[] {
  let rest = (u.promised ?? []).filter((c) => !about.was?.includes(c.id))
  // о том же деле договорились заново — это новое время, а не второе напоминание; остальные договорённости в силе (30.12)
  if (about.from === 'site') rest = rest.filter((c) => !fromSite(c, about))
  if (about.from === 'plan') rest = rest.filter((c) => !same(c.step, about.step) || (c.from === 'ask' && c.every))
  const made: Call[] = []
  for (const s of distinct(slots)) {
    rest = rest.filter((c) => !(same(c.step, about.step) && sameTime(c, s)))
    if (rest.length + made.length >= MAX_CALLS) break
    u.lastCall = (u.lastCall ?? 0) + 1
    made.push({
      id: u.lastCall,
      task: about.task,
      step: about.step,
      day: s.day,
      hour: s.hour,
      minute: s.minute,
      ...(s.every ? { every: s.every } : {}),
      ...(s.every && s.until ? { until: s.until } : {}),
      from: about.from,
      made: now,
      // план, молча присланный сайтом, паузу не обходит: её снимает только сам человек
      ...(about.from === 'site' && u.pausedUntil && u.pausedUntil > now ? { held: true } : {}),
    })
  }
  if (!made.length) return made
  u.promised = [...rest, ...made]
  u.topic = { task: about.task, step: about.step, at: now, calls: made.map((c) => c.id), how: 'made' }
  return made
}
/** напоминание о плане, который сейчас главный, а не отдельная просьба */
export const planCall = (u: TgUser) => u.promised?.find((c) => c.from !== 'ask' && !c.every && u.plan && same(c.step, u.plan.firstStep))

/**
 * Час или день в просьбе не названы («напомни завтра оплатить интернет»): ставим привычный час и говорим о нём. Не ответит
 * человек на вопрос — напоминание всё равно придёт. null — сегодня звать уже поздно
 */
export function usual(u: TgUser, now: number, miss: Partial<Miss>, whose?: Whose): Slot | null {
  const wall = wallAt(now, u.tz)
  const today = wallKey(wall)
  const own = miss.hour !== undefined ? { hour: miss.hour, minute: miss.minute ?? 0 } : u.hour != null ? { hour: u.hour, minute: u.minute ?? 0 } : { hour: 10, minute: 0 }
  const rhythm = { ...(miss.every ? { every: miss.every } : {}), ...(miss.until ? { until: miss.until } : {}), ...(miss.once ? { once: true } : {}) }
  if (miss.day === today) {
    // сегодня: в свой час, если он впереди, вечером или хотя бы через час
    const from = Math.ceil((wall.getTime() + HOUR) / QUARTER) * QUARTER
    const at = [wallMs(today, own.hour, own.minute), wallMs(today, FIRST['вечер']), from].find((ms) => ms >= from)!
    const s = slotAt(at)
    return s.day === today && inHours(s.hour, whose) ? { ...s, ...rhythm } : null
  }
  if (miss.day) return { day: miss.day, ...own, ...rhythm }
  // день назван, но непонятно какой («после праздников»): сегодня человек назвал бы прямо
  if (miss.why === 'day' && !miss.every) return { day: miss.near ?? plusDays(wall, 1), ...own, ...rhythm }
  return { day: wallMs(today, own.hour, own.minute) >= wall.getTime() + 2 * HOUR ? today : plusDays(wall, 1), ...own, ...rhythm }
}

export const freshTopic = (u: TgUser, now: number) => (u.topic && now - Math.max(u.topic.at, u.topic.heard ?? 0) < FRESH[u.topic.how] ? u.topic : undefined)
/** Человек впервые откликнулся на то, с чем бот к нему пришёл */
export function hear(u: TgUser, now: number) {
  const t = u.topic
  if (t && (t.how === 'called' || t.how === 'own') && u.lastActive < t.at && now - t.at < DAY) t.heard = now
}
/** О каком деле речь, когда оно не названо: бот только что о нём пообещал или напомнил, или человек за него взялся */
export function subject(u: TgUser, now: number): Asking {
  const topic = freshTopic(u, now)
  const made = topic?.how === 'made' ? (u.promised ?? []).filter((c) => topic.calls?.includes(c.id)) : []
  // только что пообещали, а человек называет другое время — переносим
  if (made.length) return askingOf(made)
  const about: Asking = { task: topic?.task ?? '', step: topic?.step ?? '', from: 'ask' }
  if (!topic?.step || topic.how === 'made' || topic.how === 'deal') return about
  // уже напомнили: «напомни завтра» — в тот же час
  const at = wallAt(topic.at, u.tz)
  return { ...about, hour: at.getUTCHours(), minute: floorMinute(at) }
}
/** минуты, в которые бот правда звонит: рассылка приходит на несколько секунд, а то и минут позже своего времени */
export const floorMinute = (at: Date) => Math.floor((at.getUTCMinutes() * MIN) / grain()) * (grain() / MIN)
export const askingOf = ([c, ...more]: Call[]): Asking => ({
  task: c.task,
  step: c.step,
  from: c.from,
  day: c.day,
  ...(more.length ? {} : { hour: c.hour, minute: c.minute }),
  ...(c.every ? { every: c.every } : {}),
  ...(c.until ? { until: c.until } : {}),
  was: [c, ...more].map((x) => x.id),
})
/** Дело, которым человек занят: о чём только что напомнили, план, разбитое дело. Чтобы «а дальше что?» кот понял без пересказа */
export function dealNow(u: TgUser, now: number): { task: string; step: string; startTime?: string } | null {
  const topic = freshTopic(u, now)
  if (topic?.step && topic.how !== 'own') return { task: topic.task, step: topic.step, ...(u.plan && same(u.plan.firstStep, topic.step) ? { startTime: u.plan.startTime } : {}) }
  if (u.plan) return { task: u.plan.task, step: u.plan.firstStep, startTime: u.plan.startTime }
  return u.task && u.steps?.length ? { task: u.task, step: u.steps[Math.min(u.stepIdx ?? 0, u.steps.length - 1)] } : null
}

const stems = (s: string) => new Set((s.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\d]{3,}/gu) ?? []).map((w) => w.slice(0, w.length > 5 ? 5 : w.length > 3 ? w.length - 1 : 3)))
/** «завтрашнее», «то, что в 10», «вечернее», «каждый день»: подходит ли напоминание под эти слова */
function fits(c: Call, when: string, now: number, tz: number): boolean {
  const w = readWhen(when, wallAt(now, tz))
  if (w.every === 'day' || w.every === 'week' ? c.every !== (w.every === 'day' ? 1 : 7) : w.day && !comesOn(c, w.day)) return false
  if (w.hour !== null) return w.inMinutes !== null || (w.loose ? c.hour % 12 === w.hour % 12 : c.hour === w.hour)
  return !w.part || w.part === 'ночь' || (c.hour >= PART[w.part][0] && c.hour <= PART[w.part][1])
}
/** «перенеси таблетки на час», «перенеси с 10 на 12»: это про то, о чём только что напомнили? */
export function speaksOf(what: string | null, when: string, about: Topic, now: number, tz: number): boolean {
  const said = stems(what ?? '')
  if (what && ![...stems(`${about.step} ${about.task}`)].some((w) => said.has(w))) return false
  const at = wallAt(about.at, tz)
  return !when || fits({ ...about, id: 0, from: 'ask', made: 0, day: wallKey(at), hour: at.getUTCHours(), minute: 0 }, when, now, tz)
}
/** «отмени напоминание про врача», «убери завтрашнее в 10» → какие из обещанных подходят под эти слова */
export function findCalls(u: TgUser, what: string | null, when: string, now: number): Call[] {
  let left = u.promised ?? []
  if (what) {
    const said = stems(what)
    const hits = left.map((c) => [...stems(`${c.step} ${c.task}`)].filter((w) => said.has(w)).length)
    const best = Math.max(0, ...hits)
    left = best ? left.filter((_, i) => hits[i] === best) : []
  }
  return when ? left.filter((c) => fits(c, when, now, u.tz)) : left
}

// ——— слова ———
/** «а», «а и б», «а, б и в» */
export const list = (all: string[]) => (all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} и ${all.at(-1)}`)
export const clockText = (hour: number, minute = 0) => `${hour}:${String(minute).padStart(2, '0')}`
/** «сегодня», «завтра», «в пятницу», «во вторник», «15 января» */
export function onWhen(day: string, now: number, tz: number): string {
  const name = dayName(day, wallAt(now, tz)) ?? ''
  return name === weekdayOf(day) ? `${name.startsWith('вт') ? 'во' : 'в'} ${name}` : name
}
/** «каждый день», «каждую среду» */
export function everyText(every: 1 | 7, day: string): string {
  if (every === 1) return 'каждый день'
  const name = weekdayOf(day)
  return `кажд${/[уи]$/.test(name) ? 'ую' : name.startsWith('воскр') ? 'ое' : 'ый'} ${name}`
}
const OF_WEEKDAY = ['воскресенья', 'понедельника', 'вторника', 'среды', 'четверга', 'пятницы', 'субботы']
/** «до пятницы», «до 5 января», «до завтра» */
export function tillText(day: string, now: number, tz: number): string {
  const name = dayName(day, wallAt(now, tz)) ?? ''
  return `до ${name === weekdayOf(day) ? OF_WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()] : name}`
}
