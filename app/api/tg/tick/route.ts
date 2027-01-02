import { siteOf } from '@/lib/tg/address'
import { answerBell } from '@/lib/tg/bell'
import { tick } from '@/lib/tg/bot'
import { callingDeps } from '@/lib/tg/calling'
import { bellNow, bellOf } from '@/lib/tg/clock'
import { verifyQStash } from '@/lib/tg/qstash'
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
    const bell = bellOf(JSON.parse(body))
    const deps = await callingDeps(site, bellNow(bell))
    // памяти нет прямо сейчас: звонок вернётся в очередь и придёт ещё раз
    if (!deps.keeps) return Response.json({ sent: 0 }, { status: 503 })
    return Response.json({ sent: await answerBell(deps, bell) })
  }
  // подпись годится только для этого адреса: вызов, подписанный для другого получателя того же аккаунта, не пройдёт
  if (!verifyQStash(req.headers.get('upstash-signature'), body, { url: `${site}/api/tg/tick` })) return new Response(null, { status: 401 })
  return Response.json({ sent: await tick(await callingDeps(site)) })
}
