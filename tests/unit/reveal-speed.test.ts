import { describe, expect, it } from 'vitest'
import { revealSpeed } from '@/components/break-reveal/log-reveal'

/** Сцена полена короче с опытом: первые три разбивки целиком, до десятой на четверть быстрее, дальше вдвое */
describe('темп сцены полена', () => {
  it.each([[1, 1], [3, 1], [4, 0.75], [10, 0.75], [11, 0.5], [500, 0.5]])('разбивка №%i — темп %f', (nth, speed) => expect(revealSpeed(nth)).toBe(speed))
})
