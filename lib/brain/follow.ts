import { dealTime, formatDuration } from '@/lib/how-long'
import { isPast } from '@/lib/infinitive'
import { simpleFiner } from '@/lib/simple-plan'
import { dealOf, dealsIn, type Deal } from './deal'
import { find, type Card } from './find'
import { about, cardReply, isNew, minutesWords, shelveDeal as shelve, startCard, stepAt, stepWords, takeCard, takeDeal, unsaid, whyOf } from './reply'
import { did } from './praise'
import { fitOf } from './fit'
import { heard, isAsked } from './heard'
import { cap, gist, plain, plural, small, words } from './text'
import { shelfOfAll, themeOf, type Talk } from './thread'
import type { Reply } from './types'
import { tiny } from './mine'
import { draftOn, wantsText } from './write'
import { inside, onAdvice } from './inside'
import { lazy } from '@/lib/quick'

/**
 * Продолжение разговора (31.12): «а дальше?», «это долго?», «не помогло», «давай другое», «сделал», «передумал»,
 * «мне только раковину», «набросай». Узнаётся, только если есть что продолжать; иначе null, и фраза читается с нуля.
 */
/** слова-разгон перед самой просьбой */
const LEAD = '^(?:(?:ну|и|так|ок|окей|а|да|не|нет|давай|ладно|хорошо|все|всё|блин|стоп|погоди|слушай|кот|котик|понял|поняла|ясно|понятно|спасибо|спс|угу|ага|это|тогда|мне|ты|чо|че|чё|что|ой|эй|вот|прям)[\\s,.!]+)*'
const TAIL = '(?:\\s+(?:все|всё|это|ещ[её]|вообще|то|там|кстати|примерно|тогда|по\\s+времени))*[\\s?!.)]*$'
const r = (s: string) => lazy(s, 'u')
const F = {
  next: r(`${LEAD}(?:дальше|потом|ещ[её]|(?:что|дай|давай)\\s+ещ[её]|(?:что|ч[её]|чо|как)\\s+(?:дальше|потом|теперь|делать\\s+(?:дальше|потом|теперь))|(?:дальше|потом|теперь)\\s+(?:что|ч[её]|чо|как|куда)(?:\\s+делать)?|следующ\\p{L}+(?:\\s+(?:шаг|пункт|дело))?|ещ[её]\\s+шаг|(?:ид[её]м|поехали|го|давай)\\s+дальше|что\\s+делать|что\\s+(?:мне\\s+)?(?:сегодня|сейчас)|с\\s+чего\\s+начать)${TAIL}`),
  /** «продолжаем», «поехали»: тот же шаг, а не следующий — его ещё никто не делал */
  resume: r(`^(?:(?:ну|и|так|ок|окей|давай|ладно|хорошо|все|всё|я|мы|снова|тут|вернулся|вернулась|вернулись)[\\s,.!]+)*(?:продолж\\p{L}+|возвращаемся|вернулис[ья]|вернулся|вернулась|на\\s+месте|я\\s+тут|готов[аы]?\\s+продолж\\p{L}+)(?:\\s+(?:дальше|работать|делать|с\\s+того\\s+же\\s+места|с\\s+этого\\s+места|уже|тут|кот\\p{L}*))*[\\s!.)?]*$`),
  later: r(`^(?:(?:ну|ладно|давай|хорошо|ок|нет|не)[\\s,]+)*(?:потом|позже|завтра|попозже|вечером|в\\s+другой\\s+раз|не\\s+сейчас|не\\s+сегодня)(?:\\s+(?:сделаю|займусь|разберу\\p{L}*|давай|уже|доделаю|начну))*[\\s!.)]*$`),
  long: r(`${LEAD}(?:(?:оно|там)\\s+)?(?:(?:очень\\s+)?(?:долго|надолго|быстро|много\\s+времени)(?:\\s+(?:это|займ[её]т|будет|делать|возиться))?|(?:сколько|скока)\\s+(?:это\\s+|на\\s+это\\s+|по\\s+времени\\s*|времени\\s*|минут\\s*|уйд[её]т\\s*|займ[её]т\\s*|надо\\s*|нужно\\s*)+|за\\s+сколько\\s+(?:управлюсь|сделаю|успею))${TAIL}`),
  have: r(`^(?:(?:у\\s+меня|есть|только|всего|осталось|ок|давай|тогда|на|а|ну|но|если|где-то|примерно|около|минут|максимум|за)\\s+)*(\\d{1,3}|пять|десять|пятнадцать|двадцать|тридцать|полчаса|час)(?:\\s*(?:минут\\p{L}*|мин|м))?(?:\\s+(?:есть|только|всего|осталось|максимум|хватит|успею|не\\s+больше))*[\\s?!.]*$`),
  smaller: r(`${LEAD}(?:(?:ещ[её]\\s+)?(?:помельче|мельче|поменьше|проще|попроще|полегче|легче)|(?:слишком\\s+|очень\\s+|как-то\\s+|для\\s+меня\\s+|сейчас\\s+)*(?:сложно|тяжело|трудно|страшно|лень|неохота|много(?:\\s+(?:всего|дел|букв))?|большой\\s+шаг)|не\\s+(?:могу|получается|выходит|потяну|осилю)(?:\\s+(?:даже\\s+)?(?:это|так|начать|встать))?|даже\\s+это\\s+(?:много|тяжело|сложно)|сил\\s+нет|нет\\s+сил|не\\s+хочется)${TAIL}`),
  other: r(`${LEAD}(?:(?:а\\s+)?что\\s+тогда(?:\\s+делать)?[\\s?!.]*$|(?:давай\\s+|хочу\\s+|есть\\s+|можно\\s+|дай\\s+)?(?:что-нибудь\\s+|что-то\\s+|какой-нибудь\\s+)?(?:друго[ей]|друг(?:ую|ое|ой)\\s+(?:вариант|совет|шаг|способ|идею|дело)|ещ[её]\\s+(?:вариант\\p{L}*|совет\\p{L}*|способ\\p{L}*|что-нибудь|идеи)|по-другому|иначе|не\\s+это|не\\s+то|что-нибудь\\s+ещ[её]|ещ[её]\\s+есть(?:\\s+\\p{L}+)?)(?=[\\s,.!?)]|$)|не\\s+(?:нравится|подходит|мое|моё)${TAIL})`),
  nohelp: r(`${LEAD}(?:вс[её]\\s+равно(?!.*спасиб)(?:\\s+\\p{L}+){1,4}[\\s?!.)]*$|(?:это\\s+)?(?:мне\\s+)?(?:не\\s+(?:поможет|получится|выйдет|сработает)|не\\s+(?:про\\s+меня|мой\\s+вариант))|(?:это\\s+|мне\\s+|у\\s+меня\\s+)?не\\s+(?:помогло|помогает|работает|сработало|получилось|получается|вышло|выходит|действует|зашло)|(?:уже\\s+)?(?:пробовал[аи]?|делал[аи]?|было)(?:\\s+(?:уже|это|так|не\\s+помогло|фигня|не\\s+работает))*|без\\s+толку|бесполезно|толку\\s+(?:нет|ноль)|фигня|ерунда|(?:стало|только)\\s+хуже|и\\s+стало\\s+хуже)${TAIL}`),
  /** «я уже пробовал таймеры», «убирала уже»: совет не новый (только после совета: внутри дела «убирал» — про сделанное) */
  tried: r(`^(?:(?:да|ну|так|а|но|я|уже|тоже|и|это)[\\s,.!]+)*(?:пробовал|пыталс|пыталась|просил|говорил|объяснял|уговаривал|ругал|делал|убирал|ставил|выключал|отключал|читал|слышал)\\p{L}*(?:\\s+\\p{L}+){0,3}[\\s?!.)]*$`),
  why: r(`${LEAD}(?:почему(?:\\s+(?:так|это|именно\\s+(?:это|так|оно)|оно|именно|у\\s+меня\\s+так))?(?:\\s+(?:происходит|получается|выходит|бывает|устроено|случается))?|зачем(?:\\s+(?:это|так))?|с\\s+чего\\s+(?:вдруг|это|ты\\s+взял)|как\\s+это\\s+(?:работает|поможет)|в\\s+ч[её]м\\s+смысл|что\\s+это\\s+даст|объясни|подробнее|поподробнее|в\\s+смысле|(?:расскажи|объясни)\\s+(?:подробнее|больше|ещ[её])|это\\s+(?:точно|правда|доказано)|а\\s+поможет|точно\\s+поможет)${TAIL}`),
  need: r(`${LEAD}(?:что\\s+)?(?:(?:для\\s+(?:этого\\s+)?)?(?:нужно|надо|понадобится|потребуется|взять|приготовить|купить)(?:\\s+(?:для\\s+этого|с\\s+собой|иметь))?|какие\\s+(?:нужны\\s+)?(?:документы|материалы|инструменты)(?:\\s+нужны)?|чем\\s+(?:делать|мыть|чистить|резать|клеить))${TAIL}`),
  all: r(`${LEAD}(?:(?:покажи|дай|напиши|составь|можно|скинь|хочу|какой)?\\s*(?:весь\\s+(?:план|список)|все\\s+шаги|полный\\s+(?:план|список)|список(?:\\s+(?:составишь|дай|шагов|покажи|можно|целиком))?|план(?:\\s+(?:дай|покажи|целиком|полностью))?|целиком|полностью)|какие\\s+(?:там\\s+)?(?:ещ[её]\\s+|вообще\\s+)?шаги|сколько\\s+(?:там\\s+|всего\\s+)?шагов)${TAIL}`),
  drop: r(`(?:передумал\\p{L}*|раздумал\\p{L}*|отмен(?:а|и|яй|яю|им)(?!\\p{L})|забей|забудь(?:\\s+(?:про\\s+)?(?:это|него|нее|неё))?[\\s!.]*$|не\\s+(?:пойду|буду|хочу|поеду|стану|надо)(?:\\s+(?:это|сегодня|никуда|пока|уже|делать|ничего))*[\\s!.]*$)`),
  yes: r(`^(?:(?:да|ну|во|вот|ой|о|ага|угу|давай|ок|окей|ладно|хорошо|все|всё|щас|сейчас|тогда|так|я)[\\s,!.]+)*(?:(?:попробую|попробуем|сделаю|делаю|начинаю|приступаю|сажусь|встаю|звоню|пишу|иду|займусь)(?:\\s+(?:так|это|сейчас|щас))?|уговорил[аи]?|да+|давай(?:те)?|ага|угу|ок|окей|хорошо|ладно|го|погнали|поехали|начинаем|начн[её]м|хочу|можно|согласен|согласна|ид[её]т|конечно|попробую|попробуем|лан|норм|нормально|супер|класс|круто|отлично|подходит|пойд[её]т|принято|точно|именно|в\\s+точку|есть\\s+такое|это\\s+про\\s+меня|так\\s+и\\s+есть|похоже(?:\\s+на\\s+то)?|понял|поняла|ясно|понятно)[\\s!.)]*$`),
  no: r(`^(?:не+т?|неа|не\\s+хочу|не\\s+надо|нет\\s+не\\s+хочу|ну\\s+нет|не\\s+буду|нет\\s+спасибо)[\\s!.)]*$`),
  thanks: r(`^(?:спасибо|спс|благодарю|пасиб\\p{L}*|мерси)(?:\\s+(?:кот\\p{L}*|большое|огромное|друг|тебе))*[\\s!.)]*$`),
  soft: r(`(?:слишком\\s+(?:официальн|серь[её]зн|сух|длинн|строг)\\p{L}*|(?:по)?мягче|попроще|потеплее|по-человечески|не\\s+так\\s+официальн\\p{L}*|(?<!\\p{L})проще|по-дружески)`),
  short: r(`(?:покороче|(?<!\\p{L})короче(?!\\p{L})|слишком\\s+длинн\\p{L}*|сократи|в\\s+двух\\s+словах)`),
  /** «отбой», «всё, хватит», «я пас», «закругляемся» */
  rest: r(`^(?:(?:ну|ладно|ок|окей|хорошо|все|всё|так|давай|нет|не|я|кот\\p{L}*|блин|слушай|мне|нам|на|этом)[\\s,.!]+)*(?:отбой|хватит|баста|пас|сдаюсь|закругля\\p{L}*|заканчива\\p{L}*|закончим|довольно|достаточно|стоп\\s+машина|(?:я\\s+)?(?:пош[её]л|пошла|пойду|иду)\\s+(?:спать|отдыхать|лягу)|спать(?:\\s+(?:хочу|пора|пойду))?|все\\s+на\\s+этом|на\\s+этом\\s+вс[её])(?:[\\s,]+(?:на\\s+сегодня|пожалуй|уже|все|всё|я|устал\\p{L}*|сил\\s+нет|нет\\s+сил|спать|отдыхать|пойду|кот\\p{L}*|спасибо|пока|с\\s+меня|давай|наверное))*[\\s!.)]*$`),
  enough: r(`(?:(?:на\\s+сегодня|сегодня)\\s+(?:все|всё|хватит|достаточно|вс[её]\\s+уже)|(?:хватит|устал\\p{L}*|все|всё)\\s+на\\s+сегодня|больше\\s+(?:сегодня\\s+)?не\\s+могу(?:\\s+сегодня)?)[\\s!.]*$`),
  pain: r(`(?:спин|голов|рук|ног|коле|глаз|ше[яи])\\p{L}*\\s+(?:отвалива\\p{L}*|болит|болят|устал\\p{L}*|затекл\\p{L}*|ноет|слипаются|гудят)|(?:нет\\s+больше\\s+сил|выдохся|выдохлась|вымотал(?:ся|ась))[\\s!.]*$`),
  back: r(`(?:верн(?:[её]м(?:ся)?|ись|усь|уться|уть)|возвращаемся|обратно|назад)\\s+(?:к|ко|на)\\s+(.{2,40})`),
  about: r(`^(?:(?:а|и|ну|так|слушай|кстати|ладно|ок)[\\s,]+)*(?:(?:а\\s+)?(?:что|как)\\s+(?:там\\s+|тогда\\s+)?(?:было\\s+)?(?:с|со|насч[её]т|про|по)\\s+|насч[её]т\\s+)(.{2,40})$`),
  only: r(`^(?:(?:а|ну|нет|не|стоп|мне|да|давай|ладно|надо|нужно|хочу)[\\s,]+)*(?:только|лишь|хотя\\s+бы)\\s+(.{2,40})$`),
  wrong: r(`^(?:(?:нет|не|да|блин|кот\\p{L}*)[\\s,]+)*(?:ты\\s+)?(?:не\\s+так\\s+понял\\p{L}*|меня\\s+не\\s+понял\\p{L}*|не\\s+понял\\p{L}*(?:\\s+меня)?|я\\s+не\\s+(?:про|об?)\\s+(?:это|то)|я\\s+имел\\p{L}*\\s+в\\s+виду|не\\s+про\\s+то|(?:это\\s+)?(?:совсем\\s+)?не\\s+то(?!\\p{L})|мимо)[\\s,.:!]*(?:я\\s+(?:имел\\p{L}*\\s+в\\s+виду|про|о)\\s+)?`),
  lack: r(`(?:(.{2,30}?)\\s+(?:нет(?:у)?|кончил\\p{L}*|закончил\\p{L}*|порван\\p{L}*|сломан\\p{L}*|сломал\\p{L}*|потерял\\p{L}*|пропал\\p{L}*|не\\s+(?:работает|греет|греется|горит|грузит|грузится|печатает|заводится|заряжается|ловит|крутится|крутятся|включается|открывается|хватает|наш[её]л|нашла|нашлось|вижу))|(?:нет(?:у)?|кончил\\p{L}*|закончил\\p{L}*|не\\s+(?:наш[её]л|нашла|хватает))\\s+(?!сил|времени|желания|настроения|смысла|потом|спасибо|не(?!\\p{L}))(.{2,30}))[\\s!.]*$`),
  count: r(`(?:^|\\s)(\\d{1,4})\\s+(билет|страниц|задач|задани|писем|пункт|слайд|вопрос|глав|слов|упражнени|параграф|тем|номер|файл|фото|рубаш|тарел)\\p{L}*`),
  number: r(`^(?:(?:а|и|ну|давай|покажи|какой|мне|тогда|про|начн[её]м|начни|с|со|лучше)[\\s,]+)*(?:(перв|втор|трет|четв[её]рт|пят|шест|седьм|восьм)\\p{L}*|(\\d{1,2}))(?:\\s+(?:шаг|пункт|дело|вариант)\\p{L}*)?(?:\\s+(?:какой|дело|давай|что|покажи))*[\\s?!.]*$`),
  write: r(`${LEAD}(?:(?:напиши|набросай|накидай|сочини|составь)(?:\\s+(?:ты|сам|за\\s+меня|текст|что-нибудь|черновик|мне|ему|ей|им|сообщение|письмо))*|(?:что|ч[её]|как)?\\s*(?:(?:мне|там|им|ему|ей|вообще)\\s+)*(?:говорить|сказать|написать|писать|отвечать|спросить)(?:\\s+(?:то|там|им|ему|ей|вообще|надо|нужно))*)[\\s?!.]*$`),
  much: r(`^(?:(?:а|ну|и|ок|так)[\\s,]+)*(?:на\\s+)?(?:сколько|скока)\\s+(?:минут\\s+)?(?:лучше|ставить|поставить|выбрать|надо\\s+(?:ставить|поставить))(?:\\s+(?:минут|таймер|поставить|ставить|выбрать))*[\\s?!.]*$|какое\\s+время\\s+(?:ставить|поставить|выбрать)`),
  remain: r(`долго\\s+(?:мне|нам|там|тут)?\\s*ещ[её]|(?:сколько|много|долго)\\s+(?:там\\s+|у\\s+нас\\s+|мне\\s+|ещ[её]\\s+|вообще\\s+)*(?:осталось|остал(?:ся|ось)|до\\s+конца|шагов)|(?:много|сколько)\\s+ещ[её](?!\\p{L})|далеко\\s+до\\s+конца|что\\s+(?:там\\s+|ещ[её]\\s+)*осталось`),
  steps: r(`(?:(?:слишком|очень|так|столько|больно|как-то)\\s+)?много\\s+(?:шагов|пунктов)|столько\\s+(?:шагов|пунктов)|(?:длинный|большой|огромный)\\s+(?:план|список)`),
  whole: r(`^(?:(?:ура|ну|я|мы|все|всё|уже|наконец(?:-то)?|фух|уф|да|ок|так|вот)[\\s,.!]+)*(?:доделал|дописал|дочитал|домыл|доубрал|доубирал|закончил|законч|(?:все|всё)\\s+(?:сделал|готово|убрал|помыл|купил|собрал|разобрал|оплатил|заплатил|отправил|передал|написал|сдал|постирал|выбросил|прочитал|выучил|решил|приготовил|сварил)|закрыл\\s+(?:дело|задачу)|дело\\s+сделано)\\p{L}*`),
  returned: r(`^(?:(?:ура|ну|я|мы|все|всё|уже|наконец(?:-то)?|фух|уф|да|ок|так|вот)[\\s,.!]+)*(?:вернул(?:ся|ась|ись)|погулял[аи]?|сходил[аи]?|съездил[аи]?|сбегал[аи]?|пришел|пришла|пришли|забрал[аи]?|отн[её]с(?:ла|ли)?|отв[её]з(?:ла|ли)?)(?!\\p{L})`),
  left: r(`^(?:(?:ну|я|мы|все|всё|уже|ок|так|вот|да)[\\s,.!]+)*(?:вышел|вышла|вышли|пош[её]л|пошла|пошли|иду|еду|выхожу|выйду|пойду|схожу|побегу|съезжу|сбегаю|поехал[аи]?|собрал(?:ся|ась)|одел(?:ся|ась)\\s+и\\s+вышл?[аие]?л?)(?:\\s+(?:уже|из\\s+дома|на\\s+улицу|туда))*[\\s!.)]*$`),
  price: r(`(?:сколько\\s+(?:это\\s+)?(?:стоит|бер[её]т|возьмут|берут|будет\\s+стоить)|дорого(?!\\p{L}))`),
}
const ORD: Readonly<Record<string, number>> = { перв: 1, втор: 2, трет: 3, четверт: 4, пят: 5, шест: 6, седьм: 7, восьм: 8 }
const NUM: Readonly<Record<string, number>> = { пять: 5, десять: 10, пятнадцать: 15, двадцать: 20, тридцать: 30, полчаса: 30, час: 60 }
const ORDINAL = ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый', 'Шестой', 'Седьмой', 'Восьмой', 'Девятый', 'Десятый']

