import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { siteOf } from '@/lib/tg/deps'
import { PAUSE_CALL_S, PauseBody, whoPaused } from '@/lib/tg/pause'
import { cancelDelayed, publishDelayed } from '@/lib/tg/qstash'
import { getStore } from '@/lib/tg/store'

/** Пауза в Фокусе: поставить напоминание бота через 10 минут или снять его. note: null — напомнить бот не сможет */
export const dynamic = 'force-dynamic'

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'tg-pause', 20)
  const parsed = PauseBody.safeParse(await readJsonBody(req, 8 * 1024))
  if (!parsed.success) return Response.json({ note: null }, { status: 400 })
  const headers = { 'Cache-Control': 'no-store' }
  const call = await whoPaused(getStore().store, parsed.data)
  if (!call) return Response.json({ note: null }, { headers })
  if (parsed.data.drop) {
    await cancelDelayed(parsed.data.drop)
    return Response.json({ note: null }, { headers })
  }
  const note = await publishDelayed(`${siteOf(req)}/api/tg/pause-call`, call, PAUSE_CALL_S)
  return Response.json({ note }, { headers })
})
