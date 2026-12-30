import { z } from 'zod'
import { compile } from '@/lib/ai/agents/compile'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { DUMP_MAX, readDump } from '@/lib/dump'

/** «Вывали всё, что в голове» → список дел, как Compiler у goblin.tools, без модели (lib/ai/agents/compile.ts). Вход и
 *  правило «написанное не пропадает» — общие с телефоном (lib/dump.ts): чувство и беда приходят словами кота, а не делом */
export const maxDuration = 10

const Body = z.object({ text: z.string().trim().min(1).max(DUMP_MAX) })

export const POST = handle(async (req) => {
  sameOrigin(req)
  rateLimit(req, 'compile', 60)
  const parsed = Body.safeParse(await readJsonBody(req, 16 * 1024))
  if (!parsed.success) return Response.json({ items: [] }, { status: 400 })
  return Response.json(readDump(parsed.data.text, compile))
})
