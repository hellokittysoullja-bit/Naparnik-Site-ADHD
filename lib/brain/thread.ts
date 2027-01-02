import { ANSWERS } from './answers.generated'
import type { Deal } from './deal'
import { find, shelfOf, type Card, type Found, type Shelf } from './find'
import { clauses, fitOf, trusted } from './fit'
import type { Heard } from './heard'
import { keysOf, type Keys } from './keys'
import type { Cities } from './play'
import type { Hot } from './after'
import type { Ask, Kind } from './types'
import type { Draft } from './write'

/** Нить разговора: что кот помнит между репликами. Собирается заново из прошлых реплик (`think`), нигде не хранится */
export type Thread = {
  /** дело, о котором речь, и номер шага */
  deal: Deal | null
  at: number
  /** дела, названные раньше: «вернёмся к отчёту» */
  shelf: { deal: Deal; at: number }[]
  /** только что перечисленные дела: «давай первое» */
  list: Deal[]
  /** кот предложил это дело («дальше ждёт…»): «давай» относится к нему */
  offer: Deal | null
  card: Card | null
  /** совет, который перебила беда («хомяк сбежал»): когда она кончится, вернуться к нему */
  left: Card | null
  /** совет дан посреди дела, на этом ходу: «почему?» и «не помогло» сразу после него — о совете, потом снова о деле */
  cardAt: number
  /** ход, на котором кот последний раз напомнил, на чём остановились: два раза подряд не напоминает */
  pointed: number
  /** сколько «другое» уже сказано про карточку */
  tried: number
  /** о чём разговор, если карточки нет: на вопрос «лечь, уснуть или встать?» отвечают одним словом */
  theme: string | null
  /** маленькое действие из подсказки («поставь будильник»): «да» и «сделал» — про него, а не про шаг дела */
  hint: { text: string; minutes: number } | null
  /** только что сделано маленькое действие из совета: «и что теперь» — про следующее, а не про тот же совет */
  did: boolean
  /** ход, на котором взялись за дело */
  since: number
  /** фраза, с которой началась тема: «в гараже бардак» — по ней узнаются подсказки внутри дела */
  about: string
  draft: Draft | null
  /** только что случилась беда, боль или поломка: следующие слова — о ней (after.ts) */
  hot: Hot | null
  /** о чём писали текст: «набросай», «покороче» */
  topic: string
  game: Cities | null
  /** кот спросил «это про сон или про усталость?»: о какой фразе и между чем выбор */
  guess: { said: string; themes: string[] } | null
  lastCat: string
  lastKind: Kind | null
  /** прошлая реплика человека: «15 процентов от 4000» — «а 20» */
  prev: string
  /** ключ прошлого ответа: «почему?» после монетки — о выборе */
  lastKey: string | null
  /** что кот уже говорил: второй раз то же самое не скажет */
  told: string[]
  /** какие варианты уже звучали */
  said: Record<string, number>
  turn: number
}
export const fresh = (): Thread => ({ deal: null, at: 0, shelf: [], list: [], offer: null, card: null, left: null, cardAt: 0, pointed: -9, tried: 0, theme: null, hint: null, did: false, since: 0, about: '', draft: null, hot: null, topic: '', guess: null, game: null, lastCat: '', lastKind: null, lastKey: null, prev: '', told: [], said: {}, turn: 0 })

export type Talk = {
  t: Thread
  ask: Ask
  /** слова человека сейчас */
  said: string
  p: string
  /** вариант без повтора подряд: на каждый ключ свой круг */
  pick: (key: string, list: readonly string[]) => string
  /** случай для игр: от разговора и времени, не от Math.random — ответ можно проверить */
  luck: number
  /** разбор фразы: тип вопроса, про кого она, какие слова несут смысл */
  h: Heard
  /** карточки, которым можно верить: о том же, про того же и без чужих слов (fit.ts); считаются один раз */
  found: () => Found[]
  /** всё похожее подряд: по нему узнаётся только тема, сам ответ брать отсюда нельзя */
  close: () => Found[]
  deals: () => Deal[]
  /** похоже ли на дело: больше нуля — сильнее, чем на лучшую карточку (sense.ts) */
  dealish: () => number
  /** реплика звучит сейчас, а не проигрывается из прошлого: только с ней сверяем «Дела» на телефоне */
  live: boolean
}

