import { describe, expect, it } from 'vitest'
import { Acts, VerbForms } from '@/lib/ai/agents/act-store'
import { FRAME_FILES, frameIndex, headAt } from '@/lib/ai/agents/frame-store'
import { SAME_ACTS } from '@/lib/ai/agents/frames-new'
import { formOf, maskOf, nounsOn, plain, startsWith, type Noun } from '@/lib/ai/agents/noun-store'
import { NOUN_CLASSES, NOUN_ENDINGS, NOUN_WORDS, NOUN_WORDS_LIVE } from '@/lib/ai/agents/nouns-pack'
import { VERB_FORMS_LIVE, VERB_FORMS_PACK } from '@/lib/ai/agents/verbs-pack'

/**
 * Слова конструктора раскрываются по одному (noun-store.ts, act-store.ts). Здесь же словари собираются целиком, самым прямым способом, и
 * сверяется каждое слово: быстрый путь обязан отвечать ровно то же, в том же порядке — от порядка зависит, какой план победит
 */
describe('предметы', () => {
  const classes = NOUN_CLASSES.split(' ')
  const endings = NOUN_ENDINGS.split('|').map((r) => r.split(','))
  const read = (row: string) => {
    const colon = row.lastIndexOf(':')
    const words = row.slice(0, colon).split(' ').map((w) => (w.includes('~') ? { stem: w.split('~')[0], ends: endings[parseInt(w.split('~')[1], 36)] } : { stem: w, ends: null }))
    const form = (n: number) => (words.some((w) => w.ends?.[n] === '-') ? null : words.map((w) => w.stem + (w.ends?.[n] ?? '')).join(' '))
    const gender = row[colon + 1].toLowerCase()
    return { key: plain(words[0].stem), name: plain(form(gender === 'p' ? 6 : 0) ?? row.slice(0, colon)), gender, classes: row.slice(colon + 3).split(',').map((c) => classes[parseInt(c, 36)]), forms: Array.from({ length: 12 }, (_, n) => form(n)) }
  }
  const show = (n: Noun) => JSON.stringify([n.name, n.gender, n.classes, Array.from({ length: 12 }, (_, f) => formOf(n, f))])
  for (const wide of [false, true])
    it(`${wide ? 'второй' : 'первый'} заход: те же предметы под каждым словом и в том же порядке`, () => {
      const by = new Map<string, ReturnType<typeof read>[]>()
      for (const pack of wide ? [NOUN_WORDS, NOUN_WORDS_LIVE] : [NOUN_WORDS]) for (const row of pack.split(';')) by.set(read(row).key, [...(by.get(read(row).key) ?? []), read(row)])
      const words = new Set<string>()
      for (const list of by.values()) for (const n of list.slice(0, 3)) for (const f of [0, 1, 3, 9]) if (n.forms[f]) words.add(plain(n.forms[f]!.split(' ')[0]))
      const bad: string[] = []
      for (const w of words) {
        const want: string[] = []
        for (let cut = w.length; cut >= 0; cut--)
          for (const n of by.get(w.slice(0, cut)) ?? []) {
            const first = n.forms.map((f) => f && plain(f.split(' ')[0]))
            // «в шкафу» и «о шкафе»: у предложного бывает вторая форма, её знает только сам словарь
            if (first.includes(w)) want.push(JSON.stringify([n.name, n.gender, n.classes, n.forms]))
          }
        const got = startsWith(w, wide).filter(({ noun }) => Array.from({ length: 12 }, (_, f) => formOf(noun, f)).some((f) => f && plain(f.split(' ')[0]) === w))
        if (JSON.stringify(got.map(({ noun }) => show(noun))) !== JSON.stringify(want)) bad.push(w)
        if (startsWith(w, wide).some(({ noun, mask }) => mask !== maskOf(noun.words[0], w) || !mask)) bad.push(`${w}: падежи`)
      }
      expect(words.size).toBeGreaterThan(15_000)
      expect(bad).toEqual([])
      for (const letter of 'абвгдекмнопрстуфя') expect(nounsOn(letter, wide, () => true).map((n) => n.name), letter).toEqual([...by].filter(([k]) => k[0] === letter).flatMap(([, l]) => l.map((n) => n.name)))
    })
})

