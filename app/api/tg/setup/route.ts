import { rateLimit } from '@/lib/api-guard'
import { canCall, idleCommands } from '@/lib/tg/ready'
import { getStore } from '@/lib/tg/store'
import { ensureSchedule } from '@/lib/tg/qstash'
import { botToken, tg, webhookSecret } from '@/lib/tg/telegram'
import { fixedSite } from '@/lib/tg/deps'

export const dynamic = 'force-dynamic'

/** надпись на кнопке мини-аппа слева от поля ввода */
const MINI_APP_TEXT = 'Напарник'

const COMMANDS = [
  { command: 'break', description: '🐾 Разбить задачу на микрошаги' },
  { command: 'step', description: 'Новый шаг на 2 минуты' },
  { command: 'remind', description: 'Когда звать' },
  { command: 'tone', description: 'Как мне говорить' },
  { command: 'time', description: 'Твой часовой пояс' },
  { command: 'pause', description: 'Пауза на неделю' },
  { command: 'stop', description: 'Без напоминаний' },
  { command: 'forget', description: 'Стереть всё обо мне' },
  { command: 'help', description: 'Что я умею' },
]

/**
 * Подключение бота одним открытием ссылки: говорим Telegram, куда пересылать сообщения (вебхук на этот же сайт),
 * ставим меню команд и расписание напоминаний. Ключ не нужен, потому что чужой вызов ничего не меняет: адрес вебхука
 * берётся из окружения (прод-домен проекта), а не из запроса, и маршрут работает только на боевом окружении. Открыть
 * его на превью или на старом адресе сборки нельзя: иначе любой, кто знает такой адрес, увёл бы бота с боевого сайта.
 * Очередь сообщений при повторном вызове не сбрасывается.
 */
export async function GET(req: Request) {
  try {
    rateLimit(req, 'tg-setup', 5)
  } catch (r) {
    return r as Response
  }
  const lines: string[] = []
  if (!botToken()) {
    return text('Нет токена бота. В Vercel → Settings → Environment Variables добавь TELEGRAM_BOT_TOKEN и сделай Redeploy.')
  }
  const env = process.env.VERCEL_ENV
  if (env && env !== 'production') {
    return text('Это пробная сборка (превью). Бот подключается только с боевого сайта: открой ту же ссылку на основном адресе.')
  }
  const site = fixedSite() ?? (env ? null : new URL(req.url).origin)
  if (!site) {
    return text('Не знаю адрес сайта. В Vercel → Settings → Environment Variables добавь NEXT_PUBLIC_SITE_URL (например, https://adhd-naparnik.vercel.app) и сделай Redeploy.')
  }
  const me = await tg<{ username: string }>('getMe', {})
  if (!me) return text('Telegram не принял токен. Проверь, что TELEGRAM_BOT_TOKEN скопирован целиком, и сделай Redeploy.')
  const hook = await tg('setWebhook', {
    url: `${site}/api/tg`,
    secret_token: webhookSecret(),
    allowed_updates: ['message', 'callback_query'],
  })
  const { persistent } = getStore()
  // в меню только то, что бот сейчас правда умеет (lib/tg/ready.ts); подключили память и расписание — открыть ссылку ещё раз
  const idle = idleCommands(canCall(), persistent)
  await tg('setMyCommands', { commands: COMMANDS.filter((c) => !idle.includes(c.command)) })
  // кнопка слева от поля ввода во всех чатах бота открывает сайт целиком как мини-апп (21.11)
  const menu = await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: MINI_APP_TEXT, web_app: { url: `${site}/` } } })
  lines.push(hook ? `✅ Бот @${me.username} подключён: отвечает на сообщения.` : '❌ Не удалось подключить вебхук — смотри логи Vercel.')
  lines.push(menu ? `✅ Кнопка «${MINI_APP_TEXT}» в боте открывает сайт как мини-апп.` : '❌ Telegram не принял кнопку мини-аппа — смотри логи Vercel.')
  lines.push(
    persistent
      ? '✅ Память бота (Upstash Redis) подключена.'
      : '⚠️ Памяти нет: бот отвечает, но не помнит время напоминаний. Подключи Upstash Redis в Vercel → Storage.',
  )
  const schedule = await ensureSchedule(`${site}/api/tg/tick`)
  lines.push(
    schedule === 'ok'
      ? '✅ Напоминания по расписанию включены (QStash, каждые 15 минут).'
      : schedule === 'no-token'
        ? '⚠️ Напоминания не включены: подключи Upstash QStash в Vercel → Storage и открой эту ссылку ещё раз.'
        : '❌ QStash не принял расписание — смотри логи Vercel.',
  )
  lines.push(`\nОткрой бота: https://t.me/${me.username}`)
  return text(lines.join('\n'))
}

function text(body: string) {
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
