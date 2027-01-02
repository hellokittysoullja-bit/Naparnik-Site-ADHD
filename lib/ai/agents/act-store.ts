import { FRAME_FILES, frameIndex, headAt, rowsAt } from './frame-store'
import { SAME_ACTS } from './frames-new'
import { plain } from './noun-store'
import { VERB_FORMS_LIVE, VERB_FORMS_PACK } from './verbs-pack'

/**
 * Действия конструктора (compose.ts): под каким глаголом какие рамки стоят и какие у глагола формы. Глаголов четыре тысячи, написаний с
 * предлогами — полсотни тысяч, а во фразе глагол один: раньше при первой фразе собирались все (27 МБ памяти телефона), теперь — только
 * названный (01.01). Ответы те же: сверка со всем списком — tests/unit/stores.test.ts
 */
/** отбор предметов: слова, классы и группы (wide — отдельно: точное важнее общего); not и less — кроме каких слов и групп */
export type Flat = { words: ReadonlySet<string>; classes: ReadonlySet<string> }
export type Sel = Flat & { wide: readonly Flat[]; not: ReadonlySet<string>; less: readonly Flat[]; stems: readonly string[]; any?: '*' | '-' | 'both' | '?' }
/** near — строка годится, только если рядом стоит такое слово: «=уши + @питомец», «=бельё + из =стиралка»; preps — с каким предлогом */
export type Row = Sel & { near?: Sel & { preps: Set<string> | null }; steps?: string; go?: string; who: string; head: string }
export type Block = { at: number; head: string; read: () => string; rows?: Row[]; verbs?: readonly string[] }
/** одно написание действия: слова, предлоги, которыми оно управляет предметом (пусто — без предлога), рамки */
/** fix — строка из файла исправлений (plans/fix.txt): планы там для отдельных предметов, главным блоком глагола она не бывает */
export type Act = { words: string[]; preps: readonly string[]; block: Block; both: boolean; rank?: number; fix?: true }

/** у этих действий предмет бывает и с предлогом, и без: «позвонить маме», «позвонить в банк» */
const WITH: Readonly<Record<string, readonly string[]>> = {
  сходить: ['в', 'во', 'на', 'к', 'ко', 'по', 'до'], позвонить: ['в', 'во', 'на'], написать: ['в', 'во'], отправить: ['в', 'во'], 'подать': ['на'], отвезти: ['к'], проверить: [], записать: [],
}
const TWIN_PREP: Readonly<Record<string, readonly string[]>> = { в: ['во'], к: ['ко'], с: ['со'], о: ['об', 'обо'], из: ['изо'], под: ['подо'], над: ['надо'], перед: ['передо'] }
/** «помоги с деньгами», «обними меня», «поиграй со мной» — просьба к коту, а не дело «помочь», «обнять»: во втором заходе так глаголы не узнаём */
const TO_CAT = /^(?:помоги|обними|спой|поиграй|расскажи|посоветуй|объясни|подскажи|скажи|покажи|научи|поговори|поддержи|напомни|ответь|дай|послушай|пожалей|похвали|погладь|придумай|пожелай|поздравь|успокой|рассмеши|развесели|пообщайся|поболтай|посиди|побудь)(?:те)?$/

type Names = readonly { name: string; preps: readonly string[] }[]
const named: Names[] = []
/** заголовок блока: «глагол (предлог, предлог), синоним»; разбирается один раз на оба захода */
const namesAt = (at: number): Names =>
  (named[at] ??= [...headAt(at).matchAll(/([^,(]+)(?:\(([^)]*)\))?,?/g)].map((m) => ({ name: plain(m[1]).trim(), preps: (m[2] ?? '').split(',').map((p) => p.trim()).filter(Boolean) })).filter((x) => x.name))