describe('действия', () => {
  for (const wide of [false, true])
    it(`${wide ? 'второй' : 'первый'} заход: под каждым глаголом те же рамки в том же порядке`, () => {
      const acts = new Acts(wide)
      type Ref = { words: string; at: number; rank: number }
      const by = new Map<string, Ref[]>()
      const heads = new Map<string, number[]>()
      const { files } = frameIndex()
      for (let file = 0; file < FRAME_FILES - (wide ? 0 : 1); file++)
        for (let at = files[file]; at < files[file + 1]; at++) {
          const names = [...headAt(at).matchAll(/([^,(]+)(?:\(([^)]*)\))?,?/g)].map((m) => plain(m[1]).trim()).filter(Boolean)
          for (const name of names) {
            const key = name.split(' ')[0]
            by.set(key, [...(by.get(key) ?? []), { words: name, at, rank: file === FRAME_FILES - 1 ? names.indexOf(name) + 1 : 0 }])
            heads.set(name, [...(heads.get(name) ?? []), at])
          }
        }
      if (wide) for (const list of by.values()) list.sort((a, b) => a.rank - b.rank)
      for (const line of SAME_ACTS.split('\n').filter((l) => l.includes(': '))) {
        const [base, list] = line.split(': ').map(plain)
        const known = (by.get(base.split(' ')[0]) ?? []).filter((a) => a.words === base)
        for (const name of list.split(',').map((x) => x.trim())) {
          const key = name.split(' ')[0]
          by.set(key, [...(by.get(key) ?? []), ...known.map((a) => ({ ...a, words: name }))])
          heads.set(name, [...(heads.get(name) ?? []), ...(heads.get(base) ?? [])])
        }
      }
      expect(acts.keys()).toEqual([...by.keys()])
      // номер блока узнаём по самому блоку: один и тот же объект — один и тот же номер
      const number = new Map<object, number>()
      const same: string[] = []
      for (const [key, list] of by) {
        const got = acts.get(key)!
        if (got.length !== list.length || got.some((a, i) => a.words.join(' ') !== list[i].words || (a.rank ?? 0) !== list[i].rank)) same.push(key)
        got.forEach((a, i) => {
          if ((number.get(a.block) ?? list[i]?.at) !== list[i]?.at) same.push(`${key}: чужая рамка`)
          number.set(a.block, list[i]?.at)
        })
      }
      for (const [name, list] of heads) if (acts.heads(name).map((b) => number.get(b)).join() !== list.join()) same.push(`> ${name}`)
      expect(same).toEqual([])
      expect([acts.get('абракадабрить'), acts.has('абракадабрить'), acts.heads('абракадабрить')]).toEqual([undefined, false, []])
    })
  it('формы глаголов те же', () => {
    for (const wide of [false, true]) {
      const forms = new VerbForms(wide)
      const by = new Map<string, string[]>()
      const weak = new Set<string>()
      for (const row of (wide ? `${VERB_FORMS_PACK};${VERB_FORMS_LIVE}` : VERB_FORMS_PACK).split(';')) {
        const [verb, n, tails] = row.split(':')
        for (const t of tails.split(',')) {
          const f = verb.slice(0, Number(n)) + t.replace('!', '')
          if (wide && /^(?:помоги|обними|спой|поиграй|расскажи|посоветуй|объясни|подскажи|скажи|покажи|научи|поговори|поддержи|напомни|ответь|дай|послушай|пожалей|похвали|погладь|придумай|пожелай|поздравь|успокой|рассмеши|развесели|пообщайся|поболтай|посиди|побудь)(?:те)?$/.test(f)) continue
          if (t.startsWith('!')) weak.add(f)
          by.set(f, [...(by.get(f) ?? []), verb])
        }
      }
      expect([...by].filter(([f, v]) => JSON.stringify(forms.get(f)) !== JSON.stringify(v) || forms.weak(f) !== weak.has(f)).map(([f]) => f)).toEqual([])
      expect([forms.get('абракадабра'), forms.has('абракадабра'), forms.weak('абракадабра')]).toEqual([undefined, false, false])
    }
  })
})
