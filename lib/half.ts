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

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
/**
 * «Помыть что?» — «окна» → «помыть окна»; «Мама… а что сделать?» — «позвонить» → «позвонить маме».
 * Ответили делом целиком — это оно и есть; назвали другое дело, которое база знает («реферат»), — тоже
 */
export function wholeOf(half: Half | null | undefined, text: string, known: (task: string) => boolean): string {
  const said = text.trim().replace(/[.!…]+$/u, '')
  if (!half || !said) return text
  if ('verb' in half) {
    if (startsWithVerb(said)) return text
    const whole = `${half.verb} ${half.who ? said : said.charAt(0).toLowerCase() + said.slice(1)}`
    return !known(whole) && known(said) ? text : whole
  }
  if (!startsWithVerb(said) || /\s/u.test(said)) return text
  return half.like.find((x) => plain(x).startsWith(`${plain(said)} `)) ?? `${said.toLowerCase()} ${half.noun}`
}