const say = (text: string, kind: Reply['kind'] = 'step', key?: string): Reply => ({ text, kind, ...(key ? { key } : {}) })

function showStep(k: Talk, i: number, lead: string): Reply {
  const d = k.t.deal!
  k.t.at = i
  const s = stepAt(d, i)
  return { text: `${lead} ${stepWords(s.text)}${about(s.minutes, 30)}.`, kind: 'step', ...startCard(d, i) }
}

function finished(k: Talk): Reply {
  const { t, pick } = k
  const done = t.deal!
  t.deal = null
  t.at = 0
  t.list = t.list.filter((d) => d.title !== done.title)
  t.offer = t.list[0] ?? t.shelf[0]?.deal ?? null
  const joy = pick('closed', ['Дело *закрыто*! Подкидываю веточку в честь тебя.', 'Всё, *сделано*! Посмотри на это секунд десять, мозгу полезно.', 'Это был последний шаг, *победа*! Выдохни.'])
  return say(t.offer ? `${joy} Дальше ждёт «${small(t.offer.title)}». Берём сейчас или сначала передышка?` : `${joy} Отдохнём или есть ещё одно маленькое?`, 'step', 'finished')
}

const cores = new WeakMap<Card, readonly string[]>()
/** главные слова совета: те, что повторяются в его вопросах. «Как готовиться» после экзамена — не о плите */
function core(c: Card): readonly string[] {
  const had = cores.get(c)
  if (had) return had
  const seen = new Map<string, number>()
  for (const a of c.ask) for (const g of new Set(gist(a))) seen.set(g, (seen.get(g) ?? 0) + 1)
  const bar = Math.max(2, c.ask.length * 0.2)
  const out = [...seen].filter(([, n]) => n >= bar).map(([g]) => g)
  cores.set(c, out)
  return out
}

