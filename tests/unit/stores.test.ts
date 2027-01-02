import { describe, expect, it } from 'vitest'
import { Acts, isAct, isVerbForm, VerbForms } from '@/lib/ai/agents/act-store'
import { FRAME_FILES, frameIndex, headAt } from '@/lib/ai/agents/frame-store'
import { SAME_ACTS } from '@/lib/ai/agents/frames-new'
import { formOf, isNoun, maskOf, nounsOn, plain, startsWith, type Noun } from '@/lib/ai/agents/noun-store'
import { NOUN_CLASSES, NOUN_ENDINGS, NOUN_WORDS, NOUN_WORDS_LIVE } from '@/lib/ai/agents/nouns-pack'
import { isForm, lemmas } from '@/lib/ai/agents/russian-words'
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
    const forms = Array.from({ length: 12 }, (_, n) => form(n))
    const noun = { name: plain(form(gender === 'p' ? 6 : 0) ?? row.slice(0, colon)), gender, classes: row.slice(colon + 3).split(',').map((c) => classes[parseInt(c, 36)]) }
    return { ...noun, key: plain(words[0].stem), forms, first: firsts(forms), shown: JSON.stringify([noun.name, gender, noun.classes, forms]) }
  }
  const firsts = (forms: readonly (string | null)[]) => new Set(forms.filter((f) => f).map((f) => plain(f!.split(' ')[0])))
  // у каждого предмета формы раскладываются один раз: иначе сверка идёт полминуты, и на GitHub её обрывают
  const seen = new WeakMap<Noun, { first: ReadonlySet<string>; shown: string }>()
  const look = (n: Noun) => {
    let known = seen.get(n)
    if (!known) {
      const forms = Array.from({ length: 12 }, (_, f) => formOf(n, f))
      seen.set(n, (known = { first: firsts(forms), shown: JSON.stringify([n.name, n.gender, n.classes, forms]) }))
    }
    return known
  }
  for (const wide of [false, true])
    it(`${wide ? 'второй' : 'первый'} заход: те же предметы под каждым словом и в том же порядке`, () => {
      const by = new Map<string, ReturnType<typeof read>[]>()
      for (const pack of wide ? [NOUN_WORDS, NOUN_WORDS_LIVE] : [NOUN_WORDS]) for (const row of pack.split(';')) {
        const noun = read(row)
        const list = by.get(noun.key)
        if (list) list.push(noun)
        else by.set(noun.key, [noun])
      }
      const words = new Set<string>()
      for (const list of by.values()) for (const n of list.slice(0, 3)) for (const f of [0, 1, 3, 9]) if (n.forms[f]) words.add(plain(n.forms[f]!.split(' ')[0]))
      const bad: string[] = []
      for (const w of words) {
        const want: string[] = []
        for (let cut = w.length; cut >= 0; cut--)
          for (const n of by.get(w.slice(0, cut)) ?? [])
            // «в шкафу» и «о шкафе»: у предложного бывает вторая форма, её знает только сам словарь
            if (n.first.has(w)) want.push(n.shown)
        const found = startsWith(w, wide)
        const got = found.filter(({ noun }) => look(noun).first.has(w))
        if (got.length !== want.length || got.some(({ noun }, i) => look(noun).shown !== want[i])) bad.push(w)
        if (found.some(({ noun, mask }) => mask !== maskOf(noun.words[0], w) || !mask)) bad.push(`${w}: падежи`)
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
      // и обратно: все глаголы одних рамок — без разворота всего словаря (02.01)
      const verbs = new Map<number, string[]>()
      for (const [key, list] of by) for (const at of new Set(list.map((a) => a.at))) verbs.set(at, [...(verbs.get(at) ?? []), key])
      for (const [block, at] of number) if ([...acts.verbsOf(block as Parameters<typeof acts.verbsOf>[0])].sort().join() !== verbs.get(at)!.sort().join()) same.push(`рамка ${at}: глаголы`)
      expect(verbs.size).toBe(number.size)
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

  // 02.01: «сделать то — и то — и то» думало по полторы секунды: глаголы рамки искали среди всех четырёх тысяч и разворачивали каждый
  it('спросить, какие глаголы у рамок, — не значит развернуть весь словарь', () => {
    const acts = new Acts(true)
    const open = () => (acts as unknown as { raws: Map<string, unknown> }).raws.size
    const blocks = acts.get('сделать')!.map((a) => a.block)
    const before = open()
    expect(blocks.flatMap((b) => acts.verbsOf(b))).toContain('сделать')
    expect(open()).toBe(before)
  })
})

/** У слова с опиской перебирают тысячу написаний (slips.ts), и почти все — не слова. Короткий путь обязан говорить то же, что длинный (02.01) */
describe('есть ли такое слово', () => {
  const words = (
    'восьмиклапанник помыть помой помогите обними поговори поиграй посуда посуду шкафу шкафе окна дети кофе пальто ключи ножницы ёлка зонтик ' +
    'выгулять пропылесосить посудомойка записаться заявление вазовский околосветовую губозакатывательную денюшку коментарий пожалуста а и из по'
  ).replace(/ё/g, 'е').split(' ')
  const abc = 'абвгдежзийклмнопрстуфхцчшщъыьэюя'
  const slips = words.flatMap((w) => [
    w,
    ...[...w].flatMap((_, i) => [w.slice(0, i) + w.slice(i + 1), ...[...abc].filter((_, n) => (n + i) % 3 === 0).flatMap((c) => [w.slice(0, i) + c + w.slice(i + 1), w.slice(0, i) + c + w.slice(i)])]),
  ])
  it('предмет, действие, форма глагола и слово из словаря — как при полном поиске', () => {
    const acts = [new Acts(false), new Acts(true)]
    const forms = [new VerbForms(false), new VerbForms(true)]
    const bad = [...new Set(slips)].filter(
      (w) =>
        isNoun(w) !== [false, true].some((wide) => startsWith(w, wide).some(({ noun }) => noun.words.length === 1)) ||
        isAct(w) !== acts.some((a) => a.has(w)) ||
        isVerbForm(w) !== forms.some((f) => f.has(w)) ||
        isForm(w) !== lemmas(w).size > 0,
    )
    expect(bad).toEqual([])
    expect(slips.filter(isForm).length).toBeGreaterThan(100)
    expect(['посуду', 'шкафе', 'ножницы'].every(isNoun)).toBe(true)
    expect(['помой', 'обними'].every(isVerbForm)).toBe(true)
    expect([isNoun('сдклать'), isVerbForm('сдклать'), isForm('сдклать'), isAct('сдклать'), isNoun(''), isForm('')]).toEqual([false, false, false, false, false, false])
  })
})
