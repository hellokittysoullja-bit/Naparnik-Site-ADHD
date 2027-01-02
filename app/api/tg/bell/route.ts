import { handleCallback } from '@vercel/queue'
import { fixedSite } from '@/lib/tg/address'
import { ringing } from '@/lib/tg/round'
import { bellSecret } from '@/lib/tg/telegram'

export const maxDuration = 60

/**
 * Сюда очередь хостинга приносит письма будильника бота (lib/tg/clock.ts) — каждое в назначенную минуту. Адрес закрыт снаружи: его
 * вызывает только сама очередь (vercel.json).
 *
 * Письмо, заведённое до обновления сайта, хостинг отдаёт ТОЙ, старой сборке. Поэтому сама она ничего не решает, а зовёт живой
 * сайт: обход и его следующее письмо тогда тоже достаются живому. Не дозвалась — делает сама: напоминание важнее. Двое об одном и
 * том же всё равно не напишут: кто звонит человеку прямо сейчас, записано в памяти (notebook.ts, claim).
 */
export const POST = handleCallback(
  async (message: unknown) => {
    if (await liveSite(message)) return
    if (!(await ringing(message, fixedSite() ?? ''))) throw new Error('память бота не открылась')
  },
  {
    // не вышло — через минуту, две, четыре… Обещание лежит в памяти, и его подберёт обход; письмо живёт ещё сутки
    retry: (_, { deliveryCount }) => ({ afterSeconds: Math.min(3600, 60 * 2 ** Math.min(deliveryCount - 1, 6)) }),
    // функция умерла на полуслове — письмо вернётся через полторы минуты, а не через пять
    visibilityTimeoutSeconds: 90,
  },
)

async function liveSite(message: unknown): Promise<boolean> {
  const [site, secret] = [fixedSite(), bellSecret()]
  if (!site || !secret) return false
  try {
    const res = await fetch(`${site}/api/tg/tick`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-naparnik-bell': secret },
      body: JSON.stringify(message ?? null),
      signal: AbortSignal.timeout(40_000),
    })
    if (!res.ok) console.error('[tg] звонок: живой сайт ответил', res.status)
    return res.ok
  } catch (e) {
    console.error('[tg] звонок: до живого сайта не дозвонились', e instanceof Error ? e.message : e)
    return false
  }
}