/** о чём сейчас речь, словами: дело с шагом, вопрос карточки и фраза, с которой всё началось */
function topicOf(k: Talk): Set<string> {
  const { t } = k
  const d = t.deal
  return new Set([...gist([t.about, d ? `${d.title} ${stepAt(d, t.at).text}` : ''].join(' ')), ...(!d && t.card ? core(t.card) : [])])
}

/** подсказка, написанная почти этими же словами: она вернее любой болтовни и справки */
export const heeds = (k: Talk): boolean => (k.t.deal !== null || k.t.card !== null) && (asideCard(k, EXACT) !== null || (k.t.card !== null && !k.t.deal && !PLAIN.some((f) => F[f].test(k.p)) && adviceHere(k)))

/** Подсказки, живущие только внутри дела или совета: «а если не возьмут трубку» у звонка, «там 40 билетов» у экзамена */
function aside(k: Talk, bar = ASIDE): Reply | null {
  const card = asideCard(k, bar)
  if (!card) return null
  if (card.step) k.t.hint = { text: card.step, minutes: card.minutes ?? 5 }
  return { ...cardReply(k, card), kind: 'step' }
}
function asideCard(k: Talk, bar: number): Card | null {
  // «да», «нет», «а дальше» — это ответ коту, а не вопрос о деле
  if (bar < EXACT && BARE.some((f) => F[f].test(k.p))) return null
  const topic = topicOf(k)
  // «завтра опять так будет» — почти слово в слово другая карточка, а не «остальное завтра»
  const nearer = bar < EXACT ? (k.close()[0]?.score ?? 0) - 0.15 : 0
  return find(shelfOfAll().aside, k.said, (c) => c.about!.some((a) => a === 'любое' || gist(a).some((g) => topic.has(g)))).find((h) => h.score >= bar && h.score > nearer && unsaid(k, h.card) && (h.score >= 0.97 || fitOf(shelfOfAll().aside, h.card, k.h).not))?.card ?? null
}
const ASIDE = 0.5
const EXACT = 0.8
/** ответы коту, на которые страница совета ничего не добавит */
const PLAIN = ['yes', 'no', 'next', 'thanks', 'why', 'all', 'other'] as const
const REFUSES = /(?<!\p{L})не\s+(?:буду|стану|проси(?:те)?|заставляй|уговаривай|собираюсь)(?!\p{L})/u
const BARE = ['yes', 'no', 'next', 'thanks', 'later', 'why', 'all', 'other', 'smaller', 'nohelp'] as const

const CALL = /звон|врач|запис|жэк|мастер|банк|клиник|поликлиник|стоматолог/u
function script(k: Talk, d: Deal): Reply {
  const t = plain(d.title + ' ' + stepAt(d, k.t.at).text)
  const calls = /звон/u.test(plain(d.title))
  if (/врач|стоматолог|зубн|клиник|терапевт|запис/u.test(t)) return say('Скажи так: «Здравствуйте, *хочу записаться* к врачу. Какие есть ближайшие дни?» Дальше спрашивать будут они, а ты только отвечаешь. Листок с датой рядом положи.', 'draft', 'script')
  if (/жэк|управляющ|жкх|авари/u.test(t)) return say('Скажи так: «Здравствуйте, *улица, дом, квартира*. У нас … с такого-то дня. Когда придёт мастер и какой номер заявки?» Номер запиши, это главное.', 'draft', 'script')
  if (/мастер|ремонт|сантехник|электрик|кран|труб[аы]|смесител|розетк|стиральн|холодильник|почин|отремонтир/u.test(t)) {
    const what = /кран|смесител/u.test(t) ? 'течёт кран, вентиль под раковиной не поддаётся' : small(d.title.replace(/^(?:починить|отремонтировать)\s+/iu, 'сломалось: '))
    return say(`Скажи так: «Здравствуйте! У меня *${what}*. Сколько стоит выезд и когда сможете?» Фото приложи сразу, так ответят точнее. И спроси двоих, чтобы сравнить.`, 'draft', 'script')
  }
  if (/банк|карт/u.test(t) && calls) return say('Скажи так: «Здравствуйте, у меня вопрос по *карте*: …». Паспорт держи рядом, а код из сообщения не называй никому, даже банку.', 'draft', 'script')
  const draft = draftOn(`${k.t.about} ${k.t.topic} ${d.title}`) ?? draftOn(d.title)
  if (draft && !calls) {
    k.t.draft = draft
    k.t.topic = d.title
    return say(draft.text, 'draft', 'draft')
  }
  if (CALL.test(t)) return say('Начни с одной фразы: «Здравствуйте, я *по поводу …*». Дальше тебя поведут вопросами. Можно написать её на бумажке и читать, так делают многие.', 'draft', 'script')
  return say('Начни с *одной* строки, самой простой: «Привет! Хочу сказать про …». Кому пишем и о чём? Скажи в двух словах, и я набросаю остальное.', 'draft', 'script')
}

/** «помыть посуду» + «раковину» → «помыть раковину» */
function sameVerb(d: Deal, what: string): Deal | null {
  const thing = what.replace(/[.!?]+$/u, '').trim()
  const tries = [d.title.split(/\s+/)[0], 'помыть', 'разобрать', 'убрать', 'почистить'].map((v) => dealOf(`${v} ${thing}`))
  return tries.find((x) => x?.from === 'base') ?? tries[0]
}

function sizeOf(k: Talk): Reply {
  const d = k.t.deal!
  const minutes = d.steps.map((s) => s.minutes ?? 5)
  const time = dealTime(d.title, d.steps.map((s) => s.text), minutes, 0, true)
  const first = stepAt(d, k.t.at)
  const whole = time ? `${time.text}${time.more ? `, ${time.more}` : ''}` : formatDuration(minutes.reduce((a, b) => a + b, 0))
  return { text: `Всё вместе примерно *${whole}*, но так считать страшно. Сейчас только ${minutesWords(first.minutes ?? 5)}: ${stepWords(first.text)}. После него можно остановиться.`, kind: 'step', key: 'long', ...startCard(d, k.t.at) }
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
  const s = stepAt(d, k.t.at)
  const card = { ...startCard(d, k.t.at), minutes: Math.min(60, Math.max(1, some.length ? Math.max(min - left, s.minutes ?? 5) : min)) }
  if (some.length) return { text: `За ${minutesWords(min)} *успеем*: ${some.join(', потом ')}. Дальше не думаем. Засекай, я рядом.`, kind: 'step', key: 'fits', ...card }
  return { text: `${cap(minutesWords(min))} *хватит* на кусочек: ${stepWords(s.text)}, сколько успеется. Звонок, и стоп, хоть на полуслове.`, kind: 'step', key: 'fits', ...card, minutes: min }
}

/** дело с полки, о котором заговорили снова: «ладно вернёмся к посуде», «а шкаф-то как же» */
function shelved(k: Talk, text: string): { deal: Deal; at: number } | null {
  const want = new Set(gist(text))
  return k.t.shelf.find((x) => gist(x.deal.title).some((g, i, all) => want.has(g) && (i > 0 || all.length === 1))) ?? null
}

function returnTo(k: Talk, hit: { deal: Deal; at: number }, lead = '*Возвращаемся*. Остановились здесь:'): Reply {
  shelve(k)
  k.t.shelf = k.t.shelf.filter((x) => x.deal.title !== hit.deal.title)
  k.t.deal = hit.deal
  k.t.card = k.t.draft = k.t.offer = null
  return showStep(k, hit.at, lead)
}