type Shelves = { all: Shelf; aside: Shelf; /** карточки с ключами: точный поиск */ keyed: readonly Card[]; keys: Keys }
let shelves: Shelves | null = null
/** Слова экрана: о чём вопрос, они не решают. «Где тут кнопка паузы, найти не могу» — вопрос о паузе */
const SCREEN =
  'приложен* программ* прога сайт* кнопк* экран* тут здесь там телефон* нажат* нажал* нажим* жать жму жми ткнуть ткнул* тыкать найти нахо* найд* искать ищу открыт* открыв* открой посмотр* глянуть гляну глянь увид* видно показать покажи сдела* делать делает делаю дело дела дел делу деле делами постав* ставит* включ* включи меню вкладк* фокус* таймер* сесси* задач* ты вы у тебя тебе вас вам ваш* мне меня мной я мой моя мои мое моих моего свой свои свое свою своих своего как где куда что можно ли если чтобы чтоб хочу хочется надо нужно могу можешь умеешь буду будет будут есть нет это этот эту этого этом все весь еще уже только просто сразу сам само всегда каждый раз раза самый другой другое другую потом сейчас сегодня вообще зачем почему какой какая какие какое кто кот кота коту котом напарник* один одно одну пожалуйста а и но или то там для на в с из за от до по при про об о бы же ну'.split(' ')
const shelvesOf = (cards: readonly Card[]): Shelves => {
  const keyed = cards.filter((c) => c.keys)
  // карточку без живых формулировок узнают только по ключам: по словам ответа её искать нельзя
  const asked = cards.filter((c) => c.ask.length)
  return { all: shelfOf(asked.filter((c) => c.part !== 'aside')), aside: shelfOf(asked.filter((c) => c.about?.length)), keyed, keys: keysOf(keyed.map((c) => ({ keys: c.keys, near: c.part === 'app' ? [...(c.near ?? []), ...SCREEN] : c.near, exact: c.part === 'chat' || c.part === 'app' }))) }
}
/** Полки собираются один раз, при первом вопросе (или заранее — `warm`) */
export const shelfOfAll = () => (shelves ??= shelvesOf(ANSWERS))
export const search = (said: string): Found[] => find(shelfOfAll().all, said)
/** Из похожих — только те, что правда о том же. Дальше первых десяти искать незачем: там уже случайные совпадения */
export const sift = (list: readonly Found[], h: Heard, said = ''): Found[] => {
  let parts: Heard[] | null = null
  return list.slice(0, 10).filter((f) => {
    if (trusted(f.card, fitOf(shelfOfAll().all, f.card, h), h, f.score)) return true
    if (f.card.part || f.score < 0.6) return false
    // «забыл поесть с утра, а готовить лень»: бед две, карточка отвечает на одну из них
    parts ??= clauses(said)
    return parts.some((x) => {
      const y = fitOf(shelfOfAll().all, f.card, x)
      return y.aim && y.cover >= 0.75 && (y.like >= 0.75 || (y.like >= 0.62 && !y.left.length && !y.extra.length))
    })
  })
}
/** Другой набор карточек вместо полного: только для замера «оставь одну» (research/39-cat-brain) */
export const shelve = (cards: readonly Card[]) => (shelves = shelvesOf(cards))

/** Тема карточки — начало её названия: «son-ne-usnut» → son. Болтовня и справочник тем не дают */
export const themeOf = (c: Card): string | null => (c.part === 'app' ? 'app' : c.part ? null : c.id.split('-')[0])
