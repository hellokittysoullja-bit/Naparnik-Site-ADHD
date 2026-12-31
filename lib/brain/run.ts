import type { Ask } from './types'
import { think } from './think'

/** Прогон набора сообщений через кота без сети и без нейросети (стенд, не сайт): слова ответа и строка карточки «Начинаю» */
export function catForRuns({ now, bot = false, memo = null }: { now: Date; bot?: boolean; memo?: Ask['memo'] }) {
  return async (said: string, before: Ask['turns']): Promise<string> => {
    const r = think({ said, turns: before.map((t) => ({ who: t.who, text: t.text.split('\n[карточка ')[0] })), now: now.getTime(), tz: 180, memo, where: { place: bot ? 'bot' : 'site', calls: false } })
    return r.text + (r.startStep ? `\n[карточка «Начинаю»: ${r.startStep}, ${r.minutes ?? 5} мин]` : '')
  }
}
