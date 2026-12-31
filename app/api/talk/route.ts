import { z } from 'zod'
import { talkReply } from '@/lib/brain/answer'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'

/**
 * Кот без нейросети, на сервере (31.12): тот же мозг, что в телефоне (lib/brain). Спрашивает его lib/cat-line.ts, когда
 * нейросеть не ответила, а базы на телефоне ещё нет: первый заход, старый браузер. Моделей здесь нет и денег это не стоит
 */
export const maxDuration = 10

const line = z.string().max(2000)
const Body = z.object({
  said: line,
  turns: z.array(z.object({ who: z.enum(['user', 'cat']), text: line })).max(40),
  now: z.number().int(),
  tz: z.number().int().min(-14 * 60).max(14 * 60),
  memo: z
    .object({
      name: z.string().max(80).nullish(),
      cat: z.string().max(80).nullish(),
      plan: z.object({ task: line, firstStep: line, startTime: z.string().max(80).nullish(), forDate: z.string().max(40).nullish() }).nullish(),
      deals: z.array(z.object({ title: line, next: line.nullish(), left: z.number().optional(), done: z.boolean().optional(), made: z.number().optional(), steps: z.array(z.object({ text: line, minutes: z.number().optional() })).max(40).optional() })).max(60).optional(),
      startsTotal: z.number().optional(),
      startsToday: z.number().optional(),
      minutesToday: z.number().optional(),
      blocker: z.string().max(200).nullish(),
      motive: z.string().max(200).nullish(),
      facts: z.array(z.string().max(400)).max(60).optional(),
    })
    .nullish(),
  where: z.object({ place: z.enum(['site', 'tg', 'bot']), calls: z.boolean(), host: z.string().max(200).optional() }).optional(),
})

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'talk', 60)
  const parsed = Body.safeParse(await readJsonBody(req, 96 * 1024))
  if (!parsed.success) return Response.json(null, { status: 400 })
  return Response.json(talkReply(parsed.data))
})
