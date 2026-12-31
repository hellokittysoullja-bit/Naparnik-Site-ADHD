import { simpleFiner } from '@/lib/simple-plan'
import { dealTime, formatDuration } from '@/lib/how-long'
import { isPast } from '@/lib/infinitive'
import { dealOf, dealsIn, planFor, type Deal } from './deal'
import { find } from './find'
import { cap, gist, plain, plural, small, words } from './text'
import { cardReply, dealReply, dealReplyStep, minutesWords, shelfOfAll, startCard, stepWords, takeDeal, type Talk } from './think'
import type { Reply } from './types'
import { draftOn, wantsText } from './write'

/**
 * Продолжение разговора (31.12): «а дальше?», «это долго?», «не помогло», «давай другое», «сделал», «передумал»,
 * «мне только раковину», «набросай». Узнаётся, только если есть что продолжать; иначе null, и фраза читается с нуля.
 */
const E = '(?!\\p{L})'
const L = '^(?:(?:ну|и|так|ок|окей|а|да|давай|ладно|хорошо|все|всё|блин|стоп|погоди|слушай|кот|котик|понял|поняла|ясно|понятно|спасибо|спс|угу|ага|это|тогда|мне)[\\s,.!]+)*'
const r = (s: string) => new RegExp(s, 'u')
const F = {
  next: r(`${L}(?:дальше|а\\s+дальше|(?:что|ч[её]|чо|как)\\s+(?:дальше|потом|теперь|делать\\s+(?:дальше|потом|теперь))|(?:дальше|потом|теперь)\\s+(?:что|ч[её]|чо|как|куда)|следующ\\p{L}+(?:\\s+(?:шаг|пункт))?|продолж\\p{L}+|ещ[её]\\s+шаг|идем\\s+дальше|поехали\\s+дальше|давай\\s+дальше|давай\\s+следующ\\p{L}+)[\\s?!.]*$`),
  long: r(`${L}(?:(?:это|там|оно)\\s+)?(?:(?:долго|надолго|быстро|много\\s+времени)(?:\\s+(?:это|займет|будет|делать))?|(?:сколько|скока)\\s+(?:это\\s+|на\\s+это\\s+|по\\s+времени\\s*|времени\\s*|минут\\s*|уйдет\\s*|займет\\s*|надо\\s*|нужно\\s*)+(?:займет|уйдет|времени|по\\s+времени)?|за\\s+сколько\\s+(?:управлюсь|сделаю|успею))[\\s?!.]*$`),
  have: r(`(?:у\\s+меня|есть|только|всего|осталось|ок|давай|тогда|на)?\\s*(?:(?:минут\\p{L}*|где-то|всего|только|примерно|около)\\s+)*(\\d{1,3}|пять|десять|пятнадцать|двадцать|полчаса|час)(?:\\s*(?:минут\\p{L}*|мин|м))?(?:\\s+(?:есть|только|всего|осталось|максимум))?[\\s?!.]*$`),
  smaller: r(`${L}(?:(?:ещ[её]\\s+)?(?:помельче|мельче|поменьше|проще|попроще|полегче|легче|короче|покороче)|(?:слишком\\s+|очень\\s+|как-то\\s+)?(?:сложно|тяжело|трудно|много(?:\\s+(?:шагов|всего))?|страшно|лень|большой\\s+шаг)|слишком\\s+много\\s+(?:шагов|всего|дел)?|не\\s+(?:могу|получается|выходит|потяну)(?:\\s+(?:даже\\s+)?(?:это|так|начать))?|даже\\s+это\\s+(?:много|тяжело|сложно))[\\s?!.]*$`),
  other: r(`${L}(?:(?:давай\\s+|хочу\\s+|есть\\s+|можно\\s+|дай\\s+)?(?:что-нибудь\\s+|что-то\\s+)?(?:другое|друг\\p{L}+\\s+(?:вариант|совет|шаг|способ|идею|идея|дело)|ещ[её]\\s+(?:вариант|совет|способ|что-нибудь|идеи)|по-другому|иначе|не\\s+это|не\\s+то|что-нибудь\\s+ещ[её]|ещ[её]\\s+есть(?:\\s+\\p{L}+)?)|не\\s+(?:нравится|подходит|мое|моё))[\\s?!.]*$`),
  nohelp: r(`^(?:(?:ну|и|а|нет|это|все|всё|кот)[\\s,]+)*(?:(?:это\\s+|мне\\s+)?не\\s+(?:помогло|помогает|работает|сработало|получилось|получается|вышло|выходит|действует)|(?:уже\\s+)?(?:пробовал[аи]?|делал[аи]?|было)(?:\\s+(?:уже|это|так|не\\s+помогло|фигня))*|без\\s+толку|бесполезно|толку\\s+(?:нет|ноль)|фигня|ерунда)[\\s!.]*$`),
  why: r(`${L}(?:почему(?:\\s+(?:так|это|именно\\s+(?:это|так)))?|зачем(?:\\s+(?:это|так))?|с\\s+чего\\s+(?:вдруг|это)|как\\s+это\\s+(?:работает|поможет)|а\\s+почему\\s+так|в\\s+чем\\s+смысл|что\\s+это\\s+даст|объясни|подробнее|поподробнее|в\\s+смысле|расскажи\\s+(?:подробнее|больше|ещ[её]))[\\s?!.]*$`),
  need: r(`${L}(?:что\\s+(?:для\\s+(?:этого\\s+)?)?(?:нужно|надо|понадобится|потребуется|взять|приготовить|купить)(?:\\s+(?:для\\s+этого|с\\s+собой|иметь))?|какие\\s+(?:нужны\\s+)?(?:документы|материалы|инструменты)(?:\\s+нужны)?|чем\\s+(?:делать|мыть|чистить))[\\s?!.]*$`),
  all: r(`${L}(?:(?:покажи|дай|напиши|составь|можно|скинь)?\\s*(?:весь\\s+(?:план|список)|все\\s+шаги|полный\\s+(?:план|список)|список(?:\\s+(?:составишь|дай|шагов|покажи|можно))?|план(?:\\s+(?:дай|покажи|целиком|полностью))?|целиком|полностью)|какие\\s+(?:там\\s+)?(?:ещ[её]\\s+)?шаги|сколько\\s+(?:там\\s+)?шагов)[\\s?!.]*$`),
  drop: r(`(?:передумал\\p{L}*|не\\s+(?:пойду|буду|хочу|поеду|стану)(?:\\s+(?:это|сегодня|никуда|пока|уже))*[\\s!.]*$|отмен(?:а|и|яй|яю|им)|забей|забудь\\s+(?:про\\s+)?(?:это|него|нее)|не\\s+сегодня|(?:давай\\s+)?(?:потом|позже|завтра|в\\s+другой\\s+раз|не\\s+сейчас)[\\s!.]*$)`),
  yes: r(`^(?:да+|давай(?:те)?|ага|угу|ок|окей|хорошо|ладно|го|погнали|поехали|начинаем|начнем|хочу|можно|согласен|согласна|идет|конечно|попробую|попробуем|ну\\s+давай|ну\\s+ок|ок\\s+давай|да\\s+давай|лан)[\\s!.)]*$`),
  no: r(`^(?:не+т?|неа|не\\s+хочу|не\\s+надо|нет\\s+не\\s+хочу|ну\\s+нет|не\\s+буду|нет\\s+(?:потом|спасибо))[\\s!.)]*$`),
  thanks: r(`^(?:спасибо|спс|благодарю|пасиб\\p{L}*|мерси)[\\s!.)]*$`),
  soft: r(`(?:слишком\\s+(?:официальн|серьезн|сухо|длинн|строг)\\p{L}*|(?:по)?мягче|попроще|помягче|потеплее|по-человечески|не\\s+так\\s+официальн\\p{L}*|проще|по-дружески)`),
  short: r(`(?:покороче|короче|слишком\\s+длинн\\p{L}*|сократи|в\\s+двух\\s+словах)`),
  pain: r(`(?:спин|голов|рук|ног|коле|глаз|ше[яи])\\p{L}*\\s+(?:отвалива\\p{L}*|болит|болят|устал\\p{L}*|затекл\\p{L}*|ноет|слипаются)|(?:я\\s+)?(?:больше\\s+не\\s+могу|нет\\s+больше\\s+сил|выдохся|выдохлась)[\\s!.]*$`),
  back: r(`(?:верн(?:ем|емся|ись|усь|уться)|обратно|назад)\\s+(?:к|на)\\s+(.{2,40})`),
  only: r(`^(?:(?:а|ну|нет|не|стоп|мне|да|давай|ладно)[\\s,]+)*(?:только|лишь|хотя\\s+бы)\\s+(.{2,40})$`),
  lack: r(`(?:(.{2,30}?)\\s+(?:нет(?:у)?|кончил\\p{L}*|закончил\\p{L}*|порван\\p{L}*|сломан\\p{L}*|сломал\\p{L}*|потерял\\p{L}*|пропал\\p{L}*|не\\s+(?:работает|крутится|крутятся|включается|открывается|хватает|нашел|нашла|нашлось|вижу))|(?:нет(?:у)?|кончил\\p{L}*|закончил\\p{L}*|не\\s+(?:нашел|нашла|хватает))\\s+(?!сил|времени|желания|настроения|смысла|потом|спасибо)(.{2,30}))[\\s!.]*$`),
  count: r(`(?:^|\\s)(\\d{1,4})\\s+(билет|страниц|задач|задани|писем|пункт|слайд|вопрос|глав|слов|упражнени|параграф|тем|номер|файл|фото|рубаш|тарел)\\p{L}*`),
  number: r(`^(?:(?:а|и|ну|давай|покажи|какой|мне|тогда)[\\s,]+)*(?:(перв|втор|трет|четв[её]рт|пят|шест|седьм|восьм)\\p{L}*|(\\d{1,2}))(?:\\s+(?:шаг|пункт|дело|вариант)\\p{L}*)?(?:\\s+(?:какой|дело|давай|что|покажи))*[\\s?!.]*$`),
  write: r(`${L}(?:(?:ты\\s+)?(?:напиши|набросай|накидай|сочини|составь)(?:\\s+(?:ты|сам|за\\s+меня|сам\\s+за\\s+меня|текст|что-нибудь|черновик|мне))*|(?:а\\s+)?(?:что|ч[её]|как)\\s+(?:(?:мне|там|им|ему|ей)\\s+)?(?:говорить|сказать|написать|писать|отвечать|спросить)(?:\\s+(?:то|там|им|ему|ей))?)[\\s?!.]*$`),
}
const ORD: Readonly<Record<string, number>> = { перв: 1, втор: 2, трет: 3, четверт: 4, пят: 5, шест: 6, седьм: 7, восьм: 8 }
const NUM: Readonly<Record<string, number>> = { пять: 5, десять: 10, пятнадцать: 15, двадцать: 20, полчаса: 30, час: 60 }

