import { dealFromTalk, dealIdOf, focusHref } from '@/lib/deals'
import { timerFor } from '@/lib/how-long'

/** «Начинаю» под репликой кота: у дела с шагами — время шага и вход в само дело, у голого шага — ближайшее из выбора Фокуса */
export type StartCard = { firstStep: string; minutes?: number; deal?: { title: string; steps?: { text: string; minutes?: number }[] } }

export const cardMinutes = ({ firstStep, minutes = 15, deal }: StartCard) => (deal ? timerFor(minutes, firstStep) : ([5, 15, 25, 45].find((m) => m >= minutes) ?? 45))

/** Куда ведёт кнопка. Дело из разговора ложится в «Дела» со всеми шагами — по нажатию, а не раньше */
export function startHref(card: StartCard): string {
  const { firstStep, deal } = card
  const kept = deal?.steps ? dealFromTalk(deal.title, deal.steps, firstStep) : null
  const id = kept?.id ?? (deal && dealIdOf(firstStep, { title: deal.title }))
  return id ? focusHref(kept?.step ?? firstStep, { deal: id }) : focusHref(firstStep, { d: cardMinutes({ ...card, deal: undefined }) })
}
