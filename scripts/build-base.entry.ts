import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { VERB_FORMS, VERB_FORMS_LEAD } from '@/lib/ai/agents/breakdown-verb-forms'
import { FRAMES_ANY } from '@/lib/ai/agents/frames-any'
import { FRAMES_HOME } from '@/lib/ai/agents/frames-home'
import { FRAMES_LIFE } from '@/lib/ai/agents/frames-life'
import { FRAMES_MORE } from '@/lib/ai/agents/frames-more'
import { FRAMES_NEW } from '@/lib/ai/agents/frames-new'
import { FRAMES_ROWS_A } from '@/lib/ai/agents/frames-rows-a'
import { FRAMES_ROWS_B } from '@/lib/ai/agents/frames-rows-b'
import { FRAMES_ROWS_C } from '@/lib/ai/agents/frames-rows-c'
import { FRAMES_ROWS_D } from '@/lib/ai/agents/frames-rows-d'
import { FRAMES_ROWS_E } from '@/lib/ai/agents/frames-rows-e'
import { FRAMES_ROWS_F } from '@/lib/ai/agents/frames-rows-f'
import { digit, packWords, pieces, RADIX, readPieces, tokens, wordCode, type Sizes } from '@/lib/ai/agents/pack'
import { ALL_TEMPLATES } from '@/lib/templates'

/** Из читаемых исходников базы — компактный base-pack.ts (scripts/build-base.mjs); зачем и как он устроен — lib/ai/agents/pack.ts */
export function pack(): string {
  const plans = Object.entries(GOBLIN_PLANS)
  const aliases = Object.entries(TASK_ALIASES)
  const count = new Map<string, number>()
  const cut = (text: string) => {
    const t = tokens(text)
    for (const w of t) count.set(w, (count.get(w) ?? 0) + 1)
    return t
  }
  const cutPlans = plans.map(([title, steps]) => ({ title: cut(title), steps: steps.map(cut), minutes: GOBLIN_MINUTES[title] }))
  const cutAliases = aliases.map(([title, list]) => ({ title, list: list.map(cut) }))

  // частые слова — короткие номера; внутри каждой длины — по алфавиту, так общие начала слов не повторяются
  const often = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([w]) => w)
  const sizes = bestSizes(often.map((w) => count.get(w)!))
  const [a, b] = sizes
  const lists = [often.slice(0, a), often.slice(a, a + b * RADIX), often.slice(a + b * RADIX)].map((l) => l.sort())
  const id = new Map(lists.flat().map((w, i) => [w, i]))
  const code = (ws: string[]) => ws.map((w) => wordCode(id.get(w)!, sizes)).join('')

  const minutes = [...new Set(Object.values(GOBLIN_MINUTES).flat())].sort((x, y) => x - y)
  if (minutes.length > RADIX) throw new Error('разных минут больше, чем знаков')
  const packedPlans = cutPlans
    .map((p, i) => {
      if (p.minutes?.length !== p.steps.length) throw new Error(`у плана «${plans[i][0]}» минуты не на каждый шаг`)
      return `${code(p.title)} ${p.steps.map((s, k) => `${code(s)} ${digit(minutes.indexOf(p.minutes[k]))}`).join('')}!`
    })
    .join('')

  // синонимы идут за своим делом: дело базы, шаблон «Дел» или название без плана (его слова нужны, чтобы назвать дело)
  const place = new Map<string, number>()
  ;[...plans.map(([t]) => t), ...ALL_TEMPLATES.map((t) => t.title)].forEach((t, i) => {
    if (!place.has(t)) place.set(t, i)
  })
  const nowhere = aliases.map(([t]) => t).filter((t) => !place.has(t))
  nowhere.forEach((t) => place.set(t, plans.length + ALL_TEMPLATES.length + nowhere.indexOf(t)))
  const three = (n: number) => digit(Math.floor(n / RADIX / RADIX)) + digit(Math.floor(n / RADIX) % RADIX) + digit(n % RADIX)
  const packedAliases = cutAliases.map((r) => `${three(place.get(r.title)!)}${r.list.map((s) => `${code(s)} `).join('')}!`).join('')

  // формы глаголов — при своём глаголе, у каждой — сколько букв она берёт у прежней
  const verbs = (forms: Readonly<Record<string, string>>) => {
    const by = new Map<string, string[]>()
    for (const [form, verb] of Object.entries(forms)) by.set(verb, [...(by.get(verb) ?? []), form])
    return [...by].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([v, fs]) => packWords([v, ...fs.sort()])).join('!')
  }
  const text = (name: string, note: string, v: string) => `/** ${note} */\nexport const ${name}: string = ${JSON.stringify(v)}\n`
  return `// СГЕНЕРИРОВАНО scripts/build-base.mjs из breakdown-goblin.ts, breakdown-minutes.ts, breakdown-aliases.ts и
// breakdown-verb-forms.ts — руками не править: правятся они. Как устроено — pack.ts, читает base-store.ts
/** исходники, из которых собрано: сверяет tests/unit/base-pack.test.ts */
export const MADE_FROM = 'HASH'
export const SIZES = [${a}, ${b}] as const
export const PLANS = ${plans.length}
export const MINUTES = [${minutes.join(', ')}] as const
/** названия, у которых есть синонимы, а своего плана нет */
export const NOWHERE: readonly string[] = ${JSON.stringify(nowhere)}
${text('WORDS', 'слова планов и названий: частые, средние, редкие', lists.map(packWords).join(''))}${text('PLAN_CODES', 'название, шаги, у каждого шага — номер его минут', packedPlans)}${text('ALIAS_CODES', 'номер дела и его синонимы', packedAliases)}${text('FORMS', 'глагол и его формы', verbs(VERB_FORMS))}${text('FORMS_LEAD', 'формы, которые бывают и не глаголом: только первым словом', verbs(VERB_FORMS_LEAD))}`
}

