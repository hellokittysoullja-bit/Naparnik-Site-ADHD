import { knownAnswer, withoutModel } from './ai/agents/breakdown-base'
import { breakInput, breakReply, compileReply, estimateReply, type BreakBody } from './ai/answers'
import { talkReply } from './brain/answer'
import type { Ask } from './brain/types'
import type { Asked, Told } from './pocket-base'

/**
 * База готовых планов в телефоне (30.12, владелец: «без интернета как с интернетом, всё из базы»). Отдельный поток: пока база
 * разворачивается и ищет, кот на экране не замирает. Отвечает тем же кодом, что сервер (lib/ai/answers.ts). Собирается в
 * public/pocket/base.js (scripts/build-pocket.mjs), зовёт его только lib/pocket-base.ts.
 * `sure` — так же ответил бы и сервер; нет — ему нужна нейросеть, и при медленной сети его стоит подождать
 */
const ANSWERS: Record<string, (body: never) => { answer: unknown; sure: boolean }> = {
  '/api/breakdown': (body: BreakBody) => {
    const input = breakInput(body)
    const known = knownAnswer(input)
    return { answer: breakReply(known ?? withoutModel(input)), sure: known !== null }
  },
  '/api/estimate': (body: { task: string; steps: string[] }) => ({ answer: estimateReply(body), sure: true }),
  '/api/compile': (body: { text: string }) => ({ answer: compileReply(body), sure: true }),
  '/api/talk': (body: Ask) => ({ answer: talkReply(body), sure: true }),
}

export function tell({ id, path, body }: Asked): Told {
  try {
    const { answer, sure } = ANSWERS[path](body as never)
    // тем же JSON, что пришёл бы по сети: экран не отличит одно от другого
    return { id, said: JSON.stringify(answer), sure }
  } catch {
    return { id, said: null, sure: false }
  }
}

// модуль читают и тесты, без потока
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = (e: MessageEvent<Asked>) => self.postMessage(tell(e.data))
  // Поток просыпается, когда человек коснулся поля, и печатать он будет ещё секунды: за это время словари разворачиваются заранее (на слабом
  // телефоне первый незнакомый вопрос иначе думал бы больше двух секунд). Частями: пришёл вопрос — он ждёт одну часть, а не всё
  const warm = ['помыть посуду', 'разукрасить лоб']
  const next = () => {
    const task = warm.shift()
    if (!task) return
    tell({ id: -1, path: '/api/breakdown', body: { task } })
    self.setTimeout(next, 60)
  }
  self.setTimeout?.(next, 60)
}
