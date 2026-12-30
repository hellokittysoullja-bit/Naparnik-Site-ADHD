import { describe, expect, it } from 'vitest'
import { cancelIn, pendingIn, remindIn, timerIn, unremindIn, wakeIn } from '@/lib/remind-ask'
import { moveIn } from '@/lib/tg/move'
import { ASKS, HUSHES, MOVES, NOT_ASKS, NOT_HUSHES, NOT_MOVES, NOT_PENDINGS, PENDINGS } from '../fixtures/remind'

/** 30.12, находка 9: просьба напомнить узнаётся любыми словами, и дело в ней — без «завтра в 10» и без «пожалуйста» */
const rows = (s: string) => s.trim().split('\n')

describe('просьба напомнить', () => {
  it('узнаётся любыми словами: о чём и когда', () => {
    expect(rows(ASKS).length).toBeGreaterThan(140)
    expect(
      rows(ASKS).map((row) => {
        const said = row.split(' | ')[0]
        const ask = remindIn(said)
        return ask ? `${said} | ${ask.what ?? '—'} | ${ask.when || '—'}` : `${said} | НЕ ПРОСЬБА`
      }),
    ).toEqual(rows(ASKS))
  })
  it('вежливость, обращение и большие буквы дела не меняют', () => {
    for (const row of rows(ASKS)) {
      const said = row.split(' | ')[0]
      const plain = remindIn(said)
      for (const same of [`котик, ${said}`, `${said}, пожалуйста`, `Слушай, ${said}!`]) {
        const got = remindIn(same)
        expect(got?.what?.toLowerCase(), same).toBe(plain?.what?.toLowerCase())
        expect(got?.when.toLowerCase(), same).toBe(plain?.when.toLowerCase())
      }
    }
  })
  it.each(rows(NOT_ASKS))('не просьба: %s', (t) => expect(remindIn(t)).toBeNull())
  it('таймер — отдельно: это отсчёт, а не зов', () => {
    for (const t of ['поставь таймер на 20 минут', 'засеки 15 минут', 'засеки время', 'таймер на 25', 'заведи таймер']) {
      expect(timerIn(t), t).toBe(true)
      expect(remindIn(t), t).toBeNull()
    }
    for (const t of ['поставить таймер на духовку', 'напомни через 20 минут', 'купить таймер', 'сломался таймер']) expect(timerIn(t), t).toBe(false)
  })
  it('«разбуди» и «будильник» — про утро', () => {
    for (const t of ['разбуди меня в 7', 'подними меня в 7', 'поставь будильник на 7', 'буди меня каждый день']) expect(wakeIn(t), t).toBe(true)
    for (const t of ['напомни в 7', 'позови меня в 7', 'поднять настроение']) expect(wakeIn(t), t).toBe(false)
  })
})

describe('«не напоминай»', () => {
  it('понятно, что именно: одно, все, за какой день', () => {
    expect(
      rows(HUSHES).map((row) => {
        const said = row.split(' | ')[0]
        const off = unremindIn(said)
        return off ? `${said} | ${off.what ?? '—'} | ${off.when || '—'} | ${off.all ? 'все' : 'одно'}` : `${said} | НЕ УЗНАНО`
      }),
    ).toEqual(rows(HUSHES))
  })
  it.each(rows(NOT_HUSHES))('это о другом: %s', (t) => expect(unremindIn(t)).toBeNull())
  it('«не напоминай в 10, напомни в 12» — просьба напомнить в 12', () => {
    expect(remindIn('не напоминай в 10, напомни в 12')).toEqual({ what: null, when: 'в 12' })
  })
  it.each(['отмена', 'отмени', 'не надо', 'передумал', 'передумала', 'нет, не надо', 'ой, отмена'])('отбой в ответ на вопрос: %s', (t) => expect(cancelIn(t)).toBe(true))
  it.each(['не надо меня жалеть', 'отменить подписку', 'надо', 'нет', 'в 10'])('не отбой: %s', (t) => expect(cancelIn(t)).toBe(false))
})

describe('«какие у меня напоминания?»', () => {
  it.each(rows(PENDINGS))('показать обещанное: %s', (t) => expect(pendingIn(t)).toBe(true))
  it.each(rows(NOT_PENDINGS))('не об этом: %s', (t) => expect(pendingIn(t)).toBe(false))
})

describe('«отложи», «перенеси», «через час», «попозже»', () => {
  const shown = (said: string) => {
    const m = moveIn(said)
    if (!m) return `${said} | НЕ УЗНАНО`
    const to = m.when || (m.shift !== null ? `${m.shift > 0 ? '+' : ''}${m.shift} ${m.since === 'call' ? 'от него' : 'от сейчас'}` : (m.vague ?? '—'))
    return [said, m.what ?? '—', m.from || '—', to, m.told ? 'прямо' : 'ответ'].join(' | ')
  }
  it('понятно, какое, откуда и куда', () => {
    expect(rows(MOVES).length).toBeGreaterThan(220)
    expect(rows(MOVES).map((row) => shown(row.split(' | ')[0]))).toEqual(rows(MOVES))
  })
  it('обращение, вежливость, большие буквы и «ё» ничего не меняют', () => {
    const same = (a: string, b: string) => expect(shown(a).toLowerCase().replace(/ё/g, 'е').split(' | ').slice(1), a).toEqual(shown(b).toLowerCase().replace(/ё/g, 'е').split(' | ').slice(1))
    for (const row of rows(MOVES)) {
      const said = row.split(' | ')[0]
      same(said.toUpperCase(), said)
      same(said.replace(/ё/g, 'е'), said)
      same(`${said}!`, said)
      if (row.endsWith('прямо')) same(`котик, ${said}`, said)
    }
  })
  it.each(rows(NOT_MOVES))('это о другом: %s', (t) => expect(moveIn(t)).toBeNull())
})

it('занятость — не дело: «я за рулём, напомни через час»', () => {
  expect(remindIn('я за рулём, напомни через час')).toEqual({ what: null, when: 'через час' })
  expect(remindIn('я на работе, напомни вечером позвонить маме')).toEqual({ what: 'Позвонить маме', when: 'вечером' })
  expect(remindIn('напомни в 6, а то я занят')).toEqual({ what: null, when: 'в 6' })
  expect(remindIn('напомни ещё раз')).toEqual({ what: null, when: '' })
  expect(remindIn('напомни дома')).toEqual({ what: null, when: 'когда буду дома' })
  expect(remindIn('напомни убраться дома')).toEqual({ what: 'Убраться дома', when: '' })
})
