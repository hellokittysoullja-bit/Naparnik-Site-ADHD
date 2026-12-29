import { z } from 'zod'
import { breakdown } from '@/lib/ai/agents/breakdown'
import { newTurn } from '@/lib/ai/core/turn'
import { ClientSnapshotMemory } from '@/lib/ai/memory/provider'
import { handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { startOf } from '@/lib/break-task'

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
})

const ENERGY = { low: 'мало', mid: 'средне', high: 'много' } as const
const FINENESS = { fine: 'мельче', normal: undefined, coarse: 'крупнее' } as const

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
  const { task, context, memory, energy, fineness, parent, siblings, more } = parsed.data
  const extra = {
    'Это часть дела': parent || undefined,
    'Соседние шаги': parent && siblings?.length ? siblings.filter(Boolean).join('; ') : undefined,
    'Силы сейчас': energy ? ENERGY[energy] : undefined,
    'Размер шагов': fineness ? FINENESS[fineness] : undefined,
  }
  const hasExtra = Object.values(extra).some(Boolean)
  const r = await breakdown({
    task,
    memory: new ClientSnapshotMemory(memory),
    context: context ? { Сфера: context.sphere, 'Что мешает': context.blocker, ...extra } : hasExtra ? extra : undefined,
    ctx: newTurn({ task: context ? 'onboarding-first-step' : 'breakdown' }),
    signal: req.signal,
    again: more === true,
    beforeModel: forModel,
  })
  // беда или чувство вместо дела: слова кота и вид беды — экран ставит кнопку звонка (lib/care.ts)
  if (r.kind === 'care') return Response.json({ steps: null, reply: r.reply, care: r.care })
  // дело не понято (набор букв): экран просит написать словами, а не показывает общие шаги
  if (r.kind === 'unclear') return Response.json({ steps: null, unclear: true })
  return Response.json({ steps: r.steps, minutes: r.minutes, wait: r.wait, source: r.source, title: r.title })
})
