import { against, type Card, type Found, type Shelf } from './find'
import { aboutApp, fitOf } from './fit'
import type { Heard } from './heard'
import { isWeak, plain } from './text'
import { sense } from './sense'

/**
 * Слова и смысл вместе (31.12). Поиск по словам (find.ts) точен, когда человек сказал почти как в карточке, модель смысла
 * (sense.ts) узнаёт сказанное совсем иначе. Порознь каждый ошибается по-своему, а когда они согласны, карточке можно верить:
 * на 164 чужих вопросах уверенных верных ответов стало 94 вместо 43 при той же доле ошибок (research/39-cat-brain/sense).
 *
 * Оценка возвращается в прежней шкале поиска, чтобы все пороги разговора (think.ts, follow.ts) значили то же самое.
 */

/** сколько весит слово против смысла и как сумма превращается в уверенность: подобрано на размеченных вопросах (cal.py) */
const WORDS = 8
const SLOPE = 0.6
const MIDDLE = 11.27
/** смысл «взяли» и «не взяли» для модели почти один: обратное решают слова */
const REVERSED = 5
/** «кофе с молоком», «молоко»: на голое название без вопроса карточку даёт только совпадение слов; «голова кипит» — уже жалоба */
const THIN = 5
/** «комп сдох, копии нет» — о жизни, а не о кнопке «Сохранить копию»: в вопросе о приложении слышно, что он о нём */
const LIFE = 3
const APP = /(?<!\p{L})(?:приложен|програм|сайт|таймер|кнопк|экран|остров|напарник|уведомлен|напоминан|бот(?!\p{L}|а\p{L})|телеграм|тг(?!\p{L})|аккаунт|регистрац|парол|синхрон|настройк|раздел|вкладк|меню(?!\p{L})|карточк|галочк|пауз|фон(?!\p{L}|ар|т)|звук|чат|переписк|удали|стере|данн|значок|иконк|микрофон|шрифт|анимац|обнов|верси|подписк|бесплат|тариф|разработ|создател|поддержк|баг|глюч|айфон|андроид|виджет|кост[её]р|луна|кольц|картинк|цифр|плашк|кук|записа|список|шаг|т(?:ы|ебя|ебе|обой)(?!\p{L})|у\s+вас|вы(?!\p{L})|ваш)/u
/** «как не есть весь день пока работаю дома»: внутри фразы целиком стоит вопрос карточки */
const HOLDS = 2.5
const asked = new WeakMap<Shelf, readonly (readonly [ask: string, card: Card])[]>()
function holds(shelf: Shelf, p: string): ReadonlySet<Card> {
  let list = asked.get(shelf)
  if (!list) asked.set(shelf, (list = shelf.rows.flatMap(({ card }) => card.ask.map(plain).filter((a) => a.split(' ').length >= 4).map((a) => [a, card] as const))))
  const line = ` ${p} `
  return new Set(list.filter(([a]) => a.length >= p.length * 0.5 && line.includes(` ${a} `)).map(([, card]) => card))
}
/** насколько похож по смыслу длинный вопрос о приложении: свои от 8,6, чужие до 7,1 (40 чужих и 38 своих вопросов, 31.12) */
const APP_SENSE = 8.5
const SAYS = /(?:[юу]|[еи]шь|[еи]т|[уюая]т|л[аои]?)(?:сь|ся)?$/u
const sureOf = (m: number) => 1 / (1 + Math.exp(SLOPE * (MIDDLE - m)))

/** уверенность → прежняя оценка: 0.58 — «можно ответить», 0.72 — «почти наверняка она» */
const SCALE: readonly (readonly [sure: number, score: number])[] = [[0, 0], [0.35, 0.44], [0.5, 0.58], [0.6, 0.72], [0.8, 0.86], [0.95, 0.95], [1, 0.97]]
function scoreOf(sure: number): number {
  const i = SCALE.findIndex(([s]) => sure <= s)
  if (i <= 0) return i ? 0.97 : 0
  const [[a, x], [b, y]] = [SCALE[i - 1], SCALE[i]]
  return x + ((y - x) * (sure - a)) / (b - a)
}

/** чужой факт хуже «не знаю»: справке мало похожести, в ней должны быть те же слова и тот же вопрос */
function factual(shelf: Shelf, card: Card, h: Heard, sure: number): boolean {
  const x = fitOf(shelf, card, h)
  return sure >= 0.75 && x.ask && x.cover >= 0.5
}

export type Fused = {
  list: Found[]
  /** насколько похоже на дело: больше нуля — на дело похоже сильнее, чем на лучшую карточку */
  deal: number
}

/** near — всё похожее по словам, kept — те из них, что прошли проверку на смысл (fit.ts) */
export function fuse(shelf: Shelf, near: readonly Found[], kept: readonly Found[], h: Heard, said: string): Fused {
  const s = sense(said)
  if (!s) return { list: [...kept], deal: 0 }
  const lex = new Map(near.map((f) => [f.card, f]))
  const passed = new Set(kept.map((f) => f.card))
  const other = against(said)
  const thin = h.ask === null && !/\?\s*$/.test(said) && h.list.filter((w) => !w.soft && !isWeak(w.stem)).length <= 2 && !h.list.some((w) => SAYS.test(w.raw))
  const life = !APP.test(h.p)
  const heavy = h.list.filter((w) => !w.soft && !isWeak(w.stem)).length
  const held = holds(shelf, h.p)
  // «тебя как звать то»: почти слово в слово и ни на что другое по словам не похоже
  const clear = near[0] && near[0].score >= 0.92 && near[0].score - (near[1]?.score ?? 0) >= 0.15 ? near[0].card : null
  const all = shelf.rows
    .map((row) => ({ card: row.card, had: lex.get(row.card), m: WORDS * (lex.get(row.card)?.score ?? 0) + s.of(row.card) + (held.has(row.card) ? HOLDS : 0) - (other(row) ? REVERSED : 0) - (thin && !passed.has(row.card) ? THIN : 0) - (life && row.card.part === 'app' && !passed.has(row.card) ? LIFE : 0) }))
    .sort((a, b) => b.m - a.m)
    .slice(0, 10)
  const list: Found[] = []
  for (const { card, had, m } of all) {
    const sure = sureOf(m)
    // сказано слово в слово как в карточке: спорить не о чем
    const exact = had && passed.has(card) && (had.score >= 0.985 || card === clear) ? Math.max(had.score, 0.97) : 0
    if (card.part === 'fact' && !passed.has(card) && !factual(shelf, card, h, sure)) continue
    // короткий вопрос о приложении — весь из слов таймера, «Дел» и острова («как обновить аватарку» — не он); в длинном чужие слова —
    // обстоятельства: «СТОП, как на паузу поставить, в дверь звонят», и решает смысл
    if (card.part === 'app' && !passed.has(card) && !aboutApp(shelf, card, h) && !(heavy >= 4 && s.of(card) >= APP_SENSE && fitOf(shelf, card, h).ask)) continue
    const score = Math.max(exact, scoreOf(sure))
    if (score < 0.3) continue
    list.push({ card, score, mass: Math.max(had?.mass ?? 0, sure >= 0.35 ? 3 : 0), whole: had?.whole === true || sure >= 0.5 })
  }
  list.sort((a, b) => b.score - a.score)
  return { list, deal: s.deal - (all[0] ? s.of(all[0].card) : 0) }
}
