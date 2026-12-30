import { asGiven, type Deal } from './deals'
import { dealTime } from './how-long'

/**
 * Время всего дела — все шаги, и сделанные тоже: «сколько это дело занимает» (как у goblin.tools); слова — lib/how-long.ts.
 * Отдельно от lib/deals.ts: «Дела» из памяти читает каждый экран, а правила времени нужны только карточке — иначе они ехали и на Мир, и в переписку
 */
export const timeOfDeal = (deal: Deal) =>
  dealTime(
    deal.title,
    deal.steps.map((s) => s.text),
    deal.steps.length ? deal.steps.map((s) => s.minutes ?? 0) : [deal.minutes ?? 0],
    deal.wait,
    asGiven(deal),
  )
