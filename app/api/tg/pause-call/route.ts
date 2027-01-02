import { siteOf } from '@/lib/tg/address'
import { callingDeps } from '@/lib/tg/calling'
import { callBack, CallBody } from '@/lib/tg/pause'
import { verifyQStash } from '@/lib/tg/qstash'

export const dynamic = 'force-dynamic'

/** Через 10 минут паузы QStash зовёт сюда: бот пишет «Продолжим?». Без подписи QStash — 401 */
export async function POST(req: Request) {
  const body = await req.text()
  const site = siteOf(req)
  if (!verifyQStash(req.headers.get('upstash-signature'), body, { url: `${site}/api/tg/pause-call` })) return new Response(null, { status: 401 })
  const call = CallBody.safeParse(JSON.parse(body))
  if (!call.success) return new Response(null, { status: 400 })
  // не дошло (бота заблокировали) — не повторяем: зов о паузе через час уже ни к чему
  await callBack(await callingDeps(site), call.data)
  return Response.json({ ok: true })
}
