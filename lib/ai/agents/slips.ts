import { lemmas } from './russian-words'

/**
 * Описки (01.01). «Нйти иголку», «писаь в скайп», «помыть галаву», «убрацца в комноте»: у редкого дела одна не та буква отнимала план — поиск готовых
 * дел опечатки чинил, а рамки действий — только в длинных словах. Здесь одно место на всё: слово, которого нет ни в русском словаре, ни в базе,
 * превращается в похожие настоящие, самые вероятные впереди. Какое из них человек имел в виду, решает база: берётся первое, с которым у фразы есть
 * точный план (knownPlan). Не подошло ни одно — фраза остаётся как была.
 *
 * Настоящее слово не трогаем никогда, имена и названия с большой буквы посреди фразы — тоже.
 */
const LIKE: Readonly<Record<string, string>> = {
  а: 'оя', о: 'а', е: 'ия', и: 'еыяэ', я: 'еиа', э: 'е', ы: 'и', у: 'ю', ю: 'у', й: 'и',
  б: 'п', п: 'б', в: 'фг', ф: 'в', г: 'кв', к: 'г', д: 'т', т: 'д', ж: 'ш', ш: 'жщ', щ: 'ш', з: 'с', с: 'з', ь: 'ъ', ъ: 'ь',
}
const VOWEL = /[аеиоуыэюя]/
const TWICE = /[бвгдзклмнпрстфц]/
/** сколько ошибок прощаем в одном слове: в коротком — одну, в длинном — три */
const most = (n: number) => (n < 5 ? 1 : n < 7 ? 2 : 3)

/** все написания, которые звучат так же и отличаются ровно на столько букв */
function soundsLike(w: string, cost: number): string[] {
  const out: string[] = []
  // гласные правим сколько нужно, согласную — одну
  const vowels = (s: string, from: number, left: number) => {
    if (!left) {
      out.push(s)
      return
    }
    for (let i = from; i < s.length; i++) for (const c of VOWEL.test(s[i]) ? (LIKE[s[i]] ?? '') : '') vowels(s.slice(0, i) + c + s.slice(i + 1), i + 1, left - 1)
  }
  vowels(w, 0, cost)
  // в длинном слове с чужой согласной больше одной гласной не правим: вариантов тысячи, а таких слов почти нет
  if (w.length > 11 && cost > 2) return out
  for (let i = 0; i < w.length; i++) {
    const c = w[i]
    if (VOWEL.test(c)) continue
    const put = (s: string) => vowels(s, 0, cost - 1)
    for (const to of LIKE[c] ?? '') put(w.slice(0, i) + to + w.slice(i + 1))
    // «професия», «раставить»; «писмо», «компютер»; лишняя: «каллидор»
    if (i && TWICE.test(c) && w[i - 1] !== c && w[i + 1] !== c) put(w.slice(0, i) + c + w.slice(i))
    if (w[i + 1] === c) put(w.slice(0, i) + w.slice(i + 1))
    if (i && i < w.length - 1 && /[лнзрстдвмбп]/.test(c) && !/[аоуыэьъйи]/.test(w[i + 1])) put(w.slice(0, i + 1) + 'ь' + w.slice(i + 1))
  }
  return out
}

/** соседние клавиши */
const KEYS = ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю']
const beside = new Map<string, string>()
KEYS.forEach((row, r) =>
  [...row].forEach((c, i) => {
    const up = KEYS[r - 1]
    const down = KEYS[r + 1]
    beside.set(c, [row[i - 1], row[i + 1], up?.[i], up?.[i + 1], down?.[i - 1], down?.[i]].filter(Boolean).join(''))
  }),
)
const ABC = 'абвгдежзийклмнопрстуфхцчшщъыьэюя'

/** есть ли такое слово: в русском словаре или в базе («выгулять», «пропылесосить» в словаре нет) */
let inBase = (w: string): boolean => w === ''
export function wordsOf(known: (w: string) => boolean): void {
  inBase = known
}
const isWord = (w: string) => lemmas(w).size > 0 || inBase(w)
/** с чего чаще всего начинают дело: «купмть» — купить, а не купать */
const OFTEN = new Set(
  `купить сделать найти помыть приготовить написать позвонить сходить съездить записаться выучить прочитать убрать убраться разобрать постирать погладить
  почистить оплатить заплатить отправить получить забрать отнести отвезти заказать выбрать собрать подготовить подготовиться починить поменять посмотреть
  посадить полить покормить погулять поговорить ответить отдать вернуть оформить подать сдать пройти начать закончить доделать дописать решить составить
  распечатать проверить настроить скачать снять повесить покрасить помочь поздравить встретиться поехать пойти выкинуть вынести лечь встать поспать поесть`.split(/\s+/),
)

