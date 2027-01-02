import { z } from 'zod'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { siteOf } from '@/lib/tg/address'
import { callingDeps } from '@/lib/tg/calling'
import { canCall } from '@/lib/tg/ready'
import { PlanSchema, linkWebApp } from '@/lib/tg/site'
import { botToken } from '@/lib/tg/telegram'
import { verifyInitData } from '@/lib/tg/webapp'

/**
 * «Напоминать в Telegram» внутри мини-аппа: одно касание, без перехода в чат. Кто нажал — из подписанных Telegram данных
 * запуска (initData), не из запроса. Бот не сможет написать первым — 503, как у /api/tg/link.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const Body = z.object({ initData: z.string().max(4096), plan: PlanSchema.optional(), token: z.string().optional() })

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'tg-webapp-link', 6)
  const parsed = Body.safeParse(await readJsonBody(req, 8 * 1024))
  if (!parsed.success) return Response.json({ linked: false }, { status: 400 })
  const token = botToken()
  if (!token || !(await canCall())) return Response.json({ linked: false }, { status: 503 })
  const user = verifyInitData(parsed.data.initData, token)
  if (!user) return Response.json({ linked: false }, { status: 401 })
  const r = await linkWebApp(await callingDeps(siteOf(req)), user.id, parsed.data.plan ?? {}, parsed.data.token)
  return Response.json(r, { headers: { 'Cache-Control': 'no-store' } })
})
