import { THEMES, WHY } from './answers.generated'
import { minutesOf, wantsOther, type Deal } from './deal'
import type { Card } from './find'
import { themeOf, type Talk } from './thread'
import { cap, gist, plain, plural, small } from './text'
import type { Ask, Kind, Reply } from './types'

/** Как кот отвечает на дело, на список дел и карточкой (31.12) */

export const reply = (text: string, kind: Kind): Reply => ({ text, kind })
export const stepAt = (d: Deal, i = 0) => d.steps[Math.min(i, d.steps.length - 1)]

/** шаг внутри фразы: с маленькой буквы, без пояснения после двоеточия и без точки */
export function stepWords(text: string): string {
  const cut = text.length > 70 ? text.split(/[:(]|,\s+(?:при|чтобы|если)/u)[0] : text
  return small(cut.trim().replace(/[.;,]+$/u, ''))
}
export const minutesWords = (m: number | undefined) => (m ? `${m} ${plural(m, 'минута', 'минуты', 'минут')}` : '')
/** «, 3 минуты» после шага; большое число пугает, его не говорим */
export const about = (m: number | undefined, max = 15) => (m && m <= max ? `, ${minutesWords(m)}` : '')

/** Карточка «Начинаю» под ответом: шаг и всё дело с планом */
export function startCard(d: Deal, i = 0): Pick<Reply, 'startStep' | 'minutes' | 'deal' | 'steps'> {
  const s = stepAt(d, i)
  return { startStep: s.text, minutes: s.minutes ?? 5, deal: d.title, steps: d.steps }
}

/** давно висит само дело: «список продуктов на неделю» и «научрук две недели не отвечает» — не про это */
const LONG_AGO =
  /(?<!\p{L})(?:уже|котор\p{L}+|втор\p{L}+|трет\p{L}+|четверт\p{L}+|цел\p{L}+)\s+(?:\p{L}+\s+)?(?:день|недел\p{L}*|месяц\p{L}*|год\p{L}*|полгода|лет)(?!\p{L})(?!\s+(?:не\s+)?(?:отвеча|пиш|звон|молч|плат))|(?:недел[юиь]|месяц\p{L}*|год[ау]?|полгода|лет)\s+(?:никак|откладыва\p{L}*|тян\p{L}*|висит|висят|лежит|лежат|стоит|собираюсь|пылится|валяется|не\s+(?!отвеча|пиш|звон|плат|бер|вид)\p{L}+)(?!\p{L})|(?:откладыва\p{L}*|тян\p{L}*|висит|лежит|не\s+(?!отвеча|пиш|звон|плат|бер|вид)\p{L}+)\s+(?:уже\s+)?(?:\p{L}+\s+)?(?:недел|месяц|год(?!\p{L}*\s+назад)|полгода|лет(?!\p{L}))|(?<!\p{L})(?:давно|вечно|все\s+откладыва\p{L}*|тяну)(?!\p{L})/u
/** «страховка» — не страх */
const SCARED = /боюсь|страшн|страх(?!ов)|стремно|ссу(?!\p{L})|пуга|тревож|волну/u
const NO_FORCE = /нет\s+(?:никаких\s+)?сил|сил\s+(?:вообще\s+)?нет|устал|лень|не\s+могу|заставить|вымота|еле(?!\p{L})|никак(?!\p{L})|неохота|не\s+хочется|не\s+хочу/u
const SHAME = /стыд|позор|неудобно|совест/u
/** срочность — про это дело, а не «напиши, что не успеваю» */
const HURRY = /срочно|горит|через\s+(?:\d+|час|полчаса|пару)|до\s+прихода|(?<!что\s)не\s+успеваю?(?!\p{L})|опаздываю|дедлайн|к\s+(?:завтра|вечеру|утру)|на\s+завтра/u
/** «посиди со мной, пока я разбираю налоги» */
export const TOGETHER = /(?:по)?сид(?:и|ишь|и-ка)\s+(?:со\s+мной|рядом|тут|тихо)|побудь\s+(?:со\s+мной|рядом)|составь\s+(?:мне\s+)?компанию|вместе\s+со\s+мной|со\s+мной\s+пока|(?<!\p{L})ты\s+со\s+мной(?!\p{L})|побудешь\s+(?:со\s+мной|рядом)|давай\s+(?:делать\s+)?вместе(?!\p{L})/u
const LOST = /не\s+знаю\s+(?:где|как|с\s+(?:какой|чего)|что)|непонятно\s+(?:как|с\s+чего)|с\s+какой\s+стороны|с\s+чего\s+начать/u

/** «Берём»: начало ответа про дело — по тому, что рядом с ним сказано */
export function dealReply(k: Talk, d: Deal): Reply {
  const { p, pick } = k
  const s = stepAt(d)
  const first = stepWords(s.text) + about(s.minutes)
  const n = d.steps.length
  const rest = n > 2 ? pick('rest', [` Дальше ещё ${n - 1}, но их пока не видно.`, ' Остальное подскажу по одному.', ` Всего ${n} ${plural(n, 'шаг', 'шага', 'шагов')}, но смотрим только на этот.`]) : ''
  let text: string
  if (TOGETHER.test(p)) text = `*Сажусь рядом*, хвост вокруг лап. Начинай с этого: ${first}. Я никуда не тороплюсь.`
  else if (wantsOther(k.said)) text = `Сделать за тебя не выйдет, у меня *лапки*. Зато вместе легко: сначала ${first}.${rest}`
  else if (SHAME.test(p)) text = `Стыд пусть *посидит в сторонке*, делу он не помощник. Сейчас только: ${first}.${rest}`
  else if (SCARED.test(p)) text = `Страшно, *понимаю*. Самое страшное пока не трогаем, сначала только: ${first}. Я рядом.`
  // первый шаг на час-два «самым лёгким» не назвать: берём от него кусочек
  else if (NO_FORCE.test(p) && (s.minutes ?? 0) > 25) text = `Сил мало, значит не весь шаг, а *кусочек* от него: ${first}. Хватит пяти минут, это уже считается.`
  else if (NO_FORCE.test(p)) text = pick('noforce', [`Сил мало, значит берём *самое лёгкое*: ${first}. Сделаешь только это, уже считается.`, `Не хочется, и *не надо хотеть*. Просто ${first}. Дальше решишь, идти ли.`])
  else if (HURRY.test(p) && !LONG_AGO.test(p)) text = `Успеваем, идём *коротко*. Сейчас только одно: ${first}.${rest}`
  else if (LOST.test(p)) text = `С какой стороны подойти, *покажу*. Начни так: ${first}.${rest}`
  else if (LONG_AGO.test(p)) text = `Висело долго, *бывает*. Сдвинем с места одним движением: ${first}.${rest}`
  else if (d.from === 'general') text = `«${d.title}», берём. С чего руки начнут *сами*? Если не знаешь, вот вход: ${first}.`
  else
    text = pick('deal', [
      `Берём! Первый шаг *маленький*: ${first}.${rest}`,
      `Давай. Сначала только *одно*: ${first}.${rest}`,
      `Хорошо, *режу на кусочки*. Первый: ${first}.${rest}`,
      `Вижу дело, ставлю *лапу*. Начни с этого: ${first}.${rest}`,
    ])
  return { text, kind: 'deal', ...startCard(d) }
}

/** Несколько дел: перечислить, поставить по времени и предложить одно */
export function dealsReply(k: Talk, list: Deal[]): Reply {
  const timed = list.filter((d) => d.at !== undefined).sort((a, b) => a.at! - b.at!)
  const loose = list.filter((d) => d.at === undefined)
  const weight = (d: Deal) => (d.steps[0].minutes ?? 5) + minutesOf(d) / 10
  const easiest = [...(loose.length ? loose : timed)].sort((a, b) => weight(a) - weight(b))[0]
  const label = (d: Deal) => `${small(d.title)}${d.when ? ` ${d.when}` : ''}`
  const n = list.length
  const head = `Вижу ${n} ${plural(n, 'дело', 'дела', 'дел')}: ${list.slice(0, 6).map(label).join(', ')}.`
  const order = timed.length > 1 ? ` По часам: сначала ${timed.map(label).join(', потом ')}.` : timed.length ? ` К часу привязано одно: ${label(timed[0])}.` : ''
  const why = loose.length > 1 ? 'Начни с самого *лёгкого*' : loose.length === 1 && timed.length ? 'Между ними *помещается*' : 'Сейчас *готовимся* к первому'
  const target = loose.length ? easiest : timed[0]
  k.t.list = list
  k.t.deal = target
  k.t.at = 0
  k.t.card = k.t.draft = k.t.offer = k.t.theme = k.t.hint = null
  k.t.about = k.said
  return { text: `${head}${order} ${why}: ${small(target.title)}. Первый шаг: ${stepWords(target.steps[0].text)}.`, kind: 'deals', ...startCard(target) }
}

const fill = (text: string, ask: Ask) => text.replace(/\{тест\}/g, `${ask.where?.host ?? ''}/test`).replace(/\{(\/?[^{}]+)\}/g, '$1')

/** Ответ карточки: свой в боте и в мини-аппе, новый вариант каждый раз, шаг — кнопкой */
export function cardReply(k: Talk, c: Card, text?: string): Reply {
  const place = k.ask.where?.place ?? 'site'
  const own = place === 'bot' ? c.bot : place === 'tg' ? c.tg : undefined
  const kind: Kind = c.part === 'app' ? 'app' : c.part === 'chat' ? 'chat' : c.part === 'fact' ? 'fact' : 'card'
  const lines = own ?? c.say
  let line = text ?? k.pick(c.id, lines)
  // спросили о том же ещё раз — значит, нужно сказать иначе, а не то же самое
  const heard = (x: string) => k.t.told.includes(cap(fill(x, k.ask)))
  if (!text && heard(line)) line = [...lines, c.next, ...(c.other ?? []), c.why].find((x) => x && !heard(x)) ?? line
  const step = c.step && lines.includes(line) ? { startStep: c.step, minutes: c.minutes ?? 5 } : {}
  return { text: fill(line, k.ask), kind, key: c.id, ...step }
}

/** этой строки в разговоре ещё не было */
export const isNew = (k: Talk, line: string): boolean => !k.t.told.includes(cap(fill(line, k.ask)))

/** есть ли у карточки что-то, чего кот ещё не говорил */
export const unsaid = (k: Talk, c: Card): boolean => [...c.say, ...(c.other ?? []), c.next, c.why].some((x) => x && !k.t.told.includes(cap(fill(x, k.ask))))
/** «почему?»: своё объяснение карточки, а нет его — объяснение темы */
export const whyOf = (c: Card): string | undefined => c.why ?? WHY[themeOf(c) ?? '']

/** Понятно только, о чём речь: ответ по теме и один вопрос */
export function themeReply(k: Talk, theme: string): Reply | null {
  const list = THEMES[theme]
  k.t.theme = theme
  k.t.card = null
  k.t.about = k.said
  return list ? { text: k.pick(`theme-${theme}`, list), kind: 'card', key: `тема ${theme}` } : null
}

/** то же дело уже лежит в «Делах» на телефоне, и шаги в нём ещё есть */
const nameKey = (title: string) => gist(title).sort().join(' ')
export function inDeals(ask: Ask, title: string) {
  const key = nameKey(title)
  return key ? ask.memo?.deals?.find((x) => !x.done && x.steps?.length && nameKey(x.title) === key) : undefined
}
/** где человек на самом деле: шаги отмечают и в Фокусе, а не только словами. Номер шага, который ждёт; не сверить — null */
export function placeOf(ask: Ask, d: Deal): number | null {
  const next = inDeals(ask, d.title)?.steps?.[0]?.text
  const i = next ? d.steps.findIndex((s) => plain(s.text) === plain(next)) : -1
  return i < 0 ? null : i
}

export function takeDeal(k: Talk, found: Deal): Reply {
  const { t } = k
  // дело уже начато или шаги в нём свои: продолжаем его, а не ломаем заново
  const had = k.live ? inDeals(k.ask, found.title) : undefined
  const mine = had && (had.made || !found.steps.some((s) => plain(s.text) === plain(had.steps![0].text))) ? had : undefined
  const d: Deal = mine ? { ...found, title: mine.title, steps: mine.steps! } : found
  if (t.deal && t.deal.title !== d.title) t.shelf = [{ deal: t.deal, at: t.at }, ...t.shelf.filter((x) => x.deal.title !== d.title)].slice(0, 6)
  t.deal = d
  t.at = 0
  t.since = t.turn
  t.card = t.offer = t.draft = t.theme = t.hint = null
  t.about = k.said
  if (mine?.made) {
    const left = mine.steps!.length
    return { text: `Оно уже *начато*, продолжим с места: ${stepWords(d.steps[0].text)}${about(d.steps[0].minutes)}. ${left > 1 ? `Осталось ${left} ${plural(left, 'шаг', 'шага', 'шагов')}, но смотрим только на этот.` : 'Это последний шаг.'}`, kind: 'deal', ...startCard(d) }
  }
  return dealReply(k, d)
}

/** Одно слово о деле после ответа на другое: не два раза подряд, не после вопроса и не к длинному ответу */
export function pointer(k: Talk, text: string): string {
  const { t } = k
  // посреди ожога и потопа «и обратно» не говорят: порядок действий и так перед глазами
  if (!t.deal || t.deal.from === 'urgent' || t.turn - t.pointed < 2 || /\?\s*$/.test(text) || text.length > 280) return ''
  t.pointed = t.turn
  return ` И обратно: ${stepWords(stepAt(t.deal, t.at).text)}.`
}

/** Точный факт; посреди дела — и одно слово о том, на чём остановились */
export function takeFact(k: Talk, text: string): Reply {
  const line = fill(text, k.ask)
  return { text: line + pointer(k, line), kind: 'fact', key: 'fact' }
}

/** отложить дело, о котором шла речь: «вернёмся к посуде» его достанет */
export function shelveDeal(k: Talk) {
  const { t } = k
  if (t.deal) t.shelf = [{ deal: t.deal, at: t.at }, ...t.shelf.filter((x) => x.deal.title !== t.deal!.title)].slice(0, 6)
  t.deal = null
}

/** «я спать», «побежала», «отстань», «проехали»: разговор о деле закончен, и напоминать о нём нельзя */
const LEAVES = /^nam-(?:spat|poshel|uvidimsya|kladu-telefon|otvali|proehali|ne-uchi)$/u

/** слёзы, обида, одиночество, паника: дело подождёт молча. «Плачь, это можно. И обратно: собрать посуду» — не поддержка */
const HURTS = /^(?:zhizn-slezy|zlost-obida|trev-panika|odin(?:-|$)|lv-(?:ya-ne-plachu|nikem|rebenku-o-))/u

export function takeCard(k: Talk, c: Card): Reply {
  const { t } = k
  if (t.deal) {
    if (LEAVES.test(c.id)) {
      shelveDeal(k)
      return cardReply(k, c)
    }
    // посреди дела спросили о другом или что-то мешает: ответить и вернуться, дело никуда не делось
    const out = cardReply(k, c)
    if (!c.part) {
      t.card = c
      t.cardAt = t.turn
      t.tried = 0
    }
    // просто слово («ха-ха», «спасибо») — не повод напоминать о деле
    return c.part === 'chat' || HURTS.test(c.id) ? out : { ...out, text: out.text + pointer(k, out.text) }
  }
  t.card = c
  t.tried = 0
  t.draft = t.offer = t.hint = null
  t.theme = themeOf(c)
  t.about = k.said
  return cardReply(k, c)
}
