/**
 * Шаги с минутами для учёбы таблицы слов (fit.py): прежние планы — из коммита 0534a27 (мелкие шаги, как пишут люди и нейросеть,
 * оценены руками 18.11–30.12), нынешние — из базы. Ожидание («дать высохнуть») сюда не идёт: его считает wait-steps.ts.
 *   npx tsx --tsconfig tsconfig.json research/30-estimate/steps/export.mts > /tmp/steps.json
 */
import { execFileSync } from 'node:child_process'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { calibratePlan, stepTokens } from '@/lib/ai/agents/step-time'
import { splitMinutes } from '@/lib/ai/agents/wait-steps'

const OLD = '0534a27'
const was = (path: string) => execFileSync('git', ['show', `${OLD}:${path}`], { maxBuffer: 1 << 28 }).toString()
const now = GOBLIN_PLANS as Record<string, string[]>
const out: [old: 0 | 1, deal: string, tokens: string[], minutes: number][] = []
const put = (old: 0 | 1, deal: string, steps: string[], minutes: number[]) => {
  const mins = calibratePlan(steps, minutes)
  steps.forEach((s, i) => {
    const tokens = stepTokens(s)
    if (tokens.length && splitMinutes([s], [mins[i]]).wait === 0) out.push([old, deal, tokens, mins[i]])
  })
}
const oldMinutes = JSON.parse(was('research/27-breakdown/minutes/minutes.json')) as Record<string, number[]>
for (const m of was('lib/ai/agents/breakdown-goblin.ts').matchAll(/^ {2}"([^"]+)": (\[.*\]),$/gm)) {
  const steps = JSON.parse(m[2]) as string[]
  if (oldMinutes[m[1]] && now[m[1]]?.join() !== steps.join()) put(1, m[1], steps, oldMinutes[m[1]])
}
for (const [deal, steps] of Object.entries(now)) put(0, deal, steps, GOBLIN_MINUTES[deal])
process.stdout.write(JSON.stringify(out))
