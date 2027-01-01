import type { CareKey } from '@/lib/care-lines'

export type Turn = { who: 'user' | 'cat'; text: string }

/** Что кот знает о человеке: только то, что уже лежит на его устройстве (или в записи бота) */
export type Memo = {
  name?: string | null
  /** имя, которое человек дал коту */
  cat?: string | null
  plan?: { task: string; firstStep: string; startTime?: string | null; forDate?: string | null } | null
  /** дела из «Дел»: steps — шаги, которые ещё ждут, made — сколько уже отмечено */
  deals?: { title: string; next?: string | null; left?: number; done?: boolean; made?: number; steps?: { text: string; minutes?: number }[] }[]
  startsTotal?: number
  startsToday?: number
  minutesToday?: number
  blocker?: string | null
  motive?: string | null
  /** что записано о человеке его же словами, новое в конце */
  facts?: string[]
}

export type Where = {
  /** сайт, мини-апп в Telegram или чат бота: кнопки и экраны называются по-своему */
  place: 'site' | 'tg' | 'bot'
  /** умеет ли бот звать первым (lib/tg/ready.ts): обещаем только тогда */
  calls: boolean
  /** адрес сайта для ссылок из чата бота; на самом сайте ссылка — просто путь */
  host?: string
}

export type Ask = {
  said: string
  turns: Turn[]
  /** сейчас: миллисекунды и сдвиг часов человека от UTC в минутах */
  now: number
  tz: number
  memo?: Memo | null
  where?: Where
}

export type Kind =
  | 'care'
  | 'urgent'
  | 'remind'
  | 'deal'
  | 'deals'
  | 'step'
  | 'count'
  | 'date'
  | 'unit'
  | 'card'
  | 'app'
  | 'fact'
  | 'chat'
  | 'draft'
  | 'game'
  | 'feel'
  | 'unknown'

export type Reply = {
  text: string
  kind: Kind
  /** карточка «Начинаю»: шаг, минуты и всё дело с настоящими шагами базы */
  startStep?: string
  minutes?: number
  deal?: string
  steps?: { text: string; minutes?: number }[]
  care?: CareKey
  /** «запомни, что…», «меня зовут…»: это экран кладёт в память устройства (lib/memory.ts applyMemoryOps) */
  remember?: { text: string; category: 'about' | 'helps' | 'obstacle' | 'event' }
  /** «добавь в дела …»: эти дела экран кладёт в «Дела» (lib/deals.ts upsertDeals) */
  put?: readonly string[]
  /** какая карточка или тема ответила: для проверок, человеку не показывается */
  key?: string
}
