import { mentionsMedical } from '@/lib/ai/guards/output'
import { careOf, moodIn, mournsIn } from '@/lib/care'
import { careByKey } from '@/lib/care-lines'
import { gravely, type ScriptedReply } from '@/lib/scripted-companion'
import { helpNow } from '@/lib/talk'
import { urgentPlan, type UrgentPlan } from '@/lib/urgent'
import { readable } from '@/lib/verb-plans'
import { timeIn } from '@/lib/when'
import { after, careHot, careSaid, mournKey, onlyStiff, SORE, stay, struck, takeUrgent, tooSoon } from './after'
import { capital } from './capitals'
import { calendar, oneHour } from './calendar'
import { count } from './count'
import { dates } from './dates'
import { dealOf, dealsIn, type Deal, isList } from './deal'
import { factOf } from './facts'
import type { Found } from './find'
import { fuse, type Fused } from './fuse'
import { another, continues, echo, follow, heeds, listen, onTopic, saysDone } from './follow'
import { keep, named } from './keep'
import { match } from './keys'
import { mine, pickUp, tiny } from './mine'
import { choose, cityMove, guessNumber, linkWord, riddle, solved } from './play'
import { praise } from './praise'
import { guessed, halfHeard } from './guess'
import { heard, type Heard } from './heard'
import { isInfinitive, isPast, startsWithVerb } from '@/lib/infinitive'
import { dealsReply, placeOf, reply, startCard, TOGETHER, stepAt, stepWords, takeCard, takeDeal, takeFact, themeReply } from './reply'
import { deedOf, dunno, inside as insideDeed, onAdvice } from './inside'
import { idleThing } from './situation'
import { bye, greet, hello, scrap, thanks, welcome, luckFor, night, sleeps } from './small'
import { cap, gist, plain, small, words } from './text'
import { fresh, search, shelfOfAll, sift, themeOf, type Talk, type Thread } from './thread'
import { sums } from './sums'
import type { Ask, Reply } from './types'
import { units } from './units'
import { aboutWorld, isQuestion, outside, unknown } from './unknown'
import { draftFor, draftOn, wantsText } from './write'
import { askedAgain, begun, goodMemory, inHospital, talkBack, whyHere } from './back'
import { putAway } from './put'
import { elsewhere } from './zones'
import { fromTranslit } from '@/lib/translit'

/**
 * Кот без нейросети (31.12, владелец: «чтобы даже без интернета и нейросети отвечал максимально правильно»).
 *
 * Сначала — то, что важнее разговора: беда, срочное, горе, лекарства, просьба позвать (lib/scripted-companion.ts,
 * gravely). Потом кот пробует понять фразу по очереди: продолжение разговора, счёт и даты, болтовня, чего он знать не
 * может, черновик, выбор, дело с настоящим планом из базы, карточка знаний, тема, чувство. Не понял — так и говорит и
 * спрашивает одно. Случайной «тёплой фразы» здесь нет: каждый ответ — ответ на то, что написали.
 *
 * Разговор кот восстанавливает сам: проигрывает прошлые реплики человека через ту же функцию (`step`), поэтому помнит
 * дело, шаг, совет и черновик и на сайте, и в боте, и после обновления страницы.
 */
const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

const HOW = /(?<!\p{L})(?:как|почему|зачем|что\s+(?:делать|такое|если|лучше|помогает|значит|со\s+мной)|с\s+чего\s+(?:начать|начинать)|чем|можно\s+ли|нужно\s+ли|стоит\s+ли|правда\s+ли|нормально\s+ли|это\s+нормально|сколько|какой|какие|какую|когда|бывает|откуда|не\s+(?:понял|поняла|понимаю|пойму|понимает)|норм\s+же|нормально\s+же|это\s+норм|правда\s+же)(?!\p{L})/u
/** просят не сделать, а подсказать: «тему придумай», «посоветуй фильм» */
const TELL = /(?<!\p{L})(?:придумай|посоветуй|подскажи|предложи|расскажи|объясни|назови)(?!\p{L})/u
const MUST = /(?<!\p{L})(?:надо|нужно|пора|должен|должна|обещал\p{L}*|собираюсь|хочу|помоги|не\s+могу|никак|мне\s+бы|осталось|придется|задали|дедлайн|заставить|завтра|сегодня|вечером)(?!\p{L})/u
/** «опаздываю всегда», «выхожу заранее и всё равно» — привычка, а не «бегу прямо сейчас» */
const HABIT = /(?<!\p{L})(?:всегда|вечно|постоянно|каждый\s+(?:раз|день)|опять|снова|все\s+равно|почему|как\s+перестать|хронически|везде|куда\s+бы|злятся|злится|ругают|ругается|обижаются|обижается|часто)(?!\p{L})/u

/** «пинай меня» без часа — просят толкнуть сейчас, а не позвать потом */
const KICK = /(?<!\p{L})(?:пинай|пни|пинк[аи]?|пинок|пендел\p{L}*|подтолкни|заставь)(?!\p{L})/u

/** «а что писать», «напиши ты»: просят слова для письма, а не позвать потом */
const WORDS = /^(?:(?:а|ну|и|так|ладно)\s+)*(?:(?:что|чо|че|как)\s+(?:(?:мне|им|ему|ей|туда|вообще|там)\s+)*(?:на)?писать|напиши\s+(?:ты|за\s+меня|сам|что|текст|ему|ей|им))/u
/** пропала работа, а не сломался компьютер: чинить уже нечего */
const LOST_WORK = /(?<!\p{L})(?:стер(?:ло|ла|лось|лась|лся)?|пропал[аио]?|не\s+сохранил\p{L}*|слетел[аио]?|удалил\p{L}*|потерял\p{L}*)(?!\p{L}).{0,30}(?:работ|документ|файл|текст|отчет|диплом|курсов|реферат|час|правк|данн)|(?:работ|документ|файл|текст|отчет|диплом|курсов|реферат|правк|данн)\p{L}*\s+(?:пропал|стер|не\s+сохранил|слетел)/u
const LAG = /(?<!\p{L})(?:лага\p{L}*|тормоз\p{L}*|греется|глючит|подвисает)(?!\p{L})/u
const FAIL = /(?<!\p{L})(?:завалил\p{L}*|провалил\p{L}*|не\s+сдал\p{L}*|экзамен\p{L}*|зачет\p{L}*|сесси\p{L}*|пересдач\p{L}*|не\s+поступил\p{L}*)(?!\p{L})/u
const DEATH = /умер\p{L}*|смерт\p{L}*|погиб\p{L}*|похорон\p{L}*|не\s+стало|развод\p{L}*|развел\p{L}*|бросил\p{L}*|ушел\s+от|ушла\s+от|уволил\p{L}*|рак(?!\p{L})|онколог\p{L}*|выкидыш|(?:год\p{L}*|лет|месяц\p{L}*|недел\p{L}*|день|дн[яе]й?)\s+(?:как|без)\s+(?:\p{L}+\s+)?(?:мам|пап|бабушк|дедушк|мужа|жены|брат|сестр|сын|доч|друг|подруг|отца|матери|его|ее)\p{L}*\s+нет(?!\p{L})/u
const PLANT = /(?<!\p{L})(?:цвет(?:ы|ок|ов|ка|очек)|растени\p{L}*|фикус\p{L}*|кактус\p{L}*|рассад\p{L}*)(?!\p{L})/u

/**
 * Что узналось раньше срока и мимо: «всегда опаздываю» — не «опаздываю прямо сейчас», «пинай меня» и «а что писать» — не
 * просьба позвать потом, «стёрло два часа работы» — не про ремонт компьютера, «вдруг уже умер» — о фикусе
 */
