import { readFileSync } from 'node:fs'
import { parsePlan } from '/home/user/Naparnik-Site-ADHD/lib/ai/agents/breakdown'
const out: Record<string, number> = {}
for (const l of readFileSync(process.argv[2], 'utf8').trim().split('\n')) {
  const r = JSON.parse(l); if (!r.test?.startsWith('brk')) continue
  const p = r.text ? parsePlan(r.text) : null
  out[`${r.round}|${r.model}|${r.test}|${r.at}`] = p ? p.steps.length : 0
}
console.log(JSON.stringify(out))
