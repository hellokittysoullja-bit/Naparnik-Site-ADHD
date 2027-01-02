import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callAt, FAR_DAYS, isSlot, usual, type Miss, type Slot } from '@/lib/tg/call'
import { newUser } from '@/lib/tg/bot'
import { daysTo, wallAt, wallKey } from '@/lib/plan-when'
import { readWhen } from '@/lib/when'
import { WHEN } from '../fixtures/when'
import { ASKS } from '../fixtures/remind'

/**
 * 30.12, №2 и находка 8: бот ставил напоминание не на тот день («5 января» → сегодня в 12) и терял минуты. Здесь — из слов
 * человека в день и час, который бот вправе пообещать. Часы — московские.
 */
const MSK = 180
const at = (iso: string) => Date.parse(`${iso}:00+03:00`)
const say = (w: Slot | Miss) => (isSlot(w) ? `${w.day} ${w.hour}:${String(w.minute).padStart(2, '0')}${w.every ? ` /${w.every}` : ''}${w.until ? ` до ${w.until}` : ''}${w.once ? ' один раз' : ''}` : `нет: ${w.why}`)
const TUE = '2026-11-03T'

describe('«напомни …»: день и час из слов', () => {
  it.each([
    // [сейчас, слова, когда]
    ['08:00', 'завтра в 10', '2026-11-04 10:00'],
    ['08:00', 'завтра в 10:45', '2026-11-04 10:45'],
    ['08:00', 'в 10:40', '2026-11-03 10:45'],
    ['08:00', '5 января в 12', '2027-01-05 12:00'],
    ['08:00', 'через месяц в 12', '2026-12-03 12:00'],
    ['08:00', 'через неделю в 9', '2026-11-10 9:00'],
    ['08:00', 'в субботу в 11', '2026-11-07 11:00'],
    ['08:00', '05.12 в 15', '2026-12-05 15:00'],
    ['08:00', 'завтра утром', '2026-11-04 9:00'],
    ['08:00', 'завтра вечером', '2026-11-04 19:00'],
    ['08:00', 'вечером', '2026-11-03 19:00'],
    // «в 7» и «в 5» без «утра» и «вечера»: ближайшее, но не ночь
    ['08:00', 'в 7', '2026-11-03 19:00'],
    ['06:10', 'в 7', '2026-11-03 7:00'],
    ['08:00', 'в 5', '2026-11-03 17:00'],
    ['18:00', 'в 5', '2026-11-04 17:00'],
    ['08:00', 'завтра в 7', '2026-11-04 7:00'],
    ['08:00', 'завтра в 6', '2026-11-04 18:00'],
    // «в 11» в полдень — это завтра утром, а в девять вечера — сегодня
    ['12:10', 'в 11', '2026-11-04 11:00'],
    ['21:10', 'в 11', '2026-11-03 23:00'],
    ['08:00', 'в 12', '2026-11-03 12:00'],
    ['13:00', 'в 12', '2026-11-04 12:00'],
    // часы человека, а не наши «с 9 до 21»
    ['07:20', 'в 8 утра', '2026-11-03 8:00'],
    ['08:00', 'в 22', '2026-11-03 22:00'],
    ['08:00', 'в 23:50', '2026-11-03 23:45'],
    ['08:00', 'в 2 ночи', 'нет: night'],
    ['08:00', 'в 5 утра', 'нет: night'],
    ['08:00', 'ночью', 'нет: night'],
    // отсчёт от сейчас: в любое время суток
    ['08:00', 'через 20 минут', '2026-11-03 8:15'],
    ['08:00', 'через 1 час 30 минут', '2026-11-03 9:30'],
    ['23:40', 'через 20 минут', '2026-11-04 0:00'],
    ['01:00', 'через час', '2026-11-03 2:00'],
    ['20:00', 'через 6 часов', 'нет: night'],
    ['08:00', 'через 5 минут', 'нет: soon'],
    // прошло, далеко, непонятно, не сказано
    ['12:00', 'сегодня в 9 утра', 'нет: gone'],
    ['08:00', 'через год', 'нет: far'],
    ['08:00', 'летом', 'нет: far'],
    ['08:00', 'после праздников в 10', 'нет: day'],
    ['08:00', '31 ноября', 'нет: day'],
    ['08:00', 'завтра', 'нет: hour'],
    ['08:00', '', 'нет: hour'],
    // ритм
    ['08:00', 'каждый день в 9', '2026-11-03 9:00 /1'],
    ['10:00', 'каждый день в 9', '2026-11-03 21:00 /1'],
    ['10:00', 'каждый день в 9 утра', '2026-11-04 9:00 /1'],
    ['08:00', 'каждую пятницу в 18', '2026-11-06 18:00 /7'],
    ['08:00', 'каждый вторник в 18', '2026-11-03 18:00 /7'],
    ['19:00', 'каждый вторник в 18', '2026-11-10 18:00 /7'],
    ['08:00', 'каждый день до пятницы в 9', '2026-11-03 9:00 /1 до 2026-11-06'],
    ['08:00', 'по будням в 10', '2026-11-03 10:00 один раз'],
  ])('в %s: «%s» → %s', (now, words, when) => expect(say(callAt(words, at(TUE + now), MSK, { from: 'ask' }))).toBe(when))

  describe('свой будильник (канал): минута в минуту, без четвертей', () => {
    beforeEach(() => vi.stubEnv('TG_STORE_CHAT_ID', '-1001234567890'))
    afterEach(() => vi.unstubAllEnvs())
    it.each([
      [1, 'через минуту', '2026-11-03 8:01'],
      [29, 'через 1 минуту', '2026-11-03 8:01'],
      [31, 'через 1 минуту', '2026-11-03 8:02'],
      [1, 'через 2 минуты', '2026-11-03 8:02'],
      [20, 'через 5 минут', '2026-11-03 8:05'],
      [0, 'через 20 минут', '2026-11-03 8:20'],
      [0, 'в 10:40', '2026-11-03 10:40'],
      [0, 'завтра в 23:50', '2026-11-04 23:50'],
    ])('в 08:00 и %i с: «%s» → %s', (sec, words, when) => {
      const now = at(`${TUE}08:00`) + sec * 1000
      const got = callAt(words, now, MSK, { from: 'ask' })
      expect(say(got)).toBe(when)
      // письмо ещё успеет встать в очередь
      if (isSlot(got)) expect(at(`${got.day}T${String(got.hour).padStart(2, '0')}:${String(got.minute).padStart(2, '0')}`) - now).toBeGreaterThanOrEqual(29_000)
    })
  })

  it('час, который назвал человек, — с 6 до 23: и в просьбе, и в плане; своё приглашение бота — с 9 до 21', () => {
    const now = at(`${TUE}00:30`)
    for (let h = 0; h < 24; h++) {
      expect(isSlot(callAt(`${h}:00`, now, MSK)), `${h} сам`).toBe(h >= 9 && h <= 21)
      for (const from of ['ask', 'plan', 'site'] as const) expect(isSlot(callAt(`${h}:00`, now, MSK, { from })), `${h} ${from}`).toBe(h >= 6)
    }
  })
  it('«разбуди в 7» не обещаем и не путаем с вечером', () => {
    expect(say(callAt('в 7', at(`${TUE}22:30`), MSK, { from: 'ask', wake: true }))).toBe('нет: night')
    expect(say(callAt('в 9', at(`${TUE}22:30`), MSK, { from: 'ask', wake: true }))).toBe('2026-11-04 9:00')
  })
  it('другой часовой пояс: день и час — по часам человека', () => {
    // в Москве 23:30 вторника, во Владивостоке уже среда, 06:30
    const now = at(`${TUE}23:30`)
    expect(say(callAt('сегодня в 10', now, 600, { from: 'ask' }))).toBe('2026-11-04 10:00')
    expect(say(callAt('завтра в 10', now, 600, { from: 'ask' }))).toBe('2026-11-05 10:00')
  })
})

