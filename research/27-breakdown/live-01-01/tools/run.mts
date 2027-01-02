// Ответ базы на список фраз: чем ответила, какой строкой и каким заходом; дальше читает check.py (02.01)
//   npx tsx --tsconfig tsconfig.json research/27-breakdown/live-01-01/tools/run.mts <фразы.tsv: фраза, частота> <куда.tsv> < /dev/null
// 117 тысяч фраз — около двенадцати минут одним потоком: большой файл лучше разрезать на четыре
import { readFileSync, writeFileSync } from 'node:fs'
import { answerWithoutModel, readyHit } from '../../../../lib/ai/agents/breakdown-base'
import { INSIDE, widely } from '../../../../lib/ai/agents/compose'

const [, , from, to] = process.argv
const out: string[] = []
for (const line of readFileSync(from, 'utf8').split('\n')) {
  if (!line) continue
  const [phrase, often = '1'] = line.split('\t')
  const a = answerWithoutModel({ task: phrase })
  const from_ = 'source' in a && a.source ? a.source : a.kind
  let row = ''
  let how = ''
  if (from_ === 'library') {
    // заход: Г — готовое дело, 1 — строка рамки, 2 — строка живых фраз (второе чтение), «иное» — правка фразы перед поиском
    const ready = readyHit(phrase)
    const narrow = INSIDE.via(phrase)
    const wide = narrow.length ? [] : widely(() => INSIDE.via(phrase))
    if (ready && !(narrow.length && ready.typo)) [how, row] = [ready.exact ? 'Г' : ready.typo ? 'Гопеч' : 'Гпон', ready.title]
    else if (narrow.length) [how, row] = ['1', narrow.join(' & ')]
    else if (wide.length) [how, row] = ['2', wide.join(' & ')]
    else how = 'иное'
  }
  const minutes = a.kind === 'steps' ? a.minutes : undefined
  const text = a.kind === 'steps' ? a.steps.map((s, i) => (minutes?.[i] ? `${s} ${minutes[i]}` : s)).join(' · ') : 'question' in a ? a.question : 'reply' in a ? a.reply : ''
  out.push([phrase, often, from_, how, row, text].join('\t'))
}
writeFileSync(to, out.join('\n') + '\n')
