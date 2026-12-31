import { think, warm } from './think'
import type { Ask, Reply } from './types'

/**
 * Вход в мозг кота, один на всех: телефон без сети (lib/pocket-base.worker.ts), сервер без нейросети (app/api/talk) и бот
 * (lib/tg/bot.ts). Пустые слова — просто разбудить: полки и словари соберутся, пока человек пишет
 */
export function talkReply(ask: Ask): Reply | null {
  if (ask.said.trim()) return think(ask)
  warm()
  return null
}