function missed(k: Talk, grave: ScriptedReply): boolean {
  const { p, said, t } = k
  if (grave.startStep) return false
  if (grave.remind) return (KICK.test(p) && !timeIn(said).length) || WORDS.test(p)
  // «на даче интернета нет, будет работать?»: спрашивают обо мне, а не просят чинить роутер
  if (/интернет|(?<!\p{L})сет[ьи]|вайфа|связ[ьи]/u.test(p) && /(?<!\p{L})(?:будет|будешь|работаешь|работает\s+ли|сможешь)(?!\p{L})/u.test(p) && /\?/.test(said)) return true
  // «списали 299 рублей, это вы?»
  if (/(?<!\p{L})это\s+(?:вы|ты|от\s+вас)(?!\p{L})/u.test(p)) return true
  if (/опазд/u.test(p) && HABIT.test(p)) return true
  if (LOST_WORK.test(p)) return true
  // «утонула в рилсах» — залипла, а не беда
  if (/утону\p{L}*\s+в\s+(?:рилс|тикток|лент|ютуб|шортс|телефон|сериал|инст|игр|соцсет|мем)/u.test(p)) return true
  // спина не болит, а затекла: тут встать и пройтись, а не лежать с грелкой
  if (onlyStiff(p) && /(?<!\p{L})(?:спин|шея|шею|шее|плеч|поясниц)/u.test(p)) return true
  if (LAG.test(p) && !/ноут|комп|стираль|машин/u.test(p)) return true
  // «завалил экзамен, всё зря»: это неудача, а не утрата, и для неё есть свой ответ
  if (mournsIn(said) && !DEATH.test(p) && FAIL.test(p)) return true
  // «разобрал полку, спина отваливается» посреди дела — просто устал, а не приступ
  if ((t.deal || t.card) && /спин\p{L}*\s+отвалива/u.test(p)) return true
  return words(p).length <= 5 && mournsIn(said) && !PLANT.test(p) && PLANT.test(plain(`${t.about} ${t.deal?.title ?? ''}`))
}

/**
 * Пороги карточек — по тому же замеру, что и веса поиска: ниже WEAK карточка чаще чужая, выше SURE почти всегда своя.
 * Между ними карточке верят, если соседи по списку из той же темы
 */
const SURE = 0.72
const GOOD = 0.58
const WEAK = 0.44
/** ниже GOOD: верна примерно каждая третья или вторая. Ответить лучше, чем «не понял», но честно оставить дверь открытой */
const MAYBE = 0.4
/** насколько фраза больше похожа на вопрос из карточек, чем на дело: у 220 настоящих дел меньше нуля две, у вопросов — почти все */
const TALE = -0.5
/** ниже этого настоящие дела почти не опускаются: из 220 просьб — две */
const SURELY = 2.5
const HURTS = /(?<!\p{L})(?:стыдно|обидно|страшно|тошно|больно|боюсь|бесит|бесят|ненавижу|задолбал\p{L}*|достал\p{L}*|надоел\p{L}*)(?!\p{L})/u
const FAR = -2.5

/** ответ и так начинается с сочувствия: оговорка перед ним лишняя */
const KIND_WORD = /^(?:мне\s+жаль|ох|ой|понимаю|слышу|это\s+(?:правда|больно|обидно|тяжело)|тяжело|обидно|конечно|можно|бывает)(?!\p{L})/iu
function perhaps(k: Talk, f: Found): Reply {
  const out = takeCard(k, f.card)
  if (f.score >= GOOD || KIND_WORD.test(out.text)) return out
  return { ...out, text: `${k.pick('maybe', ['Поправь, если я не о том.', 'Может, я не о том, но вдруг пригодится.'])} ${out.text}` }
}

/** Тема фразы: чья карточка чаще всех среди похожих */
export function themeIn(list: readonly Found[]): { theme: string; share: number } | null {
  const top = list.slice(0, 10).filter((f) => f.score >= list[0].score * 0.55)
  const sums = new Map<string, number>()
  let all = 0
  for (const f of top) {
    const w = f.score ** 2
    all += w
    const theme = themeOf(f.card)
    if (theme) sums.set(theme, (sums.get(theme) ?? 0) + w)
  }
  const best = [...sums].sort((a, b) => b[1] - a[1])[0]
  return best ? { theme: best[0], share: best[1] / all } : null
}

function moodReply(k: Talk): Reply | null {
  const mood = moodIn(k.said)
  if (!mood) return null
  const lines: Record<string, readonly string[]> = {
    tired: ['Слышу, *силы кончились*. Отдых сейчас и есть дело: вода, лечь, десять минут без экрана. Потом решим, нужно ли что-то ещё.', 'Устать можно и без причины. Сделай *одну* добрую вещь для тела: попей, умойся или ляг. Я посторожу дела.'],
    scared: ['Страшно, *слышу*. Длинный выдох, раза три, медленнее, чем хочется. Потом назови, что именно пугает, одним словом.', 'Я рядом. Поставь ноги на пол и выдохни *длинно*. Страх любит туман, поэтому назови его словами: чего боимся?'],
    sad: ['Грустно, и не надо это *чинить* сию минуту. Можно просто посидеть. Хочешь, расскажи, что случилось, а я послушаю.', 'Слышу тебя. Сегодня можно ничего не *доказывать*. От чего грустно, знаешь или просто накрыло?'],
    loss: ['Это правда тяжело. Дела *подождут*, я посижу рядом.'],
  }
  return { text: k.pick(`mood-${mood}`, lines[mood] ?? lines.sad), kind: 'feel', key: `mood-${mood}` }
}

const AGREES = /^(?:(?:ну|ладно|ок|окей|хорошо|давай|так|все|всё|да|уговорил\p{L}*)\s+)+(?:\p{L}+\s+){0,2}(?:вый[дт]у|пойду|схожу|съезжу|сбегаю|побегу|сделаю|начну|встану|напишу|куплю|поеду|лягу|запишусь|позвоню|займусь|соберусь|оставлю|выкину|выброшу|отдам|помою|уберу|возьму|открою|попробую|сяду|закажу|приготовлю)(?!\p{L})/u
/** срок, а не предмет: «через неделю», «в 9 утра», «к пятнице», «завтра» */
const DUE = /^(?:(?:через|до|к|ко|в|во|на|уже|только|где-то|срок)\s+)*(?:завтра|послезавтра|сегодня|утром|вечером|днем|ночью|выходные|недел\p{L}*|месяц\p{L}*|понедельник\p{L}*|вторник\p{L}*|сред[ауеы]|четверг\p{L}*|пятниц\p{L}*|суббот\p{L}*|воскресень\p{L}*|\d{1,2}(?:\s+(?:утра|вечера|дня|ночи|час\p{L}*|дн\p{L}*|числ\p{L}*|январ\p{L}*|феврал\p{L}*|март\p{L}*|апрел\p{L}*|ма[йя]|июн\p{L}*|июл\p{L}*|август\p{L}*|сентябр\p{L}*|октябр\p{L}*|ноябр\p{L}*|декабр\p{L}*|недел\p{L}*|месяц\p{L}*))?|(?:час|два|три|четыре|пять|пару|полгода|полчаса)(?:\s+(?:час\p{L}*|дн\p{L}*|недел\p{L}*|месяц\p{L}*))?)$/u

/**
 * Посреди дела не узналось ничего. Вопрос: честно «не скажу» и кто скажет. Рассказ: повторить его слова, чтобы было
 * видно, что услышано, и дать выбор. Шаблона «учту, держимся за шаг» здесь нет: он не подошёл ни разу из 27
 */
function aloudInside(k: Talk): Reply {
  const { said, pick, t } = k
  const s = stepAt(t.deal!, t.at)
  // «а если спросят, почему уходишь» у дела «собеседование»: своя страница темы
  const own = onAdvice(k, true)
  if (own) return { text: own.text, kind: 'step', key: own.key }
  if (k.h.asks) return { text: dunno(k) ?? pick('in-ask', ['Наверняка *не скажу*, а гадать не буду. Запиши вопрос одной строкой и спроси у того, кто это уже делал.', 'Вот тут *не знаю*. Это можно узнать за минуту в поиске, а дело я подержу.']), kind: 'step', key: 'lost' }
  // «ладно выйду», «ну пойду», «хорошо, позвоню»: согласие, сказанное самим действием
  if (AGREES.test(k.p)) return { text: pick('go', [`*Поехали*. Сейчас только это: ${stepWords(s.text)}. Я рядом.`, `*Лапу*! Начинай: ${stepWords(s.text)}. Остальное не твоя забота.`]), kind: 'step', key: 'go' }
  // «по экономике», «через неделю», «ромашки»: подробность к делу, переспрашивать не о чем
  const detail = k.p.replace(/^(?:ну|а|да|ещё|еще|это|там|и|вот)\s+/u, '')
  const n = detail.split(' ').length
  if (n <= 4 && !/(?<!\p{L})(?:не|нет|без|есть|только|уже|ещё|еще|как|что)(?!\p{L})/u.test(detail) && !words(detail).some(isPast)) {
    const shown = said.trim().replace(/[\s.,!…]+$/u, '').replace(/^(?:ну|а|да|и|вот)\s+/iu, '')
    const then = t.deal!.steps[t.at + 1]
    if (then && n <= 3 && !/\d|^(?:в|на|до|к|по|через|с|со|за|от|из|для|у|без)\s/u.test(detail) && !DUE.test(detail) && /^(?:определить|выбрать|придумать|решить|записать\s+(?:тему|одн\S+|двумя|тремя|какой|какая|какую|какое))(?!\p{L})/u.test(plain(s.text)) && !/(?<!\p{L})(?:живу|работаю|я|мне|у)(?!\p{L})|(?:аю|яю|ую|ешь|ишь)(?!\p{L})/u.test(detail)) {
      t.at++
      return { text: `*${cap(shown)}*, отлично, одно уже решено. Дальше: ${stepWords(then.text)}.`, kind: 'step', key: 'chosen' }
    }
    if (DUE.test(detail)) return { text: pick('due', [`*${cap(shown)}*, запомнил. Успеваем, если начать с малого: ${stepWords(s.text)}.`, `Ага, *${small(shown)}*. Тогда сейчас только первый кусочек: ${stepWords(s.text)}.`]), kind: 'step', key: 'detail' }
    return { text: pick('detail', [`*${cap(shown)}*, понял. Начало то же самое: ${stepWords(s.text)}.`, `Учёл: *${small(shown)}*. И сразу за дело: ${stepWords(s.text)}.`]), kind: 'step', key: 'detail' }
  }
  return { text: `${echo(said)} ${pick('in-say', [`Это меняет дело или идём, как шли: ${stepWords(s.text)}?`, 'Сделать шаг поменьше, взять паузу или идём дальше?'])}`, kind: 'step', key: 'lost' }
}

