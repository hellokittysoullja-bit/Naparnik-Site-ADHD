import { z } from 'zod'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { openStore } from '@/lib/tg/open'
import { canCall } from '@/lib/tg/ready'
import { linkStatus } from '@/lib/tg/site'

/** Связан ли этот браузер с чатом бота и придёт ли напоминание. Жетон — в теле, не в адресе: адреса попадают в журналы */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const Body = z.object({ token: z.string().optional() })

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'tg-status', 20)
  const parsed = Body.safeParse(await readJsonBody(req, 1024))
  if (!parsed.success) return Response.json({ linked: false }, { status: 400 })
  // бот «есть», только когда он правда напишет первым: токен, память и будильник (lib/tg/ready.ts)
  const available = await canCall()
  const status = available ? await linkStatus((await openStore()).store, parsed.data.token) : { linked: false as const }
  return Response.json({ available, ...status }, { headers: { 'Cache-Control': 'no-store' } })
})
