import { z } from 'zod'
import { breakdown } from '@/lib/ai/agents/breakdown'
import { breakInput, breakReply } from '@/lib/ai/answers'
import { newTurn } from '@/lib/ai/core/turn'
import { ClientSnapshotMemory } from '@/lib/ai/memory/provider'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { isHalf, type Half } from '@/lib/half'
import { startOf } from '@/lib/start-of'

/**
 * Разбивка дела на шаги до конца — веб-адаптер задачи lib/ai/agents/breakdown.ts. Зовёт одна дверь на все экраны,
 * lib/break-client.ts: Фокус, знакомство и «Подскажи» — у знакомства есть контекст: сфера и помеха (подписи ответов).
 */
export const maxDuration = 15

const MAX_BODY = 32 * 1024 // дело + снимок памяти (20 фактов, 8 навыков, 5 стартов ≈ 8–12 КБ кириллицей)

// слова длиннее TASK_MAX обрезаем, а не отклоняем: человек не должен получить отказ за подробность
const words = z.string().trim().transform((s) => startOf(s))
const Body = z.object({
  task: z.string().trim().min(3).transform((s) => startOf(s)),
  context: z
    .object({ sphere: z.string().max(40).optional(), blocker: z.string().max(60).optional() })
    .optional(),
  // память человека (Фокус): проверяется отдельно, странное поле даёт дробление без памяти, а не отказ
  memory: z.unknown().optional(),
  // «сколько сил сейчас» и размер шагов — только ключи; подписи для модели подставляет сервер
  energy: z.enum(['low', 'mid', 'high']).optional().catch(undefined),
  fineness: z.enum(['fine', 'normal', 'coarse']).optional().catch(undefined),
  // «Ещё мельче» для одного шага: всё дело и соседние шаги, чтобы подшаги были внутри дела и не повторяли план
  // (у гоблина цепочка родителей — главное, что делает глубокое дробление осмысленным). Странное поле — без него
  parent: words.optional().catch(undefined),
  siblings: z.array(words).transform((s) => s.slice(0, 12)).optional().catch(undefined),
  // «Ещё мельче»: план из базы человек уже видел — нужен другой, его пишет модель
  more: z.boolean().optional().catch(undefined),
  // «Помыть что?» — «окна»: названная раньше половина дела
  half: z.custom<Half>(isHalf).optional().catch(undefined),
})

export const POST = handle(async (req) => {
  sameOrigin(req)
  // Два лимита (29.12): 10 в минуту — только обращения к модели, они стоят денег. База, беда и «через мастера» бесплатны,
  // им хватает общего потолка: раньше одиннадцатое «Помыть посуду» за минуту получало отказ. Негодное тело считаем как
  // обращение к модели — перебором маршрут не прощупать
  rateLimit(req, 'breakdown-all', 60)
  const forModel = () => rateLimit(req, 'breakdown', 10)
  const parsed = Body.safeParse(await readJsonBody(req, MAX_BODY))
  if (!parsed.success) {
    forModel()
    return Response.json({ steps: null }, { status: 400 })
  }
  const { memory, ...asked } = parsed.data
  const r = await breakdown({
    ...breakInput(asked),
    memory: new ClientSnapshotMemory(memory),
    ctx: newTurn({ task: asked.context ? 'onboarding-first-step' : 'breakdown' }),
    signal: req.signal,
    beforeModel: forModel,
  })
  return Response.json(breakReply(r))
})
