import { isInfinitive, isPast } from '@/lib/infinitive'
import { fromEnglish } from './english'
import { INSIDE, touchy } from './compose'
import { lemmas } from './russian-words'

/**
 * То же дело, сказанное не по порядку (01.01). Запасной ход: точного плана у фразы нет — пробуем её же без ярлыка впереди («черчение
 * доделать чертёж гайки»), с глаголом, который опустили («на рынок за творогом»), без прилагательного после предмета («сварить солянку
 * сборную»), со словом вместо значка («оплатить 💡»). Понятую фразу эти правила не трогают вовсе.
 */
const SMALL = new Set('не ни я мы он она они мне нам ему ей ты вы в во на к ко у с со за по до от из и а но что кто как где когда чтобы чтоб если или бы то же ли надо нужно пора хочу'.split(' '))
const plain = (w: string) => w.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z\d-]/g, '')
const adjective = (w: string) => w.length > 4 && /(?:ый|ий|ой|ая|яя|ую|юю|ое|ее|ые|ие)$/.test(w) && [...lemmas(w)].some((l) => /(?:ый|ий|ой)$/.test(l))

/** «горит», «болеет», «едем»: в рассказе дела ещё нет */
const ACTS = /(?:ет|ит|ют|ут|ат|ят|ешь|ишь|ем|им)(?:ся|сь)?$/
const GOES = /^(?:сходить|съездить|зайти|заехать|поехать|пойти|сбегать|смотаться|слетать|выйти|выехать|заскочить|забежать|сгонять|дойти|доехать|подъехать)$/
const PREP = /^(?:в|во|на|к|ко|из|с|со|у|от|для|до|за|по|под|над|через|без|про|о|об)$/
const ASKS = /^(?:что|чем|как|где|куда|кого|кому|какой|какую|какое|какие|сколько)$/
/** слова, которые пишут впереди дела: предмет, курс, место */
const LABEL = new Set(
  'математика алгебра геометрия физика химия биология история география литература лит-ра информатика обществознание общество черчение музыка изо технология физкультура физра русский английский немецкий французский испанский китайский турецкий чешский японский корейский латынь родной язык матан матанализ линал статистика эконометрика экономика микроэкономика макроэкономика философия психология социология право анатомия гистология сопромат термех электротехника начерталка физхим биохим органика программирование практика лаб лаба курс курсы вождения степик курсера скиллбокс универ институт колледж школа садик сад работа офис дом дача теория пед ielts toefl speaking writing reading listening егэ огэ впр ждт jlpt hsk алгосы литкод leetcode codeforces питон джава аспирантура ординатура магистратура'.split(' '),
)

/** форма глагола и ничего больше: «боюсь», «хочу», но не «воду» */
const finite = (w: string) => !isInfinitive(w) && lemmas(w).size > 0 && [...lemmas(w)].every(isInfinitive)

