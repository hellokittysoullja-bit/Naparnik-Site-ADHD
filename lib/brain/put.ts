import { compileReply } from '@/lib/ai/answers'
import { nameless } from '@/lib/break-task'
import { putIn } from '@/lib/put'
import { dealsIn } from './deal'
import { cap, small } from './text'
import type { Talk } from './thread'
import type { Reply } from './types'

/** «Добавь в дела: врач, почта»: кот отвечает, что положил, а кладёт экран (`put` → upsertDeals). В боте «Дел» нет */
export function putAway(k: Talk): Reply | null {
  if (k.ask.where?.place === 'bot') return null
  const what = putIn(k.said)
  if (!what) return null
  const split = compileReply({ text: what }).items
  const items = (split.length ? split : [cap(what.replace(/[.!\s]+$/u, ''))]).filter((x) => !nameless(x)).slice(0, 12)
  if (!items.length) return null
  k.t.list = dealsIn(what).slice(0, 12)
  const names = items.slice(0, 6).map(small).join(', ') + (items.length > 6 ? ` и ещё ${items.length - 6}` : '')
  const text =
    items.length === 1
      ? k.pick('put', [`Записал в *Дела*: ${names}. Захочешь начать, скажи, разломаем.`, `Положил в *Дела*: ${names}. Теперь это держит список, а не голова.`])
      : k.pick('puts', [`Записал в *Дела*: ${names}. Захочешь начать, назови любое.`, `Положил в *Дела*: ${names}. Пусть помнит список, а не голова.`])
  return { text, kind: 'chat', key: 'put', put: items }
}
