import { z } from 'zod'
import { estimateReply } from '@/lib/ai/answers'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { startOf } from '@/lib/start-of'

/** «Оценить время» в «Делах»: минуты на каждый шаг из базы оценённых шагов (lib/ai/agents/step-time.ts), без модели */
export const maxDuration = 10

// длинные слова берём началом, а не отвечаем отказом: дело с длинным шагом или на тридцать шагов не оценивалось вовсе
const words = z.string().trim().min(1).transform((s) => startOf(s))
const Body = z.object({
  task: words,
  // шагов может не быть: дело оценивается по названию (22.11, «у любого дела»)
  steps: z.array(words).max(120),
})

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'estimate', 30)
  const parsed = Body.safeParse(await readJsonBody(req, 96 * 1024))
  if (!parsed.success) return Response.json({ minutes: null }, { status: 400 })
  return Response.json(estimateReply(parsed.data))
})