/** Ничего не узналось: честно и с одним вопросом, а не «готов к старту» */
/** чужой ответ на умножение — обычно соседняя строка таблицы: 54 — это 6 × 9 */
function madeOf(n: number): string {
  for (let a = 9; a > 1; a--) if (n % a === 0 && n / a >= a && n / a <= 9) return ` А ${n} это ${a} × ${n / a}.`
  return ' Проверь по частям, так виднее.'
}

function lost(k: Talk): Reply {
  const { p, said, pick, t } = k
  if (t.deal) return aloudInside(k)
  // честно и его же словами: видно, что вопрос услышан, а выдумки нет
  const own = words(k.h.p).length <= 9 && k.h.p.length <= 70 ? `«${cap(k.h.p.replace(/[?!.]+$/u, '').replace(/\s*\n\s*/gu, ', '))}?» ` : ''
  if (aboutWorld(said)) return { text: own + pick('world', ['Этого *не знаю*, а сочинять не буду. Вставь те же слова в поиск, минуты хватит, а потом расскажи мне.', 'Тут честно *не знаю*: без интернета у меня только своя полка. Поиск ответит за минуту.']), kind: 'unknown', key: 'lost' }
  if (isQuestion(said) || k.h.asks) {
    // «как подать на вычет»: ответа нет, а разложить на шаги можно
    const how = dealsIn(p.replace(/^.*?(?<!\p{L})(?:что\s+делать\s+(?:если|когда|с)|как|где|когда|можно\s+ли|надо\s+ли|стоит\s+ли)\s+(?:мне\s+|правильно\s+|лучше\s+|быстро\s+|можно\s+)*/u, ''))[0]
    if (how && how.steps.length > 1) {
      t.offer = how
      return { text: `${own}Точно *не скажу*, а гадать не буду. Могу разложить на маленькие шаги, их тут ${how.steps.length}. Разложить?`, kind: 'unknown', key: 'lost' }
    }
    return { text: own + pick('ask', ['Точно *не скажу*, а гадать не буду. Спроси того, кто это уже делал, одной строкой. А начать с маленького помогу.', 'Наверняка *не знаю*. Могу помочь по-другому: разложить на шаги или просто подумать вслух вместе. Что лучше?']), kind: 'unknown', key: 'lost' }
  }
  // три беды подряд — вытащить одну; одна длинная мысль — честно попросить короче, а не «много всего сразу»
  const parts = said.split(/[.!?;\n]+|,\s+|\s(?:а|но)\s/u).filter((x) => x.trim().split(/\s+/).length > 2).length
  if (words(p).length > 12 && parts > 3) return { text: pick('long', ['Много всего сразу, *слышу*. Что из этого давит сильнее? Скажи одной строкой, с неё и начнём.', 'Читаю и киваю. Давай вытащим *одно*: что из этого мешает больше всего сегодня?']), kind: 'unknown', key: 'lost' }
  if (words(p).length > 12) return { text: pick('long-one', ['*Слышу* тебя. Что сейчас нужнее: совет, маленький шаг или просто побыть рядом?', 'Кажется, *понимаю не всё*. Скажи то же самое одной короткой строкой, и я попробую ещё раз.']), kind: 'unknown', key: 'lost' }
  return { text: pick('lost', [`${echo(said)} Хочется просто рассказать или с этим надо что-то сделать?`, `${echo(said)} Тут помочь делом, ответить на вопрос или просто побыть рядом?`]), kind: 'unknown', key: 'lost' }
}

/** «чай или кофе», «кино или прогулка»: две вещи и больше ничего. «СДВГ это болезнь или характер» — вопрос, монетка тут ни при чём */
const EITHER = /^(?:(?:а|ну|кот\p{L}*)\s+)*\p{L}+(?:\s+\p{L}+)?\s+или\s+\p{L}+(?:\s+\p{L}+)?[\s?!.]*$/u
const ABOUT_LIFE = /(?<!\p{L})(?:это|я|ты|мне|нет|не|правда|просто|лень|болезнь|норм\p{L}*|сдвг|устал\p{L}*|депресс\p{L}*|враг|плохо|хорошо|можно|надо|поздно)(?!\p{L})/u
/** дело просят сделать, а не рассказывают о нём: «сегодня нашла», «не могу выбрать» сюда не относятся */
const WANTS = /(?<!\p{L})(?:надо|нужно|пора|должен|должна|хочу|помоги|мне\s+бы|придется|собираюсь|обещал\p{L}*)(?!\p{L})/u
/** жалоба: «не могу читать книги», «никак не разберу ёлку», «ненавижу понедельник» */
const GRIPE = /(?<!\p{L})(?:не|никак|ненавижу|боюсь|лень|надоел\p{L}*)(?!\p{L})/u
/** просьба о деле названа первым словом */
const ASKS_DEED = /^(?:(?:мне|я|ну|так|а|и|очень|срочно|кот\p{L}*)\s+)*(?:надо|нужно|пора|хочу|помоги\p{L}*|давай|собираюсь|заставь|заставить|план)(?!\p{L})/u
/** «презентация на завтра», «дедлайн через час»: срок назван, значит, дело настоящее */
const BY_TIME = /(?<!\p{L})(?:завтра|сегодня|через|послезавтра|вечером|утром|понедельник\p{L}*)(?!\p{L})/u
/** «не могу сесть за …», «никак не возьмусь за …», «не могу заставить себя …» */
const TO_WRITE = /^.*?(?<!\p{L})(?:начать|начну|сесть\s+за|взяться\s+за|засесть\s+за|приступить\s+к)\s+(?=(?:письм|сообщени|отзыв|пост(?!\p{L}{3})|стать|текст|резюме|эссе|сочинени|рассказ|сценари))/u
const STUCK_ON = /(?<!\p{L})(?:не\s+могу|никак\s+не)\s+(?:никак\s+|себя\s+)?(?:сесть|взяться|возьмусь|начать|начну|приступить|приступлю|заставить(?:\s+себя)?|засесть|сяду)(?!\p{L})\s+\p{L}/u
/** дело, названное после «не могу начать» */
function stuckOn(k: Talk): Deal | undefined {
  const named = k.deals().filter((d) => d.from !== 'general')
  if (named.length === 1) return named[0]
  // «не могу начать письмо клиенту»: письмо пишут
  const paper = named.length ? k.p : k.p.replace(TO_WRITE, 'написать ')
  return paper !== k.p ? dealsIn(paper)[0] : undefined
}
/** «открыть файл», «достать тетрадь» — первый шаг того же дела, а не другое дело */
const A_STEP = /^(?:открыть|включить|достать|взять|найти|встать|подойти|вылезти|выйти|лечь)(?!\p{L})/u
/** названо другое дело, а не то же самое или его кусок: «не могу начать мыть» у посуды, «взяться за уборку» у «Убраться дома» — о том же */
function isOther(named: Deal, now: Deal | null): boolean {
  const title = plain(named.title)
  const things = gist(words(title).filter((w) => !isInfinitive(w)).join(' '))
  if (!things.length || A_STEP.test(title)) return false
  if (!now) return true
  const here = new Set(gist([now.title, ...now.steps.map((s) => s.text)].join(' ')))
  const first = new Set(gist(now.steps[0]?.text ?? ''))
  return !things.some((g) => here.has(g)) && gist(named.steps[0]?.text ?? '').filter((g) => first.has(g)).length < 2
}
const WHY_FIRST = /^(?:(?:а|и|ну|вот|кот\p{L}*)\s+)*(?:почему|зачем|отчего)(?!\p{L})/u
/** так называют новое дело посреди другого */
const NEW_DEAL = /(?<!\p{L})(?:ещ[её]|надо|нужно|пора|стоп|забыл\p{L}*|сначала|вообще|лучше|теперь|давай|потом|должен|должна|придется|хочу|разбей|раздроби|разломай|помоги|а\s+если\s+я)(?!\p{L})|^(?:(?:а|и|ну|так|ладно)\s+)*\p{L}{3,}(?:ть|ти|чь)(?:ся)?(?!\p{L})/u

