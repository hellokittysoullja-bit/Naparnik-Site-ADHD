import { siteOf } from '@/lib/tg/address'
import { verifyQStash } from '@/lib/tg/qstash'
import { ringing } from '@/lib/tg/round'
import { bellSecret, sameSecret } from '@/lib/tg/telegram'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Разослать напоминания тем, у кого подошёл час. Зовут двое: свой будильник (app/api/tg/bell, по секрету из токена) — ровно в
 * назначенную минуту, и QStash — раз в 15 минут, с подписью. Всем остальным — 401.
 */
export async function POST(req: Request) {
  const body = await req.text()
  const site = siteOf(req)
  if (sameSecret(req.headers.get('x-naparnik-bell'), bellSecret())) {
    // памяти нет прямо сейчас: письмо вернётся в очередь и придёт ещё раз
    const ok = await ringing(JSON.parse(body), site)
    return Response.json({ ok }, { status: ok ? 200 : 503 })
  }
  // подпись годится только для этого адреса: вызов, подписанный для другого получателя того же аккаунта, не пройдёт
  if (!verifyQStash(req.headers.get('upstash-signature'), body, { url: `${site}/api/tg/tick` })) return new Response(null, { status: 401 })
  const [{ tick }, { callingDeps }] = await Promise.all([import('@/lib/tg/bot'), import('@/lib/tg/calling')])
  return Response.json({ sent: await tick(await callingDeps(site)) })
}
