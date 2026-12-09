import { CARDS } from './cards.generated'
import type { KnowledgeCard } from './types'

/**
 * Каталог знаний кота: включённые карточки из content/cat/knowledge/*.md (статус «включена»). Что кот знает —
 * решение владельца (цель 11.11: «про знания — спросить»): черновики лежат рядом и не идут в промпт, пока владелец
 * не поставит им «включена». Как добавить знание — content/cat/README.md.
 */
export const KNOWLEDGE: readonly KnowledgeCard[] = CARDS.filter((c) => c.on).map(({ id, title, cues, text, strength }) => ({
  id,
  title,
  cues,
  text,
  strength: strength as KnowledgeCard['strength'],
}))