/** Один ход разговора: меняет нить и отвечает */
export function step(t: Thread, saidRaw: string, ask: Ask, live = false): Reply {
  const said = (fromTranslit(saidRaw) ?? saidRaw).trim()
  const p = plain(said)
  t.turn++
  const seed = hash(`${Math.floor(ask.now / 86_400_000)}|${t.turn}|${p}`)
  const pick: Talk['pick'] = (key, list) => {
    const i = key in t.said ? (t.said[key] + 1) % list.length : Math.floor(seed * list.length) % list.length
    t.said[key] = i
    return list[i]
  }
  const now = talk(t, ask, said, p, pick, seed, live)
  if (live) catchUp(now)
  const bot = ask.where?.place === 'bot' ? 'here' : ask.where?.place === 'tg' || ask.where?.calls === true
  const before = { hint: t.hint, did: t.did, guess: t.guess }
  let out = answer(now, bot)
  // «ладно, поболтаем», «спасибо отправила», «а теперь ванная»: смысл после разгона
  const rest = out.key === 'lost' || out.key === 'listen' ? unfilled(said) : null
  if (rest) {
    Object.assign(t, before)
    const again = answer(talk(t, ask, rest, plain(rest), pick, seed, live), bot)
    if (again.key !== 'lost' && again.key !== 'listen') out = again
  }
  // речь ещё о беде или боли, а ответ — обычный совет от одного слова или «не понял»: остаться рядом честнее
  if (tooSoon(now, out)) out = stay(now) ?? out
  if (out.key && SORE.test(out.key)) t.hot = { kind: 'body', key: out.key.slice(4), at: t.turn }
  // слово в слово то же, что минуту назад, живой собеседник не говорит
  if (live && out.kind !== 'care' && out.kind !== 'urgent' && cap(out.text) === cap(t.lastCat)) {
    out = another(now) ?? { ...out, text: pick('same', ['Ответ у меня *тот же*, честно. Если я не о том, скажи иначе, хоть двумя словами.', 'Тут я бы *повторил* то же самое. Что изменилось с прошлой минуты?']), key: 'same' }
  }
  spoke(t, out.text)
  // «поругался с девушкой» — «сам виноват» — «написать ей?»: тема та же, пока речь о ней
  if ((out.kind === 'feel' || out.kind === 'urgent') && !t.deal && !t.card) t.about = t.lastKind === 'feel' || t.lastKind === 'urgent' ? words(`${t.about} ${said}`).slice(-14).join(' ') : said
  t.lastKind = out.kind
  t.lastKey = out.key ?? null
  t.prev = said
  return out
}
/** слова-разгон в начале: «ну допустим», «ладно», «короче», «а теперь» */
const RUNUP = /^(?:(?:ну|и|а|да|но|ок|окей|ладно|хорошо|короче|допустим|теперь|тогда|спасибо|спс|понял|поняла|понятно|ясно|слушай|кстати|в\s+общем|кот|котик|блин|так)(?![\p{L}-])[\s,.!]*)+/iu
/** «…объясни как для пятого класса», «…только простыми словами»: просьба о тоне, к вопросу не относится */
const TONE = /[\s,.]*(?<!\p{L})(?:(?:только|и|а)\s+)?(?:(?:объясни|расскажи|скажи|ответь)\p{L}*\s+)?(?:как\s+)?(?:для\s+(?:\d+|\p{L}+)(?:го)?\s+класса|для\s+(?:чайник\p{L}*|реб[её]нка|детей|тупых)|(?:реб[её]нку|пятикласснику|маленьк\p{L}*)|(?:по\s?)?прост(?:ыми\s+словами|ому)|своими\s+словами|вкратце|коротко)[\s.!?]*$/iu
function unfilled(said: string): string | null {
  const rest = said.replace(RUNUP, '').replace(TONE, '')
  return rest !== said && words(rest).length > 0 ? rest : null
}

function spoke(t: Thread, text: string) {
  t.lastCat = text
  t.told = [...t.told.slice(-9), cap(text)]
}

/** Шаги человек отмечает и в Фокусе. Там ушли дальше — и разговор дальше; а «сделал» о только что отмеченном шаге его не проскочит */
function catchUp(k: Talk) {
  const { t } = k
  const at = t.deal ? placeOf(k.ask, t.deal) : null
  if (at !== null && at > t.at) t.at = saysDone(k) ? at - 1 : at
}

/** пояснение в скобках — шутка или оговорка: «кот мешает (настоящий, не ты)» */
const aloud = (said: string) => {
  const out = said.replace(/\([^)]*\)/gu, ' ').trim()
  return words(out).length >= 2 ? out : said
}

/** поиск карточек и дел дорогой, а спрашивают о них в разных местах: считаем один раз на фразу */
/** «сделать три дела: …», «успеть кучу всего» — это про список, а не строка в нём */
const HEADING = /:|(?<!\p{L})(?:дел(?:а|о)?|задач\p{L}*|вещ(?:ей|и)|всего|всё|все)\s*$/u
/** «сдать анализы, оплатить кружок и записать машину на ТО»: названо в одном ряду — терять нельзя, даже если план у дела общий */
const listed = (all: readonly Deal[], real: Deal[]): Deal[] => (real.length > 1 && all.length <= real.length + 3 ? all.filter((d) => real.includes(d) || (startsWithVerb(d.title) && words(d.title).length > 1 && !HEADING.test(plain(d.title)))) : real)

function talk(t: Thread, ask: Ask, said: string, p: string, pick: Talk['pick'], luck: number, live: boolean): Talk {
  let close: Found[] | null = null
  let fused: Fused | null = null
  let deals: Deal[] | null = null
  const h = heard(said)
  const near = () => (close ??= search(aloud(said)))
  const both = (): Fused => {
    if (fused) return fused
    fused = fuse(shelfOfAll().all, near(), sift(near(), h, said), h, aloud(said))
    // «что подарить папе на 60? говорит, ничего не надо…»: целиком не узналось, а вопрос стоит отдельной фразой
    if ((fused.list[0]?.score ?? 0) < GOOD) {
      for (const x of said.match(/[^.?!\n]+\?/gu) ?? []) {
        if (words(plain(x)).length < 3 || x.length > said.length * 0.9) continue
        const at = heard(x)
        const only = search(x)
        const one = fuse(shelfOfAll().all, only, sift(only, at, x), at, x)
        if ((one.list[0]?.score ?? 0) >= SURE) return (fused = one)
      }
    }
    return fused
  }
  return { t, ask, said, p, pick, luck, live, h, close: near, found: () => both().list, dealish: () => both().deal, deals: () => (deals ??= dealsIn(begun(said) ?? said)) }
}

/**
 * Точный ответ: справочник (facts.ts) или карточка с ключами. Отдаёт не сам ответ, а «ответить»: до него ещё должны
 * высказаться беда и просьба позвать
 */
/** названо само приложение: «как добавить подругу, чтоб вместе сидеть в фокусе» */
const HERE = /(?<!\p{L})(?:в\s+фокусе|фокуса?(?!\p{L})|в\s+приложени|на\s+остров|в\s+делах|на\s+доме|в\s+боте|боту?(?!\p{L})|телеграм|напарник|таймер|кот[уа]?(?!\p{L}))/u
/** у вопросов о приложении перевес дела −6 и ниже: «как поставить таймер», «как удалить дело» */
const ABOUT_APP = -4
const AFTER_HOW = /^.*?(?<!\p{L})как\s+(?:мне\s+|правильно\s+|лучше\s+|быстро\s+)?/u

