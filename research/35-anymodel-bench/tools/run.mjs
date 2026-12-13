import { readFileSync, appendFileSync } from 'node:fs'
const KEY = readFileSync('/tmp/claude-0/s/565463438027/scratchpad/k/am', 'utf8').trim()
const BASE = 'https://anymodel.org/v1'
const [, , round, testIds, out, conc = '8', only = ''] = process.argv
const tests = JSON.parse(readFileSync('tests.json', 'utf8')).filter((t) => testIds === 'all' || testIds.split(',').includes(t.id))
const all = JSON.parse(readFileSync('models.json', 'utf8')).data
const SKIP = { 'am/riva-translate-4b-instruct-v2': 'переводчик, не чат', 'am/nemotron-3.5-content-safety': 'фильтр безопасности, не чат', 'xai/grok-imagine-video-1.5-lite': 'видео' }
let models = all.filter((m) => m.billing.unit === 'token' && !SKIP[m.id])
if (only) models = models.filter((m) => only.split(',').includes(m.id))
const IN_EST = 4600, CAP = 50000
const balance = async () => (await (await fetch(BASE + '/balance', { headers: { Authorization: 'Bearer ' + KEY } })).json()).balance
const start = await balance(); const LIMIT = Number(process.env.SPEND_LIMIT ?? 7e6)
console.log('balance', start, 'models', models.length, 'tests', tests.length)
async function one(m, t) {
  const coef = m.billing.coefficient.output
  const prodMax = t.kind === 'breakdown' ? 1500 : 1024
  const maxTok = coef === 0 ? prodMax : Math.min(prodMax, Math.floor(CAP / coef) - IN_EST)
  const rec = { round, model: m.id, test: t.id, coef, at: new Date().toISOString() }
  if (maxTok < 300) return { ...rec, skipped: 'дороже 50k за запрос' }
  const body = { model: m.id, messages: t.messages, stream: true, stream_options: { include_usage: true }, max_tokens: maxTok, reasoning_effort: 'none' }
  if (t.tools) body.tools = t.tools
  if (t.kind === 'breakdown') body.temperature = 0.3
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 60000)
  const t0 = performance.now(); let first = null, text = '', reasoning = '', tools = [], usage = null, finish = null
  try {
    const r = await fetch(BASE + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal })
    rec.status = r.status
    if (!r.ok) { rec.error = (await r.text()).slice(0, 300); rec.total = performance.now() - t0; return rec }
    const dec = new TextDecoder(); let buf = ''
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true }); let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
        if (!line.startsWith('data:')) continue
        const d = line.slice(5).trim(); if (d === '[DONE]') continue
        let j; try { j = JSON.parse(d) } catch { continue }
        if (j.error) { rec.error = JSON.stringify(j.error).slice(0, 300) }
        if (j.usage) usage = j.usage
        const c = j.choices?.[0]; if (!c) continue
        if (c.finish_reason) finish = c.finish_reason
        const dl = c.delta || {}
        if (dl.reasoning_content || dl.reasoning) reasoning += dl.reasoning_content || dl.reasoning
        if (dl.content) { if (first === null) first = performance.now() - t0; text += dl.content }
        if (dl.tool_calls) { if (first === null) first = performance.now() - t0; for (const tc of dl.tool_calls) { const k = tc.index ?? 0; tools[k] ??= { name: '', args: '' }; if (tc.function?.name) tools[k].name += tc.function.name; if (tc.function?.arguments) tools[k].args += tc.function.arguments } }
      }
    }
  } catch (e) { rec.error = ac.signal.aborted ? 'timeout 60s' : String(e).slice(0, 200) }
  finally { clearTimeout(timer) }
  return { ...rec, ttft: first, total: performance.now() - t0, text, reasoningLen: reasoning.length, tools: tools.filter(Boolean), usage, finish }
}
let idx = 0, stop = false
async function worker() {
  while (!stop && idx < models.length) {
    const m = models[idx++]
    for (const t of tests) {
      const r = await one(m, t); appendFileSync(out, JSON.stringify(r) + '\n')
      process.stdout.write(`${m.id} ${t.id} ${r.skipped || r.error?.slice(0, 60) || ((r.ttft ?? -1) / 1000).toFixed(1) + '/' + (r.total / 1000).toFixed(1) + 's ' + (r.text?.length ?? 0) + 'ch'}\n`)
      if (r.skipped) break
    }
    const b = await balance(); if (start - b > LIMIT) { stop = true; console.log('SPEND LIMIT', start - b) }
  }
}
await Promise.all(Array.from({ length: Number(conc) }, worker))
console.log('spent', start - (await balance()))
