import { answerWithoutModel, exactTitle, knownPlan } from '@/lib/ai/agents/breakdown-base'
import { compileReply } from '@/lib/ai/answers'
import { blankTitle, breakable, complains, nameless } from '@/lib/break-task'
import { isFeeling } from '@/lib/care'
import { isInfinitive, isPast } from '@/lib/infinitive'
import { knowsVerb } from '@/lib/simple-plan'
import { urgentPlan } from '@/lib/urgent'
import { runsIn } from '@/lib/when'
import { hobbyIn, situations } from './situation'
import { cap, plain, words } from './text'

/**
 * Дело в переписке (31.12). Кот узнаёт дело тем же, чем Фокус и «Дела»: список собирает компилятор, план берётся из базы
 * (readyPlan → срочное → опасное → простой план по глаголу). Своё здесь одно: в разговоре к делу прилипают хвосты («написать
 * маме, давно не звонил»), рассказ и жалоба стоят рядом с делом, — их надо отрезать, а не разбивать на шаги.
 */
export type DealStep = { text: string; minutes?: number }
export type Deal = {
  /** слова человека без хвоста */
  title: string
  steps: DealStep[]
  from: 'base' | 'urgent' | 'danger' | 'simple' | 'general'
  /** названо без глагола («реферат», «собеседование»): уверенная карточка про это же важнее */
  loose?: true
  /** вещь просят прямо: «мне нужна справка» */
  asked?: true
  /** «в 10», «завтра» — как сказано */
  when?: string
  /** начало этого времени в минутах от полуночи, если названо: по нему дела встают в очередь */
  at?: number
}

/** чужими руками: «сделай за меня», «помой мне» — кот не сделает, но начать поможет */
const FOR_ME = /(?<!\p{L})(?:за меня|вместо меня|ты сам[аи]?|сам[аи]? сделай)(?!\p{L})/gu
export const wantsOther = (said: string) => new RegExp(FOR_ME.source, 'u').test(plain(said))

/** слово, с которого начинается не дело, а рассказ о нём */
const TAIL =
  /^(?:мне|меня|я|он|она|они|оно|мы|там|тут|давно|месяц\p{L}*|недел\p{L}*|год|года|лет|полгода|уже|все|всё|никак|фу|фуу|ужас|бр+|блин|капец|потому|чтобы|чтоб|пока|если|когда|котор\p{L}*|наконец|ведь|же|хотя|хоть|стыдно|страшно|боюсь|лень|тяжело|сложно|надоел\p{L}*|достал\p{L}*|не|ни|а|но|что|как|где|третий|второй|очень|прям|просто|кстати|пожалуйста|плиз|помоги|поможешь|самой|самому|сам|сама)$/u
const PREP = /^(?:на|в|во|за|для|с|со|у|по|от|из|к|ко|о|об|про|перед|после|до|через|над|под|при|без|между)$/u
const LINK = /^(?:и|или|да|либо|а|но|на|в|за|для|с|у|по|от|из|к|о|до|через|перед|после)$/u
/** после этих слов инфинитив — продолжение, а не новое дело: «начать писать», «сходить купить» */
const LEADS = /^(?:начать|начинать|закончить|продолжить|попробовать|успеть|помочь|забыть|хотеть|мочь|надо|нужно|пора|хочу|могу|пойти|сходить|съездить|поехать|заставить|не|чтобы|чтоб|как|решить|решиться|собраться|сесть|научиться|учиться|перестать|бросить|или|хотя|дать|бы)$/u