/** «объясни косинус. 9 класс»: просьба объяснить и без вопросительного знака вопрос */
const EXPLAIN = /^(?:(?:а|ну|кот\p{L}*|пожалуйста)\s+)*(?:объясни\p{L}*|поясни\p{L}*|растолкуй|расскажи,?\s+что\s+такое|напомни,?\s+что\s+такое|что\s+такое|кто\s+так(?:ой|ая|ие))\s/u

function exactly(k: Talk): (() => Reply) | null {
  const whole = exact(k, k.h)
  if (whole) return whole
  // «сколько кошки спят в день? мой вообще не просыпается»: вопрос стоит отдельной фразой, рядом рассказ
  const list = k.said.match(/[^.?!\n]+[.?!]*/gu) ?? []
  if (list.length < 2 || k.t.deal) return null
  for (const x of list) {
    const one = (/\?\s*$/.test(x) && words(plain(x)).length > 2) || EXPLAIN.test(plain(x)) ? exact(k, heard(x)) : null
    if (one) return one
  }
  return null
}

/** «у меня прокрастинация»: это о себе, а не «что такое прокрастинация» */
const OF_MINE = /^(?:(?:ну|а|и|просто)\s+)*(?:у\s+(?:меня|нас|него|нее|неё|мужа|жены|сына|дочери|мамы|папы)|мне|меня|мой|моя|моё)\s/u

function exact(k: Talk, h: Heard): (() => Reply) | null {
  // посреди дела справка — только на настоящий вопрос: «это реально за ночь» — не «почему бывает ночь»
  const loud = !(k.t.deal || k.t.card) || h.ask !== null || /\?\s*$/.test(k.said)
  const fact = loud && !(h.ask === null && OF_MINE.test(h.p)) ? factOf(h, h === k.h ? k.p : h.p) : null
  if (fact) return () => takeFact(k, fact.text)
  const { keyed, keys } = shelfOfAll()
  const hit = match(keys, h)
  if (!hit) return null
  const card = keyed[hit.row]
  // «давно не был» посреди записи к врачу — о враче, а не о коте
  if (k.t.deal && card.id === 'nam-dolgo-ne-bylo') return null
  // признаки сошлись не все, а по смыслу это явно другой вопрос: «почему я забываю слово, которое хотел сказать» — не «скажи слово»
  if (h === k.h && hit.left.length > 1 && !k.t.deal && k.found()[0]?.score >= 0.8 && k.found()[0].card !== card && !k.found()[0].card.part) return null
  // слово в слово вопрос другой карточки: у неё ответ точнее, чем у признаков
  if (k.close()[0]?.score >= 0.985 && k.close()[0].card !== card && k.found()[0]?.card === k.close()[0].card) return null
  // «где закрыть кредит», «продлить страховку»: лишнее слово — предмет из жизни, значит, речь не о приложении
  if (card.part === 'app' && hit.left.length && k.deals().some((d) => d.from !== 'general' && d.from !== 'simple')) return null
  // «как поставить пароль на телефон»: вопрос о телефоне, а не о приложении; смысл видит в нём дело
  if (card.part === 'app' && k.dealish() > ABOUT_APP && !HERE.test(k.p) && dealsIn(k.p.replace(AFTER_HOW, '')).some((d) => d.from === 'base')) return null
  return () => takeCard(k, card)
}

const BYE_ALONE = /^(?:(?:ну|ладно|все|всё|ок|окей)[\s,]+)*(?:пока(?:[\s-]+пока)?|до\s+(?:завтра|встречи|свидания|скорого)|спокойной(?:\s+ночи)?|(?:добрых|сладких)\s+снов|бай|чао|увидимся)(?:\s+(?:кот\p{L}*|друг|бро|всем))?[\s!.)]*$/u

