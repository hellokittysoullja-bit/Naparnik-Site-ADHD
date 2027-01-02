import { startsWithVerb } from './infinitive'

/**
 * Дело названо наполовину, и кот спросил вторую половину (31.12, lib/ai/agents/ask-what.ts). Здесь — что с ответом: одно на
 * сайт, телефон без сети и бота. verb — названо действие («Помыть что?»); who — вторая половина бывает именем, и его заглавную
 * букву не трогаем. noun — названа вещь или человек («Дверь… а что сделать?»): в винительном, а like — дела из подсказки целиком
 */
export type Half = { verb: string; who?: boolean } | { noun: string; like: string[] }

/** проверка для запроса и памяти бота: чужое поле ничего не ломает */
export const isHalf = (h: unknown): h is Half => {
  const x = h as Record<string, unknown> | null
  if (!x || typeof x !== 'object') return false
  const word = (v: unknown) => typeof v === 'string' && v.length > 1 && v.length < 60
  return word(x.verb) || (word(x.noun) && Array.isArray(x.like) && x.like.length < 6 && x.like.every(word))
}

/** после этих глаголов идёт другой глагол: «бросить курить», «научиться плавать», «заставить себя встать» */
const DOES = /^(?:бросить|бросать|научиться|учиться|попробовать|пробовать|перестать|прекратить|начать|начинать|продолжить|продолжать|закончить|помочь|заставить|решиться|отучиться|разучиться|успеть|хотеть|мечтать)(?:\s|$)/iu

/** «позвонить», «купить» — сделать один раз; после «бросить» и «научиться» так не говорят */
const ONCE = /^(?!\p{L}+(?:ыв|ив|ев|ав)ать)(?:по|с|при|за|на|вы|от|у|о|пере|про|раз|рас|до|из|ис|под|куп)\p{L}{2,}(?:ть|ти|чь)(?:ся|сь)?(?:\s|$)/iu

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
/**
 * «Помыть что?» — «окна» → «помыть окна»; «Мама… а что сделать?» — «позвонить» → «позвонить маме».
 * Ответили делом целиком — это оно и есть; назвали другое дело, которое база знает («реферат»), — тоже
 */
export function wholeOf(half: Half | null | undefined, text: string, known: (task: string) => boolean): string {
  const said = text.trim().replace(/[.!…]+$/u, '')
  if (!half || !said) return text
  if ('verb' in half) {
    // «Бросить *что*?» — «курить», «Научиться *чему*?» — «плавать»: ответ глаголом — тоже вторая половина дела (02.01)
    if (startsWithVerb(said)) {
      const both = `${half.verb} ${said.charAt(0).toLowerCase() + said.slice(1)}`
      // «Бросить *что*?» — «позвонить маме»: передумали, это другое дело
      return DOES.test(half.verb) && !(ONCE.test(said) && known(said)) && known(both) ? both : text
    }
    const whole = `${half.verb} ${half.who ? said : said.charAt(0).toLowerCase() + said.slice(1)}`
    return !known(whole) && known(said) ? text : whole
  }
  if (!startsWithVerb(said) || /\s/u.test(said)) return text
  return half.like.find((x) => plain(x).startsWith(`${plain(said)} `)) ?? `${said.toLowerCase()} ${half.noun}`
}