/** «отзвониться» — это «позвонить»: те же рамки под другим словом. Порядок строк важен: строка видит только то, что записано выше */
type Same = { line: number; name: string; base: string }
let sames: Map<string, Same[]> | undefined
/** те же строки с другого конца: какие действия записаны «тем же», что это */
let based: Map<string, Same[]> | undefined
function sameActs(first: string): readonly Same[] {
  if (!sames) {
    sames = new Map()
    based = new Map()
    SAME_ACTS.split('\n').forEach((text, line) => {
      const colon = text.indexOf(': ')
      if (colon < 0) return
      const base = plain(text.slice(0, colon))
      for (const name of text.slice(colon + 2).split(',').map((x) => plain(x).trim())) {
        const key = name.split(' ')[0]
        const same = { line, name, base }
        sames!.set(key, [...(sames!.get(key) ?? []), same])
        based!.set(base, [...(based!.get(base) ?? []), same])
      }
    })
  }
  return sames.get(first) ?? []
}

/** все действия одного захода: первый не видит строк из живых фраз */
export class Acts {
  private readonly acts = new Map<string, Act[] | undefined>()
  private readonly raws = new Map<string, Act[]>()
  private readonly blocks = new Map<number, Block>()
  constructor(private readonly wide: boolean) {}

  private places(first: string): readonly number[] {
    const { by, files } = frameIndex()
    const list = by.get(first) ?? []
    return this.wide ? list : list.filter((at) => at < files[FRAME_FILES - 1])
  }
  private block(at: number): Block {
    let b = this.blocks.get(at)
    if (!b) this.blocks.set(at, (b = { at, head: namesAt(at)[0].name, read: () => rowsAt(at) }))
    return b
  }
  /** как записано в рамках, без строк «то же самое» */
  private raw(first: string): Act[] {
    let out = this.raws.get(first)
    if (out) return out
    out = []
    // первый файл — исправления (plans/fix.txt): его строки раньше всех и в обоих заходах; последний — строки из живых фраз
    const { files } = frameIndex()
    const fixes = files[1]
    const last = files[FRAME_FILES - 1]
    for (const at of this.places(first)) {
      const block = this.block(at)
      const fix = at < fixes
      const names = namesAt(at)
      for (const { name, preps: led } of names) {
        const words = name.split(' ')
        if (words[0] !== first) continue
        // «подготовиться ко встрече», «узнать об отце»: второе написание того же предлога
        const preps = this.wide || fix ? [...led, ...led.flatMap((p) => (TWIN_PREP[p] ?? []).filter((x) => !led.includes(x)))] : led
        out.push({ words, preps: preps.length ? preps : (WITH[block.head] ?? preps), block, both: !preps.length && block.head in WITH, ...(fix ? { fix: true as const } : {}), ...(at >= last ? { rank: names.findIndex((x) => x.name === name) + 1 } : {}) })
      }
    }
    // «поговорить с другом»: строка, которая с этого глагола и начинается, точнее той, где он стоит в хвосте («помириться, мириться, поговорить»)
    if (this.wide) out.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    this.raws.set(first, out)
    return out
  }
  private until(first: string, line: number): Act[] {
    const more = sameActs(first).filter((s) => s.line < line)
    if (!more.length) return this.raw(first)
    return [...this.raw(first), ...more.flatMap((s) => this.until(s.base.split(' ')[0], s.line).filter((a) => a.words.join(' ') === s.base).map((a) => ({ ...a, words: s.name.split(' ') })))]
  }
  get(first: string): Act[] | undefined {
    if (!this.acts.has(first)) this.acts.set(first, this.has(first) ? this.until(first, Infinity) : undefined)
    return this.acts.get(first)
  }
  has(first: string): boolean {
    return this.places(first).length > 0 || sameActs(first).length > 0
  }
  /** первые слова всех действий, в порядке рамок */
  keys(): string[] {
    const { by, files } = frameIndex()
    const last = files[FRAME_FILES - 1]
    sameActs('')
    return [...new Set([...[...by].filter(([, list]) => this.wide || list[0] < last).map(([w]) => w), ...sames!.keys()])]
  }
  /** Первые слова всех действий, у которых эти рамки: «помыть», «вымыть». Идём от самих рамок: заголовок и «то же самое» к нему. Искать их
   *  среди всех глаголов — значит развернуть весь словарь: «сделать то — и то — и то» думало по секунде (02.01) */
  verbsOf(block: Block): readonly string[] {
    if (block.verbs) return block.verbs
    sameActs('')
    // с какой строки «то же самое» действие знает эти рамки: строка видит только то, что выше неё
    const since = new Map(namesAt(block.at).map((n) => [n.name, -1]))
    const next = [...since.keys()]
    for (const name of next)
      for (const s of based!.get(name) ?? [])
        if (s.line > since.get(name)! && s.line < (since.get(s.name) ?? Infinity)) {
          since.set(s.name, s.line)
          next.push(s.name)
        }
    return (block.verbs = [...new Set([...since.keys()].map((n) => n.split(' ')[0]))])
  }
  /** блоки исправлений */
  fixes(): Block[] {
    return Array.from({ length: frameIndex().files[1] }, (_, at) => this.block(at))
  }
  /** блоки с таким действием в заголовке: «> помыть» */
  heads(name: string, line = Infinity): Block[] {
    const first = name.split(' ')[0]
    return [
      ...this.places(first).flatMap((at) => namesAt(at).filter((n) => n.name === name).map(() => this.block(at))),
      ...sameActs(first).filter((s) => s.name === name && s.line < line).flatMap((s) => this.heads(s.base, s.line)),
    ]
  }
}

