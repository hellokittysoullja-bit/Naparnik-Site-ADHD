import { mentionsMedical } from '@/lib/ai/guards/output'
import { careOf, moodIn } from '@/lib/care'
import { careByKey } from '@/lib/care-lines'
import { isInfinitive, isPast } from '@/lib/infinitive'
import { gravely } from '@/lib/scripted-companion'
import { urgentPlan } from '@/lib/urgent'
import { readable } from '@/lib/verb-plans'
import { ANSWERS } from './answers.generated'
import { capital } from './capitals'
import { count } from './count'
import { dates } from './dates'
import { dealsIn, minutesOf, wantsOther, type Deal } from './deal'
import { find, shelfOf, type Card, type Found, type Shelf } from './find'
import { follow } from './follow'
import { choose, cityMove, guessNumber, linkWord, riddle, solved, type Cities } from './play'
import { praise } from './praise'
import { bye, greet, hello, scrap, thanks, welcome } from './small'
import { cap, gist, plain, plural, small, words } from './text'
import type { Ask, Kind, Reply } from './types'
import { units } from './units'
import { aboutWorld, isQuestion, unknown } from './unknown'
import { draftFor, wantsText, type Draft } from './write'

/**
 * Кот без нейросети (31.12, владелец: «чтобы даже без интернета и нейросети отвечал максимально правильно»).
 *
 * Сначала — то, что важнее разговора: беда, срочное, горе, лекарства, просьба позвать (lib/scripted-companion.ts,
 * gravely). Потом кот пробует понять фразу по очереди: продолжение разговора, счёт и даты, болтовня, чего он знать не
 * может, черновик, выбор, дело с настоящим планом из базы, карточка знаний, чувство. Не понял — так и говорит и
 * спрашивает одно. Случайной «тёплой фразы» здесь нет: каждый ответ — ответ на то, что написали.
 *
 * Разговор кот восстанавливает сам: проигрывает прошлые реплики человека через ту же функцию (`step`), поэтому помнит
 * дело, шаг, совет и черновик и на сайте, и в боте, и после обновления страницы.
 */
export type Thread = {
  /** дело, о котором речь, и номер шага */
  deal: Deal | null
  at: number
  /** дела, названные раньше: «вернёмся к отчёту» */
  shelf: { deal: Deal; at: number }[]
  /** только что перечисленные дела: «давай первое» */
  list: Deal[]
  card: Card | null
  tried: number
  draft: Draft | null
  /** о чём писали текст: «набросай», «покороче» */
  topic: string
  game: Cities | null
  lastCat: string
  lastKind: Kind | null
  /** какие варианты уже звучали */
  said: Record<string, number>
  turn: number
}
export const fresh = (): Thread => ({ deal: null, at: 0, shelf: [], list: [], card: null, tried: 0, draft: null, topic: '', game: null, lastCat: '', lastKind: null, said: {}, turn: 0 })

const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

export type Talk = {
  t: Thread
  ask: Ask
  /** слова человека сейчас */
  said: string
  p: string
  /** вариант без повтора подряд: на каждый ключ свой круг */
  pick: (key: string, list: readonly string[]) => string
  /** случай для игр: от разговора и времени, не от Math.random — ответ можно проверить */
  luck: number
}

let shelves: { all: Shelf; aside: Shelf } | null = null
/** Полки собираются один раз, при первом вопросе (или заранее — `warm`) */
export const shelfOfAll = () => (shelves ??= { all: shelfOf(ANSWERS.filter((c) => c.part !== 'aside')), aside: shelfOf(ANSWERS.filter((c) => c.about?.length)) })

const STOP = /^(?:стоп|стой|погоди|подожди|хватит|блин|ой|слушай|короче|кстати|вообще|а|ну|и|так|ладно|ок|окей|котик|кот)[\s,!.]+/u

