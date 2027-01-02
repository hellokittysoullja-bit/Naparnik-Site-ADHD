import { sealText, unsealText } from './seal'
import type { Call } from './store'
import { sign } from './telegram'

/**
 * Будильник бота без чужих сервисов: очередь хостинга (Vercel Queues) отдаёт письмо ровно в назначенную минуту, до 7 дней вперёд.
 * Письма принимает закрытый адрес app/api/tg/bell, кого будить и что сказать, решает lib/tg/bell.ts.
 *
 * Письмо запечатано (lib/tg/seal.ts): подделать звонок нельзя, и слов человека хостинг не видит. Отменить письмо тоже нельзя:
 * звонок, который больше не нужен, просто никого не находит.
 *
 * Расписания (schedules в vercel.json) нет намеренно: к репозиторию подключены несколько проектов Vercel, и оно крутилось бы в
 * каждом. Плановый обход — такое же письмо, и каждый обход заводит следующий (notebook.ts, plan): живёт он только там, где у бота
 * есть память.
 */
export const TOPIC = 'tg-bell'

/**
 * ring — пора посмотреть, кому писать; p — копия обещаний на эту минуту: если запись о них потерялась, бот вернёт их отсюда.
 * round — плановый обход раз в четверть часа. pause — прошло 10 минут паузы в Фокусе. test — проверка, что будильник вообще звонит
 */
export type Bell =
  | { k: 'ring'; at: number; c?: number; z?: number; p?: Call[] }
  | { k: 'round'; at: number }
  | { k: 'pause'; at: number; id: string; c: number; app: boolean }
  | { k: 'test'; at: number }

export interface Clock {
  /** позвонить в это время; с одним и тем же ключом — один раз (в очередь ключ уходит подписью: номера чата в нём не видно). false — не принял */
  ring(at: number, bell: Bell, key: string): Promise<boolean>
  /** почему не принял в последний раз: для страницы подключения */
  trouble?: string
}

const DAY_S = 86_400
const WEEK_S = 7 * DAY_S
/** письмо живёт ещё сутки после звонка: если сайт в эту минуту не ответил, очередь попробует снова */
const SPARE_S = DAY_S
/** дальше этого будильник не заводим: напоминание через месяц ждёт в памяти и заводится ближе к сроку */
export const REACH = (WEEK_S - DAY_S / 2) * 1000
/** очередь не ответила за столько — не держим человека: обещание уже в памяти, его подберёт обход */
const PATIENCE = 4_000

export const vercelClock: Clock = {
  async ring(at, bell, key) {
    const delaySeconds = Math.min(Math.max(0, Math.ceil((at - Date.now()) / 1000)), WEEK_S - 60)
    try {
      const { send } = await import('@vercel/queue')
      await Promise.race([
        send(TOPIC, { s: sealText(bell) }, { delaySeconds, retentionSeconds: Math.min(WEEK_S, delaySeconds + SPARE_S), idempotencyKey: sign(key) }),
        new Promise((_, no) => setTimeout(() => no(new Error('очередь не ответила')), PATIENCE)),
      ])
      vercelClock.trouble = undefined
      return true
    } catch (e) {
      vercelClock.trouble = e instanceof Error ? e.message.split('\n')[0] : String(e)
      console.error('[tg] будильник', vercelClock.trouble)
      return false
    }
  },
}

/** есть ли здесь очередь: только на Vercel */
export const hostClock = (): Clock | null => (process.env.VERCEL ? vercelClock : null)

/** часы для того, что делается по звонку: прозвенело на секунду раньше назначенного — это уже «пора» */
export const bellNow = (bell: Bell | null) => () => Math.max(Date.now(), Math.min(bell?.at ?? 0, Date.now() + 60_000))

/** письмо из очереди; null — не открылось: закрыто прежним ключом или это вообще не наше */
export function bellOf(message: unknown): Bell | null {
  const s = (message as { s?: unknown } | null)?.s
  const bell = typeof s === 'string' ? unsealText<Bell>(s) : null
  return bell && typeof bell.at === 'number' && ['ring', 'round', 'pause', 'test'].includes(bell.k) ? bell : null
}
