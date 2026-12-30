/**
 * Что было дальше на финале (29.12): следующий шаг и идущий перерыв. Раньше они жили только на экране: обновил страницу или
 * заглянул в «Мир» — и Фокус встречал пустым полем. Лежит на устройстве сутки; стирается при старте и «На сегодня всё».
 */
export type NextUp = {
  /** следующий шаг; null — дело закончено, но перерыв ещё идёт */
  step: string | null
  minutes: number
  /** перед шагом — только ждать («Дождаться ответа»): кнопка зовёт на него, «когда дождёшься» */
  wait?: string
  /** номер дела в «Делах» */
  deal?: string
  /** перерыв идёт до этого момента (Unix ms) */
  breakEnd?: number
  at: number
}

const KEY = 'naparnik:nextUp'
const TTL_MS = 24 * 60 * 60 * 1000
export const BREAK_MS = 5 * 60 * 1000

/** запись проверяется целиком: битая, чужая или вчерашняя — её просто нет */
export function parseNextUp(raw: unknown, now = Date.now()): NextUp | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (!num(o.at) || now - o.at > TTL_MS || o.at - now > 60_000) return null
  const step = typeof o.step === 'string' && o.step.trim() ? o.step : null
  if (!num(o.minutes) || o.minutes < 1 || o.minutes > 60) return null
  const breakEnd = num(o.breakEnd) && o.breakEnd > now && o.breakEnd - now <= BREAK_MS ? o.breakEnd : undefined
  if (!step && !breakEnd) return null
  return { step, minutes: o.minutes, at: o.at, ...(typeof o.deal === 'string' ? { deal: o.deal } : {}), ...(step && typeof o.wait === 'string' && o.wait.trim() ? { wait: o.wait } : {}), ...(breakEnd ? { breakEnd } : {}) }
}

export function readNextUp(): NextUp | null {
  try {
    return parseNextUp(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return null
  }
}

export function saveNextUp(next: Omit<NextUp, 'at'> | null): void {
  try {
    if (next && (next.step || next.breakEnd)) window.localStorage.setItem(KEY, JSON.stringify({ ...next, at: Date.now() }))
    else window.localStorage.removeItem(KEY)
  } catch {
    /* хранилище закрыто — останется только экран */
  }
}