export const dealReplyStep = (d: Deal, i = 0) => d.steps[Math.min(i, d.steps.length - 1)]
/** шаг внутри фразы: с маленькой буквы, без пояснения после двоеточия и без точки */
export function stepWords(text: string): string {
  const cut = text.length > 70 ? text.split(/[:(]|,\s+(?:при|чтобы|если)/u)[0] : text
  return small(cut.trim().replace(/[.;,]+$/u, ''))
}
export const minutesWords = (m: number | undefined) => (m ? `${m} ${plural(m, 'минута', 'минуты', 'минут')}` : '')

/** Карточка «Начинаю» под ответом: шаг и всё дело с планом */
export function startCard(d: Deal, i = 0): Pick<Reply, 'startStep' | 'minutes' | 'deal' | 'steps'> {
  const s = dealReplyStep(d, i)
  return { startStep: s.text, minutes: s.minutes ?? 5, deal: d.title, steps: d.steps }
}

const LONG_AGO = /месяц|недел|год(?:а|у)?(?!\p{L})|полгода|давно|вечно|никак|всё\s+откладыва|все\s+откладыва|тяну|третий\s+год/u
const SCARED = /боюсь|страшно|страх|стремно|ссу|пуга|тревож|волну/u
const NO_FORCE = /нет\s+сил|сил\s+нет|устал|лень|не\s+могу\s+(?:себя\s+)?(?:заставить|начать|сесть|встать)|заставить\s+себя|вымота|еле|никак/u
const SHAME = /стыд|позор|неудобно|совест/u
const HURRY = /срочно|горит|через\s+(?:\d+|час|полчаса|пару)|до\s+прихода|не\s+успева|опазд|дедлайн/u
const LOST = /не\s+знаю\s+(?:где|как|с\s+(?:какой|чего)|что)|непонятно\s+(?:как|с\s+чего)|с\s+какой\s+стороны/u

/** «Берём»: начало ответа про дело — по тому, что рядом с ним сказано */
export function dealReply(k: Talk, d: Deal): Reply {
  const { p, pick } = k
  const s = dealReplyStep(d)
  const first = stepWords(s.text)
  const n = d.steps.length
  const m = s.minutes && s.minutes <= 15 ? `, ${minutesWords(s.minutes)}` : ''
  const rest = n > 2 ? pick('rest', [` Дальше ещё ${n - 1}, но их пока не *видно*.`.replace('*видно*', 'видно'), ' Остальное подскажу по одному.', ` Всего ${n} ${plural(n, 'шаг', 'шага', 'шагов')}, но смотрим только на этот.`]) : ''
  let text: string
  if (wantsOther(k.said)) text = `Сделать за тебя не выйдет, у меня *лапки*. Зато вместе легко: сначала ${first}${m}.${rest}`
  else if (HURRY.test(p) && !LONG_AGO.test(p)) text = `Успеваем, идём *коротко*. Сейчас только одно: ${first}${m}.${rest}`
  else if (SHAME.test(p)) text = `Стыд пусть *посидит в сторонке*, делу он не помощник. Сейчас только: ${first}${m}.${rest}`
  else if (SCARED.test(p)) text = `Страшно, *понимаю*. Самое страшное пока не трогаем, сначала только: ${first}${m}. Я рядом.`
  else if (NO_FORCE.test(p)) text = `Сил мало, значит берём *самое лёгкое*: ${first}${m}. Сделаешь только это, уже считается.`
  else if (LOST.test(p)) text = `С какой стороны подойти, *покажу*. Начни так: ${first}${m}.${rest}`
  else if (LONG_AGO.test(p)) text = `Висело долго, *бывает*. Сдвинем с места одним движением: ${first}${m}.${rest}`
  else if (d.from === 'general') text = `«${d.title}», берём. С чего руки начнут *сами*? Если не знаешь, вот вход: ${first}${m}.`
  else
    text = pick('deal', [
      `Берём! Первый шаг *маленький*: ${first}${m}.${rest}`,
      `Давай. Сначала только *одно*: ${first}${m}.${rest}`,
      `Хорошо, *режу на кусочки*. Первый: ${first}${m}.${rest}`,
      `Вижу дело, ставлю *лапу*. Начни с этого: ${first}${m}.${rest}`,
    ])
  return { text, kind: 'deal', ...startCard(d) }
}

/** Несколько дел: перечислить, поставить по времени и предложить одно */
export function dealsReply(k: Talk, list: Deal[]): Reply {
  const timed = list.filter((d) => d.at !== undefined).sort((a, b) => a.at! - b.at!)
  const loose = list.filter((d) => d.at === undefined)
  const easiest = [...(loose.length ? loose : timed)].sort((a, b) => (a.steps[0].minutes ?? 5) + minutesOf(a) / 10 - ((b.steps[0].minutes ?? 5) + minutesOf(b) / 10))[0]
  const label = (d: Deal) => `${small(d.title)}${d.when ? ` ${d.when}` : ''}`
  const names = list.slice(0, 6).map(label).join(', ')
  const n = list.length
  const head = `Вижу ${n} ${plural(n, 'дело', 'дела', 'дел')}: ${names}.`
  const order = timed.length > 1 ? ` По часам: сначала ${timed.map(label).join(', потом ')}.` : timed.length ? ` К часу привязано одно: ${label(timed[0])}.` : ''
  const why = loose.length > 1 ? 'Начни с самого *лёгкого*' : loose.length === 1 && timed.length ? 'Между ними *помещается*' : 'Сейчас *готовимся* к первому'
  const target = loose.length ? easiest : timed[0]
  k.t.list = list
  k.t.deal = target
  k.t.at = 0
  return { text: `${head}${order} ${why}: ${small(target.title)}. Первый шаг: ${stepWords(target.steps[0].text)}.`, kind: 'deals', ...startCard(target) }
}

const fill = (text: string, ask: Ask) => text.replace(/\{тест\}/g, `${ask.where?.host ?? ''}/test`).replace(/\{(\/?[^{}]+)\}/g, '$1')

/** Ответ карточки: свой в боте и в мини-аппе, новый вариант каждый раз, шаг — кнопкой */
export function cardReply(k: Talk, c: Card, text?: string): Reply {
  const place = k.ask.where?.place ?? 'site'
  const own = place === 'bot' ? c.bot : place === 'tg' ? (c.tg ?? undefined) : undefined
  const kind: Kind = c.part === 'app' ? 'app' : c.part === 'chat' ? 'chat' : c.part === 'fact' ? 'fact' : 'card'
  return {
    text: fill(text ?? k.pick(c.id, own ?? c.say), k.ask),
    kind,
    ...(c.step && !text ? { startStep: c.step, minutes: c.minutes ?? 5 } : {}),
  }
}

const HOW = /(?<!\p{L})(?:как|почему|зачем|что\s+(?:делать|такое|если|лучше|помогает|значит)|чем|можно\s+ли|нужно\s+ли|стоит\s+ли|правда\s+ли|нормально\s+ли|это\s+нормально|сколько|какой|какие|когда|бывает)(?!\p{L})/u
const MUST = /(?<!\p{L})(?:надо|нужно|пора|должен|должна|обещал\p{L}*|собираюсь|хочу|помоги|не\s+могу|никак|мне\s+бы|осталось|придется|задали|дедлайн)(?!\p{L})/u

/** Найденная карточка годится, если объясняет почти всю фразу; чем короче фраза, тем строже */
const GOOD = 0.56
const STRONG = 0.74

function best(k: Talk): Found | null {
  const list = find(shelfOfAll().all, k.said)
  return list[0] ?? null
}

const moodReply = (k: Talk): Reply | null => {
  const mood = moodIn(k.said)
  if (!mood) return null
  const lines: Record<string, readonly string[]> = {
    tired: ['Слышу, *силы кончились*. Отдых сейчас и есть дело: вода, лечь, десять минут без экрана. Потом решим, нужно ли что-то ещё.', 'Устать можно и без причины. Сделай *одну* добрую вещь для тела: попей, умойся или ляг. Я посторожу дела.'],
    scared: ['Страшно, *слышу*. Длинный выдох, раза три, медленнее, чем хочется. Потом назови, что именно пугает, одним словом.', 'Я рядом. Поставь ноги на пол и выдохни *длинно*. Страх любит туман, поэтому назови его словами: чего боимся?'],
    sad: ['Грустно, и не надо это *чинить* сию минуту. Можно просто посидеть. Хочешь, расскажи, что случилось, а я послушаю.', 'Слышу тебя. Сегодня можно ничего не *доказывать*. От чего грустно, знаешь или просто накрыло?'],
    loss: ['Это правда тяжело. Дела *подождут*, я посижу рядом.'],
  }
  return { text: k.pick(`mood-${mood}`, lines[mood] ?? lines.sad), kind: 'feel' }
}

/** Ничего не узналось: честно и с одним вопросом, а не «готов к старту» */
function lost(k: Talk): Reply {
  const { p, said, pick, t } = k
  if (aboutWorld(said)) return { text: pick('world', ['Вот этого *не знаю*, а врать не люблю. Без интернета у меня только своя полка: дела, внимание, быт и немного обо всём. Посмотри в поиске, минуты хватит.', 'Хороший вопрос, и я честно *не знаю* ответа. Глянь в поиске, а потом расскажи мне, пригодится.']), kind: 'unknown' }
  if (isQuestion(said)) return { text: pick('ask', ['Не уверен, что *правильно* понял вопрос. Скажи его короче, одной строкой, и отвечу по делу.', 'Точного ответа у меня *нет*, а угадывать не хочу. Что из этого важнее прямо сейчас: разобраться или начать?']), kind: 'unknown' }
  if (t.deal) return { text: `Слышу. А «${small(t.deal.title)}» всё ещё *рядом*: ${stepWords(dealReplyStep(t.deal, t.at).text)}. Берём или сегодня не до него?`, kind: 'step', ...startCard(t.deal, t.at) }
  if (words(p).length > 12) return { text: pick('long', ['Много всего сразу, *слышу*. Что из этого давит сильнее? Скажи одной строкой, с неё и начнём.', 'Читаю и киваю. Давай вытащим *одно*: что из этого мешает больше всего сегодня?']), kind: 'unknown' }
  return { text: pick('lost', ['Не до конца *понял*. Это дело, вопрос или просто выговориться? Скажи одним словом, и я подстроюсь.', 'Кажется, я *промахнулся* мимо смысла. Скажи другими словами, чего хочется: начать, спросить или поболтать?']), kind: 'unknown' }
}

const reply = (text: string, kind: Kind): Reply => ({ text, kind })

/** Один ход разговора: меняет нить и отвечает */
export function step(t: Thread, saidRaw: string, ask: Ask): Reply {
  const said = saidRaw.trim()
  const p = plain(said)
  t.turn++
  const seed = hash(`${Math.floor(ask.now / 86_400_000)}|${t.turn}|${p}`)
  const pick: Talk['pick'] = (key, list) => {
    const i = key in t.said ? (t.said[key] + 1) % list.length : Math.floor(seed * list.length) % list.length
    t.said[key] = i
    return list[i]
  }
  const k: Talk = { t, ask, said, p, pick, luck: seed }
  const bot = ask.where?.place === 'bot' ? ('here' as const) : ask.where?.place === 'tg' || ask.where?.calls === true
  const out = answer(k, bot)
  t.lastCat = out.text
  t.lastKind = out.kind
  return out
}

function answer(k: Talk, bot: boolean | 'here'): Reply {
  const { t, ask, said, p, pick } = k
  // беда, срочное, горе, лекарства, «напомни»: раньше любой нити и любого совпадения слов
  const care = careOf(said)
  if (care) return { text: care.line, kind: 'care', care: care.key }
  const grave = gravely(said, bot, urgentPlan)
  if (grave) return { text: grave.text, kind: grave.remind ? 'remind' : 'urgent', ...(grave.startStep ? { startStep: grave.startStep, minutes: grave.minutes, deal: grave.deal } : {}) }

  // игра, которую начали раньше
  if (t.game) {
    const move = cityMove(said, t.game, k.luck)
    t.game = move?.game ?? null
    if (move) return reply(move.text, 'game')
  }
  const guess = solved(said, t.lastCat)
  if (guess) return reply(guess, 'game')

  // привет — отдельно, остальное слушаем как обычно и здороваемся одним словом
  const hi = hello(said)
  if (hi) {
    const g = greet(hi.word, hi.rest, ask, pick)
    if (g) return g
    if (hi.rest) {
      const inner = answer({ ...k, said: hi.rest, p: plain(hi.rest) }, bot)
      const word = /утр/u.test(hi.word) ? 'Доброе утро!' : /веч/u.test(hi.word) ? 'Добрый вечер!' : /здравств/u.test(hi.word) ? 'Здравствуй!' : 'Привет!'
      return inner.kind === 'care' || inner.text.startsWith('Привет') ? inner : { ...inner, text: `${word} ${inner.text}` }
    }
  }

  // продолжение разговора: «а дальше?», «не помогло», «давай другое», «сделал», «передумал»
  const more = follow(k)
  if (more) return more

  const by = bye(said, ask, pick)
  if (by) return by

  const sum = count(said)
  if (sum) return reply(sum.text, 'count')
  const day = dates(said, { now: ask.now, tz: ask.tz })
  if (day) return reply(day, 'date')
  const unit = units(said)
  if (unit) return reply(unit, 'unit')

  const toy = riddle(said) ?? guessNumber(said, k.luck) ?? linkWord(said)
  if (toy) return reply(toy, 'game')
  const cities = /(?<!\p{L})город(?:а|ов)(?!\p{L})/u.test(p) && /игра|сыгра|поигра|давай|умеешь/u.test(p)
  if (cities) {
    const start = p.replace(/^.*?города?\p{L}*[^\p{L}]*(?:играешь|играть|сыграем|поиграем)?[^\p{L}]*/u, '')
    const move = start ? cityMove(start, { used: [] }, k.luck) : null
    t.game = move?.game ?? { used: [] }
    return reply(move ? `Давай! ${move.text}` : 'Давай! Начинай с любого города, *ходи первым*.', 'game')
  }

  const bit = scrap(said, pick, (x) => !readable(x))
  if (bit) return bit
  const nice = welcome(said, pick)
  if (nice) return nice

  const town = capital(said)
  if (town) return reply(town, 'fact')

  const top = best(k)
  const strong = top && top.score >= STRONG
  if (strong && (top.card.part === 'app' || top.card.part === 'fact' || top.card.part === 'chat')) return takeCard(k, top.card)

  const cannot = unknown(said, pick)
  if (cannot && !strong) return reply(cannot, 'unknown')

  if (wantsText(said)) {
    const d = draftFor(said)
    if (d) {
      t.draft = d
      t.topic = said
      t.card = null
      return reply(d.text + (d.hint ? ` ${d.hint}` : ''), 'draft')
    }
  }
  const choice = choose(said, k.luck)
  if (choice) return reply(choice.text, 'chat')

  const well = praise(k)
  if (well && !(strong && top.card.part !== 'chat')) return well

  // дело или вопрос: вопросительная фраза с хорошей карточкой — вопрос, остальное — дело
  const deals = dealsIn(said)
  const asks = HOW.test(p)
  if (deals.length && !(strong && (asks || !MUST.test(p))) && !(asks && top && top.score >= GOOD) && !(asks && !MUST.test(p) && isQuestion(said))) {
    if (deals.length > 1) return dealsReply(k, deals)
    return takeDeal(k, deals[0])
  }
  if (top && top.score >= GOOD) return takeCard(k, top.card)
  // «как сварить борщ» — у базы есть настоящий порядок
  if (asks) {
    const how = dealsIn(p.replace(/^.*?(?<!\p{L})как\s+(?:мне\s+|правильно\s+|лучше\s+|быстро\s+)?/u, ''))
    if (how.length === 1 && how[0].from === 'base') return takeDeal(k, how[0])
  }
  if (deals.length) return deals.length > 1 ? dealsReply(k, deals) : takeDeal(k, deals[0])
  const feel = moodReply(k)
  if (feel) return feel
  if (top && top.score >= 0.46 && top.mass >= 3) return takeCard(k, top.card)
  if (thanks(said)) return reply(pick('welcome', ['*Пожалуйста*! Мурчу.', 'Всегда *рядом*. Обращайся.']), 'chat')
  if (mentionsMedical([said])) return reply('Про лекарства я не подскажу, это вопрос к твоему *врачу*. А с делами помогу: что сейчас висит?', 'unknown')
  return lost(k)
}

export function takeDeal(k: Talk, d: Deal): Reply {
  const { t } = k
  if (t.deal && t.deal.title !== d.title) t.shelf = [{ deal: t.deal, at: t.at }, ...t.shelf.filter((x) => x.deal.title !== d.title)].slice(0, 6)
  t.deal = d
  t.at = 0
  t.card = null
  t.draft = null
  // «надо позвонить в жэк, а я боюсь звонить»: к плану — подсказка про то, что мешает
  return dealReply(k, d)
}

export function takeCard(k: Talk, c: Card): Reply {
  k.t.card = c
  k.t.tried = 0
  k.t.draft = null
  return cardReply(k, c)
}

const cache = new Map<string, Thread>()
const copy = (t: Thread): Thread => ({ ...t, shelf: [...t.shelf], list: [...t.list], said: { ...t.said }, game: t.game ? { used: [...t.game.used] } : null })
const BACK = 8

/** Ответ кота. Прошлые реплики проигрываются (с памятью о том, что уже проиграно), ответы кота берутся как были */
export function think(ask: Ask): Reply {
  const turns = ask.turns.slice(-BACK * 2)
  let t = fresh()
  let key = `${ask.where?.place}|`
  for (const [i, turn] of turns.entries()) {
    if (turn.who !== 'user') continue
    const cat = turns[i + 1]?.who === 'cat' ? turns[i + 1].text : null
    key += `${turn.text}\u0000${cat ?? ''}\u0001`
    const had = cache.get(key)
    if (had) {
      t = copy(had)
      continue
    }
    step(t, turn.text, ask)
    // кот тогда ответил иначе (нейросеть, прошлая сборка): важны его слова, а не то, что сказали бы мы
    if (cat !== null) t.lastCat = cat
    if (cache.size > 60) cache.clear()
    cache.set(key, copy(t))
  }
  const out = step(t, ask.said, ask)
  return { ...out, text: cap(out.text) }
}
export { careByKey, STOP, isInfinitive, isPast, gist }

/** Собрать полки и словари заранее, пока человек читает экран */
export function warm(): void {
  shelfOfAll()
  dealsIn('помыть посуду')
}