export function follow(k0: Talk): Reply | null {
  const { t } = k0
  if (!t.deal && F.enough.test(k0.p) && words(k0.p).length <= 6) return say('*Хватит* так хватит, день закрыт. Что не успелось, подождёт до завтра. Отдыхай, я посторожу.', 'chat', 'enough')
  const hint = t.hint
  t.hint = null
  // «ребёнок не хочет делать уроки» — «ревёт»: карточки не было, а разговор о том же
  if (!t.deal && !t.card && !t.hot && t.turn > 1 && t.about && words(k0.p).length <= 8 && !PLAIN.some((f) => F[f].test(k0.p))) {
    const own = onAdvice(k0, true)
    if (own) return { text: own.text, kind: 'card', key: own.key }
  }
  if (!t.deal && !t.card && !t.draft && !t.list.length && !t.shelf.length && !t.offer && !t.theme && !hint && !t.did) {
    return t.turn > 1 && F.later.test(k0.p) ? say('Хорошо, *потом*. Я тут, у костра, никуда не денусь.', 'chat', 'later') : null
  }
  // «нет, ты не понял, мне только раковину»: важно то, что после
  let k = k0
  const wrong = F.wrong.exec(k.p)
  if (wrong && t.turn > 1) {
    const rest = k.p.slice(wrong[0].length)
    if (words(rest).length < 1) return say('Значит, *промахнулся*, бывает. Скажи иначе, хоть двумя словами: что нужно?', 'chat', 'wrong')
    const meant = t.deal && t.deal.from !== 'urgent' ? dealsIn(rest)[0] ?? dealsIn(`${words(t.deal.title)[0]} ${rest}`)[0] : undefined
    if (meant && meant.title !== t.deal!.title) return takeDeal(k, meant)
    k = { ...k, said: rest, p: rest, h: heard(rest) }
  }
  const { p, said, pick } = k
  const n = words(p).length
  // «а губка нужна» пишут и без знака
  const question = /\?\s*$/.test(said) || isAsked(said)

  // «5 минут хватит?», «десяти минут достаточно?»
  const few = /(\d{1,2}|пять|пяти|десять|десяти|пятнадцать|пятнадцати|двадцать|двадцати|полчаса)(?:\s*(?:минут\p{L}*|мин))?\s+(?:хватит|достаточно|нормально|хорош)|(?:хватит|достаточно)\s+(\d{1,2}|пяти|десяти|пятнадцати|двадцати|получаса)/u.exec(p)
  if (few && question && n <= 5 && (t.deal || t.card)) return say(pick('few', [`*Хватит*! ${cap((few[1] ?? few[2]).replace(/^(\d+)$/u, '$1'))}${/полчаса|получаса/u.test(few[0]) ? '' : ' минут'} по-настоящему лучше, чем час в планах.`, '*Конечно*. Маленькое, зато сделанное. А понравится, останешься ещё.']), t.deal ? 'step' : 'chat', 'few')

  // ---- предложенное дело: «давай», «нет, передышка» ----
  if (t.offer && !t.deal) {
    const offer = t.offer
    if (F.yes.test(p) || F.next.test(p)) {
      const back = t.shelf.find((x) => x.deal.title === offer.title)
      return back ? returnTo(k, back, '*Берём*. Сейчас только это:') : takeDeal(k, offer)
    }
    if (F.no.test(p) || F.later.test(p) || F.enough.test(p) || /передышк|отдых|отдохн|пауз|перерыв/u.test(p)) {
      t.offer = null
      return say(`Тогда *отдых*: вода, окно, потянуться. «${cap(small(offer.title))}» подождёт, я присмотрю.`, 'chat', 'rest')
    }
  }

  // ---- маленькое действие из подсказки: «поставить будильник» — «да», «поставил» ----
  if (hint) {
    const back = t.deal ? ` А потом обратно: ${stepWords(stepAt(t.deal, t.at).text)}.` : ''
    if (F.yes.test(p) && !/^(?:спасибо|норм\p{L}*|понял[аи]?|ясно|понятно)/u.test(p)) t.hint = hint
    if (t.hint) return { text: `*Лапу*! Сейчас только это: ${stepWords(hint.text)}. Я рядом.${back}`, kind: 'step', key: 'hint', startStep: hint.text, minutes: hint.minutes }
    const near = aside(k, 0.75)
    if (near) return near
    if (!question && READY.test(p, hint.text) && !F.left.test(p) && !F.returned.test(p) && !F.whole.test(p)) {
      t.did = !t.deal
      return say(t.deal ? `*Есть*! Теперь обратно к делу: ${stepWords(stepAt(t.deal, t.at).text)}.` : '*Есть*! Одной заботой меньше. Отдохнём или ещё одно маленькое?', 'step', 'hint-done')
    }
  }

  // ---- черновик ----
  if (t.draft && n <= 14) {
    if (F.short.test(p) && t.draft.short) return say(t.draft.short, 'draft', 'draft')
    if (F.soft.test(p)) return say(t.draft.soft ?? t.draft.short ?? t.draft.text, 'draft', 'draft')
    if (/(?:разозл|обид|не\s+ответ|не\s+поймет|пошлет|откаж|начнет|ругат|наор)/u.test(p) && /если|вдруг|а\s+как/u.test(p)) {
      return say('Может и поворчать, это *его* чувства, а не твоя ошибка. Ответишь одной фразой: «Понимаю, что неприятно, решаю так». Заранее предупредить всё равно честнее, чем молчать.', 'step', 'draft')
    }
    if (/^(?:(?:все|всё|ну|я|уже|норм|ок|и)[\s,]+)*(?:отправил|написал|послал|скинул|отослал)/u.test(p)) {
      t.draft = null
      if (t.deal) return stepDone(k)
      return say('*Отправлено*! Самое трудное было нажать. Теперь отложи телефон минут на десять, ждать ответ не твоя работа.', 'chat', 'sent')
    }
    if (F.yes.test(p) || F.thanks.test(p)) return say('Тогда *копируй*, поправь точки и отправляй, не перечитывая больше двух раз. Я рядом, пока нажимаешь.', 'draft', 'draft')
    if (/^(?:(?:а|ну|нет|да|это)[\s,]+)*(?:про|об?|насч[её]т)\s/u.test(p) && n <= 5) {
      const nearer = draftOn(`${t.topic} ${p}`)
      if (nearer && nearer.text !== t.draft.text) {
        t.draft = nearer
        return say(nearer.text, 'draft', 'draft')
      }
    }
    if (F.other.test(p) || F.nohelp.test(p)) return say(t.draft.soft ?? t.draft.short ?? t.draft.text, 'draft', 'draft')
  }

  // ---- «ну встал» — «и чё теперь»: ещё одно крошечное, а не тот же совет ----
  const did = t.did
  t.did = false
  if (did && !t.deal) {
    if (F.next.test(p) || F.yes.test(p)) return tiny(k, new Set())
    if (F.no.test(p) || /передышк|отдых|отдохн|пауз|перерыв/u.test(p)) return say('Тогда *передышка*, честно заработанная. Вода, окно, десять минут без экрана. Я тут.', 'chat', 'rest')
  }

  const deal = t.deal
  // ---- совет, данный посреди дела: следующее слово ещё о нём ----
  if (deal && t.card && t.cardAt === t.turn - 1) {
    const c = t.card
    if (F.why.test(p) && whyOf(c)) return cardReply(k, c, whyOf(c))
    if ((F.nohelp.test(p) || F.tried.test(p) || F.other.test(p)) && c.other?.[0] && isNew(k, c.other[0])) return cardReply(k, c, c.other[0])
  }
  if (deal) t.card = null

  // ---- «отбой», «хватит», «потом»: принять с первого раза, без уговоров и без «и обратно» ----
  if (deal && (F.enough.test(p) || F.rest.test(p))) {
    shelve(k)
    t.list = []
    return say(pick('enough-in', ['Хорошо, на сегодня *всё*. Место я запомнил, продолжим с него, когда захочется. Отдыхай.', '*Отбой* принят. Что сделано, то сделано, остальное подождёт. Вода, тепло и никаких дел.']), 'chat', 'enough')
  }
  if (deal && F.later.test(p)) return later(k)

  // ---- вернуться, выбрать из перечисленного ----
  const told = /^(?:.{0,40}?)(?:готово|сделал[аи]?|закончил[аи]?)(?!\p{L})/u.test(p)
  const back = F.back.exec(p) ?? F.about.exec(told ? p.replace(/^.*?(?:готово|сделал[аи]?|закончил[аи]?)[\s,.!]*/u, '') : p)
  if (back) {
    const hit = shelved(k, back[1])
    if (hit) return returnTo(k, hit, told ? '*Засчитано*! Возвращаемся сюда:' : undefined)
    if (deal && gist(deal.title).some((g) => gist(back[1]).includes(g))) return showStep(k, t.at, '*Мы как раз тут*:')
    const other = dealsIn(back[1])[0] ?? null
    if (other && F.back.test(p)) return takeDeal(k, other)
  }
  if (t.shelf.length && n <= 7 && !back) {
    const hit = shelved(k, p)
    const here = deal && gist(deal.title).some((g, i) => i > 0 && gist(p).includes(g))
    if (hit && !here) {
      // «посуду помыл» — дело с полки закрыто само
      if (words(p).some(isPast) && !/(?<!\p{L})не(?!\p{L})/u.test(p)) {
        t.shelf = t.shelf.filter((x) => x !== hit)
        return say(`*Есть*! «${small(hit.deal.title)}» закрываем.${deal ? ` А здесь остановились на этом: ${stepWords(stepAt(deal, t.at).text)}.` : ' Отдохнём или есть ещё одно маленькое?'}`, 'step', 'finished')
      }
      if (/(?:как\s+же|то(?!\p{L})|а\s+(?!не)|давай|хочу|теперь|ладно|надо)/u.test(p) && !F.drop.test(p)) return returnTo(k, hit)
    }
  }
  if (deal && n <= 5 && /звон|запис/u.test(plain(deal.title)) && F.write.test(p) && /сказать|говорить/u.test(p)) return script(k, deal)
  if (deal) {
    // «осталось одно», «чуть-чуть осталось»: конец близко
    if (!question && n <= 5 && /(?<!\p{L})остал(?:ось|ся|ась|ись)\s+(?:(?:всего|только|еще|ещё|лишь)\s+)*(?:одн\p{L}+|дв[ае]|три|чуть\p{L}*|немного|совсем|последн\p{L}+|пара)(?!\p{L})/u.test(p) && !/(?<!\p{L})(?:минут|час|дн|ден|недел|времен)\p{L}*/u.test(p)) return say(pick('near-end', ['*Финишная прямая*! Не останавливайся, добей остаток, а я постерегу.', 'Почти *всё*! Ещё один рывок, и закрываем.']), 'step', 'near-end')
    // «всё», «ну всё»: сделано
    if (!question && /^(?:(?:ну|уф|фух|ура|вот|и|кот)\s+)*вс[её](?:\s+вс[её])*$/u.test(p)) return t.lastKey === 'near-end' || t.at + 2 >= deal.steps.length ? finished(k) : stepDone(k)
  }
  // точный вопрос о самом деле («какой первый» у цветов, «а что писать» банку) важнее общих правил
  const called = deal ? new Set(gist(deal.title)) : null
  const justName = called !== null && gist(p).length > 0 && gist(p).every((g) => called.has(g))
  if ((deal || t.card) && !justName && !(deal && !question && doneHere(p, deal, t.at) && (n <= 2 || DONE_SAID.test(p)))) {
    // «открыла, там долг» у письма: подсказка, написанная ровно об этом, точнее общего ответа
    const own = !deal && !PLAIN.some((f) => F[f].test(p)) ? onAdvice(k, true) : null
    if (own) return { text: own.text, kind: 'card', key: own.key }
    const exact = aside(k, EXACT) ?? (F.next.test(p) || F.yes.test(p) ? null : inside(k, 0, false)) ?? (question || (n <= 2 && words(p).some(isPast)) ? null : aside(k, 0.6))
    if (exact) {
      if (deal && !question && doneHere(p, deal, t.at) && t.at + 1 < deal.steps.length) t.at++
      return exact
    }
  }
  const num = n <= 5 ? F.number.exec(p) : null
  if (num) {
    const i = (num[1] ? ORD[num[1].replace('ё', 'е')] : Number(num[2])) - 1
    // «давай первое» после списка дел — дело; «второй шаг какой» — шаг
    if (t.list.length > 1 && t.list[i] && !/шаг|пункт/u.test(p)) return takeDeal(k, t.list[i])
    if (deal && deal.steps[i] && (num[1] || /шаг|пункт/u.test(p))) return showStep(k, i, `${ORDINAL[i]} шаг *такой*:`)
  }
  // «не хочу это, другое» после трёх крошечных дел: ещё три, но не те же
  if (!deal && OTHERS(k)) {
    const more = tiny(k, new Set(t.list.flatMap((d) => gist(d.title))))
    if (more) return more
  }
  if (t.list.length > 1 && n <= 7) {
    const want = gist(p)
    const hit = want.length ? t.list.find((d) => gist(d.title).some((g, i, all) => want.includes(g) && (i > 0 || all.length === 1))) : null
    if (hit && F.drop.test(p)) {
      // «на почту не пойду, передумал»: из списка уходит названное, остальное остаётся
      t.list = t.list.filter((d) => d !== hit)
      const next = deal && deal !== hit ? deal : t.list[0]
      t.deal = next ?? null
      return next ? { text: `Вычёркиваю, *одним меньше*. Остаётся ${t.list.map((d) => small(d.title)).join(', ')}. Сейчас: ${stepWords(stepAt(next, deal === next ? t.at : 0).text)}.`, kind: 'step', ...startCard(next, deal === next ? t.at : 0) } : say('Вычёркиваю, *список пуст*. Свобода! Чем займёмся или просто посидим?')
    }
    if (hit && hit !== deal && !words(p).some(isPast)) return takeDeal(k, hit)
  }

  // ---- внутри дела ----
  if (deal) {
    if (F.pain.test(p)) return say('Тогда *пауза*, это не каприз. Сядь удобнее или приляг, вода, пять минут без дела. Место я запомню. А если болит сильно или не проходит, это к врачу.', 'step', 'pain')
    // «давай другое, посуду не могу»: другой вход, а не новое дело
    if (F.other.test(p)) return otherWay(k)
    if (F.write.test(p) || (wantsText(said) && n <= 5)) return script(k, deal)
    // «помягче» у дела «написать начальнику»: это о тексте, а не о шаге
    if ((F.soft.test(p) || F.short.test(p)) && n <= 4 && /пис|сообщ|ответ/u.test(plain(deal.title))) {
      const out = script(k, deal)
      const d = t.draft
      return d ? say((F.soft.test(p) ? d.soft : d.short) ?? d.text, 'draft', 'draft') : out
    }
    if (F.steps.test(p)) return { text: `Смотри только на *один*, остальные я прикрыл лапой: ${stepWords(stepAt(deal, t.at).text)}${about(stepAt(deal, t.at).minutes)}.`, kind: 'step', key: 'steps', ...startCard(deal, t.at) }
    if (!question && F.whole.test(p)) {
      // «всё сделал это», «всё сделала» посреди плана: сделан шаг, а не всё дело
      const all = /(?:все|всё)[\s,]+(?:сделал|готово|убрал|помыл)/u.test(p) && !/доделал|дописал|дочитал|домыл|закончил|закрыл|дело\s+сделано/u.test(p)
      if (!all || t.at + 1 >= deal.steps.length) return finished(k)
      if (/(?<!\p{L})(?:это|этот|шаг|пункт|перв\p{L}*)(?!\p{L})/u.test(p) || t.at === 0) return stepDone(k)
      return finished(k)
    }
    // «дозвонился, разблокировали», «записалась на вторник»: ради этого и звонили
    if (!question && CALLED.test(p) && /звон|запис|обзвон/u.test(plain(deal.title))) {
      const extra = aside(k, 0.6)
      const end = finished(k)
      return extra ?? end
    }
    // «позвонила»: ради звонка и брались, а «попрощаться и положить трубку» — уже не шаг
    if (!question && n <= 4 && /^(?:по|со|об|пере)звон/iu.test(deal.title) && /(?<!\p{L})(?:дозвонил|позвонил|созвонил|перезвонил|обзвонил)\p{L}*(?!\p{L})/u.test(p) && !/(?<!\p{L})не(?!\p{L})/u.test(p)) {
      const end = finished(k)
      return { ...end, text: `*Позвонить* это было самое трудное, и оно позади. Что сказали?` }
    }
    // «текст есть», «первый слайд готов», «есть отпариватель»: часть дела уже на месте
    const there = question ? null : /^(?:(?:ну|а|так|уже|вот|у\s+меня)\s+)*(?:(\p{L}+(?:\s+\p{L}+)?)\s+(?:уже\s+)?(?:есть|имеется|готов[аоы]?|написан[аоы]?|куплен[аоы]?|собран[аоы]?)|(?:есть|уже\s+есть)\s+(\p{L}+(?:\s+\p{L}+)?))$/u.exec(p)
    const what = there?.[1] ?? there?.[2]
    if (what && !/(?<!\p{L})(?:не|нет|ничего|время|времени|вопрос\p{L}*|иде\p{L}+|план|все|всё|что|так|это|шаг|пункт|первый|перв\p{L}+\s+(?:шаг|пункт))$/u.test(what) && !isPast(what)) {
      const now = gist(stepAt(deal, t.at).text)
      if (gist(what).some((g) => now.includes(g))) return stepDone(k)
      return say(pick('have', [`*${cap(what)}*, и отлично: полдела уже есть. Тогда сейчас: ${stepWords(stepAt(deal, t.at).text)}.`, `Это *уже кое-что*! Раз ${what} есть, дальше вот что: ${stepWords(stepAt(deal, t.at).text)}.`]), 'step', 'have')
    }
    // «отчёт и три письма» — «письма легче»: берёмся за другое дело из тех же слов
    const mineWords = new Set(gist(deal.title))
    const another = !question && n <= 5 && !F.drop.test(p) ? t.list.find((d) => d.title !== deal.title && gist(d.title).some((g) => gist(p).includes(g) && !mineWords.has(g))) : undefined
    if (another && !gist(p).some((g) => mineWords.has(g)) && !words(p).some(isPast)) return takeDeal(k, another)
    const goes = /(?<!\p{L})(?:бег|бегать|бегом|пробежк\p{L}*)(?!\p{L})/iu.test(deal.title) || /^(?:сходить|съездить|погулять|выгулять|поехать|пойти|выйти|гулять|забрать|купить|отнести|отвезти|записаться|сдать)/iu.test(deal.title)
    if (goes && !question && F.returned.test(p)) return finished(k)
    if (!question && F.resume.test(p)) return showStep(k, t.at, pick('resume', ['*Продолжаем*. Мы вот тут:', '*Поехали*. Сейчас только это:']))
    if (goes && F.left.test(p)) return say('Лёгкой *дороги*! Телефон в карман, в голове одно дело. Вернёшься, расскажи, как прошло.', 'step', 'left')
    // назвал само дело: «отчёт», «ладно, с чего реферат»
    const own = new Set(gist(deal.title))
    if (n <= 4 && (!question || /с\s+ч(?:его|[её]м)|что\s+(?:там|тут)|как\s+там/u.test(p)) && !F.drop.test(p) && !words(p).some(isPast) && gist(p).length > 0 && gist(p).every((g) => own.has(g))) return showStep(k, t.at, '*Берём*. Сейчас только это:')
    // «стоп, мне ещё маме позвонить надо» — новое дело, прежнее ждёт
    // «передумала, давай лучше про цветы, пересадить надо» — тоже новое, а «не пойду, передумал» — просто отмена
    const swap = /(?:передумал|раздумал)\p{L}*/u.test(p) && !/(?<!\p{L})не\s+(?:пойду|буду|хочу|поеду|стану|надо)/u.test(p)
    if (n >= 2 && !F.only.test(p) && !F.lack.test(p) && (swap || !F.drop.test(p)) && !F.write.test(p)) {
      const fresh = dealsIn(said).filter((d) => plain(d.title) !== plain(deal.title) && d.from !== 'general')
      if (fresh.length === 1 && /(?:ещ[её]|надо|нужно|стоп|забыл\p{L}*|сначала|вообще|лучше|теперь|давай)/u.test(p)) {
        const got = takeDeal(k, fresh[0])
        return { ...got, text: `${got.text} А «${small(deal.title)}» я придержу.` }
      }
    }
    // «на сколько лучше поставить?» — под этот шаг
    if (F.much.test(p)) {
      const m = [5, 15, 25, 45].find((x) => x >= (stepAt(deal, t.at).minutes ?? 15)) ?? 45
      return { text: `Ставь *${m}*, ровно под этот кусочек. Мало окажется, добавишь ещё пять прямо в Фокусе.`, kind: 'step', key: 'much', ...startCard(deal, t.at), minutes: m }
    }
    if (F.long.test(p)) return sizeOf(k)
    const have = n <= 7 ? F.have.exec(p) : null
    if (have) return fits(k, NUM[have[1]] ?? Number(have[1]))
    const done = !question && doneHere(p, deal, t.at)
    // «принял душ» посреди шкафа: сделано, но не этот шаг
    const aways = done && elsewhere(p, deal)
    // «оплатил», «готово» — сделано, а не вопрос; «открыл, а там штраф» — и сделано, и новость
    const near = (done && (n <= 2 || DONE_SAID.test(p))) || F.yes.test(p) ? null : (inside(k, 2, false) ?? aside(k, 0.6))
    if (near) {
      if (done && !aways && t.at + 1 < deal.steps.length) t.at++
      return near
    }
    if (F.remain.test(p)) return remain(k)
    if (F.all.test(p)) {
      const list = deal.steps.slice(0, 8).map((s, i) => `${i + 1}. ${stepWords(s.text)}`).join('\n')
      return { text: `Вот *весь путь*, но смотри только на первую строку:\n${list}${deal.steps.length > 8 ? `\nи ещё ${deal.steps.length - 8}, потом` : ''}`, kind: 'step', key: 'all', ...startCard(deal, t.at) }
    }
    if (F.need.test(p)) {
      const gather = deal.steps.find((s) => /^(?:собрать|подготовить|взять|приготовить|достать|найти|купить|выложить|проверить)/iu.test(s.text))
      return gather
        ? { text: `Нужно *совсем немного*: ${stepWords(gather.text)}. Чего нет под рукой, заменим или обойдёмся.`, kind: 'step', key: 'need', ...startCard(deal, deal.steps.indexOf(gather)) }
        : { text: `Особенного *ничего*, хватит того, что рядом. Начни так: ${stepWords(stepAt(deal, t.at).text)}.`, kind: 'step', key: 'need', ...startCard(deal, t.at) }
    }
    const only = F.only.exec(p)
    if (only) {
      const narrow = sameVerb(deal, only[1])
      if (narrow) {
        t.deal = narrow
        t.at = 0
        return { text: `*Только это*, остальное отменяю. Начни так: ${stepWords(stepAt(narrow).text)}.`, kind: 'deal', key: 'only', ...startCard(narrow) }
      }
    }
    if (F.price.test(p)) return inside(k, 1) ?? say('Точных цен *не знаю*. Посмотри в двух местах или спроси по телефону, это минут пять. И назначь себе потолок, выше которого не идём.', 'step', 'price')
    if (F.smaller.test(p)) return smaller(k)
    if (F.nohelp.test(p)) return smaller(k, true)
    if (F.drop.test(p) || F.no.test(p)) return drop(k)
    if (NEXT_OF.test(p) && gist(p).some((g) => own.has(g))) return stepDone(k, true)
    if (F.why.test(p)) return reason(k)
    if (F.next.test(p)) return stepDone(k, true)
    if (aways) return { text: pick('other-done', [`*Засчитано*, это тоже дело. А здесь ждёт: ${stepWords(stepAt(deal, t.at).text)}.`, `И это *сделано*, хорошо. Вернёмся сюда? Дальше: ${stepWords(stepAt(deal, t.at).text)}.`]), kind: 'step', key: 'other-done', startStep: stepAt(deal, t.at).text, minutes: stepAt(deal, t.at).minutes }
    if (done) return stepDone(k)
    const many = F.count.exec(p)
    if (many && Number(many[1]) > 3) {
      const all = Number(many[1])
      const part = all > 30 ? 5 : all > 10 ? 3 : 2
      const times = Math.ceil(all / part)
      return say(`${all} сразу не съесть, *режем*: по ${part} за заход, это ${times} ${plural(times, 'заход', 'захода', 'заходов')} с передышками. Начни с тех, что уже знакомы: они пойдут быстро и разгонят. Берём первые ${part}?`, 'step', 'many')
    }
    if (F.lack.test(p) && n <= 8) {
      if (/порван|сломан|сломал|не\s+(?:работает|крутится|крутятся|включается|открывается)/u.test(p)) return say('Значит, первый шаг стал *другим*: разобраться, что сломалось. Сфотографируй поломку и покажи тому, кто чинит, или в магазине. Есть кого спросить?', 'step', 'lack')
      return say(`Нет, и ладно. Делаем *то, что можно без этого*: ${stepWords(stepAt(deal, t.at).text)}. А недостающее запиши одной строкой, добудем потом.`, 'step', 'lack')
    }
    if (F.yes.test(p)) return { text: pick('go', [`*Поехали*. Сейчас только это: ${stepWords(stepAt(deal, t.at).text)}. Я рядом.`, `*Лапу*! Начинай: ${stepWords(stepAt(deal, t.at).text)}. Остальное не твоя забота.`]), kind: 'step', key: 'go', ...startCard(deal, t.at) }
    if (F.thanks.test(p)) return say('*Пожалуйста*! Сижу рядом, пока делаешь. Скажи «готово», и покажу следующий шаг.', 'step', 'thanks')
  }

  // ---- совет ----
  const card = t.card
  if (card && !deal) {
    const own = (text: string): Reply => cardReply(k, card, text)
    // «на сколько лучше?» — «ок, 25»
    const have = n <= 5 ? F.have.exec(p) : null
    if (have && /^(?:fok|tech|vremya|nachat)-/.test(card.id)) {
      const m = Math.min(60, NUM[have[1]] ?? Number(have[1]))
      return say(`*${m}*, принято. ${k.ask.where?.place === 'bot' ? 'Открой Напарника кнопкой слева от поля, там «Фокус»' : 'Открой «Фокус» в меню внизу'}, выбери минуты и жми «Начали». Я сяду рядом.`, 'step', 'timer')
    }
    // «собрал. дальше что», «записал, а теперь?»: шаг сделан, и спрашивают следующий
    const [first, ...then] = said.split(/[.,!?;\n]+/u).map(plain).filter(Boolean)
    const doneThen = then.length > 0 && (READY.test(first, card.step ?? '') || moved(first)) && F.next.test(then.join(' '))
    if (doneThen && card.next && isNew(k, card.next)) return own(card.next)
    // «пол мыть не буду, даже не проси»: часть совета отпала, остальное в силе
    if (REFUSES.test(p) && n > 2 && n <= 9 && !question) return say(pick('refuse', ['Не прошу, *вычёркиваем*. Осталось меньше, а это всегда хорошо. Что из оставшегося ближе всего к лапе?', 'Не надо так *не надо*. Делаем остальное, а это считай отменённым.']), 'chat', card.id)
    // «кино не хочу», «гулять неохота»: это отказ от одного варианта, а не просьба о нём
    if (!question && n <= 5 && /(?:не\s+(?:хочу|хочется|буду|люблю|охота|тянет)|неохота)$/u.test(p) && n > 2) {
      const more = (card.other ?? []).find((x) => isNew(k, x))
      return more ? own(more) : say('*Вычёркиваем*, не хочется так не хочется. Тогда что из оставшегося ближе?', 'card', card.id)
    }
    // «маме не скажу», «а если не смогу отдать», «она первая начала»: ответ на сам совет
    const told = PLAIN.some((f) => F[f].test(p)) ? null : onAdvice(k)
    if (told) return { text: told.text, kind: 'card', key: told.key }
    if (F.why.test(p)) {
      const why = whyOf(card)
      if (why) return own(why)
    }
    if (F.short.test(p) && n <= 3 && !t.draft) return say(`Коротко: ${card.step ? `*${stepWords(card.step)}*` : firstLine(t.lastCat)}. И всё, остальное подождёт.`, 'card', card.id)
    const offered = /сказать(?:\s+другой\s+способ[^?]*)?\?$/iu.test(t.lastCat) && F.yes.test(p)
    const heavy = F.smaller.test(p) && !question && !/страшно|стр[её]мно/u.test(p)
    if (F.nohelp.test(p) || F.tried.test(p) || F.other.test(p) || heavy || offered) {
      const list = card.other ?? []
      if (t.tried < list.length) return own(list[t.tried++])
      if (card.say.length > 1 && t.tried < list.length + card.say.length - 1) {
        t.tried++
        return cardReply(k, card)
      }
      const kin = sibling(k)
      if (kin) return kin
      return say('Значит, *не подошло*, бывает: головы разные. Скажи, что именно не сработало: забывается, скучно или сил нет? Подберём другое.', 'card', card.id)
    }
    // «что мне делать?» сразу после совета: о той же беде, а не про список дел
    if (/^(?:(?:и|ну|а|так|вот|блин|кот)\s+)*(?:что|че|чо|как)\s+(?:(?:мне|тогда|теперь|с\s+(?:этим|ним|ней|ними))\s+)+(?:делать|быть|поступить)$/u.test(p)) {
      if (card.next && isNew(k, card.next)) return own(card.next)
      const more = (card.other ?? []).find((x) => isNew(k, x))
      if (more) return own(more)
      if (card.step) return { text: `Сейчас *одно действие*: ${stepWords(card.step)}. Остальное потом.`, kind: 'card', key: card.id, startStep: card.step, minutes: card.minutes ?? 5 }
      return say('Давай по кусочку. Напиши одной строкой, что *хуже всего* прямо сейчас, и начнём с неё.', 'card', card.id)
    }
    if (F.next.test(p) || F.yes.test(p)) {
      if (card.next) return own(card.next)
      if (card.step) return { text: `Тогда *одно действие*: ${stepWords(card.step)}. Остальное потом.`, kind: 'card', key: card.id, startStep: card.step, minutes: card.minutes ?? 5 }
      if (F.next.test(p)) return unsaid(k, card) ? cardReply(k, card) : say(pick('card-next', ['Сегодня только *две минуты* этого, больше не надо. Завтра столько же, и уже ряд.', 'Дальше проще: *одно* маленькое действие прямо сейчас, а остальное завтра. Какое берём?']), 'step', card.id)
      return say(pick('go2', ['*Хорошо*. Пробуй, а потом расскажи, как вышло.', '*Договорились*. Я тут, если застрянешь.']), 'chat', card.id)
    }
    // «оплатила!!» — сделано, подсказки уже ни к чему
    const short = !question && !THEY.test(p) && n <= 2 && (READY.test(p, card.step ?? '') || moved(p))
    const near = short ? null : aside(k)
    if (near) return near
    // «дальше» из карточки — после её же шага. «Оплатила!!» после разговора о пенях — сделано уже другое
    const same = t.lastKey === card.id || DONE_SO.test(p) || gist(card.step ?? '').some((g) => gist(p).includes(g))
    const onward = same && card.next && isNew(k, card.next) ? card.next : null
    // «ну встал», «закрыл»: маленькое действие сделано
    if (!question && !THEY.test(p) && READY.test(p, card.step ?? '')) {
      t.card = null
      t.did = true
      return onward ? own(onward) : say(pick('card-done', ['*Есть*! Это и был самый трудный кусок. Теперь ещё одно такое же маленькое или передышка?', 'Уже *сдвинулось*! Постой так минуту, выдохни. Что следующее, совсем крошечное?']), 'step', card.id)
    }
    // «написала введение», «убрала телефон»: сделано не слово в слово то, что в совете, но сделано
    if (!question && n <= 4 && moved(p) && onward && !(k.found()[0]?.score >= 0.9)) return own(onward)
    if (!question && n <= 4 && moved(p) && !(k.found()[0]?.score >= 0.9)) return say(pick('moved', ['*Есть*! Это уже настоящий кусок, а не «почти». Что следующее, такое же маленькое?', '*Засчитано*, веточка в костёр твоя. Передышка или ещё шажок?']), 'step', card.id)
    if (F.long.test(p)) return say(card.minutes ? `Минут *${card.minutes}*, не больше. А польза уже с первой.` : 'Минуты *две* на первую пробу. Понравится, повторишь завтра.', 'card', card.id)
    if (F.later.test(p)) return say(pick('later-card', ['Хорошо, *потом*. Совет не прокиснет, спросишь ещё раз.', 'Принято, *не сейчас*. Я тут и никуда не денусь.']), 'chat', card.id)
    if (F.no.test(p)) return say('Нет так *нет*. Сказать другой способ или просто побудем рядом?', 'chat', card.id)
    if (F.thanks.test(p)) return say(pick('welcome', ['*Пожалуйста*! Мурчу.', 'Всегда *рядом*. Обращайся.']), 'chat', 'thanks')
    if (F.price.test(p)) return say('Цен твоего города *не знаю*. Посмотри на двух сайтах или спроси по телефону, это пять минут. А посчитать помогу, если назовёшь цифры.', 'chat', 'price')
  }
  // «лечь, уснуть или встать?» — «уснуть»: ищем только в этой теме
  if (t.theme && !deal && n <= 3 && !F.yes.test(p) && !F.no.test(p) && !F.thanks.test(p)) {
    const hit = find(shelfOfAll().all, said, (c) => themeOf(c) === t.theme && c !== card)[0]
    // «сколько спать надо» после разговора о приложении — о сне, а не «почему кот спит»
    const wide = k.found()[0]
    if (hit && hit.score >= 0.4 && !(wide && wide.card !== hit.card && wide.score >= hit.score + 0.15)) return takeCard(k, hit.card)
  }
  return null
}