const say = (text: string, kind: Reply['kind'] = 'step'): Reply => ({ text, kind })
const ordinal = ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый', 'Шестой', 'Седьмой', 'Восьмой', 'Девятый', 'Десятый']

function showStep(k: Talk, i: number, lead: string): Reply {
  const d = k.t.deal!
  k.t.at = i
  const s = dealReplyStep(d, i)
  const m = s.minutes && s.minutes <= 30 ? `, ${minutesWords(s.minutes)}` : ''
  return { text: `${lead} ${stepWords(s.text)}${m}.`, kind: 'step', ...startCard(d, i) }
}

function finished(k: Talk): Reply {
  const { t, pick } = k
  const done = t.deal!
  t.deal = null
  t.at = 0
  const next = t.list.find((d) => d.title !== done.title) ?? t.shelf[0]?.deal
  t.list = t.list.filter((d) => d.title !== done.title)
  const joy = pick('closed', ['Дело *закрыто*! Подкидываю веточку в честь тебя.', 'Всё, *сделано*! Посмотри на это секунд десять, мозгу полезно.', 'Это был последний шаг, *победа*! Выдохни.'])
  return say(next ? `${joy} Дальше ждёт «${small(next.title)}». Берём сейчас или сначала передышка?` : `${joy} Отдохнём или есть ещё одно маленькое?`)
}

