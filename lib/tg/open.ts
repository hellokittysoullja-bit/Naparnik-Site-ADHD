import { telegramDrawer } from './channel'
import { hostClock } from './clock'
import { ownChat, redisEnv, storeChat } from './config'
import { Notebook, type Trouble } from './notebook'
import { MemoryStore, RedisStore, type Store } from './store'
import { botToken } from './telegram'

/**
 * Какая память у бота сейчас: Upstash, если подключён; нет — своя, в закрытом канале (lib/tg/notebook.ts); нет и её — память
 * процесса: бот отвечает, но ничего не помнит и сам не пишет (persistent: false). why — что мешает своей.
 */
export type Opened = { store: Store; persistent: boolean; why?: Trouble }

const memory = new MemoryStore()

/** одна на весь сервер, сколько бы маршрутов её ни открыли: иначе они перечитывали бы друг за другом один и тот же файл */
const shared = globalThis as unknown as { naparnikBook?: { key: string; book: Notebook } }

/** своя память; за Upstash она не видна, кроме переезда (moving.ts) */
export function ownBook(behind = false): Notebook | null {
  const chat = behind ? storeChat() : ownChat()
  const token = botToken()
  if (chat === null || !token) return null
  const key = `${chat}:${token}`
  if (shared.naparnikBook?.key !== key) shared.naparnikBook = { key, book: new Notebook(telegramDrawer(chat), hostClock()) }
  return shared.naparnikBook.book
}

/** память в канале открывается через сам Telegram: моргнул он — пробуем ещё, иначе сообщение человека пропало бы */
export async function insist<T>(open: () => Promise<T>): Promise<T> {
  for (const pause of [1_000, 4_000]) {
    try {
      return await open()
    } catch {
      await new Promise((r) => setTimeout(r, pause))
    }
  }
  return open()
}

export async function openStore(): Promise<Opened> {
  const redis = redisEnv()
  if (redis) return { store: new RedisStore(redis.url, redis.token), persistent: true }
  const book = ownBook()
  if (!book) return { store: memory, persistent: false }
  const why = await book.open()
  if (why === null) return { store: book, persistent: true }
  // канал закрыли уже на ходу: то, что помним, ещё при нас, но обещать больше ничего нельзя
  return { store: book.loaded ? book : memory, persistent: false, why }
}
