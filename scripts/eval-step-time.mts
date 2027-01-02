// Проверка точности времени: сколько оценок в пределах ×2 от ручных (research/30-estimate).
//   npx tsx --tsconfig tsconfig.json scripts/eval-step-time.mts
// 1. дело по названию (manual-set.tsv); 2. дело по своим шагам (own-steps.tsv); 3. дело одним шагом в чужом списке.
// Минуты отдельного шага «без своего дела» меряет research/30-estimate/steps/fit.py: таблица слов учится на всех шагах базы.
import { readFileSync } from 'node:fs'
import { estimate, estimateTotal } from '../lib/ai/agents/estimate'

const rows = (path: string) => readFileSync(path, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'))
function tell(name: string, pairs: [got: number, real: number][]) {
  const ok = pairs.filter(([g, r]) => g / r >= 0.5 && g / r <= 2).length
  const shift = Math.exp(pairs.reduce((a, [g, r]) => a + Math.log(g / r), 0) / pairs.length)
  console.log(`${name}: ${ok} из ${pairs.length} (${Math.round((100 * ok) / pairs.length)} %), сдвиг ×${shift.toFixed(2)}`)
}
const deals = rows('research/30-estimate/manual-set.tsv').filter((r) => Number(r[2]) > 0)
tell('по названию', deals.map(([, task, m]) => [estimateTotal({ task, steps: [] }).work, Number(m)]))
tell('по своим шагам', rows('research/30-estimate/own-steps.tsv').map(([task, m, steps]) => [estimateTotal({ task, steps: steps.split(' ; ') }).work, Number(m)]))
tell('одним шагом в списке', deals.map(([, t, m]) => [estimate({ task: 'Дела на неделю', steps: [t] })[0], Number(m)]))