/** «не помогло», «а дальше?», «почему?», «потом»: слова, которые без начатого разговора ничего не значат */
export function continues(k: Talk): boolean {
  const { t, p } = k
  if (!t.deal && OTHERS(k)) return true
  if (!(t.deal || t.card || t.draft)) return false
  return BARE.some((f) => F[f].test(p)) || F.tried.test(p) || F.rest.test(p) || F.enough.test(p) || (t.deal !== null && (F.long.test(p) || F.resume.test(p) || F.remain.test(p)))
}

/** «не хочу это, другое» после трёх крошечных дел */
const OTHERS = ({ t, p }: Talk) => t.lastKey === 'tiny' && t.list.length > 1 && words(p).length <= 6 && (F.other.test(p) || /(?<!\p{L})(?:друг\p{L}+|иное|получше|не\s+(?:эти|это|то))(?!\p{L})/u.test(p))

function later(k: Talk): Reply {
  shelve(k)
  return say(k.pick('later', ['Хорошо, *потом*. Дело подождёт ровно там, где остановились.', 'Принято, *откладываем*. Место помню, вернёмся, когда скажешь.']), 'step', 'later')
}

/** «почему именно с этого?»: по плану видно, что без него не сделать следующее */
function reason(k: Talk): Reply {
  const { t } = k
  const d = t.deal!
  const own = inside(k, 1)
  if (own && !/с\s+(?:этого|него)|именно/u.test(k.p)) return own
  const next = d.steps[t.at + 1]
  return { text: next ? `Потому что дальше идёт «${stepWords(next.text)}», а без этого к нему *не подступиться*. Хочется с другого края, начни с него, так тоже можно.` : 'Потому что это *последнее*, что держит дело открытым. Сделаешь, и его больше нет в голове.', kind: 'step', key: 'why', ...startCard(d, t.at) }
}

