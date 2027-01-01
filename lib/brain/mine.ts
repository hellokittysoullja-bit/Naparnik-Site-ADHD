import { gist, plain, plural, small } from './text'
import { planFor, type Deal } from './deal'
import { startCard, stepWords } from './reply'
import { dayKey } from './small'
import type { Talk } from './thread'
import type { Reply } from './types'
import { lazy } from '@/lib/quick'

/** Вопросы человека о себе в приложении: план, дела, сколько сделано, имя. Ответ — из того, что уже лежит на устройстве */
const B = '(?<!\\p{L})'
const E = '(?!\\p{L})'
const r = (s: string) => lazy(s, 'u')

const PLAN = r(`^(?:а\\s+|кот\\p{L}*\\s+|напомни\\s+)*(?:какой\\s+(?:у\\s+меня\\s+)?(?:сегодня\\s+)?план|что\\s+(?:у\\s+меня\\s+)?(?:по\\s+плану|в\\s+плане|запланировано)|что\\s+я\\s+(?:планировал|хотел|собирал)\\p{L}*(?:\\s+(?:делать|сделать|сегодня))*|какие\\s+планы\\s+на\\s+сегодня)[\\s?!.]*$`)
const DEALS = r(`^(?:а\\s+|кот\\p{L}*\\s+|напомни\\s+|покажи\\s+)*(?:какие\\s+(?:у\\s+меня\\s+)?дела|что\\s+(?:у\\s+меня\\s+)?(?:сейчас\\s+)?(?:висит|в\\s+делах|осталось|по\\s+делам)|мои\\s+дела|список\\s+(?:моих\\s+)?дел|что\\s+(?:я\\s+)?не\\s+доделал\\p{L}*|что\\s+мне\\s+(?:сегодня\\s+|сейчас\\s+)?(?:надо\\s+|нужно\\s+)?(?:делать|сделать)|чем\\s+(?:мне\\s+)?(?:сейчас\\s+|сегодня\\s+)?заняться|с\\s+чего\\s+(?:мне\\s+)?начать(?:\\s+(?:сегодня|день))?)[\\s?!.]*$`)
const SUMS = r(`${B}сколько\\s+(?:всего\\s+)?(?:у\\s+меня\\s+)?(?:всего\\s+|уже\\s+)?(?:стартов|сессий|фокусов|построек)${E}|${B}(?:сколько|что)\\s+(?:я\\s+)?(?:сегодня\\s+|уже\\s+)?(?:я\\s+)?(?:сделал|успел|отработал|просидел|наработал)\\p{L}*${E}|${B}(?:моя|мой)\\s+(?:статистик|прогресс|результат)\\p{L}*|сколько\\s+(?:у\\s+меня\\s+)?(?:минут|стартов|сессий)`)
const NAME = r(`^(?:а\\s+|кот\\p{L}*\\s+)*(?:как\\s+меня\\s+зовут|ты\\s+(?:помнишь|знаешь)\\s+(?:как\\s+меня\\s+зовут|мое\\s+имя)|помнишь\\s+мо[её]\\s+имя|кто\\s+я)[\\s?!.]*$`)
const KNOW = r(`(?:что\\s+ты\\s+(?:обо?\\s+мне\\s+|про\\s+меня\\s+)?(?:знаешь|помнишь)(?:\\s+(?:обо\\s+мне|про\\s+меня))?|ты\\s+меня\\s+(?:помнишь|узна[её]шь|знаешь))[\\s?!.]*$`)

const CAT = r(`^(?:а\\s+|и\\s+|кот\\p{L}*\\s+)*(?:(?:как\\s+тебя|тебя\\s+как|как\\s+вас|вас\\s+как)\\s+(?:зовут|звать|величать|кличут)(?:[\\s-]+то)?|как\\s+тво[её]\\s+имя|ты\\s+помнишь\\s+сво[её]\\s+имя)[\\s?!.]*$`)