const lower = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const wordList = (s: string): string[] => s.match(/[\p{L}\p{N}«»"%№/.:-]+/gu) ?? []
const bare = (w: string) => lower(w).replace(/[^\p{L}\p{N}-]/gu, '')

/** «Полить цветы вынести мусор протереть пыль» — три дела, а не одно */
export function splitVerbs(item: string): string[] {
  const list = wordList(item)
  const out: string[][] = [[]]
  list.forEach((w, i) => {
    const b = bare(w)
    const prev = i ? bare(list[i - 1]) : ''
    const last = out.at(-1)!
    if (i && last.length && isInfinitive(b) && !LEADS.test(prev) && (last.length > 1 || (isInfinitive(prev) && exactTitle(cap(prev))))) out.push([])
    out.at(-1)!.push(w)
  })
  return out.map((ws) => {
    while (ws.length > 1 && LINK.test(bare(ws.at(-1)!))) ws.pop()
    return ws.join(' ')
  })
}

/** без времени и слов-паразитов: «Помыть бы кошку вечером» → «Помыть кошку» */
function untimed(text: string): { text: string; when?: string; at?: number } {
  const runs = runsIn(text)
  if (!runs.length) return { text }
  let out = text
  for (const r of [...runs].reverse()) out = `${out.slice(0, r.from)} ${out.slice(r.to)}`
  const ws = wordList(out)
  while (ws.length > 1 && LINK.test(bare(ws.at(-1)!))) ws.pop()
  // «подготовиться к экзамену»: «к экзамену» здесь не срок, а само дело
  if (ws.length === 1 && isInfinitive(bare(ws[0])) && exactTitle(text) && !exactTitle(ws[0])) return { text }
  const found = runs.flatMap((r) => r.pieces).find((p) => p.found.h !== undefined)?.found
  // «забрать ребёнка из сада в 5» — это 17:00; «поезд в 5» и «в 5 утра» остаются утром
  const late = found?.h !== undefined && found.h >= 1 && found.h <= 6 && !/утр|ноч|встать|проснуться|подъем|подъём|поезд|самолет|самолёт|рейс|будильник|выехать|вылет/iu.test(text)
  return {
    text: ws.length ? ws.join(' ') : text,
    when: text.slice(runs[0].from, runs[0].to).trim(),
    at: found?.h !== undefined ? (found.h + (late ? 12 : 0)) * 60 + (found.m ?? 0) : undefined,
  }
}

/** дело без хвоста: до первой запятой или слова, с которого начался рассказ */
function trimmed(text: string): string {
  const head = text.split(/[,;!?…]|\.(?:\s|$)|\s[-—–]\s/u)[0]
  const ws = wordList(head).filter((w, i) => i === 0 || !/^(?:бы|б|ли|уж|наконец-то|срочно|быстро|быстренько|хотя)$/u.test(bare(w)))
  let end = ws.length
  for (let i = 1; i < ws.length; i++) {
    // «позвонить мне в банк» — «мне» сразу после глагола ещё не рассказ
    if (TAIL.test(bare(ws[i])) && !(i === 1 && /^(?:мне|все|всё|там|тут|уже|очень)$/u.test(bare(ws[i])))) {
      end = i
      break
    }
  }
  const cut = ws.slice(0, end)
  while (cut.length > 1 && LINK.test(bare(cut.at(-1)!))) cut.pop()
  return cut.join(' ')
}

/** короче и короче: «сварить борщ на три дня» → «сварить борщ». Первая группа после глагола остаётся всегда */
function shorter(text: string): string[] {
  const ws = wordList(text)
  const out: string[] = []
  if (/^(?:начать|начинать|закончить|доделать)$/u.test(bare(ws[0] ?? '')) && isInfinitive(bare(ws[1] ?? '')) && ws.length > 2) {
    out.push(cap(ws.slice(1).join(' ')))
    return [...out, ...shorter(out[0])]
  }
  for (let i = ws.length - 1; i > 1; i--) if (PREP.test(bare(ws[i])) && i > (PREP.test(bare(ws[1])) ? 2 : 1)) out.push(ws.slice(0, i).join(' '))
  if (ws.length > 3 && !out.length) out.push(ws.slice(0, 3).join(' '))
  const two = ws.slice(0, PREP.test(bare(ws[1] ?? '')) ? 3 : 2).join(' ')
  if (ws.length > 2 && !out.includes(two) && two !== text) out.push(two)
  return out
}

type Known = { steps: DealStep[]; from: Deal['from']; made?: true } | null
const zip = (steps: readonly string[], minutes: readonly (number | undefined)[] | undefined): DealStep[] =>
  steps.map((text, i) => ({ text, ...(minutes?.[i] ? { minutes: minutes[i] } : {}) }))

const plans = new Map<string, Known>()
/** план из базы для этих слов; опечатка в разговоре уводит в чужое дело, поэтому не годится (урок 30.12) */
function fromBase(phrase: string): Known {
  const k = lower(phrase)
  const had = plans.get(k)
  if (had !== undefined) return had
  const p = knownPlan(phrase)
  const got: Known = p && !p.typo ? { steps: zip(p.steps, p.minutes), from: p.from, made: p.made } : null
  if (plans.size > 400) plans.clear()
  plans.set(k, got)
  return got
}

/** Настоящий план для названного дела: точное название, целиком, без хвоста, короче; в крайнем случае — простой по глаголу */
export function planFor(phrase: string): { steps: DealStep[]; from: Deal['from'] } | null {
  const tries = [phrase, ...shorter(phrase)]
  // «написать отзыв о человеке»: план, где учтено каждое слово, вернее плана для «написать отзыв»
  if (!exactTitle(phrase)) {
    const whole = fromBase(phrase)
    if (whole?.made) return whole
  }
  for (const t of tries) if (exactTitle(t)) {
    const hit = fromBase(t)
    if (hit) return hit
  }
  for (const t of tries.slice(0, 3)) {
    const hit = fromBase(t)
    if (hit) return hit
  }
  const r = answerWithoutModel({ task: phrase })
  if (r.kind !== 'steps') return null
  return { steps: zip(r.steps, r.minutes), from: knowsVerb(phrase) ? 'simple' : 'general' }
}

/** «начать писать диплом» → «писать диплом»: начать — это и есть первый шаг */
function startOnly(text: string): string {
  const ws = wordList(text)
  return ws.length > 2 && /^(?:начать|начинать|взяться|приняться|заставить|попробовать|успеть)$/u.test(bare(ws[0])) && isInfinitive(bare(ws[1])) ? ws.slice(1).join(' ') : text
}

/** рядом с инфинитивом это значит «не делаю» или выбор */
const STATE = /^(?:жалко|нечего|некуда|некому|некогда|невозможно|нельзя|бесполезно|или|надоело|перестал[аи]?|бросил[аи]?|запрещено|противно|бессмысленно|вредно|полезно|можно|люблю|обожаю|ненавижу|умею|могу|забываю|теряю|бросаю|откладываю|помогает|помогают|мешает|мешают|норм)$/u
/** «опять слился с тренировки», «не успела сдать проект»: рассказ о том, что не вышло, а не новое дело */
const MISSED = /(?<!\p{L})(?:слил(?:ся|ась)|сорвал(?:ся|ась)|прогулял\p{L}*|пропустил\p{L}*|профукал\p{L}*|проспал\p{L}*|забил[аи]?\s+на|не\s+(?:успел|смог|дош[её]л|дошла|стал|вышло|получилось|удалось|сделал|сдал|пош[её]л|пошла)\p{L}*)(?!\p{L})/u
const VERB_ALONE = /^(?:не\s+)?\p{L}+$/u
const NOT_DEAL = /^(?:ебать|идти|звать|ругать|убить|спеть|петь|вести|благодарить|начинать|продолжать|деть|съесть|тянуть|копить|терять|ставить|зажечь|уснуть|заснуть|спать|встать|вставать|проснуться|начать|начинать|собраться|сосредоточиться|взяться|приступить|сделать|делать|жить|терпеть|плакать|успокоиться|расслабиться|сойти|понять|знать|быть|стать|думать|говорить|болтать|поговорить|поболтать|пообщаться|молчать|забыть|вспомнить|помнить|справиться|дожить|выжить|уйти|исчезнуть|сдохнуть|умереть|перестать|бросить|хватить|смочь|уметь|успеть|попробовать|вылезти|вылезать|отлипнуть|оторваться|отвлечься|играть|существовать|думать|мечтать|страдать|орать|кричать|реветь|ругаться|бесить|достать|выносить|ответить|спросить|рассказать|объяснить|узнать|казаться|бояться|сидеть|лежать|ждать|хотеть|мочь|остаться|забить|послать|верить|любить|смотреть|слушать|видеть|посмотреть|заставить|заставлять|посоветовать|подсказать|помочь|сказать|прокрастинировать|откладывать|отвлекаться|опаздывать|опоздать|устать|уставать|злиться|волноваться|переживать|нервничать)$/u
/** с предметом эти глаголы — всё-таки дело: «посмотреть кран», «ответить бабушке» */
const WITH_OBJECT = /^(?:делать|ответить|спросить|узнать|рассказать|объяснить|посмотреть|уйти|помочь|забрать|сказать|сделать|попробовать|бросить|вспомнить)$/u

/** прошедшее без «-л»: «эксель завис», «привык и не замечаю» */
const SHORT_PAST = /^(?:завис|сдох|погас|промок|зам[её]рз|исчез|помер|высох|привык|отвык|увяз|погряз|озяб|умер|оглох|затих|прилип|залип|охрип|осип|возник|сник|подох|засох|утих|облез|слез|влез|залез|вылез|испек|вынес|принес|отнес)$/u
/** «устал как собака», «сонный как муха»: сравнение, а не собака и не муха */
const LIKE = /(?<=\p{L}(?:ый|ий|ой|ая|яя|ые|ие|л|ла|ли|лся|лась|ен|на|ны)\s)(?:как|словно|будто)\s+(?!(?:мне|я|ты|он|она|это|бы|же|раз|только|можно|нужно|надо|обычно|всегда|минимум|максимум)(?!\p{L})|\p{L}+(?:ть|ти|чь)(?:ся|сь)?(?!\p{L}))\p{L}+/giu
/** «я сегодня машина», «я тряпка» — о себе */
const OPINION =
  /(?<!\p{L})(?:это|вообще|просто)\s+(?:смешно|глупо|странно|нормально|бред|реально|поздно|плохо|хорошо|ужас\p{L}*|тупо|сложно|трудно|пытка|мучение|ад|каторга|как\s+называется)(?!\p{L})|(?<!\p{L})(?:ничего\s+не\s+могу\s+с|готов[аы]?\s*$|нельзя\s+\p{L}+(?:ть|ти|чь)|а\s+уже(?!\s+(?:\d|вечер|ночь|поздно|утро|завтра|сегодня|полночь|час|два|три))|хочется\s+(?:сбежать|закрыть|бросить|исчезнуть|спрятаться|выть|орать|реветь|плакать|убежать|уйти|свалить)|как\s+называется|убивать|придушить|(?:зудит|грыз[её]т|кажется|чувство|чувствую|мысль|голос)\s+что\s+(?:надо|нужно|пора))(?!\p{L})/iu
const I_AM = /^я\s+(?:(?:сегодня|сейчас|просто|такая|такой|прям|вообще|как|опять|уже)\s+)*\p{L}+[.!]*$/iu
/** «играю», «теряю», «беру» — о себе сейчас; «скажи», «спой», «убери» — просьба к коту (дела из неё — IMPERATIVE) */
const SAYS_I = /(?:ю|у|юсь|усь|аем|яем|ешь|ишь)$/u
const ORDER = /(?:й|йте|и|ите)$/u
const NEED = /(?<!\p{L})(?:надо|нужно|пора|хочу|помоги|не\s+могу|никак|мне\s+бы|собираюсь|придется|осталось|заставить)(?!\p{L})/u
/** «лишь бы не писать», «вместо того чтобы мыть»: этого-то человек и не делает */
const DODGE = /(?:лишь|только)\s+бы\s+не\s+[^.!?]*|вместо\s+(?:того\s+)?(?:чтобы?\s+)?[^.!?]*/giu
const WILL = /(?<!\p{L})(?:сейчас|щас|ща|потом|собираюсь|планирую|завтра|послезавтра|буду|пойду|сегодня|вечером|утром|днем)(?!\p{L})/u

/** «надо сходить в магазин» → «сходить в магазин»: «надо» в названии дела не нужно */
const HAVE_TO = /^(?:(?:мне|срочно|сегодня|завтра|ещ[её]|очень|тоже|уже|так)\s+)*(?:надо|нужно|пора|необходимо|придется|прид[её]тся|должен|должна|собираюсь|планирую)\s+(?:(?:бы|мне|срочно|сегодня|уже|как-то|ещ[её])\s+)*(?=\p{L}+(?:ть|ти|чь)(?:ся|сь)?(?!\p{L}))/iu

/** Дело ли этот кусок. null — рассказ, чувство, заглушка */
/** «батон, молоко, корм»: план покупки по списку (basket в compose.ts) */
export const isList = (d: { steps: readonly DealStep[] }): boolean => d.steps.some((s) => s.text.startsWith('Взять по списку:'))

/** «мне нужна справка из поликлиники», «нужен пропуск»: вещь просят прямо, значит, это дело и без глагола */
const WANTED = /^(?:(?:и|а|но|ну|да|блин|короче|срочно|очень|ещ[её]|мне|нам|завтра|сегодня)[\s,]+)*(?:нужен|нужна|нужны)\s+(?=\p{L}{3,})/iu

/** «нужна работа», «нужны деньги», «мне нужен друг»: об этом говорят, а не разбивают слово на шаги */
const NO_THING = /^(?:работ|ден(?:ьги|ег)|друг|подруг|совет|помощ|поддержк|отдых|сон(?!\p{L})|мотивац|врем|сил|любов|человек|муж|жен|парень|девушк|врач|психолог|внимани|перерыв|пауз|тишин|покой|пинок|план(?!\p{L}))/iu

export function dealOf(piece: string, said = piece): Deal | null {
  const wanted = WANTED.test(piece.trim())
  const own = (wanted ? piece.trim().replace(WANTED, '') : piece.trim()).replace(/^(?:(?:и|а|но|или|ну|да|либо|хотя|бы|потом|ещ[её])\s+)+/iu, '').replace(HAVE_TO, '')
  // «батон, молоко, лампочка, корм»: вещи подряд — список покупок, это дело и без глагола, и резать его по запятым нельзя
  const many = wordList(own).length
  if (many > 1 && many <= 14 && !/[?!]/.test(said) && !isInfinitive(bare(wordList(own)[0]))) {
    const at = untimed(own)
    const list = fromBase(cap(at.text || own))
    if (list && isList(list)) return { title: cap(at.text || own), steps: list.steps, from: 'base', when: at.when, at: at.at }
  }
  if (wanted) {
    if (NO_THING.test(own)) return null
    const at = untimed(own.split(/[,;!?…]|\.(?:\s|$)/u)[0])
    const hit = wordList(at.text).length <= 8 ? fromBase(cap(at.text)) : null
    if (hit?.from === 'base') return { title: cap(at.text), steps: hit.steps, from: 'base', when: at.when, at: at.at, asked: true }
  }
  const clean = trimmed(startOnly(own))
  if (!clean || !breakable(clean) || /^(?:как|почему|зачем|что|сколько|когда|где|можно|какой|какая|какие)(?!\p{L})/iu.test(clean)) return null
  const time = untimed(clean)
  const title = cap(time.text || clean)
  const [first = '', second = '', ...others] = wordList(title).map(bare)
  // «выкидывать вещи жалко», «класть нечего туда», «поспать или доделать», «рисовать перестала» — о себе, а не дело
  if ([second, ...others].some((w) => STATE.test(w)) || others.concat(second).some((w) => isPast(w) && !/^(?:стекл|весл|чучел|одеял|покрывал)/u.test(w))) return null
  if (nameless(title) && !blankTitle(title)) return null
  if (MISSED.test(plain(said)) && !NEED.test(plain(said))) return null
  if (complains(title) || isFeeling(title)) return null
  // «хочу приготовить что-нибудь на ужин»: в разговоре об этом спрашивают («что есть дома?»), а не режут на шаги
  if (many < 8 && /(?:^|\s)(?:что|чего|куда|где|кого)-(?:то|нибудь)(?:\s|$)/iu.test(title)) return null
  const verb = isInfinitive(first) && first !== 'двести'
  // «не могу выбрать, с какой задачи начать» — вопрос, а не дело
  if (verb && /^(?:выбрать|решить|понять|определиться|знать|узнать)$/u.test(first) && /^(?:с|что|кого|какой|какую|какое|какие|как|куда|между|за|чем)$/u.test(second) && !exactTitle(title)) return null
  if (verb) {
    if (NOT_DEAL.test(first) && !(WITH_OBJECT.test(first) && second)) return null
    // один глагол: «поесть» — дело, а «обещала себе готовить», «кот мешает работать» — рассказ
    if (VERB_ALONE.test(title) && (/меша[ею]т|не\s+да[её]т|не\s+дают|отвлека[ею]т/u.test(plain(said)) || !exactTitle(title) || (words(plain(said)).length > 4 && !NEED.test(plain(said))))) return null
    // «а убирать мне», «делать это всё»
    if (/^(?:мне|тебе|ему|ей|им|нам|вам)$/u.test(second) && wordList(title).length < 3) return null
    if (/^(?:что-то|чего-то|что-нибудь|чего-нибудь|что|оно|это|его|её|их)$/u.test(second) && wordList(title).length < 3) return null
    // «не завтракала», «играю в доту» — рассказ о себе, а не дело; «завтра схожу в банк» — дело
    const text = plain(said)
    const list = words(text)
    if (!list.includes(first)) {
      const root = first.replace(/(?:ть|ти|чь)(?:ся|сь)?$/u, '').slice(0, 5).replace(/[аеиоуыяюэ]+$/u, '')
      const told = root.length > 1 ? list.find((w) => w.startsWith(root) && w !== first) : undefined
      if (told && (isPast(told) || SHORT_PAST.test(told))) return null
      if (told && ORDER.test(told)) return null
      if (told && SAYS_I.test(told) && !time.when && !WILL.test(text)) return null
      if (!told && !fromBase(title)) return null
    }
  } else {
    // «купил молоко», «оплатил курс»: уже сделано, а база по этим словам нашла бы план «купить» и «оплатить»
    if (isPast(first)) return null
    // без глагола — только то, что база знает делом: «врач в 10», «курсовая», «посуда». Сложенное из одного предмета в разговоре не
    // дело: «помидор мне не заходит» — не «купить помидор», «вина такая, что не могу начать» — не «купить вина»
    const hit = exactTitle(title) || (wordList(title).length <= 4 && fromBase(title))
    if (!hit || (typeof hit === 'object' && hit.made)) return null
  }
  // «цели ставлю», «ложусь и ничего»: рассказ, а не название дела
  if ([second, ...others].some((w) => /^(?:ничего|ничем|хочется|никак|никуда|нигде|сел|села|л[её]г|легла|тишина)$/u.test(w)) || (!verb && [first, second, ...others].some((w) => /(?:аю|яю|влю|плю|млю|блю|рую|ьзую)$/u.test(w)))) return null
  const plan = planFor(title)
  // «а деньги где брать» — вопрос, даже без знака вопроса
  if (plan?.from === 'general' && /(?<!\p{L})(?:где|куда|откуда|зачем|почему)(?!\p{L})/u.test(plain(said))) return null
  if (!plan || !plan.steps.length || (!verb && plan.from === 'general')) return null
  return { title, steps: plan.steps, from: plan.from, ...(verb ? {} : { loose: true as const }), when: time.when, at: time.at }
}

/** «помой за меня посуду» → «помой посуду»: просьбу к коту читаем как своё дело */
const unwrap = (said: string) =>
  said
    .replace(new RegExp(FOR_ME.source, 'giu'), ' ')
    .replace(DODGE, ' ')
    .replace(/\([^)]*\)/gu, ' ')
    .replace(/(?<!\p{L})(?:напомни(?:\s+мне)?|пожалуйста|плиз|котик|кот|слушай|короче|типа|блин|блять|бля|сука|нахуй|нахер)(?!\p{L})/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const IMPERATIVE: Readonly<Record<string, string>> = {
  сделай: 'сделать', помой: 'помыть', напиши: 'написать', закажи: 'заказать', купи: 'купить', позвони: 'позвонить', убери: 'убрать', приготовь: 'приготовить', свари: 'сварить', реши: 'решить', запиши: 'записать', разбери: 'разобрать', отправь: 'отправить', оплати: 'оплатить', найди: 'найти', переведи: 'перевести', вынеси: 'вынести', погладь: 'погладить', постирай: 'постирать', почисти: 'почистить', прочитай: 'прочитать', полей: 'полить', накорми: 'накормить', составь: 'составить',
}

/** «разбей мне уборку», «разломай на шаги отчёт»: просьба разбить — само дело то, что после неё */
const BREAK = /^(?:(?:а|ну|кот\p{L}*|давай|можешь|пожалуйста|помоги)[\s,]+)*(?:разбей|разбить|разломай|раздроби|раздели|разложи|распиши|покроши)(?:\s+(?:мне|пожалуйста|плиз|на\s+(?:шаги|кусочки|части|этапы|мелкие\s+шаги)|дело|задачу|задание|вот\s+это|это))*[\s,:-]+/iu

/** обращения: «деточка, хочу разобрать шкаф» */
const DEAR = /^(?:(?:ну|ой|эй|слушай|привет|а|и)[\s,]+)*(?:деточка|милый|милая|дружок|друг|дружище|солнышко|зайка|зая|братан|бро|чувак|кот[а-яё]*|мурзик|барсик|рыжий|малыш|дорогой|родной|товарищ)[\s,!.]+/iu
/** предмет раньше глагола: «пока я буду налоги разбирать», «про цветы, пересадить надо» → глагол вперёд */
const ABOUT = /(?:давай\s+)?(?:лучше\s+)?(?:про|насч[её]т|по\s+поводу)\s+(\p{L}{3,}(?:\s+\p{L}{3,})?)[\s,]+(?:их\s+|его\s+|е[её]\s+)?(\p{L}+(?:ть|ти|чь))(?:\s+(?:надо|нужно|пора|хочу))?(?!\p{L})/iu
const WHILE = /пока\s+(?:я\s+)?(?:буду\s+|сяду\s+|начну\s+)?((?:\p{L}{3,}\s+){1,2})(\p{L}+(?:ать|ять|ить|еть|ыть|оть|уть|ти|чь))(?!\p{L})/iu
/** «пойду посуду помою»: глагол после предмета */
const OBJECT_FIRST = /(?<!\p{L})(пойду|схожу|сяду|побегу|буду)\s+(\p{L}{3,}(?:у|ю|ы|и|а|я|ь|о|е))\s+(\p{L}{3,}[ую](?:сь)?)(?!\p{L})/iu
function turned(said: string): string {
  const text = said.replace(DEAR, '').replace(OBJECT_FIRST, '$1 $3 $2')
  const m = ABOUT.exec(text) ?? WHILE.exec(text)
  return m && isInfinitive(lower(m[2])) && !isInfinitive(lower(m[1].trim().split(/\s+/)[0])) ? `${m[2]} ${m[1].trim()}` : text
}

const AS_DEED = /^(?:(?:я|мы|скоро|завтра)\s+)*(?:собираюсь|собираемся)\s+(?:в|на)\s+(?:\p{L}+\s*){1,3}[.!]*$|^(?:я\s+)?(?:хочу|хочется|нужен|пора)\s+порядка?\s+(?:в|на)\s+(?:\p{L}+\s*){1,3}[.!]*$|^(?:я\s+)?(?:хочу|хочется|нужен|пора)\s+порядок\s+(?:в|на)\s+(?:\p{L}+\s*){1,3}[.!]*$/iu
/** Все дела фразы по порядку. Пусто — человек говорил не о делах */
export function dealsIn(said: string): Deal[] {
  if (I_AM.test(said.trim()) || OPINION.test(said)) return []
  // «собираюсь в отпуск», «хочу порядок в телефоне»: дело без глагола дела
  const wish = AS_DEED.test(said.trim()) ? planFor(said.trim().replace(/[.!\s]+$/u, '')) : null
  if (wish?.steps.length) return [{ title: cap(said.trim().replace(/[.!\s]+$/u, '')), steps: wish.steps, from: wish.from }]
  let text = turned(unwrap(said).replace(BREAK, '').replace(LIKE, ' '))
  const first = lower(text.split(/\s+/)[0] ?? '')
  if (IMPERATIVE[first]) text = text.replace(/^\S+(?:\s+мне)?/u, IMPERATIVE[first])
  const out: Deal[] = []
  const hobby = hobbyIn(text)
  const again = hobby ? planFor(hobby) : null
  if (hobby && again) return [{ title: hobby, steps: again.steps, from: again.from, ...clock(text) }]
  // «курсовая по истории»: дело называется словами человека, глагол ему не приписываем (владелец, 22.11)
  // «а теперь ванная», «потом кухня»: следующее дело, названное одним предметом
  const next = text.replace(/^(?:(?:а|и|ну|так|вс[её]|ладно|ок)\s+)*(?:теперь|потом|дальше|следом|осталась|остался|осталось|остались)\s+(?=\p{L}{3,})/iu, '')
  const named = wordList(text).length <= 5 ? dealOf(text) ?? (next !== text ? dealOf(next) : null) : null
  if (named && (named.loose || named.asked || isList(named))) return [named]
  for (const item of compileReply({ text }).items.slice(0, 10)) {
    for (const piece of splitVerbs(item)) {
      const d = dealOf(piece, text)
      if (d && !out.some((x) => lower(x.title) === lower(d.title))) out.push(d)
    }
  }
  // «гора посуды, не могу к ней подойти»: «подойти» — не дело, дело названо предметом
  if (out.some((d) => d.from !== 'general')) return out
  const vague = out.splice(0)
  // глагола нет, а дело есть: «гора посуды», «в аптеку и на почту», «реферат по биологии»
  for (const title of situations(text)) {
    const plan = planFor(title)
    if (plan?.steps.length) out.push({ title, steps: plan.steps, from: plan.from, ...(WANTED.test(text) ? { asked: true as const } : { loose: true as const }), ...clock(text) })
  }
  return out.length ? out : vague
}

/** «к пяти», «завтра в 10»: срок фразы, если дело в ней одно */
function clock(text: string): Pick<Deal, 'when' | 'at'> {
  const t = untimed(text)
  return t.when ? { when: t.when, ...(t.at !== undefined ? { at: t.at } : {}) } : {}
}

/** Срочное, но не беда: ожог, протечка, укус (lib/urgent.ts) */
export const urgentDeal = (said: string): Deal | null => {
  const u = urgentPlan(said)
  return u ? { title: cap(said.trim().replace(/\s+/g, ' ')).slice(0, 60), steps: zip(u.steps, u.minutes), from: 'urgent' } : null
}

export const minutesOf = (d: Pick<Deal, 'steps'>, from = 0) => d.steps.slice(from).reduce((a, s) => a + (s.minutes ?? 5), 0)