/** Подсказки, живущие только внутри дела: «а если не возьмут трубку» у звонка */
function aside(k: Talk): Reply | null {
  const d = k.t.deal
  if (!d) return null
  const about = new Set(gist(d.title + ' ' + dealReplyStep(d, k.t.at).text))
  const hit = find(shelfOfAll().aside, k.said, (c) => c.about!.some((a) => gist(a).some((g) => about.has(g))))[0]
  return hit && hit.score >= 0.42 ? { ...cardReply(k, hit.card), kind: 'step' } : null
}

const CALL = /звон|врач|запис|жэк|мастер|банк|клиник|поликлиник|стоматолог/u
function script(k: Talk, d: Deal): Reply {
  const t = plain(d.title + ' ' + dealReplyStep(d, k.t.at).text)
  if (/врач|стоматолог|зубн|клиник|терапевт|запис/u.test(t)) return say('Скажи так: «Здравствуйте, *хочу записаться* к врачу. Какие есть ближайшие дни?» Дальше спрашивать будут они, а ты только отвечаешь. Листок с датой рядом положи.')
  if (/жэк|управляющ|жкх|авари/u.test(t)) return say('Скажи так: «Здравствуйте, *улица, дом, квартира*. У нас … с такого-то дня. Когда придёт мастер и какой номер заявки?» Номер запиши, это главное.')
  if (/мастер|ремонт|сантехник|электрик/u.test(t)) return say('Скажи так: «Здравствуйте, нужно *починить …*. Сколько стоит выезд и когда сможете?» Спроси двоих и сравни.')
  if (/банк|карт/u.test(t)) return say('Скажи так: «Здравствуйте, у меня вопрос по *карте*: …». Паспорт держи рядом, а код из сообщения не называй никому, даже банку.')
  if (CALL.test(t)) return say('Начни с одной фразы: «Здравствуйте, я *по поводу …*». Дальше тебя поведут вопросами. Можно написать её на бумажке и читать, так делают многие.')
  const draft = draftOn(d.title)
  if (draft) {
    k.t.draft = draft
    k.t.topic = d.title
    return say(draft.text, 'draft')
  }
  return say('Начни с *одной* строки, самой простой: «Привет! Хочу сказать про …». Кому пишем и о чём? Скажи в двух словах, и я набросаю остальное.', 'draft')
}

