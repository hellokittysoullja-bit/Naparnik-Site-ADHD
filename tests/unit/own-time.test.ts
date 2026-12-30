import { beforeEach, describe, expect, it } from 'vitest'
import { forgetOwnTime, ownTime, saveOwnTime } from '@/lib/own-time'
import { installStorage } from './storage-stub'

describe('своё время шага', () => {
  beforeEach(() => void installStorage())
  it('помнит время каждого шага отдельно, как бы его ни записали', () => {
    saveOwnTime('Открыть файл', 45)
    saveOwnTime('Написать введение', 10)
    saveOwnTime('', 5)
    expect(ownTime(' открыть файл ')).toBe(45)
    expect(ownTime('Написать введение')).toBe(10)
    expect(ownTime('')).toBe(5)
    expect(ownTime('Другой шаг')).toBeUndefined()
  })
  it('новый выбор заменяет прежний, забытый не возвращается', () => {
    saveOwnTime('Открыть файл', 45)
    saveOwnTime('Открыть файл', 7)
    expect(ownTime('Открыть файл')).toBe(7)
    forgetOwnTime('Открыть файл')
    expect(ownTime('Открыть файл')).toBeUndefined()
  })
  it('хранит двадцать последних, битую запись не читает', () => {
    for (let i = 1; i <= 25; i++) saveOwnTime(`Шаг ${i}`, i)
    expect(ownTime('Шаг 5')).toBeUndefined()
    expect(ownTime('Шаг 6')).toBe(6)
    window.localStorage.setItem('naparnik-draft:own-time', JSON.stringify({ text: '[["Шаг",900],["Два"],5,["Три","4"],["Четыре",4]]', at: Date.now() }))
    expect(ownTime('Шаг')).toBeUndefined()
    expect(ownTime('Четыре')).toBe(4)
    window.localStorage.setItem('naparnik-draft:own-time', 'мусор')
    expect(ownTime('Четыре')).toBeUndefined()
  })
})