/** строки рамок — номерами слов (frame-store.ts); порядок файлов — как их читает compose.ts: первый — исправления (главнее всех), последний — второй заход */
export function packFrames(): string {
  const files = [FRAMES_ROWS_F, FRAMES_HOME, FRAMES_LIFE, FRAMES_ANY, FRAMES_MORE, FRAMES_NEW, FRAMES_ROWS_A, FRAMES_ROWS_B, FRAMES_ROWS_C, FRAMES_ROWS_D, FRAMES_ROWS_E].map((text) =>
    text
      .split('\n= ')
      .slice(1)
      .map((part) => {
        const nl = part.indexOf('\n')
        return [part.slice(0, nl), part.slice(nl + 1).split('\n').filter((l) => l && l !== '`').join('\n')]
      }),
  )
  const count = new Map<string, number>()
  const cut = files.map((blocks) => blocks.map((b) => b.map((text) => {
    const t = pieces(text)
    for (const w of t) count.set(w, (count.get(w) ?? 0) + 1)
    return t
  })))
  const seps = [...count.keys()].filter((w) => !/^[A-Za-zА-Яа-яёЁ0-9]/.test(w)).sort()
  const often = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([w]) => w)
  const sizes = bestSizes(often.map((w) => count.get(w)!))
  const [a, b] = sizes
  const named = (w: string) => (seps.includes(w) ? `_${seps.indexOf(w)}` : w)
  const real = new Map(often.map((w) => [named(w), w]))
  const lists = [often.slice(0, a), often.slice(a, a + b * RADIX), often.slice(a + b * RADIX)].map((l) => l.map(named).sort())
  const dict = lists.flat().map((w) => real.get(w)!)
  const id = new Map(dict.map((w, i) => [w, i]))
  const codes = cut.map((blocks, f) => blocks.map((block, k) => block.map((ws, side) => {
    const code = ws.map((w) => wordCode(id.get(w)!, sizes)).join('')
    if (readPieces(code, 0, code.length, dict, sizes) !== files[f][k][side]) throw new Error(`упаковка портит строку рамки: «${files[f][k][side].slice(0, 200)}»`)
    return code
  }).join(' ') + '!').join(''))
  return `// СГЕНЕРИРОВАНО scripts/build-base.mjs из frames-*.ts — руками не править: правятся они. Как устроено — pack.ts, читает frame-store.ts
export const FRAME_SIZES = [${a}, ${b}] as const
/** знаки между словами */
export const FRAME_SEPS: readonly string[] = ${JSON.stringify(seps)}
export const FRAME_WORDS: string = ${JSON.stringify(lists.map(packWords).join(''))}
/** заголовок, строки; последний файл — второй заход */
export const FRAME_CODES: readonly string[] = [
${codes.map((c) => JSON.stringify(c)).join(',\n')},
]
`
}

/** сколько слов сделать короткими и средними, чтобы текст вышел короче всего и номеров хватило на все */
function bestSizes(freq: number[]): Sizes {
  const upto = [0]
  for (const f of freq) upto.push(upto[upto.length - 1] + f)
  const sum = (n: number) => upto[Math.min(n, freq.length)]
  let best: Sizes = [0, 0]
  let least = Infinity
  for (let a = 1; a < RADIX - 1; a++)
    for (let b = 1; a + b < RADIX; b++) {
      const all = a + b * RADIX + (RADIX - a - b) * RADIX * RADIX
      if (all < freq.length) continue
      const size = 3 * sum(freq.length) - sum(a) - sum(a + b * RADIX)
      if (size < least) [least, best] = [size, [a, b]]
    }
  return best
}
