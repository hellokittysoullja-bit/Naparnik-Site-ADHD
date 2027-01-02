import { handleCallback } from '@vercel/queue'
import { fixedSite } from '@/lib/tg/address'
import { bellNow, bellOf } from '@/lib/tg/clock'
import { round } from '@/lib/tg/round'
import { bellSecret } from '@/lib/tg/telegram'

export const maxDuration = 60

/**
 * Сюда звонит свой будильник бота (lib/tg/clock.ts): очередь хостинга — в назначенную минуту, расписание — раз в четверть часа.
 * Адрес закрыт снаружи: его вызывает только сама очередь (vercel.json).
 *
 * Письмо, заведённое до обновления сайта, хостинг отдаёт ТОЙ, старой сборке. Поэтому сама она ничего не решает, а зовёт живой
 * сайт; не дозвалась — делает сама: напоминание важнее. Письма приходят по одному (maxConcurrency), и двое никогда не напишут
 * человеку об одном и том же.
 */
export const POST = handleCallback(
  async (message: unknown) => {
    const bell = bellOf(message)
    if (!bell || bell.k === 'test') {
      // плановый обход: звать некого — на этом всё
      if (!(await round())) return
    }
    if (await liveSite(message)) return
    const [{ answerBell }, { callingDeps }] = await Promise.all([import('@/lib/tg/bell'), import('@/lib/tg/calling')])
    const deps = await callingDeps(fixedSite() ?? '', bellNow(bell))
    if (!deps.keeps) throw new Error('память бота не открылась')
    await answerBell(deps, bell)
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