/** значок вместо слова: что на нём нарисовано */
const DRAWN: Readonly<Record<string, string>> = Object.fromEntries(
  `💊 таблетки|💡 свет|🎂 торт|🍰 торт|🎁 подарок|💐 цветы|🌹 цветы|🌷 цветы|🌸 цветы|🪴 цветы|🌱 рассаду|🍞 хлеб|🥖 хлеб|🥛 молоко|🍕 пиццу|🍔 бургер|🥚 яйца|🧀 сыр|🍎 яблоки|🍌 бананы|🥔 картошку|🍅 помидоры|🥒 огурцы|🥗 салат|🍲 суп|🍜 лапшу|🍗 курицу|🥩 мясо|🐟 рыбу|☕ кофе|🍵 чай|🍷 вино|🍺 пиво|
  🐶 собаку|🐕 собаку|🦮 собаку|🐩 собаку|🐱 кота|🐈 кота|🐹 хомяка|🐠 рыбок|🦜 попугая|🐰 кролика|🚗 машину|🚙 машину|🚘 машину|🚲 велосипед|✈ билет на самолёт|🛫 билет на самолёт|🚆 билет на поезд|🚂 билет на поезд|🏨 отель|🦷 зуб|📦 посылку|📚 книгу|📖 книгу|📕 книгу|✉ письмо|📧 письмо|💌 письмо|
  📱 телефон|💻 ноутбук|🖥 компьютер|🎧 наушники|🔋 батарейки|🔑 ключи|🛏 постель|🛁 ванну|🚿 душ|🚽 туалет|🪟 окна|🚪 дверь|🍽 посуду|🗑 мусор|🧻 туалетную бумагу|🧴 крем|🧼 мыло|👕 футболку|👖 джинсы|👗 платье|👟 кроссовки|👞 ботинки|🧥 куртку|🧦 носки|🎄 ёлку|💰 деньги|💸 деньги|💵 деньги|💳 карту|🎸 гитару|🎹 пианино|
  📞 позвонить|☎ позвонить|🛒 купить|🛍 купить|🧹 подмести|🧺 постирать|🖨 распечатать|💇 подстричься|💅 сделать маникюр|🏋 тренировка|🏃 пробежка|🧘 йога|🏊 бассейн|🏦 банк|🏥 больница|🏫 школа`
    .split('|')
    .map((p) => p.trim().split(/ (.+)/).slice(0, 2) as [string, string]),
)
const SIGN = /\p{Extended_Pictographic}[\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]*/gu
export const drawn = (text: string): string => {
  let last = ''
  return text
    .replace(SIGN, (s) => {
      const word = DRAWN[String.fromCodePoint(s.codePointAt(0)!)] ?? ''
      // «💊💊» — одно и то же слово
      const out = word && word !== last ? ` ${word} ` : ' '
      last = word || last
      return out
    })
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * «Бороться с перхотью», «победить перхоть», «избавиться от перхоти» — одно дело, а у базы написано одним из этих слов (02.01)
 */
const FIGHTS = /^(?:(?:(?:по)?бороться|воевать|справиться|справляться|разобраться|покончить) со? (.+)|(?:победить|побеждать|побороть|одолеть|преодолеть|перебороть|осилить) (.+)|(?:избавиться|избавляться|отделаться|вылечиться|спастись) от (.+))$/u
/** с чем борются: болезни, чувства, грязь, вредители, привычки, долги */
const FOES = new Set('узкое разное пятно вредители грызун привычка тело улица мусор труба долг алкоголь файлы инфа'.split(' '))
function fights(said: string): string[] {
  const m = said.match(FIGHTS)
  const ws = (m?.[1] ?? m?.[2] ?? m?.[3])?.split(' ')
  const found = ws && INSIDE.nounAt(ws, 0)
  if (!found || found.to !== ws.length) return []
  const noun = found.nouns[0]
  // «избавиться от брата» и «справиться с комодом» — не битва: людей и вещи не побеждают
  if (!noun.classes.some((c) => FOES.has(c)) || (INSIDE.isAlive(noun) && !noun.classes.includes('вредители'))) return []
  const many = noun.gender === 'p' || !(found.mask & 0b111111) ? 6 : 0
  const [of, whom, by] = [1, 3, 4].map((c) => INSIDE.formOf(noun, c + many))
  const out: string[] = []
  if (by) out.push(`справиться ${/^(?:с[бвгджзклмнпрстфхцчшщ]|вс|вт|з[бвгджклмнпрст])/.test(by) ? 'со' : 'с'} ${by}`)
  if (whom) out.push(`победить ${whom}`, `вылечить ${whom}`)
  if (of) out.push(`избавиться от ${of}`)
  return out
}

/** «выйти за тебя замуж», «отдать ему должное», «попросить тебя об одолжении»: кому — на шаги не влияет */
const WHO =
  /(?:^|\s)(?:(?:со?|за|от|к|ко|у|для|об?|на|при|из-за)\s+)?(?:тобой|тебя|тебе|вас|вам|вами|него|ним|ними|ней|неё|нее|них|нас|нам|нами|меня|мне|мной|ему|ей|им|его|её|ее|их)(?=\s|$)/giu
/** «разобраться с проводами», «разобраться с кладовкой»: вещи и места разбирают, а не изучают */
function sortsOut(said: string): string[] {
  const ws = said.match(/^(?:раз|поразби)(?:обраться|бираться|раться) со? (.+)$/)?.[1].split(' ')
  const found = ws && INSIDE.nounAt(ws, 0)
  if (!found || found.to !== ws.length || INSIDE.isAlive(found.nouns[0])) return []
  const noun = found.nouns[0]
  const many = noun.gender === 'p' || !(found.mask & 0b111111) ? 6 : 0
  const [whom, inside] = [3, 5].map((c) => INSIDE.formOf(noun, c + many))
  const room = noun.classes.some((c) => c === 'помещение' || c === 'хранилище' || c === 'рабместо')
  return [...(whom ? [`разобрать ${whom}`, `убрать ${whom}`] : []), ...(room && inside ? [`навести порядок в ${inside}`] : [])]
}

/** «сделать приятно маме» — порадовать маму, а не «Сделать маме что?» */
function pleases(said: string): string[] {
  const m = said.match(/^(?:с?делать|доставить) (?:(?:что-?(?:то|нибудь)|чего-?нибудь) )?(?:приятн(?:о|ое)|радость|хорошо|удовольствие) (.+)$/)
  const ws = m?.[1].split(' ')
  const found = ws && INSIDE.nounAt(ws, 0)
  if (!found || found.to !== ws.length || !INSIDE.isAlive(found.nouns[0])) return []
  const noun = found.nouns[0]
  const whom = INSIDE.formOf(noun, 3 + (noun.gender === 'p' || !(found.mask & 0b111111) ? 6 : 0))
  return whom ? [`порадовать ${whom}`] : []
}

/** «повыбирать обои», «поготовиться к экзамену» — немного поделать то, что база знает без «по-». Только глаголы, у которых
 *  «по-» не меняет смысла: «повернуть ребёнка» — не «вернуть», «подать» — не «дать» */
const A_LITTLE = /^по(?=(?:готовить(?:ся)?|выбирать|искать|решать|шить|вязать|чинить|клеить|лепить|сверлить|пилить|вспоминать|учиться|бороться|рассматривать|сравнивать|проверять|продавать|заполнять|разгребать|отвечать|[а-яё]{2,}(?:ировать|[ыи]вать|ирать)(?:ся)?) )/

export function rephrased(task: string): string[] {
  const out: string[] = []
  const add = (t: string) => {
    const s = t.trim()
    // «списать на пожар» без «на пожар» — уже не дело
    if (!/\s/.test(s) && isInfinitive(plain(s))) return
    if (s && s !== task.trim() && !out.includes(s) && /\p{L}{3}/u.test(s)) out.push(s)
  }
  const english = fromEnglish(task)
  if (english) return [english]
  // «хлеб, стирка, позвонить маме» — несколько дел: терять их нельзя
  if ((task.match(/,/g)?.length ?? 0) > 1) return out
  const said = drawn(task).replace(/[\s,.;:!?…]+$/u, '')
  add(said)
  const ws = said.split(/\s+/)
  const low = ws.map(plain)
  // «есть расписание», «нет времени» — это о том, что есть, а не дело
  if (ws.length < 2 || ws.length > 14 || /^(?:есть|нет|нету|это|как|почему|зачем)$/.test(low[0])) return out
  if (A_LITTLE.test(low.join(' '))) add([ws[0].slice(2), ...ws.slice(1)].join(' '))
  for (const t of [...fights(low.join(' ')), ...sortsOut(low.join(' ')), ...pleases(low.join(' '))]) add(t)
  // «у меня кот» — рассказ о себе: без действия слова о людях не убираем
  if (low.some(isInfinitive)) add(said.replace(WHO, ''))
  // «намылится и ополоснуться»: мягкий знак забыли
  if (/[аяеиоуы]тся$/.test(low[0])) add(ws.map((w, i) => (i ? w : w.replace(/тся$/iu, 'ться'))).join(' '))
  const joins = (i: number) => i < low.length && !SMALL.has(low[i]) && !isInfinitive(low[i]) && !/^\d/.test(low[i]) && !/[,.;:!?]$/.test(ws[i - 1])
  // «солянку сборную», «халат медицинский перед сменой»: прилагательное после предмета, а не перед следующим
  const later = ws.map((_, i) => i > 0 && adjective(low[i]) && !SMALL.has(low[i - 1]) && !isInfinitive(low[i - 1]) && !adjective(low[i - 1]) && !joins(i + 1))
  const one = later.indexOf(true)
  if (one > 0) {
    // «маску сварочную» — это «сварочную маску»: у таких вещей план свой
    add([...ws.slice(0, one - 1), ws[one], ws[one - 1], ...ws.slice(one + 1)].join(' '))
    add(ws.filter((_, i) => !later[i]).join(' '))
  }
  // «боюсь собак», «хочу домой», «у меня кот»: человек говорит о себе, дела здесь нет
  if (/^у (?:меня|нас|него|нее|них|тебя|вас)(?: |$)/.test(low.join(' ')) && !low.some(isInfinitive)) return out
  if (low.some((w) => /[ую](?:сь)?$/.test(w) && finite(w))) return out
  // «анализ продаж» без «продаж» — другой анализ: слово в родительном от своего не отрываем
  const apart = (i: number) => SMALL.has(low[i]) || /^[^а-я]/.test(low[i]) || /[,.;:!?—–-]$/.test(ws[i - 1]) || !lemmas(low[i]).size || lemmas(low[i]).has(low[i]) || adjective(low[i])
  const at = low.findIndex(isInfinitive)
  if (at < 0) {
    if (/^(?:на|в|во|к|ко|до|за)$/.test(low[0])) add(`сходить ${said}`)
    // «физхим лаб отчёт с графиками», «машина страховка»: дело — после ярлыка
    else {
      let from = 0
      while (from < ws.length - 1 && LABEL.has(low[from])) from++
      if (from) add(ws.slice(from).join(' '))
      // «курсач по деталям машин, пояснилка 40 стр»: дело названо первым, дальше — подробности
      // «забыл телефон дома», «сосед шумит»: это рассказ, куски из него — не дела
      if (low.some((w, i) => isPast(w) || (i > from && ACTS.test(w) && finite(w)))) return out
      for (let n = ws.length - 1; n > from; n--) if (!SMALL.has(low[n - 1]) && apart(n)) add(ws.slice(from, n).join(' '))
      for (let i = from + 1; i < ws.length && i < from + 3; i++) if (!SMALL.has(low[i]) && !SMALL.has(low[i - 1])) add(ws.slice(i).join(' '))
    }
    return out
  }
  // «съездить на дачу полить цветы», «сходить в тир пострелять из лука»: куда и зачем — два имени одного дела
  const then = low.findIndex((w, i) => i > at + 1 && isInfinitive(w) && !SMALL.has(low[i - 1]))
  if (then > 0 && GOES.test(low[at])) {
    add(ws.slice(0, then).join(' '))
    add(ws.slice(then).join(' '))
  }
  // «свиданка в 7, что надеть»: вопрос — со своим словом
  if (at > 1 && ASKS.test(low[at - 1])) add(ws.slice(at - 1).join(' '))
  // «связать внуку носки», «отнести в сбербанк платёжку»: предмет — сразу за действием, а кому и куда — потом
  if (at === 0 && ws.length > 2 && ws.length < 8) {
    const side = PREP.test(low[1]) ? (adjective(low[2] ?? '') && ws.length > 4 ? 4 : 3) : adjective(low[1]) ? 3 : 2
    if (ws.length > side && !SMALL.has(low[side]) && !isInfinitive(low[side]) && (PREP.test(low[1]) || /[уюеимй]$/.test(low[side - 1]))) add([ws[0], ...ws.slice(side), ...ws.slice(1, side)].join(' '))
  }
  if (at === 0 || at > 5 || SMALL.has(low[0])) return out
  // «увлажнитель налить воды и включить»: последнее действие — с тем, что названо первым
  if (low.length > 3 && low[low.length - 2] === 'и' && isInfinitive(low[low.length - 1])) add(`${ws[low.length - 1]} ${ws[0]}`)
  // «в сберкассу сходить квартплату уплатить»: второе действие — со своим предметом
  if (at < low.length - 2 && isInfinitive(low[low.length - 1]) && !SMALL.has(low[low.length - 2])) add([ws[low.length - 1], ...ws.slice(at + 1, -1)].join(' '))
  // «форма заявок не шлёт письма глянуть» — рассказ, а не ярлык перед делом
  if (low.slice(0, at).includes('не')) return out
  // «опрос для диплома сделать в гугл формах»: действие — вперёд
  add([ws[at], ...ws.slice(0, at), ...ws.slice(at + 1)].join(' '))
  // «физика законы ньютона пересказать», «тендер подать заявку на площадке»: ярлык впереди, дело — дальше
  for (let i = 1; i <= at && ws.length - i > 1; i++) if (!SMALL.has(low[i]) && !SMALL.has(low[i - 1])) add(ws.slice(i).join(' '))
  return out
}

/**
 * «дописать главу своего фанфика», «окучить гектар картохи»: целиком фразу никто не знает, а начало — знакомое дело. Самый последний ход,
 * без сети: план про начало лучше, чем «сделать первый кусок». От длинного к короткому; слово, без которого дело другое («предложение
 * по оптимизации»), не отрываем
 */
export function shorter(task: string): string[] {
  const out: string[] = []
  if ((task.match(/,/g)?.length ?? 0) > 1) return out
  const add = (ws: readonly string[]) => {
    const s = ws.join(' ').replace(/[\s,.;:!?…-]+$/u, '')
    if (out.length < 16 && !out.includes(s) && s !== task.trim()) out.push(s)
  }
  for (const said of [task.trim(), ...rephrased(task)].slice(0, 6)) {
    const ws = said.split(/\s+/)
    const low = ws.map(plain)
    if (!isInfinitive(low[0])) continue
    // «обрезать плодовые деревья»: прилагательное незнакомо, а дело — знакомое. У «налёта» и «расписания» прилагательное — половина названия, там молчим
    const bare = ws.filter((_, i) => !(i && i < ws.length - 1 && adjective(low[i]) && !adjective(low[i + 1]) && !touchy(low[i + 1])))
    if (bare.length < ws.length) add(bare)
    for (const words of bare.length < ws.length ? [ws, bare] : [ws]) {
      const small = words.map(plain)
      for (let n = words.length - 1; n > 0; n--) {
        if (SMALL.has(small[n - 1]) || PREP.test(small[n - 1]) || small[n - 1] === 'не') continue
        // прилагательное без своего предмета, «о чём» и «по чему» — это уже не то же дело
        if (adjective(small[n - 1]) || /^(?:по|о|об|про|против|вместо|без|не|кроме)$/.test(small[n])) continue
        add(words.slice(0, n))
      }
    }
  }
  return out
}
