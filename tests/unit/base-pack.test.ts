import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { GOBLIN_MINUTES } from '@/lib/ai/agents/breakdown-minutes'
import { VERB_FORMS, VERB_FORMS_LEAD } from '@/lib/ai/agents/breakdown-verb-forms'
import { MADE_FROM } from '@/lib/ai/agents/base-pack'
import { basePlan, dealOf, dealTitle, eachStep, ENTRIES, entryTitle, infinitiveOf, infinitiveOfLead, MAIN, TEMPLATES_FROM } from '@/lib/ai/agents/base-store'
import { sameWords } from '@/lib/ai/agents/base-shelf'
import { FRAME_FILES, frameIndex, headAt, rowsAt } from '@/lib/ai/agents/frame-store'
import { phrase, tokens, unpackWords, packWords } from '@/lib/ai/agents/pack'
import { ALL_TEMPLATES } from '@/lib/templates'

/**
 * Упакованная база (31.12): сайт, бот и телефон читают base-pack.ts, а правят люди исходники — breakdown-goblin, -minutes, -aliases,
 * -verb-forms. Сторожим, что упаковка собрана из нынешних исходников и отдаёт их буква в букву
 */
const AGENTS = join(process.cwd(), 'lib/ai/agents')

describe('упаковка базы', () => {
  it('собрана из нынешних исходников: правили план или синоним — node scripts/build-base.mjs', async () => {
    const { sourcesHash } = (await import('../../scripts/build-base.mjs' as string)) as { sourcesHash: () => string }
    expect(MADE_FROM).toBe(sourcesHash())
  })
  it('план, минуты и название — буква в букву', () => {
    const titles = Object.keys(GOBLIN_PLANS)
    expect(TEMPLATES_FROM).toBe(titles.length)
    const other = titles.filter((title, i) => JSON.stringify(basePlan(i)) !== JSON.stringify({ title, steps: GOBLIN_PLANS[title], minutes: GOBLIN_MINUTES[title] }))
    expect(other).toEqual([])
  })
  it('шаги по порядку — те же, что в планах', () => {
    let n = 0
    let sum = 0
    eachStep((_, words, minutes) => {
      n++
      sum += minutes
      expect(words.length).toBeGreaterThan(0)
    })
    expect(n).toBe(Object.values(GOBLIN_PLANS).flat().length)
    expect(sum).toBe(Object.values(GOBLIN_MINUTES).flat().reduce((a, b) => a + b, 0))
  })
  it('каждый синоним ведёт к своему делу', () => {
    const packed: string[] = []
    for (let e = MAIN; e < ENTRIES; e++) packed.push(`${dealTitle(dealOf(e))} ← ${entryTitle(e)}`)
    expect(packed).toEqual(Object.entries(TASK_ALIASES).flatMap(([title, list]) => list.map((a) => `${title} ← ${a}`)))
  })
  it('шаблоны «Дел» тоже ищутся: их названия лежат обычными строками', () => {
    for (const t of ALL_TEMPLATES) expect(sameWords(t.title).map(entryTitle), t.title).toContain(t.title)
  })
  it('формы глаголов те же', () => {
    expect(Object.entries(VERB_FORMS).filter(([f, v]) => infinitiveOf(f) !== v)).toEqual([])
    expect(Object.entries(VERB_FORMS_LEAD).filter(([f, v]) => infinitiveOfLead(f) !== v)).toEqual([])
    expect([infinitiveOf('абракадабра'), infinitiveOfLead('помыть')]).toEqual([undefined, VERB_FORMS_LEAD['помыть']])
  })
})

describe('кодек', () => {
  it('фраза собирается обратно со всеми знаками', () => {
    for (const t of ['Проверить «Face ID», если есть', 'Сходить к врачу (терапевту) — с полисом!', 'Ёлка: достать, поставить', 'Wi-Fi и 2 ТБ', '50 % скидка', 'Написать: «Привет, как ты?»']) expect(phrase(tokens(t))).toBe(t)
  })
  it('слова по алфавиту с общим началом разворачиваются те же', () => {
    const list = ['кот', 'кота', 'котик', 'ёлка', 'Маша', 'wi', 'Wi', '«кот»', 'кот,'].sort()
    const out: string[] = []
    unpackWords(packWords(list), out)
    expect(out.toSorted()).toEqual(list)
  })
})

describe('вес', () => {
  it('вся база — меньше 1,3 МБ (исходники — больше 8)', () => {
    expect(statSync(join(AGENTS, 'base-pack.ts')).size).toBeLessThan(1_300_000)
    expect(gzipSync(readFileSync(join(AGENTS, 'base-pack.ts'))).length).toBeLessThan(860_000)
  })
  it('рабочий код не тянет читаемые исходники: они нужны только сборщику и тестам', () => {
    const heavy = /from '(?:\.\/|@\/lib\/ai\/agents\/)breakdown-(?:goblin|minutes|aliases|verb-forms)'/
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []))
    const files = ['lib', 'app', 'components', 'hooks'].flatMap((d) => walk(join(process.cwd(), d)))
    expect(files.length).toBeGreaterThan(200)
    expect(files.filter((f) => heavy.test(readFileSync(f, 'utf8')))).toEqual([])
  })
  it('строки рамок читаются буква в букву: заголовки и планы — как в frames-*.ts', () => {
    const files = ['rows-f', 'home', 'life', 'any', 'more', 'new', 'rows-a', 'rows-b', 'rows-c', 'rows-d', 'rows-e']
    expect(FRAME_FILES).toBe(files.length)
    files.forEach((name, i) => {
      const source = readFileSync(join(AGENTS, `frames-${name}.ts`), 'utf8')
      const text = [...source.matchAll(/export const FRAMES_\w+ = `\n([\s\S]*?)\n?`/g)].map((m) => m[1]).join('\n')
      const written = `\n${text}`.split('\n= ').slice(1).map((part) => part.split('\n').filter((l) => l && l !== '`').join('\n'))
      const { files: starts } = frameIndex()
      expect(written.map((_, k) => `${headAt(starts[i] + k)}\n${rowsAt(starts[i] + k)}`), name).toEqual(written)
      expect(starts[i + 1] - starts[i], name).toBe(written.length)
    })
  })
})
