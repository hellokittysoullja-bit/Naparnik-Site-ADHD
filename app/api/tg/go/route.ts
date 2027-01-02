import { stepHref } from '@/lib/break-task'
import { siteOf } from '@/lib/tg/address'
import { onGo } from '@/lib/tg/bot'
import { callingDeps } from '@/lib/tg/calling'
import { sameSecret, sign } from '@/lib/tg/telegram'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Кнопка «Сесть рядом» в боте ведёт сюда: отмечаем, что человек откликнулся (бот снова пишет раз в день, а не реже),
 * и сразу перекидываем на сессию с его шагом. Подпись — чтобы чужая ссылка не «оживляла» чужой профиль.
 */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const chat = Number(url.searchParams.get('c'))
  const step = (url.searchParams.get('s') ?? '').trim()
  const site = siteOf(req)
  const signed = Number.isSafeInteger(chat) && sameSecret(url.searchParams.get('t'), sign(String(chat)))
  const target = signed
    ? await callingDeps(site)
        .then((deps) => onGo(deps, chat, step))
        .catch(() => `${site}/app/session`)
    : site + stepHref(step)
  return Response.redirect(target, 302)
}