/** «сколько осталось?»: сколько шагов и минут впереди, честно */
function remain(k: Talk): Reply {
  const { t } = k
  const d = t.deal!
  const rest = d.steps.slice(t.at)
  const minutes = rest.map((s) => s.minutes ?? 5)
  const time = dealTime(d.title, rest.map((s) => s.text), minutes, 0, true)
  const n = rest.length
  const names = rest.slice(0, 3).map((s) => stepWords(s.text)).join(', потом ')
  return { text: `Осталось *${n} ${plural(n, 'шаг', 'шага', 'шагов')}*, вместе примерно ${time ? time.text : formatDuration(minutes.reduce((a, b) => a + b, 0))}: ${names}${n > 3 ? ' и дальше по мелочи' : ''}.`, kind: 'step', key: 'remain', ...startCard(d, t.at) }
}

function drop(k: Talk): Reply {
  const { t, p, pick } = k
  const deal = t.deal!
  shelve(k)
  t.list = t.list.filter((d) => d.title !== deal.title)
  if (t.list.length) {
    t.deal = t.list[0]
    t.at = 0
    return { text: `Хорошо, *отпускаем*. Тогда ${small(t.deal.title)}? Первый шаг: ${stepWords(t.deal.steps[0].text)}.`, kind: 'step', key: 'drop', ...startCard(t.deal) }
  }
  if (F.no.test(p)) return say(pick('no', ['Не хочется *этого* или вообще ничего? Если первое, найдём другой вход. Если второе, просто посидим.', 'Хорошо, *не давлю*. Что мешает: страшно, скучно или сил нет?']), 'step', 'no')
  return say(pick('drop', ['Передумать *можно*, это тоже решение. Отпускаю дело. Что тогда хочется вместо него?', 'Хорошо, *снимаю* с повестки. Одним грузом меньше. Чем займёмся или просто отдохнём?']), 'step', 'drop')
}