/** «помыть посуду» + «раковину» → «помыть раковину» */
function sameVerb(d: Deal, what: string): Deal | null {
  const verb = d.title.split(/\s+/)[0]
  const own = dealOf(`${verb} ${what.replace(/[.!?]+$/u, '').trim()}`)
  return own ?? null
}

const asSteps = (d: Deal) => ({ steps: d.steps.map((s) => s.text), minutes: d.steps.map((s) => s.minutes ?? 5) })

function sizeOf(k: Talk): Reply {
  const d = k.t.deal!
  const { steps, minutes } = asSteps(d)
  const time = dealTime(d.title, steps, minutes, 0, true)
  const first = dealReplyStep(d, k.t.at)
  const m = first.minutes ?? 5
  const whole = time ? `${time.text}${time.more ? `, ${time.more}` : ''}` : formatDuration(minutes.reduce((a, b) => a + b, 0))
  return { text: `Всё вместе примерно *${whole}*, но так считать страшно. Сейчас только ${minutesWords(m)}: ${stepWords(first.text)}. После него можно остановиться.`, kind: 'step', ...startCard(d, k.t.at) }
}

function fits(k: Talk, min: number): Reply {
  const d = k.t.deal!
  let left = min
  const some: string[] = []
  for (const s of d.steps.slice(k.t.at)) {
    const m = s.minutes ?? 5
    if (m > left) break
    left -= m
    some.push(stepWords(s.text))
    if (some.length === 3) break
  }
  const s = dealReplyStep(d, k.t.at)
  const card = { ...startCard(d, k.t.at), minutes: Math.min(60, Math.max(1, some.length ? Math.max(min - left, s.minutes ?? 5) : min)) }
  if (some.length) return { text: `За ${minutesWords(min)} *успеем*: ${some.join(', потом ')}. Дальше не думаем. Засекай, я рядом.`, kind: 'step', ...card }
  return { text: `${cap(minutesWords(min))} *хватит* на кусочек: ${stepWords(s.text)}, сколько успеется. Звонок, и стоп, хоть на полуслове.`, kind: 'step', ...card, minutes: min }
}

