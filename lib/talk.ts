/** Переписка: что кот отвечает сам, без модели. Правила весят десятки килобайт, поэтому экран берёт их следом за первым
 *  кадром (components/companion-chat.tsx), как и остальное понимание слов (lib/words.ts) */
import { checkInput } from './ai/guards/input'
import { careOf } from './care'
import { CARE, type Care } from './care-lines'

export { careOf, checkInput }
export { putIn } from './put'
export { saidWhen } from './remind-ask'
export { aboutReminders, scriptedReply } from './scripted-companion'

const crisis = (...texts: string[]) => checkInput(texts).crisis

/**
 * Беда в переписке: звонок сразу, не дожидаясь сервера. Сеть бывает «есть, но молчит», а здесь дорога минута (30.12). Угроза,
 * разбитая на две реплики («не хочу» / «жить»), узнаётся по обеим. Тяжёлые слова без прямой угрозы и злость ведёт модель
 * (решение владельца); не ответила — их узнаёт заготовка
 */
export function helpNow(said: string, before = ''): Care | null {
  const care = careOf(said)
  if (care && care.key !== 'life' && care.key !== 'rage') return care
  return crisis(said) || (before && !crisis(before) && crisis(before, said)) ? CARE.life : null
}