/** «давай другое»: другое дело из списка, другой вход в это же */
function otherWay(k: Talk): Reply {
  const { t, pick, p } = k
  const deal = t.deal!
  const next = t.list.find((d) => d.title !== deal.title)
  if (next && /дело|задач/u.test(p)) return takeDeal(k, next)
  // «давай другое, посуду не могу»: само дело не идёт, значит, берём не другой край, а другое маленькое
  const own = new Set(gist(deal.title))
  if (/не\s+(?:могу|хочу|буду|потяну)|ненавижу|без/u.test(p) && gist(p).some((g) => own.has(g))) {
    shelve(k)
    const swap = tiny(k, own)
    if (swap) return { ...swap, text: `Отпускаем, *не сегодня*. ${swap.text}` }
  }
  const i = t.at + 1 < deal.steps.length ? t.at + 1 : 0
  return deal.steps.length > 1 ? showStep(k, i, pick('side', ['Зайдём *с другой стороны*:', 'Есть вход *с чёрного хода*:'])) : smaller(k)
}

/** ради чего звонили: «дозвонился, разблокировали» */
const CALLED = /(?<!\p{L})(?:разблок\p{L}*|записал(?:ся|ась|ись|и|а)?|договорил\p{L}*|поговорил\p{L}*|все\s+решил\p{L}*|решили|уладил\p{L}*|перенесли|перевыпуст\p{L}*|вопрос\s+(?:решен|закрыт))(?!\p{L})/u
/** «а дальше по отчёту», «что там с отчётом дальше» */
const NEXT_OF = /(?<!\p{L})(?:дальше|потом|следующ\p{L}*|теперь)(?!\p{L})/u
/** «ну встал», «поставил», «сделала», «готово»: короткий рассказ, что сделано */
const READY = {
  test(p: string, about = ''): boolean {
    if (/(?<!\p{L})(?:не|ни|опять|снова|если|чтобы|хотя)(?!\p{L})/u.test(p) || /\?/.test(p)) return false
    if (/^(?:(?:ну|и|все|всё|так|ок|я|уже|а|да|вроде|фух|уф)[\s,.!]+)*(?:готово|есть|сделано|получилось)(?:\s+(?:уф|фух|ура|вроде|наконец|уже))*[\s!.)]*$/u.test(p)) return true
    const list = words(p).filter((w) => !/^(?:ну|и|все|всё|так|ок|я|уже|а|да|вроде|фух|уф|наконец|таки)$/u.test(w))
    if (!list.length || list.length > 4 || !isPast(list[0]) || NOT_DONE.test(list[0])) return false
    // «поставил будильник» — да, «открыл, реально штраф» — уже новость
    const known = gist(about)
    return list.slice(1).every((w) => OWN_WORDS.test(w) || gist(w).every((g) => known.includes(g)))
  },
}

/** «первый пункт уже есть», «уже сделал» — про шаг, а не вопрос */
const DONE_SAID = /уже\s+(?:есть|сделал\p{L}*|готов\p{L}*)|(?:перв|этот)\p{L}*\s+(?:пункт|шаг)\s+(?:уже\s+)?(?:есть|сделал\p{L}*|готов\p{L}*)/u
const OWN_WORDS = /^(?:его|ее|её|их|это|один|одну|два|две|три|раз|первый|первое|первую|нормально|быстро|сразу|даже|тоже|там|тут|на|с|в|из|минут|кровати|пол|ноги)$/u

/** первое предложение ответа без точки: «слишком длинно» */
const firstLine = (text: string) => (/^.+?[.!?](?=\s|$)/u.exec(text)?.[0] ?? text).replace(/[.!?]+$/u, '')

/** человек что-то сделал, чем бы оно ни было: «написала введение» */
/** «сделал», «готово»: без слов о том, что именно */
const DONE_SO = /(?<!\p{L})(?:готово|есть|сделан[ао]?|сделал[аи]?|получилось|вышло|смог(?:ла|ли)?|справил\p{L}*|выполнил\p{L}*)(?!\p{L})/u
function moved(p: string): boolean {
  // «да просто лёг и лежу» — не шаг, а отдых: хвалить не за что и гнать дальше некуда
  if (/(?<!\p{L})(?:лежу|сижу|стою|валяюсь|туплю|залипаю|листаю|реву|плачу|сплю|просто\s+(?:лег|легла|сел|села))(?!\p{L})/u.test(p)) return false
  if (/(?<!\p{L})(?:не|ни|но|а|опять|снова|если|чтобы|хотя|зря|чуть|почти)(?!\p{L})/u.test(p)) return false
  // «диагноз поставили» — сделал кто-то другой
  if (SOLVED.test(p)) return true
  return words(p).some((w) => isPast(w) && !NOT_DONE.test(w) && ACTED.test(w) && (!/(?:ли|лись)$/u.test(w) || /(?<!\p{L})мы(?!\p{L})/u.test(p)))
}

/** «отвлекаюсь каждые пять минут» — «на телефон»: короткую реплику ищем вместе с тем, о чём шла речь */
export function onTopic(k: Talk): Reply | null {
  const { t, p, said } = k
  const card = t.card
  // после «поругались» совета ещё не было, но тема уже есть
  if (t.deal || !t.about || words(p).length > 6 || (card ? card.part : !(t.lastKind === 'feel' || t.lastKind === 'urgent'))) return null
  const own = gist(p)
  // «и как с ней быть»: своих слов нет, значит, вопрос о том же
  if (!own.length) return /(?<!\p{L})(?:как|что\s+(?:с|делать))(?!\p{L})/u.test(p) ? another(k) : null
  const about = `${t.about} ${p}`
  const shares = (c: Card) => c.ask.some((a) => gist(a).some((g) => own.includes(g)))
  for (const h of find(shelfOfAll().all, about).slice(0, 4)) {
    if (h.score < 0.55) break
    if (h.card.part || !unsaid(k, h.card)) continue
    if (card && h.card === card) {
      if (!shares(card) && !/\?\s*$/.test(said)) continue
      return another(k)
    }
    if (!shares(h.card) && !(card && themeOf(h.card) === themeOf(card))) continue
    const out = takeCard(k, h.card)
    t.about = words(about).slice(-14).join(' ')
    return out
  }
  return null
}

/** другой совет о том же: ближайшая карточка темы, которую кот ещё не говорил */
function sibling(k: Talk): Reply | null {
  const { t } = k
  const theme = t.card ? themeOf(t.card) : null
  if (!theme || theme === 'app') return null
  const hit = find(shelfOfAll().all, t.about, (c) => c !== t.card && themeOf(c) === theme && unsaid(k, c)).find((h) => h.score >= 0.3)
  if (!hit) return null
  const about = t.about
  const out = takeCard(k, hit.card)
  t.about = about
  return out
}

/** то, чего кот в этой теме ещё не говорил */
export function another(k: Talk): Reply | null {
  const { t } = k
  const card = t.card
  if (!card || t.deal) return null
  const line = [...(card.other ?? []), card.next, ...card.say, card.why].find((x) => x && isNew(k, x))
  return line ? cardReply(k, card, line) : null
}

