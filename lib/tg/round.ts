import { ownBook } from './open'

/**
 * Плановый обход раз в четверть часа: будильник жив, звонок заведён каждому, никто не ждёт просроченного. Бота с его базой
 * планов ради этого не грузим: 96 запусков в день не должны стоить процессорного времени. true — кому-то пора написать.
 */
export async function round(now = Date.now()): Promise<boolean> {
  const book = ownBook()
  if (!book || (await book.open())) return false
  await book.heard()
  await book.rearm()
  return (await book.due(now, 1)).length > 0
}
