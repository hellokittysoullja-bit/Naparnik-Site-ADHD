import { CARE, careText, type CareKey } from '@/lib/care-lines'
import type { UrgentPlan } from '@/lib/urgent'
import { thanks } from './small'
import { cap, words } from './text'
import { fromBook, idleOf } from './inside'
import { shelveDeal, startCard, stepWords } from './reply'
import type { Talk, Thread } from './thread'
import type { Reply } from './types'

/**
 * После беды, боли и срочного (31.12, второй круг). «Боль сильная» после «спина отваливается» кот слышал как новую
 * фразу и советовал «руки вверх, плечи по кругу»; «не буду никуда звонить» после «не хочу жить» — «тут помочь делом?».
 * Теперь то, что случилось, помнится несколько реплик, и следующие слова читаются как продолжение: ответы —
 * content/cat/vnutri/05-posle.md. Пока речь о беде, обычных советов и дел кот не предлагает.
 */
export type Hot = { /** беда, боль или поломка */ kind: 'care' | 'body' | 'urgent'; key: string; at: number }

/** срочное из lib/urgent.ts, где болит у человека (или рядом): никаких упражнений, всегда врач */
const BODY = new Set(
  'bite scratch tick sting biteAny mouthBurn sunburn heat burn frost nail cut scrape hook splinter fracture sprain kidFall elderFall head fall bruise kidVomit kidFever wash vomit nausea hangover pressureHigh pressureLow heartbeat attack dizzy period heartburn belly headache tooth ear boneInThroat neck spine cramp allergy eye nose fever cold pain'.split(' '),
)
/** чем кончается «после»: беда помнится дольше, чем севший телефон */
const KEEP = { care: 6, body: 5, urgent: 6 } as const

export const hotNow = (k: Talk): Hot | null => (k.t.hot && k.t.turn - k.t.hot.at <= KEEP[k.t.hot.kind] ? k.t.hot : null)

/** родственные случаи читают одну страницу: укус клеща — не укус собаки, а царапина кошки — почти он */
const KIN: Readonly<Record<string, string>> = { scratch: 'bite', biteAny: 'bite', kidFever: 'fever', stolenRide: 'stolen', hacked: 'scam', missed: 'late', gadget: 'wetGadget' }
const OWN_PAGE = new Set(['life', 'friend', 'harm', '103', 'горе', 'увольнение', 'расставание', 'травля'])
const pages = ({ kind, key }: Hot): string[] =>
  kind === 'care' ? [`после ${key}`, ...(OWN_PAGE.has(key) ? [] : ['после беда'])] : [`после ${key}`, ...(KIN[key] ? [`после ${KIN[key]}`] : []), kind === 'body' ? 'после боль' : 'после срочное']

/** спина и шея не болят, а просто устали сидеть: тогда можно и размяться */
const STIFF = /(?<!\p{L})(?:затек|затёк|засид|отсид|устал|деревян|сутул)\p{L}*/u
const HURTS = /(?<!\p{L})(?:бол[ияеь]\p{L}*|больно|ноет|ломит|стрел\p{L}*|простр\p{L}*|отда[её]т|неме\p{L}*|разогну\p{L}*|повернуть\p{L}*|отвалива\p{L}*)(?!\p{L})/u
export const onlyStiff = (p: string) => STIFF.test(p) && !HURTS.test(p)
/** «муж опять ударил», «брат избил»: правило беды ждёт слова «меня», а его часто не пишут */
const STRUCK = /(?<!\p{L})(?:муж|отец|папа|отчим|мать|мама|мачеха|жена|парень|молодой\s+человек|бывший|брат|сын|дядя|дед|сосед|он)(?:\s+(?:меня|опять|снова|вчера|сегодня|пьяный|пьяная|с\s+утра|ночью|уже|ещ[её]|раз|сильно|мой|моя)){0,4}\s+(?:удар(?:ил|ила)|избил[аи]?|побил[аи]?|поколотил[аи]?|душил[аи]?|бь[её]т)(?:\s+(?:меня|опять|снова|сегодня|вчера|сильно|по\s+лицу|по\s+голове|и\s+\p{L}+))*[\s.!)]*$/u
export const struck = (p: string) => STRUCK.test(p)

/** «а что делать?» посреди срочного: этот шаг и следующий, а не «спроси того, кто уже делал» */
const WHAT_NOW = /^(?:(?:а|и|ну|так|мне|блин|господи|ой)[\s,]+)*(?:что|ч[её]|чо|как)\s+(?:(?:мне|теперь|сейчас|тогда|же|ещ[её]|вообще)\s+)*(?:делать|сделать|быть|помочь)(?:\s+(?:сейчас|теперь|сначала|тогда|вообще|мне))*[\s?!.]*$/u
function whatNow(k: Talk): Reply | null {
  const d = k.t.deal
  if (d?.from !== 'urgent' || !WHAT_NOW.test(k.p)) return null
  const [now, then] = [d.steps[k.t.at], d.steps[k.t.at + 1]]
  if (!now) return null
  return { text: `Сейчас только *одно*: ${stepWords(now.text)}.${then ? ` Потом: ${stepWords(then.text)}.` : ''} Сделаешь, скажи «готово».`, kind: 'step', key: 'posle-now', ...startCard(d, k.t.at) }
}