/** слова человека обратно: видно, что услышано. Длинную фразу не пересказываем */
export function echo(said: string): string {
  const short = said.replace(/[\s.!?,;:)(]+$/gu, '').replace(/[«»"]/gu, '').trim()
  return words(short).length <= 7 && short.length <= 60 ? `«${cap(short.replace(/\s*\n\s*/gu, ', '))}», *слышу*.` : '*Слышу* тебя.'
}

/** слов не узнал, но разговор живой: кот слушает и держится темы, а не спрашивает «это дело или вопрос?» */
export function listen(k: Talk): Reply | null {
  const { t, said, pick } = k
  if (t.deal || !((t.card && !t.card.part) || t.lastKind === 'feel' || (t.about && t.lastKind === 'step'))) return null
  if (words(k.p).length > 14) return null
  if (k.h.asks || /^(?:(?:а|и|ну|но)\s+)*(?:если|вдруг|как|что|где|когда|куда|почему|зачем|сколько|можно)(?!\p{L})/u.test(k.p)) {
    if (t.card?.other?.some((x) => isNew(k, x))) return say('Точно *не скажу*, а гадать не люблю. Зато по этой же теме есть ещё один способ. Сказать?', 'card', t.card.id)
    return say(pick('hear-ask', ['Наверняка *не знаю*, а гадать не буду. Могу разложить это на маленькие шаги или просто послушать. Что лучше?', 'Врать не стану, *не знаю*. Такое быстрее спросить у того, кто уже через это прошёл. Есть такой человек рядом?']), 'chat', 'listen')
  }
  // услышал — и повторил его словами: пустое «это часть той же истории» судья не засчитал ни разу
  const small = t.card?.step && isNew(k, t.card.step) ? stepWords(t.card.step) : null
  return say(`${echo(said)} ${small ? pick('hear-step', [`С этим не спорю. А в наших лапах прямо сейчас вот что: ${small}. Пробуем или лучше просто побудем рядом?`, `Тут и рассказать достаточно. А захочется сдвинуться, хватит одного: ${small}.`]) : pick('hear', ['Хочешь рассказать дальше или подумаем, что тут можно сделать первым?', 'Можно ничего не решать прямо сейчас, я рядом. Что в этом давит сильнее всего?', 'Посидим с этим вместе или поищем, за что взяться?'])}`, 'chat', 'listen')
}

/** такое прошедшее время — не про сделанный шаг */
const NOT_DONE = /^(?:был[аио]?|устал\p{L}*|забыл\p{L}*|хотел\p{L}*|думал\p{L}*|передумал\p{L}*|пролил\p{L}*|потерял\p{L}*|сломал\p{L}*|порвал\p{L}*|разбил\p{L}*|застрял\p{L}*|отвлек\p{L}*|отвл[её]к\p{L}*|залип\p{L}*|уснул\p{L}*|заснул\p{L}*|проспал\p{L}*|начал[аи]?|стал[аои]?|кончил\p{L}*|пропал\p{L}*|бросил\p{L}*|решил\p{L}*|понял\p{L}*|сказал\p{L}*|просил\p{L}*|мог|могла|дал[аи]?|опоздал\p{L}*|запутал\p{L}*|разозлил\p{L}*|обиделс\p{L}*|обиделас\p{L}*|пришел|пришла|приехал\p{L}*|звонил\p{L}*)$/u

/** «решил две задачи» — сделано, «решил не ходить» — нет */
const SOLVED = /(?<!\p{L})(?:по|про)?решил[аи]?\s+(?:уже\s+)?(?:\d+|одн\p{L}+|дв[аеу]\p{L}*|тр[иоеё]\p{L}*|четыре|пять|пару|перв\p{L}+|все|пол\p{L}*)?\s*(?:задач|пример|тест|вариант|уравнени|номер)/u
/** так говорят о сделанном шаге. Другое прошедшее время его не закрывает: «утонула в рилсах» посреди посуды кот засчитывал */
const ACTED =
  /^(?:встал|сел|л[её]г|откры|закры|доста|полож|постав|включ|выключ|нали|взял|наж|набра|наш[её]?л|выш[её]?л|заш[её]?л|надел|сня|прин[её]с|собра|подош[её]?л|запусти|скача|распечата|отлож|убра|спусти|потрога|посмотре|глян|проч|запис|напис|выпис|разлож|рассте|замочи|загрузи|зали|намочи|вытащи|отн[её]с|дон[её]с|приготов|разогре|нареза|отреза|пореза|вылез|оде|умы|попи|выпи|поел|размя|потяну|попробова|закину|кину|слож|проветр|протер|подм[её]л|вытер|ополоснул|намылил|потер|позва|спроси|созвони|дозвони|узна|посчита|подсчита|выбра|придума|вспомни|нарисова|наброса|переоде|обу|вставил|подключи|заряди|поменя|отметил|вычеркну|завар|вскипяти|постели|причеса|зав[её]л|оформи|подписа|настрои|установи|прикрути|повеси|развеси|прибил|полил|покорми|погуля|выгуля|забра|отда|верну|отправ|скину|перев[её]л|оплати|заплати|вн[её]с|купи|заказа|договор|сходи|съезди|позвони|ответи|сдела|додела|дописа|дочита|закончи|сдал|подстриг|побри|накраси|постира|поглади|помы|почисти|пропылесос|почини|принял|удали|отсканир|зашил|отредакт|поговори|извини|обнял|призна|отпроси|отписа|поздрави|предупреди|поиска|сравни|измери|свари|пожари|исп[её]к|накры|заправи|прибра|разобра|выв[её]з|вын[её]с|выкину|выброси|посади|пересади|прополол|полиста|выучи|повтори|прореша|потренирова|отжал|пробежа|прогуля|застели|расчеса|подм[её]л|намаза|приня|починил|разгруз|переста)\p{L}*$/u

/** человек сделал то, о чём говорил шаг: «позвонил», «ну встал», «готово», «первый пункт уже есть» */
/** человек говорит, что шаг, на котором остановились, сделан */
export const saysDone = ({ p, said, t }: Talk): boolean => t.deal !== null && !/\?\s*$/.test(said) && doneHere(p, t.deal, t.at)

/** «заказал пиццу» посреди реферата: ни действия, ни вещи из этого дела в реплике нет */
function elsewhere(p: string, d: Deal): boolean {
  if (DONE_SO.test(p) || SOLVED.test(p)) return false
  const said = gist(p)
  if (said.length < 2) return false
  const own = new Set([d.title, ...d.steps.map((s) => s.text)].flatMap((x) => gist(x)))
  return !said.some((g) => own.has(g))
}
/** «все уехали», «муж ушёл»: сделал не человек — это не «готово» */
const THEY = /^(?:(?:и|а|да|ну)\s+)*(?:все|они|он|она|родители|друзья|подруг\p{L}*|муж|жена|дети|сын|дочь|дочка|коллеги|гости)\s/u
function doneHere(p: string, d: Deal, at: number): boolean {
  if (/(?<!\p{L})не(?!\p{L})/u.test(p) || /\?/.test(p) || /(?:если|вдруг|чтобы)(?!\p{L})/u.test(p)) return false
  if (/^(?:(?:ну|и|все|всё|так|ок|я|уже|а|да|вроде|кажется|наконец)[\s,.!]+)*(?:готово|сделал[аи]?|есть|сделано|выполнил[аи]?|закончил[аи]?|справил(?:ся|ась)|получилось)(?:\s+(?:это|все|всё|уже|шаг|первый|первое|его|е[её]|уф|фух|ура|вроде|наконец))*[\s!.)]*$/u.test(p)) return true
  if (/(?:уже\s+(?:есть|сделал\p{L}*|готов\p{L}*)|(?:перв|этот)\p{L}*\s+(?:пункт|шаг)\s+(?:уже\s+)?(?:есть|сделал\p{L}*|готов\p{L}*))/u.test(p)) return true
  const list = words(p)
  if (list.length > 9) return false
  if (d.steps[at] === undefined) return false
  if (SOLVED.test(p)) return true
  const own = new Set(d.steps.slice(at).flatMap((s) => gist(s.text)))
  return list.some((w, i) => i < 4 && isPast(w) && !NOT_DONE.test(w) && (ACTED.test(w) || did(w) || gist(w).some((g) => own.has(g))))
}

/** «сделал», «закончил» подходят к любому шагу: по ним нельзя понять, до какого места человек дошёл */
const ANY_DEED = new Set(gist('сделал сделала закончил закончила выполнил начал справился получилось готово'))

function stepDone(k: Talk, asked = false): Reply {
  const { t, pick } = k
  const d = t.deal!
  const all = gist(k.said)
  const told = all.filter((g) => !ANY_DEED.has(g))
  // сказал, что сделано всё дело, а не шаг: «помыл посуду»
  const whole = !asked && gist(d.title).length > 1 && gist(d.title).every((g) => all.includes(g))
  if (whole || t.at + 1 >= d.steps.length) return finished(k)
  // «позвонил, записали на среду»: сделано больше одного шага — встаём на следующий за тем, о чём сказано
  let i = t.at + 1
  if (!asked) for (let j = t.at + 1; j < d.steps.length; j++) if (gist(d.steps[j].text).some((g) => told.includes(g))) i = j + 1
  if (i >= d.steps.length) return finished(k)
  // «готово» после долгого разговора бывает и про всё дело: не гадаем, говорим и о том и о другом
  if (!asked && t.turn - t.since >= 4 && /готово|сделано|(?<!\p{L})все(?!\p{L})/u.test(k.p) && !/шаг|пункт|перв/u.test(k.p)) {
    const s = stepAt(d, i)
    t.at = i
    return { text: `*Есть*! Если это всё дело, выдыхай, оно закрыто. А если только кусок, следом: ${stepWords(s.text)}${about(s.minutes)}.`, kind: 'step', key: 'done', ...startCard(d, i) }
  }
  const lead = asked ? pick('then', ['Дальше *вот что*:', 'Следующий *кусочек*:', 'Теперь *это*:']) : pick('did', ['*Есть*! Теперь:', '*Засчитано*. Следом:', 'Отлично идёт, *минус один*. Теперь:'])
  return { ...showStep(k, i, lead), key: asked ? 'next' : 'done' }
}

/** Самое маленькое в этом деле, если шаг уже не режется */
function tinier(about: string): string {
  const p = plain(about)
  if (/звон|дозвон|перезвон/u.test(p)) return 'найди номер и запиши на бумажке первую фразу, звонить пока не надо'
  if (/письм|напис|пис[аь]|резюме|отчет|диплом|курсов|реферат|доклад|текст|эссе|презентац|стать/u.test(p)) return 'открой файл и напиши одну строчку, хоть кривую'
  if (/выуч|учить|билет|экзамен|домашк|задач|прочит|читат|книг|лекци/u.test(p)) return 'открой на нужной странице и прочитай один абзац'
  if (/справк|документ|паспорт|налог|квитанц|оплат|госуслуг|заявлен/u.test(p)) return 'найди одну нужную бумагу и положи на стол'
  if (/купить|магазин|заказ|подар/u.test(p)) return 'запиши одну вещь, которая точно нужна'
  return 'подойди и сделай одно движение: взять, открыть или положить'
}

function smaller(k: Talk, failed = false): Reply {
  const { t, pick } = k
  const d = t.deal!
  const s = stepAt(d, t.at)
  const finer = simpleFiner(s.text, s.minutes) ?? null
  const lead = failed ? pick('failed', ['Не вышло, значит, шаг был *великоват*. Вот меньше:', 'Бывает. *Уменьшаем*:']) : pick('smaller', ['Тогда *ещё мельче*:', 'Режу *тоньше*:'])
  if (finer && finer.steps.length > 1) {
    const cut = finer.steps.map((text, i) => ({ text, minutes: finer.minutes[i] }))
    t.deal = { ...d, steps: [...d.steps.slice(0, t.at), ...cut, ...d.steps.slice(t.at + 1)] }
    return { ...showStep(k, t.at, lead), key: 'smaller' }
  }
  return { text: `${lead} ${tinier(`${d.title} ${s.text}`)}. Минута, и можно остановиться.`, kind: 'step', key: 'smaller', ...startCard(d, t.at), minutes: 1 }
}

/** страница совета отвечает именно на это: проверка без записи «уже сказано» */
function adviceHere(k: Talk): boolean {
  const said = { ...k.t.said }
  const hit = onAdvice({ ...k, t: { ...k.t, said } }, true)
  return hit !== null
}
