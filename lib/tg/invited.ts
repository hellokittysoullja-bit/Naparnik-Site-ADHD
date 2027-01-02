import { redisEnv, storeChat } from './config'
import { tg } from './telegram'

/** Telegram сообщает, что права бота в чате изменились (my_chat_member) */
export type Invite = { chat: { id: number; type: string; username?: string }; new_chat_member?: { status: string } }

/** владелец, бот и, может быть, второй телефон владельца: больше людей — это не хранилище, а чей-то канал */
const ALONE = 3

/**
 * Бота добавили администратором в пустой закрытый канал, а памяти у него ещё нет: он сам пишет туда номер канала и что с ним
 * сделать (узнать номер закрытого канала в самом Telegram негде). В открытый канал и в канал с подписчиками не пишет ничего.
 */
export async function invited(m: Invite, site: string): Promise<boolean> {
  if (m.chat?.type !== 'channel' || m.chat.username || m.new_chat_member?.status !== 'administrator') return false
  if (redisEnv() || storeChat() !== null) return false
  const people = await tg<number>('getChatMemberCount', { chat_id: m.chat.id })
  if (people === null || people > ALONE) return false
  return Boolean(
    await tg('sendMessage', {
      chat_id: m.chat.id,
      parse_mode: 'HTML',
      disable_notification: true,
      text: [
        'Я на месте. Номер этого канала (нажми, и он скопируется):',
        `<code>${m.chat.id}</code>`,
        '',
        'Что дальше:',
        '1. Vercel → Settings → Environment Variables → добавь TG_STORE_CHAT_ID, значение: этот номер.',
        '2. Там же Deployments → верхняя сборка → Redeploy.',
        `3. Когда сайт обновится, открой ${site}/api/tg/setup`,
        '',
        'Больше сюда ничего писать не нужно: здесь будут лежать два моих зашифрованных файла.',
      ].join('\n'),
    }),
  )
}