/** слова на одну описку от этого и цена описки: соседняя клавиша и пропущенная буква — обычное дело, чужая буква — почти никогда */
function oneSlip(w: string, out: Map<string, number>): void {
  const add = (v: string, price: number, i: number) => {
    const cost = price + (i === 0 ? 1 : 0)
    if (!(out.get(v)! <= cost)) out.set(v, cost)
  }
  for (let i = 0; i < w.length; i++) {
    const c = w[i]
    if (i < w.length - 1 && c !== w[i + 1]) add(w.slice(0, i) + w[i + 1] + c + w.slice(i + 2), 0.6, i)
    // лишняя буква: та же или задетая соседняя клавиша
    add(w.slice(0, i) + w.slice(i + 1), c === w[i - 1] || c === w[i + 1] ? 0.3 : beside.get(c)?.includes(w[i - 1]) || beside.get(c)?.includes(w[i + 1]) ? 0.7 : 1.6, i)
    for (const to of ABC) {
      if (to !== c) add(w.slice(0, i) + to + w.slice(i + 1), LIKE[c]?.includes(to) ? 0.5 : beside.get(c)?.includes(to) ? 0.8 : 2.4, i)
      add(w.slice(0, i) + to + w.slice(i), VOWEL.test(to) || to === 'ь' || to === c ? 0.7 : 0.9, i)
    }
  }
  for (const to of ABC) add(w + to, to === 'ь' ? 0.5 : 0.8, w.length)
}

const found = new Map<string, readonly (readonly [string, number])[]>()
/** на что похоже незнакомое слово: лучшие впереди; у знакомого — пусто */
function candidates(w: string): readonly (readonly [string, number])[] {
  const ready = found.get(w)
  if (ready) return ready
  const price = new Map<string, number>()
  // длиннее двадцати двух букв — не слово, а «ахахах» или ссылка
  if (w.length > 2 && w.length < 23 && !isWord(w)) {
    const all = new Map<string, number>()
    oneSlip(w, all)
    // «резьуме», «йаблоко»: звук записан двумя буквами
    const sound = w.replace(/[ьй]у/g, 'ю').replace(/[ьй]а/g, 'я').replace(/[ьй][оэ]/g, 'е')
    if (sound !== w && isWord(sound)) price.set(sound, 0.2)
    // «убрацца», «памыца»: конец глагола слышится одинаково
    const verb = w.replace(/(?:тьс|тс|дс|цц|ц|тьц|тц)[ая]$/, 'ться')
    for (const [v, c] of all) if (isWord(v)) price.set(v, c)
    if (verb !== w && isWord(verb)) price.set(verb, 0.2)
    // две-три ошибки на слух: «галаву», «палеклинику»; только гласные — дешевле: их путают чаще всего
    const bones = (v: string) => v.replace(/[аеиоуыэюя]/g, '')
    for (const base of verb === w ? [w] : [verb, w])
      for (let n = verb === base && verb !== w ? 1 : 2; n <= most(base.length) && (n === 2 || !price.size); n++)
        for (const v of soundsLike(base, n)) if (isWord(v) && !price.has(v)) price.set(v, n * (bones(v) === bones(base) ? 0.4 : 0.6))
  }
  const out = [...price]
    .map(([v, c]) => [v, c - (inBase(v) ? 0.5 : 0) - (OFTEN.has(v) ? 0.3 : 0)] as const)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 5)
  if (found.size > 300) found.clear()
  found.set(w, out)
  return out
}

/**
 * Фраза без описок: до восьми вариантов, самый вероятный первым. sure — описка обычная, а не «похоже на другое слово»; plain — настолько явная, что
 * исправить стоит, даже когда план нашёлся без этого слова: «пойти в детскиий сад» читалось как «пойти в сад» — полоть
 */
