/**
 * Черновики полей (29.12): человек набрал текст, заглянул на другой экран — набранное должно ждать на месте.
 * Живёт до закрытия вкладки (sessionStorage): это недописанные слова, а не память. Одно решение на все поля:
 * Дом, Фокус, «Вывали всё», переписка, правка дела, «Мысль». Отправил или отменил — clearDraft.
 */
const PREFIX = 'naparnik-draft:'
const MAX = 8000

export function readDraft(key: string): string {
  try {
    const v = window.sessionStorage.getItem(PREFIX + key)
    return typeof v === 'string' ? v.slice(0, MAX) : ''
  } catch {
    return ''
  }
}

export function saveDraft(key: string, text: string): void {
  try {
    if (text.trim()) window.sessionStorage.setItem(PREFIX + key, text.slice(0, MAX))
    else window.sessionStorage.removeItem(PREFIX + key)
  } catch {
    /* хранилище закрыто — черновика просто не будет */
  }
}

export const clearDraft = (key: string): void => saveDraft(key, '')
