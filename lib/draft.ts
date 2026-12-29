/**
 * Черновики полей (29.12, №34, 57): человек набрал текст и отвлёкся — заглянул на другой экран, свернул, закрыл мини-апп.
 * Набранное ждёт на месте. Живут сутки и только на телефоне: это недописанные слова, а не память (ключ не `naparnik:…`,
 * поэтому ни в облако Telegram, ни в сейф, ни в промпт кота не попадает). Одно решение на все поля: Дом, Фокус,
 * «Вывали всё», переписка, правка дела, «Мысль». Отправил или отменил — clearDraft; «Забудь всё» стирает все.
 */
import { startOf } from './break-task'

const PREFIX = 'naparnik-draft:'
const MAX = 40_000
const LIVES_MS = 24 * 60 * 60 * 1000

export function readDraft(key: string): string {
  try {
    const d = JSON.parse(window.localStorage.getItem(PREFIX + key) ?? 'null') as { text?: unknown; at?: unknown } | null
    return d && typeof d.text === 'string' && typeof d.at === 'number' && Date.now() - d.at < LIVES_MS ? d.text : ''
  } catch {
    return ''
  }
}

export function saveDraft(key: string, text: string): void {
  try {
    if (text.trim()) window.localStorage.setItem(PREFIX + key, JSON.stringify({ text: startOf(text, MAX), at: Date.now() }))
    else window.localStorage.removeItem(PREFIX + key)
  } catch {
    /* хранилище закрыто — черновика просто не будет */
  }
}

export const clearDraft = (key: string): void => saveDraft(key, '')

export function clearAllDrafts(): void {
  try {
    for (const k of Object.keys(window.localStorage)) if (k.startsWith(PREFIX)) window.localStorage.removeItem(k)
  } catch {
    /* нечего чистить */
  }
}
