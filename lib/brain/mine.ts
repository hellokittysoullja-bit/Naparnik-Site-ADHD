import { gist, plural, small } from './text'
import { planFor, type Deal } from './deal'
import type { Talk } from './thread'
import type { Reply } from './types'

/** Вопросы человека о себе в приложении: план, дела, сколько сделано, имя. Ответ — из того, что уже лежит на устройстве */
const B = '(?<!\\p{L})'
const E = '(?!\\p{L})'
const r = (s: string) => new RegExp(s, 'u')

const PLAN = r(`^(?:а\\s+|кот\\p{L}*\\s+|напомни\\s+)*(?:какой\\s+(?:у\\s+меня\\s+)?(?:сегодня\\s+)?план|что\\s+(?:у\\s+меня\\s+)?(?:по\\s+плану|в\\s+плане|запланировано)|что\\s+я\\s+(?:планировал|хотел|собирал)\\p{L}*(?:\\s+(?:делать|сделать|сегодня))*|какие\\s+планы\\s+на\\s+сегодня)[\\s?!.]*$`)
const DEALS = r(`^(?:а\\s+|кот\\p{L}*\\s+|напомни\\s+|покажи\\s+)*(?:какие\\s+(?:у\\s+меня\\s+)?дела|что\\s+(?:у\\s+меня\\s+)?(?:сейчас\\s+)?(?:висит|в\\s+делах|осталось|по\\s+делам)|мои\\s+дела|список\\s+(?:моих\\s+)?дел|что\\s+(?:я\\s+)?не\\s+доделал\\p{L}*|что\\s+мне\\s+(?:сегодня\\s+|сейчас\\s+)?(?:надо\\s+|нужно\\s+)?(?:делать|сделать)|чем\\s+(?:мне\\s+)?(?:сейчас\\s+|сегодня\\s+)?заняться|с\\s+чего\\s+(?:мне\\s+)?начать(?:\\s+(?:сегодня|день))?)[\\s?!.]*$`)
const SUMS = r(`${B}(?:сколько|что)\\s+(?:я\\s+)?(?:сегодня\\s+|уже\\s+)?(?:я\\s+)?(?:сделал|успел|отработал|просидел|наработал)\\p{L}*${E}|${B}(?:моя|мой)\\s+(?:статистик|прогресс|результат)\\p{L}*|сколько\\s+(?:у\\s+меня\\s+)?(?:минут|стартов|сессий)`)
const NAME = r(`^(?:а\\s+|кот\\p{L}*\\s+)*(?:как\\s+меня\\s+зовут|ты\\s+(?:помнишь|знаешь)\\s+(?:как\\s+меня\\s+зовут|мое\\s+имя)|помнишь\\s+мо[её]\\s+имя|кто\\s+я)[\\s?!.]*$`)
const KNOW = r(`(?:что\\s+ты\\s+(?:обо?\\s+мне\\s+|про\\s+меня\\s+)?(?:знаешь|помнишь)(?:\\s+(?:обо\\s+мне|про\\s+меня))?|ты\\s+меня\\s+(?:помнишь|узна[её]шь|знаешь))[\\s?!.]*$`)

/** «что-нибудь маленькое успеть», «дай лёгкое дело», «чем заняться пять минут» */
const TINY = r(
  `(?:что-?\\s?(?:то|нибудь)|ч[её]-?(?:то|нибудь)|одно|какое-?(?:нибудь|то)|хоть\\s+что-?(?:то|нибудь))\\s+(?:одно\\s+|совсем\\s+|самое\\s+)*(?:маленьк|л[её]гк|прост|крошечн|полезн|быстр)\\p{L}*|(?:дай|посоветуй|подкинь|предложи|придумай|назови)\\s+(?:мне\\s+)?(?:какое-?(?:нибудь|то)\\s+)?(?:маленьк|л[её]гк|прост|крошечн|полезн|быстр)\\p{L}*\\s+(?:дел|задани|задач)\\p{L}*|(?:что|чем)\\s+(?:можно\\s+|бы\\s+|мне\\s+)*(?:сделать|успеть|заняться|полезного\\s+сделать)\\s+(?:полезного\\s+)?(?:за|в|на)?\\s*(?:\\d+|пять|десять|пару|эти)?\\s*минут`,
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

export function mine(k: Talk): Reply | null {
  const { p, ask, pick } = k
  const m = ask.memo
  const open = (m?.deals ?? []).filter((d) => !d.done)
  const plan = m?.plan?.task ? m.plan : null
  if (NAME.test(p)) return m?.name ? { text: `Ты *${m.name}*. Такое не забывают.`, kind: 'chat' } : { text: 'Пока *не знаю*. Напиши «меня зовут» и имя, запомню.', kind: 'chat' }
  if (KNOW.test(p)) {
    const bits = [m?.name ? `тебя зовут ${m.name}` : '', plan ? `на сегодня был план: ${small(plan.task)}` : '', open.length ? `в «Делах» ждёт ${open.length} ${plural(open.length, 'дело', 'дела', 'дел')}` : '', m?.startsTotal ? `вместе мы начинали ${m.startsTotal} ${plural(m.startsTotal, 'раз', 'раза', 'раз')}` : ''].filter(Boolean)
    return bits.length ? { text: `*Помню*: ${bits.join(', ')}. Всё это лежит только у тебя на устройстве.`, kind: 'chat' } : { text: 'Пока *почти ничего*: мы только знакомимся. Расскажешь, что сейчас висит, и я запомню, где остановились.', kind: 'chat' }
  }
  if (SUMS.test(p) && m?.startsTotal !== undefined) {
    if (m.startsToday) return { text: `Сегодня *${m.startsToday}* ${plural(m.startsToday, 'старт', 'старта', 'стартов')}${m.minutesToday ? ` и ${m.minutesToday} ${plural(m.minutesToday, 'минута', 'минуты', 'минут')}` : ''}. Это не «чуть-чуть», это уже сделано.`, kind: 'chat' }
    if (m.startsTotal) return { text: `Сегодня пока *чистый лист*, а всего мы начинали ${m.startsTotal} ${plural(m.startsTotal, 'раз', 'раза', 'раз')}. Добавим ещё один, на пять минут?`, kind: 'chat' }
  }
  if (PLAN.test(p) && plan) return { text: `По плану *${small(plan.task)}*${plan.startTime ? ` в ${plan.startTime}` : ''}. Первый шаг: ${small(plan.firstStep)}. Начнём?`, kind: 'step', startStep: plan.firstStep, minutes: 15, deal: plan.task }
  if (DEALS.test(p) || PLAN.test(p)) {
    if (plan) return { text: `На сегодня был план: *${small(plan.task)}*. Начни с этого: ${small(plan.firstStep)}. Или сегодня другое?`, kind: 'step', startStep: plan.firstStep, minutes: 15, deal: plan.task }
    const next = open.find((d) => d.next) ?? open[0]
    if (next) {
      const names = open.slice(0, 3).map((d) => `«${d.title}»`).join(', ')
      const more = open.length > 3 ? ` и ещё ${open.length - 3}` : ''
      return { text: `В «Делах» ${open.length === 1 ? 'ждёт' : 'ждут'} ${names}${more}. ${pick('mine', ['Я бы начал с *самого близкого*', 'Проще всего взяться *сюда*'])}: ${small(next.next ?? next.title)}.`, kind: 'step', startStep: next.next ?? next.title, minutes: 5, deal: next.title }
    }
  }
  return null
}
