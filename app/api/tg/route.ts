import { after } from 'next/server'
import { siteOf } from '@/lib/tg/address'
import { catchUp } from '@/lib/tg/bell'
import { handleUpdate, type TgUpdate } from '@/lib/tg/bot'
import { liveDeps } from '@/lib/tg/deps'
import { invited, type Invite } from '@/lib/tg/invited'
import { insist } from '@/lib/tg/open'
import { sameSecret, webhookSecret } from '@/lib/tg/telegram'

export const dynamic = 'force-dynamic'
// ход кота — до 25 с (lib/ai/agents/chat.ts), запасное дробление — ещё до 3 с, плюс хранилище и Telegram
export const maxDuration = 60

/**
 * Вебхук бота: сюда Telegram пересылает каждое сообщение и нажатие кнопки. Чужие запросы отсекаются секретом
 * (выведен из токена, его же /api/tg/setup передал Telegram). Telegram получает 200 сразу, а ответ кота идёт после
 * (after: функция живёт до maxDuration): Telegram не держит соединение по 25 с хода кота, не считает вебхук медленным
 * и не повторяет апдейт. Повторы всё равно отсекает handleUpdate по update_id, а сообщения одного человека идут по
 * очереди через замок чата (lib/tg/store.ts lock).
 */
export async function POST(req: Request) {
  if (!sameSecret(req.headers.get('x-telegram-bot-api-secret-token'), webhookSecret())) {
    return new Response(null, { status: 401 })
  }
  const raw = await req.text().catch(() => '')
  if (!raw || raw.length > 64 * 1024) return new Response(null, { status: 200 })
  let update: TgUpdate & { my_chat_member?: Invite }
  try {
    update = JSON.parse(raw) as TgUpdate
  } catch {
    return new Response(null, { status: 200 })
  }
  const site = siteOf(req)
  after(async () => {
    try {
      // бота добавили в канал: подскажет его номер, если своей памяти ещё нет
      if (update.my_chat_member) return void (await invited(update.my_chat_member, site))
      const deps = await insist(() => liveDeps(site))
      await handleUpdate(update, deps)
      await catchUp(deps)
      // ответ уже у человека, но сервер не засыпает, пока всё не записано
      await deps.store.flush?.()
    } catch (e) {
      console.error('[tg] update', e)
    }
  })
  return new Response(null, { status: 200 })
}
