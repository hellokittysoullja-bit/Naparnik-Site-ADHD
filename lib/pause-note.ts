import { post } from './post'
import { read } from './tg-link'
import { tgInitData } from './tg-webapp'

// Напоминание о паузе в Telegram, сторона браузера (сервер — lib/tg/pause.ts). Фокус грузит этот файл по нажатию на паузу:
// в первый пакет страницы он не входит (e2e/bundle-budget.spec.ts)

/** Кто просит о паузе: в мини-аппе — подпись Telegram, на сайте — жетон связанного чата; иначе звать некому */
function pauseWho() {
  const initData = tgInitData()
  if (initData) return { initData }
  const s = read()
  return s.token && s.state?.linked ? { token: s.token } : null
}

/** Пауза в Фокусе: бот позовёт через 10 минут. Номер напоминания или null — позвать сможет только открытый экран */
export async function askPauseNote(): Promise<string | null> {
  const who = pauseWho()
  return who ? ((await post<{ note?: string | null }>('/api/tg/pause', who))?.note ?? null) : null
}

/** Вернулся раньше — напоминание снимаем */
export async function dropPauseNote(note: string): Promise<void> {
  const who = pauseWho()
  if (who) await post('/api/tg/pause', { ...who, drop: note })
}