/** «что-нибудь маленькое успеть», «дай лёгкое дело», «чем заняться пять минут» */
const TINY = r(
  `(?:что-?\\s?(?:то|нибудь)|ч[её]-?(?:то|нибудь)|одно|какое-?(?:нибудь|то)|хоть\\s+что-?(?:то|нибудь))\\s+(?:одно\\s+|совсем\\s+|самое\\s+)*(?:маленьк|л[её]гк|прост|крошечн|полезн|быстр)\\p{L}*|(?:дай|посоветуй|подкинь|предложи|придумай|назови)\\s+(?:мне\\s+)?(?:какое-?(?:нибудь|то)\\s+)?(?:сам\\p{L}+\\s+|очень\\s+|совсем\\s+)*(?:маленьк|л[её]гк|прост|крошечн|полезн|быстр)\\p{L}*\\s+(?:дел|задани|задач)\\p{L}*|(?:что|чем)\\s+(?:можно\\s+|бы\\s+|мне\\s+)*(?:сделать|успеть|заняться|полезного\\s+сделать)\\s+(?:полезного\\s+)?(?:за|в|на)?\\s*(?:\\d+|пять|десять|пару|эти)?\\s*минут`,
)
/** крошечные дела из базы: каждое кончается за несколько минут и видно глазами */
const TINIES = ['Вынести мусор', 'Полить цветы', 'Заправить кровать', 'Проветрить комнату', 'Протереть стол', 'Разобрать сумку', 'Помыть раковину', 'Почистить обувь', 'Удалить лишние фото']

/** other — слова дела, от которого отказались: его не предлагаем снова */
export function tiny(k: Talk, other?: ReadonlySet<string>): Reply | null {
  if (!other && !TINY.test(k.p)) return null
  const start = Math.floor(k.luck * TINIES.length)
  const three: Deal[] = []
  for (let i = 0; i < TINIES.length && three.length < 3; i++) {
    const title = TINIES[(start + i * 2) % TINIES.length]
    const plan = three.some((d) => d.title === title) || (other && gist(title).some((g) => other.has(g))) ? null : planFor(title)
    if (plan) three.push({ title, ...plan })
  }
  if (three.length < 3) return null
  const { t } = k
  t.list = three
  t.deal = t.card = t.draft = t.offer = t.theme = null
  t.about = k.said
  const [a, b, c] = three.map((d) => small(d.title))
  return { text: `Вот три *крошечных*: ${a}, ${b} или ${c}. Скажи, какое ближе, и покажу первый шаг.`, kind: 'deals', key: 'tiny' }
}

/** «2027-01-01» → «завтра» или «1 января» */
function dayName(day: string, today: string): string {
  const at = new Date(`${day}T12:00:00Z`)
  return at.getTime() - new Date(`${today}T12:00:00Z`).getTime() < 1.5 * 86_400_000 ? 'завтра' : new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(at)
}

/** Что у человека уже лежит: договорённость (на прошедший день — уже не план) и дела, которые ждут */
function lying({ ask }: Talk) {
  const m = ask.memo
  const today = dayKey(ask)
  const plan = m?.plan?.task && !(m.plan.forDate && m.plan.forDate < today) ? m.plan : null
  const later = plan?.forDate && plan.forDate > today ? dayName(plan.forDate, today) : ''
  const open = (m?.deals ?? []).filter((d) => !d.done)
  // начатое ближе всего
  const next = open.find((d) => d.made && d.next) ?? open.find((d) => d.next) ?? open[0]
  return { plan, later, open, next, today: plan && !later ? plan : null }
}
type Lying = ReturnType<typeof lying>