export function follow(k: Talk): Reply | null {
  const { t, p, said, pick } = k
  const n = words(p).length
  if (!t.deal && !t.card && !t.draft && !t.list.length) return null

  // ---- черновик ----
  if (t.draft && n <= 12) {
    if (F.short.test(p) && t.draft.short) return say(t.draft.short, 'draft')
    if (F.soft.test(p)) return say(t.draft.soft ?? t.draft.short ?? t.draft.text, 'draft')
    if (/(?:разозл|обид|не\s+ответ|не\s+поймет|пошлет|откаж|начнет|ругат)/u.test(p) && /если|вдруг|а\s+как/u.test(p)) {
      return say('Может и поворчать, это *его* чувства, а не твоя ошибка. Ответишь одной фразой: «Понимаю, что неприятно, решаю так». Заранее предупредить всё равно честнее, чем молчать.')
    }
    if (/^(?:отправил|написал|послал|скинул)/u.test(p)) {
      t.draft = null
      if (t.deal) return stepDone(k)
      return say('*Отправлено*! Самое трудное было нажать. Теперь отложи телефон минут на десять, ждать ответ не твоя работа.')
    }
    if (F.yes.test(p) || F.thanks.test(p)) {
      return say('Тогда *копируй*, поправь точки и отправляй, не перечитывая больше двух раз. Я рядом, пока нажимаешь.')
    }
  }

  const deal = t.deal
  // ---- вернуться, выбрать из перечисленного ----
  const back = F.back.exec(p)
  if (back) {
    const want = gist(back[1])
    const hit = t.shelf.find((x) => gist(x.deal.title).some((g) => want.includes(g))) ?? (deal && gist(deal.title).some((g) => want.includes(g)) ? { deal, at: t.at } : null)
    if (hit) {
      if (deal && deal !== hit.deal) t.shelf = [{ deal, at: t.at }, ...t.shelf.filter((x) => x !== hit)]
      t.deal = hit.deal
      t.at = hit.at
      return showStep(k, hit.at, `*Возвращаемся*. Остановились здесь:`)
    }
    const other = dealsIn(back[1])[0]
    if (other) return takeDeal(k, other)
  }
  const num = F.number.exec(p)
  if (num) {
    const i = (num[1] ? ORD[num[1].replace('ё', 'е')] : Number(num[2])) - 1
    // «давай первое» после списка дел — дело; «второй шаг какой» — шаг
    if (t.list.length > 1 && t.list[i] && !/шаг|пункт/u.test(p)) return takeDeal(k, t.list[i])
    if (deal && deal.steps[i] && (num[1] || /шаг|пункт/u.test(p))) return showStep(k, i, `${ordinal[i]} шаг *такой*:`)
  }
  if (t.list.length > 1 && n <= 5) {
    const want = gist(p)
    const hit = want.length ? t.list.find((d) => d !== deal && gist(d.title).some((g) => want.includes(g))) : null
    if (hit) return takeDeal(k, hit)
  }

  // ---- внутри дела ----
  if (deal) {
    // «стоп, мне ещё маме позвонить надо» — новое дело, прежнее ждёт
    if (n >= 3 && !F.only.test(p) && !F.lack.test(p)) {
      const fresh = dealsIn(said).filter((d) => plain(d.title) !== plain(deal.title))
      if (fresh.length && /(?:ещ[её]|надо|нужно|стоп|забыл\p{L}*|сначала|а\s+вообще)/u.test(p) && !F.drop.test(p)) {
        const was = deal.title
        const got = fresh.length > 1 ? null : takeDeal(k, fresh[0])
        if (got) return { ...got, text: `${got.text} А «${small(was)}» я *придержу*.`.replace('*придержу*', 'придержу') }
      }
    }
    if (F.pain.test(p)) return say('Тогда *пауза*, это не каприз. Встань, потянись, попей воды, пять минут без дела. Место, где остановились, я запомню.')
    if (F.write.test(p) || (wantsText(said) && n <= 5)) return script(k, deal)
    const hint = aside(k)
    if (hint) return hint
    if (F.long.test(p)) return sizeOf(k)
    const have = n <= 6 ? F.have.exec(p) : null
    if (have && have[0].length >= p.length - 4) return fits(k, NUM[have[1]] ?? Number(have[1]))
    if (F.all.test(p)) {
      const list = deal.steps.slice(0, 8).map((s, i) => `${i + 1}. ${stepWords(s.text)}`).join('\n')
      return { text: `Вот *весь путь*, но смотри только на первую строку:\n${list}${deal.steps.length > 8 ? `\nи ещё ${deal.steps.length - 8}, потом` : ''}`, kind: 'step', ...startCard(deal, t.at) }
    }
    if (F.need.test(p)) {
      const gather = deal.steps.find((s) => /^(?:собрать|подготовить|взять|приготовить|достать|найти|купить|выложить|проверить)/iu.test(s.text))
      return gather
        ? { text: `Нужно *совсем немного*: ${stepWords(gather.text)}. Чего нет под рукой, заменим или обойдёмся.`, kind: 'step', ...startCard(deal, deal.steps.indexOf(gather)) }
        : { text: `Особенного *ничего*, хватит того, что рядом. Начни так: ${stepWords(dealReplyStep(deal, t.at).text)}.`, kind: 'step', ...startCard(deal, t.at) }
    }
    const only = F.only.exec(p)
    if (only) {
      const narrow = sameVerb(deal, only[1])
      if (narrow) {
        t.deal = narrow
        t.at = 0
        const s = dealReplyStep(narrow)
        return { text: `*Только это*, остальное отменяю. Начни так: ${stepWords(s.text)}.`, kind: 'deal', ...startCard(narrow) }
      }
    }
    if (F.drop.test(p) || (F.no.test(p) && n <= 3)) {
      const later = /потом|позже|завтра|не\s+сейчас|не\s+сегодня|другой\s+раз/u.test(p)
      t.shelf = [{ deal, at: t.at }, ...t.shelf].slice(0, 6)
      const next = t.list.find((d) => d.title !== deal.title)
      t.deal = null
      if (next) {
        t.deal = next
        t.at = 0
        return { text: `Хорошо, *отпускаем*. Тогда ${small(next.title)}? Первый шаг: ${stepWords(next.steps[0].text)}.`, kind: 'step', ...startCard(next) }
      }
      if (F.no.test(p) && !later && !/передумал/u.test(p)) return say(pick('no', ['Не хочется *этого* или вообще ничего? Если первое, найдём другой вход. Если второе, просто посидим.', 'Хорошо, *не давлю*. Что мешает: страшно, скучно или сил нет?']))
      return say(later ? pick('later', ['Хорошо, *потом*. Без вины: дело подождёт там, где остановились. Во сколько к нему вернёмся, хоть примерно?', 'Принято, *откладываем*. Чтобы не потерялось, положи его в «Дела», а я пока подкину веток.']) : pick('drop', ['Передумать *можно*, это тоже решение. Отпускаю дело. Что тогда хочется вместо него?', 'Хорошо, *снимаю* с повестки. Одним грузом меньше. Чем займёмся или просто отдохнём?']))
    }
    if (F.smaller.test(p)) return smaller(k)
    if (F.other.test(p)) {
      const i = t.at + 1 < deal.steps.length ? t.at + 1 : 0
      if (deal.steps.length > 1) return showStep(k, i, pick('side', ['Зайдём *с другой стороны*:', 'Есть вход *с чёрного хода*:']))
      return smaller(k)
    }
    if (F.nohelp.test(p)) return smaller(k, true)
    if (F.why.test(p)) {
      const s = dealReplyStep(deal, t.at)
      return { text: `Потому что это самый *лёгкий вход*: ${stepWords(s.text)} можно почти без сил, а дальше тело уже в деле. Мозг боится большого, а такое пропускает.`, kind: 'step', ...startCard(deal, t.at) }
    }
    if (F.next.test(p)) return stepDone(k, true)
    if (doneHere(p, deal, t.at)) return stepDone(k)
    const many = F.count.exec(p)
    if (many && Number(many[1]) > 3) {
      const all = Number(many[1])
      const part = all > 30 ? 5 : all > 10 ? 3 : 2
      const times = Math.ceil(all / part)
      return say(`${all} сразу не съесть, *режем*: по ${part} за заход, это ${times} ${plural(times, 'заход', 'захода', 'заходов')} с передышками. Начни с тех, что уже знакомы: они пойдут быстро и разгонят. Берём первые ${part}?`)
    }
    if (/(?:сколько\s+(?:стоит|берет|возьмут|берут|будет\s+стоить)|дорого)/u.test(p)) return say('Цен твоего города *не знаю*. Позвони двоим и спроси одно и то же: сколько за выезд и сколько за работу. Разница покажет, где честно.')
    if (F.lack.test(p) && n <= 8) {
      const m = F.lack.exec(p)!
      const what = (m[1] ?? m[2] ?? '').replace(new RegExp(L, 'u'), '').replace(/^(?:а|но|у меня|дома|у нас|же)\s+/u, '').trim()
      const broken = /порван|сломан|сломал|не\s+(?:работает|крутится|крутятся|включается|открывается)/u.test(p)
      return say(broken ? `Значит, первый шаг стал *другим*: разобраться, что с ним. Сфотографируй поломку и покажи тому, кто чинит, или в магазине. Есть кого спросить?` : `Нет, и ладно: сначала *добудем*. ${what && what.split(/\s+/).length <= 3 ? `Где быстрее взять, ${/нет/u.test(p) ? 'у соседей' : 'дома'} или в магазине?` : 'Где быстрее взять: дома, у соседей или в магазине?'} Запиши одной строкой и только потом остальное.`)
    }
    if (F.yes.test(p)) {
      const s = dealReplyStep(deal, t.at)
      return { text: pick('go', [`*Поехали*. Сейчас только это: ${stepWords(s.text)}. Я рядом.`, `*Лапу*! Начинай: ${stepWords(s.text)}. Остальное не твоя забота.`]), kind: 'step', ...startCard(deal, t.at) }
    }
    if (F.thanks.test(p)) return say('*Пожалуйста*! Сижу рядом, пока делаешь. Скажи «готово», и покажу следующий шаг.')
  }

  // ---- совет ----
  const card = t.card
  if (card) {
    const own = (text: string): Reply => cardReply(k, card, text)
    if (F.why.test(p) && card.why) return own(card.why)
    if (F.nohelp.test(p) || F.other.test(p) || F.smaller.test(p)) {
      const list = card.other ?? []
      if (t.tried < list.length) return own(list[t.tried++])
      if (card.say.length > 1) return cardReply(k, card)
      return say('Значит, *не подошло*, бывает: головы разные. Скажи, что именно не сработало: забывается, скучно или сил нет? Подберём другое.')
    }
    if (F.next.test(p) || F.yes.test(p)) {
      if (card.next) return own(card.next)
      if (card.step) return { text: `Тогда *одно действие*: ${stepWords(card.step)}. Остальное потом.`, kind: 'card', startStep: card.step, minutes: card.minutes ?? 5 }
      if (F.next.test(p)) return own(card.why ?? card.other?.[0] ?? card.say[card.say.length - 1])
      return say(pick('go2', ['*Хорошо*. Пробуй, а потом расскажи, как вышло.', '*Договорились*. Я тут, если застрянешь.']))
    }
    if (F.long.test(p)) return say(card.minutes ? `Минут *${card.minutes}*, не больше. А польза уже с первой.` : 'Минуты *две* на первую пробу. Понравится, повторишь завтра.')
    if (F.no.test(p)) return say('Нет так *нет*. Сказать другой способ или просто побудем рядом?')
    if (F.thanks.test(p)) return say(pick('welcome', ['*Пожалуйста*! Мурчу.', 'Всегда *рядом*. Обращайся.']), 'chat')
  }
  return null
}