/** все фразы о времени × разные часы суток × кто назвал час */
const PHRASES = [...new Set([...WHEN.trim().split('\n').map((r) => r.split(' | ')[0]), ...ASKS.trim().split('\n').map((r) => r.split(' | ')[2]).filter((w) => w !== '—')])]
describe('что бы ни сказали и когда бы ни спросили', () => {
  it('бот не обещает прошлого, ночи, дробных минут и дня, которого человек не называл', () => {
    let slots = 0
    for (const [day, hours] of [['2026-11-03', 24], ['2026-12-31', 6], ['2027-02-28', 6]] as const)
      for (let h = 0; h < hours; h++) {
        const now = at(`${day}T${String(hours === 24 ? h : h * 4 + 1).padStart(2, '0')}:${h % 2 ? '37' : '02'}`)
        const wall = wallAt(now, MSK)
        for (const words of PHRASES)
          for (const from of ['ask', 'plan', 'site'] as const) {
            const got = callAt(words, now, MSK, { from })
            const label = `«${words}» в ${wall.toISOString().slice(0, 16)} (${from}) → ${say(got)}`
            const w = readWhen(words, wall)
            if (!isSlot(got)) {
              if (got.near) expect(got.near > wallKey(wall), label).toBe(true)
              continue
            }
            slots++
            const moment = at(`${got.day}T${String(got.hour).padStart(2, '0')}:${String(got.minute).padStart(2, '0')}`)
            expect(moment, label).toBeGreaterThan(now)
            expect(got.minute % 15, label).toBe(0)
            expect(daysTo(got.day, wall), label).toBeLessThanOrEqual(FAR_DAYS)
            const relative = w.inMinutes !== null && w.inMinutes <= 180
            if (!relative) expect(got.hour, label).toBeGreaterThanOrEqual(6)
            // день назван понятно — он и стоит; ритм начинается не раньше названного
            expect(w.sure, label).toBe(true)
            if (w.day && w.inMinutes === null && !w.every) expect(got.day, label).toBe(w.day)
            // час назван точно — с точностью до четверти часа
            if (w.hour !== null && !w.loose && w.inMinutes === null) expect(Math.abs(got.hour * 60 + got.minute - (w.hour * 60 + w.minute)), label).toBeLessThanOrEqual(15)
            if (w.hour !== null && w.loose) expect((got.hour * 60 + got.minute + 720 - ((w.hour * 60 + w.minute) % 720)) % 720, label).toSatisfy((x: number) => x <= 15 || x >= 705)
            if (w.inMinutes !== null) expect(Math.abs(moment - now - w.inMinutes * 60_000), label).toBeLessThanOrEqual(16 * 60_000)
          }
      }
    expect(slots).toBeGreaterThan(5000)
  })
  it('чего-то не хватило — предложение без ответа тоже стоит на честном времени', () => {
    const u = { ...newUser(1, at(`${TUE}08:00`)), tz: MSK }
    for (let h = 0; h < 24; h++) {
      const now = at(`${TUE}${String(h).padStart(2, '0')}:20`)
      for (const words of PHRASES) {
        const got = callAt(words, now, MSK, { from: 'ask' })
        if (isSlot(got) || (got.why !== 'hour' && got.why !== 'day')) continue
        const slot = usual(u, now, got, 'said')
        const label = `«${words}» в ${h}:20`
        if (!slot) {
          // «напомни сегодня …» в полночь: сегодня уже поздно, и бот так и говорит
          expect(got.day, label).toBe('2026-11-03')
          continue
        }
        const moment = at(`${slot.day}T${String(slot.hour).padStart(2, '0')}:${String(slot.minute).padStart(2, '0')}`)
        expect(moment, label).toBeGreaterThan(now)
        expect(slot.hour >= 6 && slot.hour <= 23, label).toBe(true)
      }
    }
  })
})
