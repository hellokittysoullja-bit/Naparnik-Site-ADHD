import { hostClock } from './clock'
import { storeChat } from './config'
import { moveIn } from './moving'
import type { Trouble } from './notebook'
import { openStore, ownBook } from './open'
import { ensureSchedule } from './qstash'
import { canCall } from './ready'
import type { RedisStore } from './store'
import { tgCall } from './telegram'

/**
 * Память и будильник на странице подключения (/api/tg/setup): завести, проверить по-настоящему и сказать обычными словами, что
 * работает, а чего не хватает. Страницу читает владелец с телефона, поэтому без терминов и с одним следующим шагом.
 */
type Report = { lines: string[]; keeps: boolean; calls: boolean }

export async function upstash(site: string): Promise<Report> {
  const { store } = await openStore()
  const lines = ['✅ Память бота (Upstash Redis) подключена.']
  // до этого память лежала в канале: люди переезжают вместе с обещанным
  const book = ownBook(true)
  if (book && (await book.open()) === null) {
    const people = await moveIn(store as RedisStore, book)
    if (people !== null) lines.push(`✅ Из канала переехали все, кого бот помнил: ${people}. Канал больше не нужен, его можно удалить.`)
  }
  const schedule = await ensureSchedule(`${site}/api/tg/tick`)
  lines.push(
    schedule === 'ok'
      ? '✅ Напоминания по расписанию включены (QStash, каждые 15 минут).'
      : schedule === 'no-token'
        ? '⚠️ Напоминания не включены: подключи Upstash QStash в Vercel → Storage и открой эту ссылку ещё раз.'
        : '❌ QStash не принял расписание: смотри логи Vercel.',
  )
  return { lines, keeps: true, calls: schedule === 'ok' && (await canCall()) }
}

const steps = (bot: string) => [
  '⚠️ Памяти пока нет: бот отвечает, но не помнит, кому и когда напомнить. Это бесплатно и занимает пару минут:',
  '   1. Создай в Telegram новый канал и выбери «Частный».',
  `   2. Добавь в него бота @${bot} администратором. Права оставь как есть.`,
  '   3. Бот сам напишет там номер канала. Скопируй его. Молчит минуту? Убери бота из канала и добавь снова.',
  '   4. Vercel → Settings → Environment Variables → добавь TG_STORE_CHAT_ID с этим номером и сделай Redeploy.',
  '   5. Открой эту ссылку ещё раз.',
]

const WHY: Record<Trouble, (bot: string) => string> = {
  closed: (bot) => `❌ Канал с памятью не открывается: бота @${bot} там нет или он не администратор. Добавь его администратором и открой эту ссылку ещё раз.`,
  public: () => '❌ Этот канал открытый, а память людей должна лежать в закрытом. Сделай канал частным или создай новый и открой эту ссылку ещё раз.',
  locked: () =>
    '❌ Файл памяти закрыт прежним ключом: у бота сменили токен. В Vercel → Settings → Environment Variables добавь TELEGRAM_BOT_TOKEN_PREV со старым токеном, сделай Redeploy и открой эту ссылку ещё раз. Сам файл цел, бот его не трогает.',
  broken: () => '❌ Файл памяти в канале повреждён. Открепи верхнее закреплённое сообщение бота: под ним лежит запасная копия, не старше суток. Потом открой эту ссылку ещё раз.',
  newer: () => '❌ Файл памяти записан более новой версией сайта, чем эта. Верни в Vercel последнюю сборку: старая файл не трогает.',
  empty: () => '❌ В канале нет файла памяти, и завести его не вышло. Открой эту ссылку ещё раз через минуту.',
}

/** сколько ждём, пока будильник прозвенит на пробу */
const RING_MS = 20_000
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Rights = { status: string; can_post_messages?: boolean; can_edit_messages?: boolean }

export async function own(me: { id: number; username: string }): Promise<Report> {
  const book = ownBook()
  if (!book) {
    const lines = process.env.TG_STORE_CHAT_ID?.trim()
      ? ['❌ TG_STORE_CHAT_ID в Vercel не похож на номер канала. Нужен номер вида -1001234567890 (его пишет сам бот, когда его добавляют в канал) или ссылка на любую запись канала.']
      : steps(me.username)
    return { lines, keeps: false, calls: false }
  }
  const bad = (line: string): Report => ({ lines: [line], keeps: false, calls: false })
  const rights = await tgCall<Rights>('getChatMember', { chat_id: storeChat(), user_id: me.id })
  if (rights.ok && rights.result.status === 'administrator' && !(rights.result.can_post_messages && rights.result.can_edit_messages))
    return bad('❌ Боту в канале не хватает прав. Открой канал → Администраторы → бот и включи публикацию и изменение сообщений, потом открой эту ссылку ещё раз.')
  try {
    const why = (await book.open()) === null ? null : await book.create()
    if (why) return bad(WHY[why](me.username))
  } catch (e) {
    console.error('[tg] память', e instanceof Error ? e.message : e)
    return bad('❌ Telegram сейчас не отвечает, память не открылась. Открой эту ссылку ещё раз через минуту.')
  }
  const people = Object.keys((await book.everything()).users).length
  const lines = [`✅ Память бота открыта: это закреплённый файл в твоём закрытом канале. Помнит людей: ${people}.`]
  const clock = hostClock()
  if (!clock) return { lines: [...lines, '⚠️ Будильник работает только на Vercel: здесь напоминания не приходят.'], keeps: true, calls: false }
  const asked = await book.askClock(0)
  for (const until = Date.now() + RING_MS; asked && Date.now() < until; await nap(1_600)) {
    if (await book.clockWorks()) return { lines: [...lines, '✅ Будильник работает: бот напишет в ту самую минуту.'], keeps: true, calls: true }
  }
  lines.push(
    asked
      ? '⚠️ Будильник заведён, но ещё ни разу не прозвенел. Открой эту ссылку через минуту: если строка не сменится, пришли снимок этой страницы тому, кто делает сайт.'
      : `❌ Vercel не принял будильник${clock.trouble ? ` (${clock.trouble})` : ''}. Открой эту ссылку ещё раз через минуту.`,
  )
  return { lines, keeps: true, calls: false }
}