/** Дело, которое уже лежит, становится темой разговора: дальше «сделал», «это долго?», «а потом?» — про него */
function opened(k: Talk, title: string, steps: Deal['steps'], text: string): Reply {
  const { t } = k
  t.deal = { title, steps, from: 'base' }
  t.at = 0
  t.since = t.turn
  t.card = t.offer = t.draft = t.theme = t.hint = null
  t.about = k.said
  return { text, kind: 'step', ...startCard(t.deal) }
}
/** договорённость: её первый шаг, а за ним — остальной план этого дела из базы */
function planSteps(plan: NonNullable<Lying['plan']>): Deal['steps'] {
  const base = planFor(plan.task)
  const own = plain(plan.firstStep)
  return [{ text: plan.firstStep, minutes: 15 }, ...(base && base.from === 'base' ? base.steps.filter((s) => plain(s.text) !== own) : [])]
}
const nextSteps = (d: NonNullable<Lying['next']>): Deal['steps'] => (d.steps?.length ? d.steps : [{ text: d.next ?? d.title, minutes: 5 }])

const SO = '^(?:(?:ну|да|ок|окей|ладно|кот|котик|хорошо|так|а|и|все|всё)[\\s,!.]+)*'
const ON = r(`${SO}(?:давай(?:те)?|го|погнали|поехали|начн[её]м|начинаем|продолж(?:им|аем|ай)|дальше|что\\s+дальше|что\\s+(?:мне\\s+)?делать|с\\s+чего\\s+(?:мне\\s+)?начать|какой\\s+(?:следующий\\s+)?шаг|следующий(?:\\s+шаг)?)[\\s.!?)]*$`)
const DID = r(`${SO}(?:я\\s+)?(?:это\\s+)?(?:уже\\s+)?(?:сделал[аи]?|готово|сделано|закончил[аи]?|справил(?:ся|ась))[\\s.!)]*$`)

/** Разговор только начался, а дело уже есть: «давай», «дальше», «сделал» — про него, а не вопрос на пустом месте */
export function pickUp(k: Talk): Reply | null {
  const { t, p, ask, pick } = k
  if (t.deal || t.card || t.offer || t.hint || t.draft || t.game || t.list.length) return null
  const did = DID.test(p)
  if (!did && !ON.test(p)) return null
  const { today, next, open } = lying(k)
  if (did) {
    // о каком деле речь, ясно, когда оно одно в работе; тогда ответит продолжение разговора: «есть, дальше …»
    const one = ask.where?.place === 'bot' ? next : open.filter((d) => d.made && d.next).length === 1 ? next : undefined
    if (one?.steps?.length) {
      opened(k, one.title, one.steps, '')
      return null
    }
    return { text: pick('did', ['*Есть*! А что именно сделано? Расскажи, порадуюсь вместе с тобой.', 'Красота, *лапу*! Что это было?']), kind: 'chat' }
  }
  if (today) return opened(k, today.task, planSteps(today), `По плану *${small(today.task)}*${today.startTime ? ` в ${today.startTime}` : ''}. Первый шаг: ${stepWords(today.firstStep)}.`)
  if (next?.next) return opened(k, next.title, nextSteps(next), `${next.made ? 'Продолжаем' : 'Берём'} «${next.title}». Сейчас *только это*: ${stepWords(next.next)}.`)
  return /дальше|следующ|продолж/u.test(p) ? { text: 'А на чём мы *остановились*? Назови дело, хоть одним словом, и пойдём с того места.', kind: 'chat' } : null
}

