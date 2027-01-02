import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { siteOf } from '@/lib/tg/address'
import { Notebook } from '@/lib/tg/notebook'
import { openStore } from '@/lib/tg/open'
import { PAUSE_CALL_S, PauseBody, whoPaused } from '@/lib/tg/pause'
import { cancelDelayed, publishDelayed } from '@/lib/tg/qstash'

/** Пауза в Фокусе: поставить напоминание бота через 10 минут или снять его. note: null — напомнить бот не сможет */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'tg-pause', 20)
  const parsed = PauseBody.safeParse(await readJsonBody(req, 8 * 1024))
  if (!parsed.success) return Response.json({ note: null }, { status: 400 })
  const headers = { 'Cache-Control': 'no-store' }
  const { store, persistent } = await openStore()
  const call = await whoPaused(store, parsed.data)
  if (!call) return Response.json({ note: null }, { headers })
  // будильник тот же, что у напоминаний: свой, а с Upstash — QStash
  const own = store instanceof Notebook ? store : null
  const { drop } = parsed.data
  if (drop) {
    await (own ? own.dropPause(drop) : cancelDelayed(drop))
    return Response.json({ note: null }, { headers })
  }
  if (own) return Response.json({ note: persistent ? await own.pause(call, PAUSE_CALL_S * 1000) : null }, { headers })
  const note = await publishDelayed(`${siteOf(req)}/api/tg/pause-call`, call, PAUSE_CALL_S)
  return Response.json({ note }, { headers })
})