/** «боль сильная», «а упражнения какие», «не буду звонить»: ответ со страницы того, что случилось */
export function after(k: Talk): Reply | null {
  const hot = hotNow(k)
  if (!hot || words(k.p).length > 16) return null
  if ((hot.key === 'spine' || hot.key === 'neck') && onlyStiff(k.p)) {
    // «просто затекла»: значит, не болит, и порядок действий про боль больше ни к чему
    if (k.t.deal?.from === 'urgent') k.t.deal = null
    k.t.hot = null
    return null
  }
  const now = whatNow(k)
  if (now) return now
  const out = fromBook(k, pages(hot), hot.kind !== 'care')
  if (!out) return null
  k.t.hot = { ...hot, at: k.t.turn }
  return { ...out, kind: hot.kind === 'care' ? 'feel' : 'step' }
}

/** Ничего не узналось, а речь ещё о беде: честно и бережно, без «это дело или вопрос?» */
export function stay(k: Talk): Reply | null {
  const hot = hotNow(k)
  if (hot && thanks(k.said)) return { text: 'Я *рядом*. Приходи в любое время, хоть молча.', kind: 'feel', key: `posle-${hot.key}` }
  const text = hot && idleOf(k, pages(hot))
  return text ? { text, kind: hot.kind === 'care' ? 'feel' : 'step', key: `posle-${hot.key}` } : null
}

/** Пока человеку плохо, обычный совет или дело от одного слова — мимо, даже если слова совпали */
const COLD: ReadonlySet<Reply['kind']> = new Set(['unknown', 'card', 'chat', 'feel', 'step', 'deals', 'deal', 'game'])
const GOES_ON = /(?<!\p{L})(?:надо|нужно|пора|помоги|давай|хочу)(?!\p{L})/u
export function tooSoon(k: Talk, out: Reply): boolean {
  const hot = k.t.hot
  if (!hot || k.t.turn === hot.at || k.t.turn - hot.at > KEEP[hot.kind]) return false
  if (hot.kind !== 'care') return out.key === 'lost' || out.key === 'listen' || out.key === 'guess'
  if (k.t.turn - hot.at > 3) return out.key === 'lost' || out.key === 'listen' || out.key === 'guess'
  return COLD.has(out.kind) && !(out.kind === 'deal' && GOES_ON.test(k.p))
}

/** горе и удары жизни: у каждого своя страница */
export function mournKey(p: string): string {
  if (/(?<!\p{L})(?:уволил|уволен|сократил|потерял\p{L}*\s+работу|остал\p{L}*\s+без\s+работы|лишил\p{L}*\s+работы)/u.test(p)) return 'увольнение'
  if (/(?<!\p{L})(?:бросил|расстал|развод|развел|разв[её]л|изменил|изменяет|ушел\s+от|уш[её]л\s+к|ушла\s+от|ушла\s+к)/u.test(p)) return 'расставание'
  if (/(?<!\p{L})(?:травят|обижают|издеваются|буллят|гнобят|дразнят|обзывают)/u.test(p)) return 'травля'
  return 'горе'
}
export const careHot = (t: Thread, key: CareKey | string) => (t.hot = { kind: 'care', key, at: t.turn })
/** кот тогда сказал слова о беде сам (угроза, разбитая на две реплики; ответ сервера): помним и это */
export function careSaid(t: Thread, cat: string) {
  const flat = cat.replace(/\*/g, '')
  const c = Object.values(CARE).find((x) => flat.includes(careText(x)))
  if (c) careHot(t, c.key)
}

/** Срочное с шагами — тоже дело: «перекрыл», «а дальше?» идут по его шагам. Прежнее дело ждёт на полке */
export function takeUrgent(k: Talk, plan: UrgentPlan) {
  const { t } = k
  shelveDeal(k)
  t.about = t.hot && hotNow(k) ? words(`${t.about} ${k.said}`).slice(-14).join(' ') : k.said
  t.deal = { title: cap(k.said.trim().replace(/\s+/g, ' ')).slice(0, 60), steps: plan.steps.map((text, i) => ({ text, minutes: plan.minutes[i] })), from: 'urgent' }
  t.at = 0
  t.since = t.turn
  t.list = []
  t.left = t.card
  t.card = t.offer = t.draft = t.theme = t.hint = null
  t.hot = { kind: BODY.has(plan.key) ? 'body' : 'urgent', key: plan.key, at: t.turn }
}

/** карточки «болит» (content/cat/answers/18-bol.md): дальше тоже речь о боли */
export const SORE = /^bol-(?!ne-splyu)/u
