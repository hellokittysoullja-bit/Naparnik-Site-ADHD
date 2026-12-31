import type { CareKey } from '@/lib/care-lines'

export type Turn = { who: 'user' | 'cat'; text: string }

/** Что кот знает о человеке: только то, что уже лежит на его устройстве (или в записи бота) */
export type Memo = {
  name?: string | null
  plan?: { task: string; firstStep: string; startTime?: string | null; forDate?: string | null } | null
  deals?: { title: string; next?: string | null; left?: number; done?: boolean }[]
  startsTotal?: number
  startsToday?: number
  minutesToday?: number
  blocker?: string | null
  motive?: string | null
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
  /** какая карточка или тема ответила: для проверок, человеку не показывается */
  key?: string
}