// ───────────────────────────── формы глаголов ─────────────────────────────
type Forms = { verb: string; stem: string; tails: string }
let rows: { list: Forms[]; live: number; by: Map<string, number[]> } | undefined
function formRows() {
  if (rows) return rows
  const list: Forms[] = []
  const by = new Map<string, number[]>()
  for (const pack of [VERB_FORMS_PACK, VERB_FORMS_LIVE])
    for (const row of pack.split(';')) {
      const a = row.indexOf(':')
      const b = row.indexOf(':', a + 1)
      const verb = row.slice(0, a)
      const stem = verb.slice(0, Number(row.slice(a + 1, b)))
      const same = by.get(stem)
      if (same) same.push(list.length)
      else by.set(stem, [list.length])
      list.push({ verb, stem, tails: `,${row.slice(b + 1)},` })
    }
  return (rows = { list, live: VERB_FORMS_PACK.split(';').length, by })
}
/** есть ли такое действие или форма глагола хоть в одном из заходов */
export const isAct = (first: string): boolean => frameIndex().by.has(first) || sameActs(first).length > 0
export function isVerbForm(form: string): boolean {
  const { list, live, by } = formRows()
  const known = TO_CAT.test(form) ? live : list.length
  for (let cut = form.length; cut >= 0; cut--)
    for (const n of by.get(form.slice(0, cut)) ?? []) {
      if (n >= known) continue
      const { tails } = list[n]
      const end = `${form.slice(cut)},`
      if (tails.includes(`,${end}`) || tails.includes(`,!${end}`)) return true
    }
  return false
}
/** «помой», «помою», «помыл» → «помыть»; weak — форма, которая бывает и другим словом */
export class VerbForms {
  private readonly seen = new Map<string, { verbs: string[] | undefined; weak: boolean }>()
  constructor(private readonly wide: boolean) {}
  private look(form: string) {
    const was = this.seen.get(form)
    if (was) return was
    const { list, live, by } = formRows()
    const hits: [number, boolean][] = []
    if (!(this.wide && TO_CAT.test(form)))
      for (let cut = form.length; cut >= 0; cut--)
        for (const n of by.get(form.slice(0, cut)) ?? []) {
          if (!this.wide && n >= live) continue
          const { tails } = list[n]
          const end = `${form.slice(cut)},`
          if (!tails.includes(end)) continue
          if (tails.includes(`,${end}`)) hits.push([n, false])
          if (tails.includes(`,!${end}`)) hits.push([n, true])
        }
    hits.sort((a, b) => a[0] - b[0])
    const out = { verbs: hits.length ? hits.map(([n]) => list[n].verb) : undefined, weak: hits.some(([, w]) => w) }
    if (this.seen.size > 3000) this.seen.clear()
    this.seen.set(form, out)
    return out
  }
  get(form: string): string[] | undefined {
    return this.look(form).verbs
  }
  has(form: string): boolean {
    return !!this.look(form).verbs
  }
  weak(form: string): boolean {
    return this.look(form).weak
  }
}
