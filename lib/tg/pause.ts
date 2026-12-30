import { z } from 'zod'
import { settled, withChatLock, type Deps } from './bot'
import { userOf } from './site'
import type { Store } from './store'
import { botToken } from './telegram'
import { verifyInitData } from './webapp'

/**
 * Напоминание о паузе в Фокусе (владелец 29.12): человек поставил таймер на паузу, через 10 минут бот зовёт обратно.
 * Одно отложенное письмо самому себе через QStash: рассылка раз в 15 минут для этого слишком груба. Продолжил раньше —
 * письмо снимается по номеру. Дело и шаг никуда не уходят: в письме только номер чата.
 */
export const PAUSE_CALL_S = 600
export const PAUSE_TEXT = 'Пауза уже 10 минут. Таймер стоит, твоё место держу. Продолжим?'
/** так бот назовёт это, если в ответ попросят «через полчаса» */
const PAUSED = 'Вернуться к таймеру в Фокусе'

export const PauseBody = z.object({
  /** номер напоминания, которое снять; без него — поставить новое */
  drop: z.string().regex(/^[\w-]{1,200}$/).optional(),
  initData: z.string().max(4096).optional(),
  token: z.string().max(200).optional(),
})
export const CallBody = z.object({ chat: z.number().int().positive(), app: z.boolean() })
export type Call = z.infer<typeof CallBody>

/** Кого звать: в мини-аппе — из подписи Telegram, на сайте — чат, с которым связан этот браузер. «Стоп» в боте уважаем */
export async function whoPaused(store: Store, body: z.infer<typeof PauseBody>, now = Date.now()): Promise<Call | null> {
  const bot = botToken()
  if (!bot) return null
  const user = body.initData ? verifyInitData(body.initData, bot, now) : null
  if (user) return (await store.getUser(user.id))?.stopped ? null : { chat: user.id, app: true }
  const u = await userOf(store, body.token)
  return u && !u.stopped ? { chat: u.id, app: false } : null
}

/** Прошло 10 минут: зовём обратно. Ответ «через полчаса», «попозже» — про эту паузу, и бот помнит, о чём спросил */
export async function callBack(d: Deps, call: Call): Promise<void> {
  await withChatLock(d, call.chat, async () => {
    const u = await d.store.getUser(call.chat)
    // «Стоп» могли нажать уже во время паузы
    if (u?.stopped || !(await d.send('sendMessage', pauseMessage(call, d.site))) || !u) return
    settled(u)
    u.topic = { task: PAUSED, step: PAUSED, at: d.now(), how: 'called' }
    await d.store.saveUser(u)
  })
}

/** Сообщение бота. Кнопка — только для мини-аппа: у сайта сессия лежит в своём браузере, а не в Telegram */
export function pauseMessage(call: Call, site: string) {
  return {
    chat_id: call.chat,
    text: PAUSE_TEXT,
    ...(call.app ? { reply_markup: { inline_keyboard: [[{ text: 'Продолжить', web_app: { url: `${site}/app/session` } }]] } } : {}),
  }
}
