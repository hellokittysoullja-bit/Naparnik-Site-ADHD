// Таблица «действие × класс предметов»: для каждой строки рамок и каждого её класса — готовый план с двумя случайными предметами. По ней
// проверяющий находит чужие планы целыми классами, а не по одной фразе. Нашёл — строка «действие: класс» в lib/ai/agents/frame-bans.ts.
// Запуск из корня:
//   npx tsx --tsconfig tsconfig.json research/27-breakdown/batch13/tools/matrix.mts > matrix.tsv
//   … matrix.mts --verb=почистить,помыть       только эти действия
//   … matrix.mts --wide                        только строки групп («@вещь»), «*» и «?»: чужое чаще всего там
//   … matrix.mts --n=3 --seed=5                сколько предметов на класс и другое зерно
// Столбцы: номер, действие, класс (для группы — «@группа/класс»), дело, шаги. Перед каждой строкой рамок — «# строка».
const ROOT = process.cwd()
const { INSIDE, composed } = await import(`${ROOT}/lib/ai/agents/compose.ts`)
const { dictionary, actions, rowsOf, frameFor, formOf, whereTo, isAlive, groupNamed, banned } = INSIDE
type Noun = { name: string; gender: string; classes: string[] }
type Sel = { words: Set<string>; classes: Set<string>; stems: string[]; any?: string }
type Row = Sel & { near?: Sel & { preps: Set<string> | null }; steps?: string; go?: string; who: string; head: string }
type Act = { words: string[]; preps: string[]; block: { head: string; text: string }; both: boolean }

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const only = arg('verb')?.split(',')
const wide = process.argv.includes('--wide')
const N = Number(arg('n') ?? 2)
let seed = Number(arg('seed') ?? 7)
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const nouns = [...new Set([...dictionary().byFirst.values()].flat())] as Noun[]
const ofClass = new Map<string, Noun[]>()
for (const n of nouns) for (const c of n.classes) ofClass.set(c, [...(ofClass.get(c) ?? []), n])
const byName = new Map(nouns.map((n) => [n.name, n]))
const some = (list: Noun[], n: number) => list.map((x) => [random(), x] as const).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, x]) => x)

const CASE: Record<string, number> = { к: 2, ко: 2, с: 4, со: 4, в: 3, во: 3, на: 3, от: 1, до: 1, из: 1, у: 1, для: 1, без: 1, за: 3, о: 5, об: 5, про: 3, по: 2, под: 4, над: 4, перед: 4, между: 4, р: 1, д: 2, т: 4 }
/** у этих действий человек стоит в дательном, у этих предмет — в творительном */
const DATIVE = new Set('позвонить написать помочь ответить сказать напомнить дать насыпать объяснить рассказать'.split(' '))
const INSTR = new Set('заняться поделиться воспользоваться управлять'.split(' '))
const MOVE = new Set('сходить записаться устроиться поехать съездить поступить'.split(' '))
const form = (n: Noun, c: number) => formOf(n, c + (n.gender === 'p' ? 6 : 0))
/** как это говорят: действие и предмет в нужном падеже */
function say(act: Act, n: Noun): string | null {
  const verb = act.words.join(' ')
  const live = isAlive(n)
  if (INSTR.has(act.words[0])) return form(n, 4) && `${verb} ${form(n, 4)}`
  if (MOVE.has(act.words[0]) && !act.preps.includes('за')) return `${verb} ${whereTo(n, n.gender === 'p', { prep: null, found: null, from: 0, to: 0 })}`
  if (DATIVE.has(act.words[0]) && live) return form(n, 2) && `${verb} ${form(n, 2)}`
  if (act.preps.length && !act.both) {
    const p = act.preps[0]
    return form(n, CASE[p] ?? 3) && `${verb} ${p} ${form(n, CASE[p] ?? 3)}`
  }
  return form(n, 3) && `${verb} ${form(n, 3)}`
}
/** соседнее слово строки «… + на|в класс, =слово, основа*» */
function beside(row: Row): string[] {
  if (!row.near) return ['']
  const p = row.near.preps ? [...row.near.preps][0] : ''
  const list = [...[...row.near.words].map((w) => byName.get(w)).filter(Boolean), ...some([...row.near.classes].flatMap((c) => ofClass.get(c) ?? []), 2)] as Noun[]
  const out = some(list, 1).map((n) => ` ${/^[дтр]?$/.test(p) ? '' : `${p} `}${form(n, CASE[p] ?? 3)}`)
  return out.length ? out : row.near.stems.length ? [` ${/^[дтр]?$/.test(p) ? '' : `${p} `}${row.near.stems[0]}…`] : ['']
}

let no = 0
let rows = 0
for (const acts of actions().byWord.values() as Iterable<Act[]>)
  for (const act of acts) {
    if (act.words.join(' ') !== act.block.head || (only && !only.includes(act.block.head))) continue
    for (const row of rowsOf(act.block) as Row[]) {
      const own = row.who.split(' + ')[0].split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('-'))
      const parts: [string, Noun[]][] = []
      const words = own.filter((x) => x.startsWith('=')).map((x) => byName.get(x.slice(1).toLowerCase().replaceAll('ё', 'е'))).filter(Boolean) as Noun[]
      if (words.length) parts.push(['=слова', words])
      for (const x of own) {
        if (x.startsWith('@')) {
          const g = groupNamed(x.slice(1)) as Sel & { wide: Sel }
          for (const c of new Set([...g.classes, ...g.wide.classes])) parts.push([`${x}/${c}`, ofClass.get(c) ?? []])
        } else if (x === '*') parts.push(['*', nouns])
        else if (x !== '-' && x !== '?' && !x.startsWith('=') && !x.endsWith('*')) parts.push([x, ofClass.get(x) ?? []])
      }
      if (wide && !own.some((x) => x.startsWith('@') || x === '*' || x === '?')) continue
      const lines: string[] = []
      const tell = (label: string, phrase: string) => {
        const plan = composed(phrase)
        if (plan) lines.push([++no, act.block.head, label, phrase, plan.steps.join('; ')].join('\t'))
        return !!plan
      }
      for (const [label, list] of parts) {
        const fit = list.filter((n) => !banned(act.block.head, n) && (row.near || label === '*' || frameFor(act.block, n)?.row === row || row.go))
        let left = label === '*' ? N * 4 : N
        for (const n of some(fit, left * 4)) {
          if (!left) break
          const text = say(act, n)
          if (text && tell(label, text + beside(row)[0])) left--
        }
      }
      if (own.includes('?') && !act.preps.length) for (const w of ['цыбарку', 'бурмалайку']) tell('?', `${act.words.join(' ')} ${w}`)
      if (own.includes('-')) tell('-', act.words.join(' '))
      if (!lines.length) continue
      rows++
      console.log(`# ${row.head} | ${row.who}${row.go ? ` > ${row.go}` : ''}`)
      console.log(lines.join('\n'))
    }
  }
console.error({ rows, lines: no })
