import { z } from 'zod'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { isToken } from '@/lib/tg/link'
import { openStore } from '@/lib/tg/open'
import { canCall } from '@/lib/tg/ready'
import { beginLink, PlanSchema } from '@/lib/tg/site'
import { botUsername } from '@/lib/tg/telegram'

/**
 * Сайт начинает привязку к боту (lib/tg/link.ts): в ответ ссылка на бота с одноразовым кодом и жетон устройства.
 * Бот не сможет написать первым (lib/tg/ready.ts) — привязки нет: 503, и сайт кнопку не показывает.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const Body = z.object({ plan: PlanSchema.optional(), token: z.string().optional() })

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'tg-link', 6)
  const parsed = Body.safeParse(await readJsonBody(req, 4 * 1024))
  if (!parsed.success) return Response.json({ url: null }, { status: 400 })
  const bot = (await canCall()) ? await botUsername() : null
  if (!bot) return Response.json({ url: null }, { status: 503 })
  const token = isToken(parsed.data.token) ? parsed.data.token : undefined
  const { store } = await openStore()
  return Response.json(await beginLink(store, bot, parsed.data.plan ?? {}, token), { headers: { 'Cache-Control': 'no-store' } })
})