function answer(k: Talk, bot: boolean | 'here'): Reply {
  const { t, ask, said, p, pick } = k
  const ward = inHospital(k)
  if (ward) return ward
  // беда, срочное, горе, лекарства, «напомни»: раньше любой нити и любого совпадения слов
  const care = careOf(said) ?? (struck(p) ? careByKey('harm') : null)
  if (care) {
    careHot(t, care.key)
    return { text: care.line, kind: 'care', care: care.key }
  }
  // угроза, разбитая на две реплики («не хочу» / «жить»)
  const split = k.live ? helpNow(said, ask.turns.findLast((x) => x.who === 'user')?.text) : null
  if (split) {
    careHot(t, split.key)
    return { text: split.line, kind: 'care', care: split.key }
  }
  // «боль сильная», «не буду звонить»: слова о том, что только что случилось
  const memory = goodMemory(k)
  if (memory) return memory
  const still = after(k)
  if (still) return still
  const name = named(k)
  if (name) return name
  // точный вопрос к знаниям — раньше слов-команд: «напомни теорему Пифагора» не просьба позвать, «кто первый космонавт» не болтовня
  const exact = exactly(k)
  let now: UrgentPlan | null = null
  const grave = gravely(said, bot, (x) => (now = urgentPlan(x)))
  // «дед умер, а я ни разу не заплакал, это нормально?»: вопрос о горе, и ответ на него есть
  if (grave && !grave.remind && exact && mournsIn(said) && /не\s+(?:\p{L}+\s+)?(?:плач|плака|заплак|чувству)|(?:сказать|объяснить|рассказать)\s+(?:\p{L}+\s+){0,3}(?:ребенк|дет[яе]|сын|доч|внук|внучк)/u.test(p)) return exact()
  // «поругались с дочкой, дверью хлопнула»: не утрата, а ссора, и о ней есть что сказать
  const known = grave && !grave.remind && mournsIn(said) && !DEATH.test(p) && !missed(k, grave) ? k.found()[0] : undefined
  if (known && known.score >= 0.75 && !known.card.part) return takeCard(k, known.card)
  if (grave && !grave.remind && mournsIn(said) && !missed(k, grave)) {
    // «жена умерла весной, стирала она. Подскажите, как постирать рубашки»: человек пришёл с вопросом, на него и отвечаем
    const asked = (said.match(/[^.?!\n]+[.?!]*/gu) ?? []).map((x) => x.trim()).filter((x) => words(plain(x)).length > 2 && !mournsIn(x) && (/\?$/.test(x) || /^(?:подскаж|скажи|как|где|сколько|помоги|научи|объясни)/iu.test(x))).at(-1)
    if (asked && asked.length < said.length * 0.8) {
      const own = answer(talk(t, ask, asked, plain(asked), pick, k.luck, k.live), bot)
      // похожая карточка рядом с горем недопустима («кот умер, как сказать ребёнку» — не дроби): только план самого дела
      if (own.kind === 'deal') return { ...own, text: `Мне очень жаль. ${own.text}` }
    }
  }
  if (grave && !grave.startStep && !grave.remind && mournsIn(said) && !missed(k, grave)) {
    // «уволили, надо резюме, а руки опускаются»: сначала посочувствовать, потом показать самый маленький вход
    const need = k.deals().filter((d) => d.from !== 'general')
    if (need.length === 1 && (MUST.test(p) || /(?<!\p{L})(?:как|подскаж\p{L}*|научи\p{L}*|объясни\p{L}*)\s/u.test(p))) {
      takeDeal(k, need[0])
      return { text: `Мне жаль, это правда *тяжело*. Если есть хоть капля сил, вот самое маленькое: ${stepWords(stepAt(need[0]).text)}. Не сейчас, так позже, я подожду.`, kind: 'deal', ...startCard(need[0]) }
    }
  }
  if (grave && !missed(k, grave) && !(exact && grave.remind && !timeIn(said).length)) {
    if (now && grave.text.startsWith('Я рядом. Идём')) takeUrgent(k, now)
    else if (!grave.remind && mournsIn(said)) careHot(t, mournKey(p))
    return { text: grave.text, kind: grave.remind ? 'remind' : 'urgent', ...(grave.startStep ? { startStep: grave.startStep, minutes: grave.minutes, deal: grave.deal } : {}) }
  }

  // «запомни, что…», «меня зовут…», «забудь про…»
  const kept = keep(k)
  if (kept) return kept
  const put = putAway(k)
  if (put) return put

  // игра, которую начали раньше
  if (t.game) {
    const move = cityMove(said, t.game, k.luck)
    t.game = move?.game ?? null
    if (move) return reply(move.text, 'game')
  }
  const guess = solved(said, t.lastCat)
  if (guess) return reply(guess, 'game')
  // пример, уравнение и день недели от слов человека: запись точная, со словами её не спутать
  const school = sums(said)
  if (school) return reply(school, 'count')
  const when = calendar(said, { now: ask.now, tz: ask.tz })
  if (when) return reply(when, 'date')
  // «ура, получилось» посреди дела — сделанный шаг, а не просто радость
  // «не помогло», «а дальше?» — о том, что уже начато, даже если для этих слов есть и своя карточка
  // «сколько варить яйца» — «а перепелиные»: вопрос прежний, предмет новый
  const again = askedAgain(k, (q, added, old) => {
    const h = heard(q)
    // новое слово учтено, и от прежнего вопроса что-то осталось: «а до москвы» после «сколько лететь до сочи» — не история Москвы
    const good = (left: readonly string[]) => !left.some((w) => added.includes(w)) && old.some((w) => w.length > 3 && !/^(?:сколько|как(?:ой|ая|ое|ие|ого|ую)|когда|почему|зачем|которы\p{L}+|откуда|куда)$/u.test(w) && !left.includes(w))
    const fact = factOf(h, h.p)
    if (fact && good(fact.left)) return takeFact(k, fact.text)
    const { keyed, keys } = shelfOfAll()
    const hit = match(keys, h)
    if (hit && good(hit.left) && keyed[hit.row] !== t.card) return takeCard(k, keyed[hit.row])
    const city = /столиц/u.test(q) ? capital(`какая столица ${added.join(' ')}`) : null
    return city ? { ...reply(city, 'fact'), key: 'fact' } : null
  })
  if (again) return again
  if (exact && !saysDone(k) && !continues(k) && !heeds(k)) return exact()

  // привет — отдельно, остальное слушаем как обычно и здороваемся одним словом
  const hi = hello(said)
  if (hi) {
    const g = greet(hi.word, hi.rest, ask, pick)
    if (g) return g
    if (hi.rest) {
      const inner = answer(talk(t, ask, hi.rest, plain(hi.rest), pick, k.luck, k.live), bot)
      const word = /утр/u.test(hi.word) ? 'Доброе утро!' : /веч/u.test(hi.word) ? 'Добрый вечер!' : /здравствуйте/iu.test(hi.word) ? 'Здравствуйте!' : /здравств/iu.test(hi.word) ? 'Здравствуй!' : 'Привет!'
      return inner.kind === 'care' || inner.text.startsWith('Привет') ? inner : { ...inner, text: `${word} ${inner.text}` }
    }
  }

  // «рецепт блинов»: у базы есть порядок, как их готовить
  const dish = /^(?:(?:а|ну|дай|дайте|скинь|кинь|есть|нужен|какой|простой|быстрый|кот\p{L}*)\s+)*рецепт\p{L}*\s+(?:для\s+|простых\s+|вкусных\s+|быстрых\s+|домашних\s+)*(\p{L}[\p{L}\s-]{2,40})[\s?!.]*$/u.exec(p)?.[1]
  const cooked = dish && !t.deal ? dealsIn(`приготовить ${dish}`)[0] : undefined
  if (cooked?.from === 'base') return takeDeal(k, cooked)

  // просто «пока» и «до завтра» — прощание, о чём бы ни говорили до этого
  if (BYE_ALONE.test(p)) {
    const by = bye(said, ask, pick)
    if (by) return by
  }

  if (sleeps(said)) return night(pick)
  const luck = luckFor(said, pick)
  if (luck) return luck

  const near = guessed(k)
  if (near) return near

  // «почему?» и «а мне хочется пиццу» после монетки
  if (t.lastKey === 'choice' && words(p).length <= 7) {
    if (/^(?:(?:а|ну|и)\s+)*(?:почему|зачем|с\s+чего)/u.test(p)) return { text: 'Честно? *Лапой* ткнул. Зато теперь видно, чего хочется: если от ответа стало грустно, бери второе.', kind: 'chat', key: 'choice' }
    if (/хочется|хочу|больше\s+нрав|лучше/u.test(p)) return { text: 'Вот и *ответ*, он был у тебя с самого начала. Бери и не оглядывайся.', kind: 'chat', key: 'chosen' }
  }
  // «семью восемь?» — «уверен?», «не, 54»: счёт кот не меняет, но показывает, откуда взялось чужое число
  const was = t.lastKind === 'count' ? /\*(\d+)\*/u.exec(t.lastCat)?.[1] : undefined
  if (was) {
    if (/^(?:(?:а|ну|ты|кот\p{L}*)\s+)*(?:точно|уверен\p{L}*|правда|серьезно|проверь|пересчитай|не\s+ошиб\p{L}*)(?:\s+(?:уверен\p{L}*|что\s+ли|еще\s+раз))?[\s?!.]*$/u.test(p)) return reply(`Уверен: *${was}*. Пересчитал ещё раз, сошлось.`, 'count')
    const mine = /^(?:(?:нет|не|неа|неправильно|неверно|а\s+не|разве\s+не|вроде|там|это|будет|же)[\s,]+)+(\d+)(?:\s+же|\s+вроде)?[\s?!.]*$/u.exec(p)?.[1]
    if (mine) return reply(mine === was ? `Да, *${was}*. Сошлось.` : `Всё-таки *${was}*.${madeOf(Number(mine))}`, 'count')
  }
  // «15 процентов от 4000» — «а 20?»
  const other = t.lastKind === 'count' || t.lastKind === 'unit' ? /^(?:(?:а|и|ну|если)\s+)*(\d+(?:[.,]\d+)?)\s*(?:%|процент\p{L}*)?[\s?!.]*$/u.exec(p) : null
  if (other) {
    const same = t.prev.replace(/\d+(?:[.,]\d+)?/u, other[1])
    const sum = count(same)?.text ?? units(same)
    if (sum) {
      const out = reply(sum, t.lastKind!)
      // «а 30?» дальше — снова о том же вопросе
      k.t.prev = same
      return { ...out, key: 'again' }
    }
  }
  // «сколько дней до 8 марта?» — «а до лета?», «какой это день?»
  if (t.lastKind === 'date' && words(p).length <= 6) {
    const day = /Это\s+будет\s+(\p{L}+)/u.exec(t.lastCat)
    if (day && /как(?:ой|ая)\s+(?:это\s+)?(?:будет\s+)?день/u.test(p)) return reply(`Это *${day[1]}*.`, 'date')
    if (/^(?:(?:а|и|ну)\s+)*до\s/u.test(p)) {
      const more = dates(`сколько дней ${p.replace(/^(?:(?:а|и|ну)\s+)*/u, '')}`, { now: ask.now, tz: ask.tz })
      if (more) return reply(more, 'date')
    }
  }

  // продолжение разговора: «а дальше?», «не помогло», «давай другое», «сделал», «передумал»
  // «умылся» — «и что теперь»: маленькое сделано, дела нет, а спрашивают, что дальше
  if (!t.deal && !t.card && /^feat/u.test(t.lastKey ?? '') && /^(?:(?:и|а|ну|так|ок|ладно|хорошо)\s+)*(?:что|че|чо|куда)\s+(?:теперь|дальше|потом|делать)(?:\s+(?:делать|теперь|дальше))?$/u.test(p)) {
    return { text: pick('after-feat', ['Теперь *ещё одно такое же маленькое*: стакан воды или окно настежь. А если ждёт дело, назови его, разломаем.', 'Можно и *остановиться*, уже не зря. Хочешь дальше, назови одно дело, покажу первый шаг.']), kind: 'chat', key: 'after-feat' }
  }
  const back = talkBack(k)
  if (back) return back
  // «не могу начать писать отчёт» посреди посуды или совета: названо другое дело. Берёмся за него, прежнее ждёт
  const turn = (t.deal || t.card) && STUCK_ON.test(p) ? stuckOn(k) : undefined
  if (turn && isOther(turn, t.deal)) {
    const had = t.deal
    const got = takeDeal(k, turn)
    return had ? { ...got, text: `${got.text} А «${small(had.title)}» я придержу.` } : got
  }
  const lies = pickUp(k)
  if (lies) return lies
  const more = follow(k) ?? whyHere(k)
  if (more) return more
  // разговор уже о чём-то, а дела кот не вёл: «я заболел» — «а на работу что написать»
  const it = !t.deal && t.turn > 1 && t.about && words(p).length <= 12 ? insideDeed(k, 1, false) : null
  if (it) {
    // «не хочу» — «а если только чашки»: дело только что сняли, а говорят о нём дальше. Оно снова на столе
    const last = t.shelf[0]
    if (last && (t.lastKey === 'no' || t.lastKey === 'drop')) {
      t.shelf = t.shelf.slice(1)
      t.deal = last.deal
      t.at = last.at
    }
    return it
  }

  const by = bye(said, ask, pick)
  if (by) return by
  const own = mine(k) ?? tiny(k)
  if (own) return own

  const sum = count(said)
  if (sum) return reply(sum.text, 'count')
  const there = elsewhere(said, { now: ask.now, tz: ask.tz })
  if (there) return reply(there, 'date')
  const day = dates(oneHour(said), { now: ask.now, tz: ask.tz })
  if (day) return reply(day, 'date')
  const unit = units(said)
  if (unit) return reply(unit, 'unit')

  const toy = riddle(said) ?? guessNumber(said, k.luck) ?? linkWord(said)
  if (toy) return reply(toy, 'game')
  if (/(?<!\p{L})город(?:а|ов)(?!\p{L})/u.test(p) && /игра|сыгра|поигра|давай|умеешь/u.test(p)) {
    const start = p.replace(/^.*?города?\p{L}*[^\p{L}]*(?:играешь|играть|сыграем|поиграем)?[^\p{L}]*/u, '')
    const move = start ? cityMove(start, { used: [] }, k.luck) : null
    t.game = move?.game ?? { used: [] }
    return reply(move ? `Давай! ${move.text}` : 'Давай! Начинай с любого города, *ходи первым*.', 'game')
  }

  if (/(?<!\p{L})(?:в|на)\s+слова(?!\p{L})/u.test(p) && /игра|сыгра|поигра|давай|умеешь/u.test(p)) {
    const start = p.replace(/^.*?(?:в|на)\s+слова(?:\s+(?:играешь|играть|сыграем|поиграем))?[^\p{L}]*/u, '')
    const move = start ? cityMove(start, { used: [], kind: 'word' }, k.luck) : null
    t.game = move?.game ?? { used: [], kind: 'word' }
    return reply(move ? `Давай! ${move.text}` : 'Давай! Последняя буква твоего слова станет моей первой. *Ходи первым*.', 'game')
  }

  // «купила гитару год назад, стоит пылится»: не купить, а подойти к ней на две минуты
  const idle = idleThing(said)
  if (idle && !MUST.test(p)) {
    t.deal = t.card = null
    t.hint = { text: cap(idle.act), minutes: 2 }
    const text = pick('idle', [
      `Вещи не обижаются, они *умеют ждать*. Сегодня без занятий и планов, только ${idle.act}. Две минуты, и хватит.`,
      `Долга перед покупкой *нет*, честно. Если ещё хочется, начни со смешного: ${idle.act}. А если уже не хочется, отдай или продай, дома станет легче.`,
    ])
    return { text, kind: 'card', key: 'idle', startStep: cap(idle.act), minutes: 2 }
  }

  const nice = welcome(said, pick)
  if (nice) return nice
  // «90 кг» посреди похудения — подробность, а не случайные знаки
  const bit = t.deal && /\d/.test(said) && /\p{L}/u.test(said) ? null : scrap(said, pick, (x) => !readable(x))
  if (bit) return bit
  const town = capital(said)
  if (town) return reply(town, 'fact')

  // «кинь монетку»: решает монетка, а не карточка со словом «кино»
  if (/монетк|(?:орел|орёл)\s+или\s+решк|решк\p{L}*\s+или\s+(?:орел|орёл)/u.test(p)) {
    const coin = choose(said, k.luck)
    if (coin) return reply(coin.text, 'chat')
  }
  // «что нового в мире», «переведи фразу»: этого в карточках нет, как бы ни совпали слова
  const far = outside(said, pick)
  if (far) return reply(far, 'unknown')

  // «сделал только одно дело» — о сделанном: «помой за меня посуду» и «помыть посуду» к этим карточкам не относятся
  const past = words(p).some(isPast) || /считается|продуктивн|удался|горжусь|(?:отличн|хорош|классн|крут|прекрасн|супер)\p{L}*\s+(?:сегодня\s+|был\s+)?(?:день|денёк|денек)/u.test(p)
  const found = past ? [...k.found()] : k.found().filter((f) => f.card.id !== 'pohv-maloe' && f.card.id !== 'pohv-horoshiy-den')
  // «как обновить игру», «как установить браузер»: такое дело есть в базе, а карточка о приложении похожа только глаголом
  const howTo = found[0]?.card.part === 'app' && !HERE.test(p) && found[0].score < 0.98 && HOW.test(p) && dealsIn(p.replace(AFTER_HOW, '')).some((d) => d.from === 'base')
  if (howTo) found.splice(0, found.length, ...found.filter((f) => f.card.part !== 'app'))
  const top = found[0] ?? null
  const sure = top !== null && top.score >= SURE
  // посреди дела короткая реплика почти всегда о нём: чужую карточку берём, только если совпала вся фраза
  const inside = (t.deal !== null || t.card !== null || t.lastKind === 'feel' || t.lastKind === 'urgent') && words(p).length <= 6
  // приложение, болтовня, справочник: свои точные слова, с делами и чувствами их не путают
  // слово в слово вопрос карточки («хочу написать создателям») — её и ответ, даже если на вид это дело; план из базы сильнее
  const word = sure && top.score >= 0.98
  // «а что написать?» посреди разговора — письмо о том, что случилось, а не команды бота
  if (inside && !t.deal && /^(?:(?:а|и|ну)\s+)*(?:что|как)\s+(?:(?:ей|ему|им|мне)\s+)*(?:написать|сказать|ответить)/u.test(p)) {
    const d = draftOn(`${t.about} ${p}`)
    if (d) {
      t.draft = d
      t.topic = t.about
      t.card = null
      return reply(d.text + (d.hint ? ` ${d.hint}` : ''), 'draft')
    }
  }
  const passing = inside && words(p).length <= 4 && top !== null && top.score < 0.95
  const well = praise(k)
  // «купил молоко» — сделано, а не «будешь молоко?»
  const clean = well && !word && !inside && !/(?<!\p{L})(?:не|но|а|хотя|зато|если|надо|нужно)(?!\p{L})/u.test(p)
  if (clean && (words(p).length <= 3 || (words(p).length <= 6 && (/!\s*$/u.test(said) || /(?<!\p{L})(?:взяли|приняли)\s+на\s+работу/u.test(p))))) return well
  // «не могу сесть за отчёт», «никак не начну уборку»: дело названо, нужен первый шаг, а не совет о похожем вечере
  if (!word && !t.deal && STUCK_ON.test(p)) {
    const stuck = stuckOn(k)
    if (stuck) return takeDeal(k, stuck)
  }
  // «чай или кофе»: просят выбрать, а не рассказать про кофе
  const fork = !word && !t.deal && EITHER.test(p) && !ABOUT_LIFE.test(p) ? choose(said, k.luck) : null
  if (fork) return { ...reply(fork.text, 'chat'), key: 'choice' }
  // «хлеб, сыр, колбаса» — список покупок, а не вопрос «что из этого приготовить»
  const list = !t.deal && k.h.ask === null && !/\?\s*$/.test(said) ? k.deals().find(isList) : undefined
  if (list) return takeDeal(k, list)
  // слово в слово вопрос о приложении («не могу найти таймер») — о приложении, хотя «найти …» — тоже дело
  if (sure && !passing && top.card.part && top.whole && !(top.score < 0.985 && MUST.test(p) && !HOW.test(p) && k.deals().some((d) => (word ? d.from === 'base' : d.from !== 'general')))) return takeCard(k, top.card)

  // «помоги выбрать, пицца или суши»: просят выбрать, а не разломать на шаги
  const picked = /(?<!\p{L})(?:выбер\p{L}*|выбира\p{L}*|выбрать|реши(?:ть)?|решай|что\s+лучше|что\s+взять)(?!\p{L})/u.test(p) && /(?<!\p{L})или(?!\p{L})/u.test(p) ? choose(said, k.luck) : null
  if (picked) return { ...reply(picked.text, 'chat'), key: 'choice' }

  // посреди дела новое дело называют прямо: «ещё надо позвонить маме»; «ей 25, любит рисовать» — подробность, а не дело
  let deals = t.deal && !NEW_DEAL.test(p) ? [] : k.deals()
  // «разбираем шкаф. ты со мной? я открыл и закрыл»: дело названо отдельной фразой, а просят посидеть рядом
  const company = !t.deal && TOGETHER.test(p) && !deals.some((d) => d.from !== 'general') ? (said.match(/[^.?!\n,]+/gu) ?? []).flatMap((x) => (TOGETHER.test(plain(x)) ? [] : dealsIn(x))).find((d) => d.from !== 'general') : undefined
  if (company) return takeDeal(k, company)
  let real = deals.filter((d) => d.from !== 'general')
  const deed = !t.deal && !real.length ? deedOf(k) : null
  const called = deed ? dealOf(deed) : null
  if (called) {
    // «сын не хочет делать математику»: дела он не просил, спросил, как быть
    const how = /(?<!\p{L})(?:надо|нужн\p{L}*|нужен|пора|хочу|помоги)(?!\p{L})/u.test(p) ? null : insideDeed(k, 0, false, 2)
    if (how) {
      t.about = said
      return how
    }
    real.push(called)
  }
  const cannot = unknown(said, pick)
  if (cannot && !sure && !(real.length && !isQuestion(said))) return reply(cannot, 'unknown')

  if (wantsText(said)) {
    const d = draftFor(said)
    if (d) {
      t.draft = d
      t.topic = said
      t.card = null
      return reply(d.text + (d.hint ? ` ${d.hint}` : ''), 'draft')
    }
  }

  // «выспался», «сдал экзамен» — это целиком победа, а похожая карточка про сон перед экзаменом ни при чём
  if (well && (words(p).length <= 3 || !(sure && !/^(?:pohv|chat)/u.test(top.card.id)))) return well

  // слово в слово то, о чём написана карточка, и это не просьба о деле: «не хочу на работу», «насморк, а работать надо» — ответить, а не раскладывать
  if (word && !t.deal && !top.card.part && real.length && !BY_TIME.test(p) && (GRIPE.test(p) || real.length > 1 || !(startsWithVerb(p) || ASKS_DEED.test(p)))) return takeCard(k, top.card)

  // дело или вопрос: вопросительная фраза с похожей карточкой — вопрос, остальное — дело
  const asks = HOW.test(p) || TELL.test(p) || /\?\s*$/.test(said)
  // «каждое утро ищу ключи», «опять забыла оплатить садик, муж говорит…»: дело в рассказе мелькнуло, а просят не его
  // «режим держится три дня и слетает», «трекер пустой, смотреть стыдно»: карточка об этом есть, а дело названо без просьбы
  const cardly = sure && !top.card.part && (HURTS.test(p) || k.dealish() < SURELY)
  // «не получается поставить пароль на телефон»: просят помочь с делом, а не рассказывают
  const stuck = /^(?:(?:у\s+меня|мне|я|никак|вс[её]|ну|вообще)\s+)*не\s+(?:получается|могу|выходит|уда[её]тся)\s+(?:никак\s+)?\p{L}+(?:ть|ти|чь)(?:ся|сь)?(?!\p{L})/u.test(p) && real[0]?.from === 'base' && !!top?.card.part && !sure && !HERE.test(p)
  const tale = !stuck && !t.deal && real.length > 0 && !real[0].asked && words(p).length > 4 && (k.dealish() < TALE || cardly) && (asks || !startsWithVerb(p)) && !TOGETHER.test(p) && !(WANTS.test(p) && real[0].from === 'base' && !WHY_FIRST.test(p))
  if (tale && top && top.score >= MAYBE && !passing) return perhaps(k, top)
  if (tale && k.dealish() < FAR && !real[0].loose) real = deals = []
  if (real.length) {
    const must = MUST.test(p) || real[0].asked === true
    const lean = !asks || (must && !(top && top.score >= GOOD))
    if (real.length > 1 && !(sure && asks)) return dealsReply(k, listed(deals, real))
    // карточка подошла только к куску («а сил нет»), а дело названо рядом: берёмся за дело, о силах скажет начало ответа
    // дело угадано по одной беде («экзамен», «справка»): карточка, написанная об этом, вернее
    // «позвонить маме» — дело с готовым планом, а не «коллекторы звонят маме»: карточке нужны эти же слова целиком
    const plain = real[0].from === 'base' && !word && !asks && (startsWithVerb(p) || real[0].asked === true)
    // «хочу отправить внучке фото в ватсапе и не могу»: не сил нет, а не знает, куда нажать, — это карточка о телефоне
    if (sure && /^de-(?:vatsap-foto|shrift-telefona|parol|telefon-zabit|schetchiki)$/.test(top.card.id) && /(?<!\p{L})не\s+(?:могу|умею|получается|выходит|понимаю|разберусь|знаю)(?!\p{L})/u.test(p)) return takeCard(k, top.card)
    const card = (called !== null && top !== null && top.score >= GOOD && !top.card.part) || sure && !plain && ((!must && (top.whole || !lean)) || (real[0].loose === true && top.whole && !(must && real[0].from === 'base')))
    if (real.length === 1 && ((lean && !card) || TOGETHER.test(p))) return takeDeal(k, real[0])
  } else if (deals.length === 1 && TOGETHER.test(p)) return takeDeal(k, deals[0])
  const theme = k.close().length ? themeIn(k.close()) : null
  const kin = theme !== null && top !== null && themeOf(top.card) === theme.theme && theme.share >= 0.5
  // одна карточка заметно лучше всех остальных: ей верим и пониже порога
  // «как поставить пароль на телефон»: у базы есть настоящий порядок, слабая карточка про забытый пароль его не заслоняет
  const ordered = !t.deal && AFTER_HOW.test(p) && k.dealish() > ABOUT_APP && dealsIn(p.replace(AFTER_HOW, '')).some((d) => d.from === 'base')
  const alone = !ordered && top !== null && top.score >= 0.5 && top.mass >= 3 && top.score - (found[1]?.score ?? 0) >= 0.15
  if (top && (inside ? sure && !(passing && (top.card.part || (top.score < 0.9 && !(t.card && themeOf(top.card) === themeOf(t.card))))) : alone || top.score >= GOOD || (top.score >= WEAK && kin && top.mass >= 1.5))) return inside ? takeCard(k, top.card) : perhaps(k, top)
  // первый же вопрос — о деле: «сколько варить гречку», «сын не хочет делать уроки»
  const about = !t.deal && (asks || !real.length) ? insideDeed(k, 0, false, 2) : null
  if (about) {
    t.about = said
    return about
  }
  // «чай или кофе», «выбери: кино или прогулка»
  const choice = choose(said, k.luck)
  if (choice) return { ...reply(choice.text, 'chat'), key: 'choice' }
  // «как сварить борщ» — у базы есть настоящий порядок
  if (asks) {
    const how = dealsIn(p.replace(AFTER_HOW, ''))
    if (how.length === 1 && how[0].from === 'base') return takeDeal(k, how[0])
  }
  if (real.length) return real.length > 1 ? dealsReply(k, listed(deals, real)) : takeDeal(k, real[0])
  const feel = moodReply(k)
  if (feel) return feel
  if (!inside && top && top.score >= MAYBE && !aboutWorld(said)) return perhaps(k, top)
  const ctx = inside ? onTopic(k) : null
  if (ctx) return ctx
  if (deals.length === 1 && !asks) return takeDeal(k, deals[0])
  if (thanks(said)) return reply(pick('welcome', ['*Пожалуйста*! Мурчу.', 'Всегда *рядом*. Обращайся.']), 'chat')
  if (mentionsMedical([said])) return reply('Про лекарства я не подскажу, это вопрос к твоему *врачу*. А с делами помогу: что сейчас висит?', 'unknown')
  if (!inside && theme && top && theme.theme !== 'app' && theme.share >= 0.45 && top.score >= 0.36 && !aboutWorld(said)) {
    const say = themeReply(k, theme.theme)
    if (say) return say
  }
  return (!inside && !t.deal && !aboutWorld(said) && halfHeard(k, k.close(), theme)) || (aboutWorld(said) ? null : listen(k)) || lost(k)
}

const cache = new Map<string, Thread>()
const copy = (t: Thread): Thread => ({ ...t, shelf: [...t.shelf], list: [...t.list], told: [...t.told], said: { ...t.said }, game: t.game ? { ...t.game, used: [...t.game.used] } : null })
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
    if (cat !== null && cat !== cap(t.lastCat)) {
      spoke(t, cat)
      careSaid(t, cat)
    }
    if (cache.size > 60) cache.clear()
    cache.set(key, copy(t))
  }
  const out = step(t, ask.said, ask, true)
  return { ...out, text: cap(out.text) }
}

/** Собрать полки и словари заранее, пока человек читает экран */
export function warm(): void {
  shelfOfAll()
  dealsIn('помыть посуду')
}
