/**
 * Связка сайта с ботом в Telegram, сторона браузера (сервер — lib/tg/link.ts, lib/tg/site.ts). Жетон устройства
 * лежит в localStorage: по нему сайт передаёт боту план и узнаёт, придёт ли напоминание. Без бота или без жетона
 * всё здесь молча ничего не делает: сайт от бота не зависит.
 *
 * Файл попадает в общий код страниц (его зовёт lib/memory.ts при сохранении плана), поэтому почти без зависимостей.
 */
import { startOf } from '@/lib/break-task'
import { peekPlans } from '@/lib/memory'
import { dayKey } from '@/lib/plan-when'
import { post } from '@/lib/post'
import { inTelegram } from '@/lib/tg-webapp'

const KEY = 'naparnik:tg'

export type TgState = {
  /** бот есть и умеет напоминать (сервер ответил) */
  available: boolean
  /** этот браузер связан с чатом */
  linked: boolean
  /** напоминания в боте включены и час выбран */
  active: boolean
}

type Stored = { token?: string; state?: TgState; at?: number }

const OFF: TgState = { available: false, linked: false, active: false }
const FRESH_MS = 5 * 60_000

export function read(): Stored {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Stored
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function write(s: Stored) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s))
    window.dispatchEvent(new CustomEvent('naparnik:tg'))
  } catch {
    /* без хранилища привязка просто не запомнится */
  }
}

/** Последнее известное состояние без сети (для первого кадра и для тела запроса к коту) */
export function peekTgState(): TgState {
  if (typeof window === 'undefined') return OFF
  return read().state ?? OFF
}

/**
 * Бот позовёт этого человека, даже если сайт закрыт (№165). Обещать «напишу» и «напомню» можно только тогда: без привязки, без
 * памяти бота или расписания первым кот не напишет
 */
export const botCalls = (): boolean => {
  const s = peekTgState()
  return s.available && (s.linked || inTelegram())
}
/** узнать это заранее, если звать есть кого: к паузе ответ уже есть */
export const warmTgState = () => void ((inTelegram() || read().token) && refreshTgState())

/** смещение от UTC в минутах, как у бота (Москва = 180) */
const tz = () => -new Date().getTimezoneOffset()

/** Спросить сервер, есть ли бот и связан ли этот браузер. force — не смотреть на давность прошлого ответа */
let inFlight: Promise<TgState> | null = null

export function refreshTgState(force = false): Promise<TgState> {
  const s = read()
  if (!force && s.state && s.at && Date.now() - s.at < FRESH_MS) return Promise.resolve(s.state)
  // один запрос на всех, кто спросил одновременно (несколько карточек плана, возврат на вкладку)
  inFlight ??= (async () => {
    try {
      const r = await post<{ available?: boolean; linked?: boolean; active?: boolean }>('/api/tg/status', { token: s.token })
      // сеть не ответила — оставляем прежнее знание: кот не должен перестать обещать из-за одного сбоя
      if (!r) return s.state ?? OFF
      const state: TgState = { available: r.available === true, linked: r.linked === true, active: r.active === true }
      write({ ...read(), state, at: Date.now() })
      if (state.linked && !s.state?.linked) void tellPlans()
      return state
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

/** forDate — на какой день лёг план (ГГГГ-ММ-ДД, по часам человека): без него «завтра в 14» днём звало сегодня же (№2) */
export type PlanForBot = { task?: string; firstStep?: string; startTime?: string; forDate?: string }

/** Боту — начало длинных слов: целиком план не поместился бы в запрос, и напоминание не поставилось бы вовсе */
const forBot = (p: PlanForBot) => ({ ...p, ...(p.task ? { task: startOf(p.task) } : {}), ...(p.firstStep ? { firstStep: startOf(p.firstStep) } : {}), tz: tz() })

/** Начать привязку: адрес бота с одноразовым кодом. null — бота нет */
export async function beginTgLink(plan: PlanForBot = {}): Promise<string | null> {
  const r = await post<{ url?: string | null; token?: string }>('/api/tg/link', { plan: forBot(plan), token: read().token })
  if (!r?.url || !r.token) return null
  // состояние станет «связан», когда человек откроет бота: проверим при возвращении на вкладку
  write({ ...read(), token: r.token, at: 0 })
  return r.url
}

/**
 * Сайт сохранил план: если браузер связан с ботом, бот позовёт на первый шаг. Сбой сети молча игнорируется, а ответ
 * сервера правит знание сайта: чат отвязали или напоминания выключены — строка «Напомню в Telegram» и обещание кота
 * исчезают сразу, а не через пять минут.
 */
/**
 * Мини-апп в Telegram: связать без перехода в чат — сервер узнаёт человека по подписанным данным запуска.
 * Возвращает новое состояние; null — не вышло (бота нет, подпись устарела), тогда кнопка ведёт по ссылке, как на сайте.
 */
export async function linkTgInApp(initData: string, plan: PlanForBot = {}): Promise<TgState | null> {
  const r = await post<{ token?: string; linked?: boolean; active?: boolean }>('/api/tg/webapp-link', { initData, plan: forBot(plan), token: read().token })
  if (!r?.token || r.linked !== true) return null
  const state: TgState = { available: true, linked: true, active: r.active === true }
  write({ token: r.token, state, at: Date.now() })
  void tellPlans()
  return state
}

/** Только что связались: о договорённостях, сделанных раньше, бот не знает. Ближайшая — последней: её он считает главной */
async function tellPlans() {
  const today = dayKey()
  for (const p of peekPlans().filter((x) => x.forDate >= today).reverse()) await pushPlanToTg(p)
}

export async function pushPlanToTg(plan: PlanForBot): Promise<void> {
  const s = read()
  if (!s.token || !s.state?.linked) return
  const r = await post<{ ok?: boolean; linked?: boolean; active?: boolean }>('/api/tg/plan', { token: s.token, plan: forBot(plan) })
  if (!r || typeof r.linked !== 'boolean') return
  // план не принят ботом (ok: false) — бот остался при старом шаге: «напомню» про этот план было бы неправдой
  write({ ...read(), state: { available: true, linked: r.linked, active: r.linked && r.ok === true && r.active === true }, at: r.ok ? Date.now() : 0 })
}

export async function unlinkTg(): Promise<void> {
  const s = read()
  if (s.token) await post('/api/tg/unlink', { token: s.token })
  write({ state: { ...(s.state ?? OFF), linked: false, active: false }, at: Date.now() })
}