export function mine(k: Talk): Reply | null {
  const { p, ask, pick } = k
  const m = ask.memo
  const bot = ask.where?.place === 'bot'
  const { plan, later, open, next, today } = lying(k)
  if (CAT.test(p) && m?.cat) return { text: `Я *${m.cat}*, имя от тебя. А вообще я Напарник, кот с огоньком.`, kind: 'chat' }
  if (NAME.test(p)) return m?.name ? { text: `Ты *${m.name}*. Такое не забывают.`, kind: 'chat' } : { text: `Пока *не знаю*. ${bot ? 'Можем обойтись и без имени: главное, что ты тут.' : 'Напиши «меня зовут» и имя, запомню.'}`, kind: 'chat' }
  if (KNOW.test(p)) {
    const bits = [
      m?.name ? `тебя зовут ${m.name}` : '',
      ...(m?.facts ?? []).slice(-3).map(small),
      plan ? `${later ? `на ${later}` : 'на сегодня'} есть план: ${small(plan.task)}` : '',
      open.length ? (bot ? `сейчас у нас «${open[0].title}»` : `в «Делах» ждёт ${open.length} ${plural(open.length, 'дело', 'дела', 'дел')}`) : '',
      m?.startsTotal ? `вместе мы начинали ${m.startsTotal} ${plural(m.startsTotal, 'раз', 'раза', 'раз')}` : '',
    ].filter(Boolean)
    if (!bits.length) return { text: `Пока *почти ничего*: мы только знакомимся. ${bot ? 'Расскажешь, что сейчас висит?' : 'Расскажешь, что сейчас висит, и я запомню, где остановились.'}`, kind: 'chat' }
    return { text: `*Помню*: ${bits.join(', ')}. ${bot ? 'Больше ничего не записываю.' : 'Всё это лежит только у тебя на устройстве.'}`, kind: 'chat' }
  }
  if (SUMS.test(p) && m?.startsTotal !== undefined) {
    if (m.startsToday) return { text: `Сегодня *${m.startsToday}* ${plural(m.startsToday, 'старт', 'старта', 'стартов')}${m.minutesToday ? ` и ${m.minutesToday} ${plural(m.minutesToday, 'минута', 'минуты', 'минут')}` : ''}. Это не «чуть-чуть», это уже сделано.`, kind: 'chat' }
    if (m.startsTotal) return { text: `Сегодня пока *чистый лист*, а всего мы начинали ${m.startsTotal} ${plural(m.startsTotal, 'раз', 'раза', 'раз')}. Добавим ещё один, на пять минут?`, kind: 'chat' }
  }
  const asksPlan = PLAN.test(p)
  if (!asksPlan && !DEALS.test(p)) return null
  const when = plan?.startTime ? ` в ${plan.startTime}` : ''
  if (today) return opened(k, today.task, planSteps(today), asksPlan ? `По плану *${small(today.task)}*${when}. Первый шаг: ${stepWords(today.firstStep)}. Начнём?` : `На сегодня был план: *${small(today.task)}*${when}. Начни с этого: ${stepWords(today.firstStep)}. Или сегодня другое?`)
  if (later && plan && (asksPlan || !next)) {
    const head = `${next ? `На ${later} план` : `План есть на ${later}`}: *${small(plan.task)}*${when}.`
    if (!next) return opened(k, plan.task, planSteps(plan), `${head} Сегодня свободно. Хочешь начать раньше: ${stepWords(plan.firstStep)}?`)
    return opened(k, next.title, nextSteps(next), `${head} А сегодня ждёт «${next.title}», начни с этого: ${stepWords(next.next ?? next.title)}.`)
  }
  if (!next) {
    if (asksPlan) return { text: 'Плана на сегодня нет, и это не минус, это *ноль*. Что хочется сдвинуть хоть на пять минут?', kind: 'chat' }
    return { text: `${bot ? 'Пока *ничего* не записано' : 'В «Делах» пока *пусто*'}. Назови, что висит, и покажу самый маленький шаг.`, kind: 'chat' }
  }
  const names = open.slice(0, 3).map((d) => `«${d.title}»`).join(', ')
  const more = open.length > 3 ? ` и ещё ${open.length - 3}` : ''
  const head = bot ? `Сейчас у нас ${names}` : `В «Делах» ${open.length === 1 ? 'ждёт' : 'ждут'} ${names}${more}`
  return opened(k, next.title, nextSteps(next), `${head}. ${pick('mine', ['Я бы начал с *самого близкого*', 'Проще всего взяться *сюда*'])}: ${stepWords(next.next ?? next.title)}.`)
}