/** человек сделал то, о чём говорил шаг: «позвонил», «ну встал», «готово», «первый пункт уже есть» */
function doneHere(p: string, d: Deal, at: number): boolean {
  if (/(?<!\p{L})не(?!\p{L})/u.test(p) || /\?/.test(p)) return false
  if (/^(?:(?:ну|и|все|всё|так|ок|я|уже|а|да)[\s,.!]+)*(?:готово|сделал[аи]?|есть|сделано|выполнил[аи]?|закончил[аи]?|справил(?:ся|ась)|получилось)[\s!.)]*$/u.test(p)) return true
  if (/(?:уже\s+(?:есть|сделал\p{L}*|готов\p{L}*)|(?:перв|этот)\p{L}*\s+(?:пункт|шаг)\s+(?:уже\s+)?(?:есть|сделал\p{L}*|готов\p{L}*))/u.test(p)) return true
  const list = words(p)
  if (list.length > 9) return false
  const verb = list.find((w, i) => i < 4 && isPast(w) && !/^(?:был|была|было|были|устал\p{L}*|забыл\p{L}*|хотел\p{L}*|думал\p{L}*|передумал\p{L}*|пролил\p{L}*|потерял\p{L}*|сломал\p{L}*|порвал\p{L}*|разбил\p{L}*|выкинул\p{L}*)$/u.test(w))
  return verb !== undefined && d.steps[at] !== undefined
}

