/** Переписка: что кот отвечает сам, без модели. Правила весят десятки килобайт, поэтому экран берёт их следом за первым
 *  кадром (components/companion-chat.tsx), как и остальное понимание слов (lib/words.ts) */
export { checkInput } from './ai/guards/input'
export { careOf } from './care'
export { saidWhen } from './remind-ask'
export { aboutReminders, scriptedReply } from './scripted-companion'