export function respelled(text: string): { text: string; sure: boolean; plain: boolean }[] {
  const open = unmasked(text)
  if (open !== text) return [{ text: open, sure: true, plain: true }, ...respelled(open)]
  const parts = text.split(/([а-яё]+)/iu)
  const slips: { at: number; to: readonly (readonly [string, number])[] }[] = []
  parts.forEach((said, at) => {
    if (at % 2 === 0) return
    // «купить Лабубу»: имя с большой буквы не исправляем; первое слово фразы с большой буквы пишут все
    if (at > 1 && /^[А-ЯЁ][а-яё]/.test(said)) return
    const to = candidates(said.toLowerCase().replace(/ё/g, 'е'))
    if (to.length) slips.push({ at, to })
  })
  if (!slips.length || slips.length > 4) return []
  // «ыва ывап», «фыв ролд»: ни одного настоящего слова рядом — это не описка, а палец по клавишам
  const words = parts.filter((w, at) => at % 2 === 1 && w.length > 2).map((w) => w.toLowerCase().replace(/ё/g, 'е'))
  const clear = words.length === slips.length || words.filter(isWord).length + slips.length === words.length
  const noise = words.length > 1 && !words.some(isWord)
  const width = slips.length === 1 ? 5 : slips.length === 2 ? 3 : slips.length === 3 ? 2 : 1
  let all: { put: string[]; cost: number; worst: number }[] = [{ put: [], cost: 0, worst: 0 }]
  for (const s of slips) all = all.flatMap((a) => s.to.slice(0, width).map(([v, c]) => ({ put: [...a.put, v], cost: a.cost + c, worst: Math.max(a.worst, c) })))
  return all
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 8)
    .map(({ put, worst }) => {
      const out = [...parts]
      slips.forEach((s, i) => (out[s.at] = s.at === 1 && /^[А-ЯЁ]/.test(parts[1]) ? put[i][0].toUpperCase() + put[i].slice(1) : put[i]))
      return { text: out.join(''), sure: worst < 1, plain: worst <= 0.3 }
    })
    .filter((x) => x.sure || (clear && !noise))
}

/** «п3р3в3сти д3ньги», «отч*т», «сд@ть»: буквы заменены цифрами и звёздочками — возвращаем те, с которыми выходит слово */
const LETTER: Readonly<Record<string, string>> = { '3': 'ез', '0': 'о', '4': 'ч', '6': 'б', '1': 'ил', '@': 'а', $: 'с', '*': ABC }
const unmasked = (text: string): string =>
  text.replace(/[а-яё][а-яё0346@$*]*[0-46@$*][а-яё0346@$*]*[а-яё]|[346@$*][а-яё]{2,}[а-яё0346@$*]*/giu, (word) => {
    if ((word.match(/[а-яё]/giu)?.length ?? 0) < 2 || (word.match(/\*/g)?.length ?? 0) > 2) return word
    let all = ['']
    for (const c of word.toLowerCase().replace(/ё/g, 'е')) all = all.flatMap((s) => [...(LETTER[c] ?? c)].map((x) => s + x)).slice(0, 1200)
    return all.find((v) => OFTEN.has(v)) ?? all.find((v) => inBase(v)) ?? all.find((v) => lemmas(v).size > 0) ?? word
  })

/** приставка, которую оторвали от слова: «за писаться к врачу», «по мыть посуду». Предлог с неопределённой формой в русском не стоит никогда */
const TORN = /(?<![а-яё])(за|по|на|от|до|об|под|про|при|пере|раз|рас|вы|у|с|со|в|из|ис)\s+([а-яё]{2,}(?:ть|ться|ти|тись|чь|чься))(?![а-яё])/giu
export const sewn = (text: string): string => text.replace(TORN, (all, pre: string, rest: string) => (isWord((pre + rest).toLowerCase().replace(/ё/g, 'е')) && !NOUNS.test(rest) ? pre + rest : all))
/** «на печать», «под кровать», «в сеть», «на речь»: предмет, а не действие */
const NOUNS = /^(?:печать|кровать|сеть|речь|печь|ночь|дочь|часть|пасть|память|мать|смерть|шерсть|кость|гость|вещь|честь|область|новость|мочь|сыть|стать|месть|весть|лесть|дверь|кладь|тетрадь|жесть)$/i