function stepDone(k: Talk, asked = false): Reply {
  const { t, pick } = k
  const d = t.deal!
  // сказал, что сделано всё дело, а не шаг: «помыл посуду»
  const whole = !asked && gist(d.title).length > 1 && gist(d.title).every((g) => gist(k.said).includes(g))
  if (whole || t.at + 1 >= d.steps.length) return finished(k)
  // «позвонил, записали на среду»: сделано больше одного шага — встаём на следующий за тем, о чём сказано
  const told = gist(k.said)
  let i = t.at + 1
  for (let j = t.at + 1; j < d.steps.length; j++) if (gist(d.steps[j].text).filter((g) => told.includes(g)).length >= 1) i = Math.min(j + 1, d.steps.length)
  if (i >= d.steps.length) return finished(k)
  const lead = asked ? pick('then', ['Дальше *вот что*:', 'Следующий *кусочек*:', 'Теперь *это*:']) : pick('did', ['*Есть*! Теперь:', '*Засчитано*. Следом:', 'Отлично идёт, *минус один*. Теперь:'])
  return showStep(k, i, lead)
}

function smaller(k: Talk, failed = false): Reply {
  const { t, pick } = k
  const d = t.deal!
  const s = dealReplyStep(d, t.at)
  const finer = simpleFiner(s.text, s.minutes) ?? null
  const lead = failed ? pick('failed', ['Не вышло, значит, шаг был *великоват*. Вот меньше:', 'Бывает. *Уменьшаем*:']) : pick('smaller', ['Тогда *ещё мельче*:', 'Режу *тоньше*:'])
  if (finer && finer.steps.length > 1) {
    const cut = finer.steps.map((text, i) => ({ text, minutes: finer.minutes[i] }))
    t.deal = { ...d, steps: [...d.steps.slice(0, t.at), ...cut, ...d.steps.slice(t.at + 1)] }
    return showStep(k, t.at, lead)
  }
  return { text: `${lead} только подойди и потрогай то, с чем работать. *Тридцать секунд*, и можно уйти.`.replace(/\*Тридцать секунд\*/u, 'Тридцать секунд'), kind: 'step', ...startCard(d, t.at), minutes: 1 }
}

export { planFor, dealReply }
