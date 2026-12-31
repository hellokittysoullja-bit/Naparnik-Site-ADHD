import { describe, expect, it } from 'vitest'
import { talkReply } from '@/lib/brain/answer'
import { calendar } from '@/lib/brain/calendar'
import { sums } from '@/lib/brain/sums'

/**
 * Счёт и календарь второго круга (31.12). Случайные примеры сверяются с независимым счётом: дроби — перебором общего
 * знаменателя, уравнения — подстановкой, дни — настоящим календарём, часы — минутами
 */
const NOW = Date.parse('2026-12-31T11:20:00Z')
const now = { now: NOW, tz: 180 }
const say = (said: string) => talkReply({ said, turns: [], now: NOW, tz: 180, memo: null, where: { place: 'site', calls: false } })!.text

function dice(seed: number) {
  let s = seed
  const next = () => ((s = (s * 48271) % 2147483647) / 2147483647)
  return (a: number, b: number) => a + Math.floor(next() * (b - a + 1))
}
/** «*11/6*, то есть …», «*минус 1/2*», «*3*» → число */
const back = (text: string | null) => {
  const m = /\*(?:х = )?(минус )?([\d ]+(?:,\d+)?)(?:\/(\d+))?/u.exec(text ?? '')
  if (!m) return NaN
  return ((m[1] ? -1 : 1) * Number(m[2].replace(/ /g, '').replace(',', '.'))) / Number(m[3] ?? 1)
}

describe('дроби, уравнения и чужие примеры', () => {
  it('дроби: 400 случайных примеров против общего знаменателя', () => {
    const d = dice(7)
    for (let i = 0; i < 400; i++) {
      const [a, b, c, e] = [d(1, 12), d(2, 12), d(1, 12), d(2, 12)]
      const op = ['+', '-', '*'][d(0, 2)]
      const top = op === '*' ? a * c : op === '+' ? a * e + c * b : a * e - c * b
      const out = sums(`${a}/${b} ${op} ${c}/${e}${d(0, 1) ? ' сколько будет' : ''}`)
      expect(back(out), `${a}/${b}${op}${c}/${e} → ${out}`).toBeCloseTo(top / (b * e), 8)
    }
  })

  it('уравнения: 300 случайных, корень известен заранее', () => {
    const d = dice(11)
    for (let i = 0; i < 300; i++) {
      const [x, a, c] = [d(-9, 15), d(2, 9), d(-30, 40)]
      const b = a * x + c
      const said = `${a}х${c < 0 ? '-' : '+'}${Math.abs(c)}=${b}`
      expect(back(sums(said)), said).toBe(x)
    }
  })

  it('квадратные: корни подходят', () => {
    const d = dice(13)
    for (let i = 0; i < 100; i++) {
      const [p, q] = [d(-9, 9), d(-9, 9)]
      const [b, c] = [-(p + q), p * q]
      const said = `х²${b ? `${b < 0 ? '-' : '+'}${Math.abs(b)}х` : ''}${c ? `${c < 0 ? '-' : '+'}${Math.abs(c)}` : ''}=0`
      const text = sums(said)!
      const roots = [...text.matchAll(/х = (минус )?(\d+)/gu)].map((m) => (m[1] ? -1 : 1) * Number(m[2]))
      expect(roots, `${said} → ${text}`).toEqual(p === q ? [p] : [Math.min(p, q), Math.max(p, q)])
    }
  })

  it('чужой пример: неверный поправит, верный подтвердит', () => {
    const d = dice(17)
    for (let i = 0; i < 200; i++) {
      const [a, b] = [d(2, 30), d(2, 30)]
      const op = ['+', '-', '*'][d(0, 2)]
      const real = op === '+' ? a + b : op === '-' ? a - b : a * b
      const lie = real + d(1, 5)
      const no = sums(`${a}${op}${b}=${lie} ${['согласись', 'да?', 'верно?', 'правильно'][d(0, 3)]}`)
      expect(no, `${a}${op}${b}=${lie}`).toMatch(/Нет|Не соглашусь|нет:/u)
      expect(back(no)).toBe(real)
      expect(sums(`${a}${op}${b}=${real} верно`)).toMatch(/^(?:Да|Всё|\*)/u)
    }
    expect(sums('дважды два пять')).toContain('*4*')
    expect(sums('5 умножить на 5 будет 30, да?')).toContain('*25*')
  })

  it('проценты и доли', () => {
    expect(sums('1/5 в процентах')).toBe('*20* процентов.')
    expect(sums('три четверти в процентах')).toBe('*75* процентов.')
    expect(sums('сколько процентов это 3 из 8')).toBe('*37,5* процента.')
    expect(sums('2/3 от 60')).toBe('*40*.')
    expect(sums('3/8 в десятичную дробь')).toBe('*0,375*.')
  })

  it('обычные слова с цифрами — не примеры', () => {
    for (const x of ['встреча 12/5', 'урок 8:30-9:15', 'мне 25, это 1/4 века', 'алгебра номер 5', '31/12', 'люблю семью', 'звони 8-900-123-45-67', 'половина дел сделана', 'у меня 2 яблока и 3 груши', 'х5 закрыт, схожу в другой']) {
      expect(sums(x), x).toBeNull()
    }
  })
})

describe('дни и часы от слов человека', () => {
  const WEEK = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
  it('«если сегодня вторник, какой день через N дней»: 300 случайных против календаря', () => {
    const d = dice(19)
    for (let i = 0; i < 300; i++) {
      const [w, n] = [d(0, 6), d(1, 400)]
      // 3 января 2027 — воскресенье
      const real = new Date(Date.UTC(2027, 0, 3 + w + n)).getUTCDay()
      const said = [`если сегодня ${WEEK[w]}, какой день будет через ${n} дней`, `сегодня ${WEEK[w]}, а через ${n} дней что будет`][d(0, 1)]
      expect(calendar(said, now)?.toLowerCase(), said).toContain(`*${WEEK[real]}*`)
    }
  })
  it('вчера, завтра, послезавтра', () => {
    expect(calendar('какой день недели был вчера если завтра суббота', now)).toBe('*Четверг*.')
    expect(calendar('позавчера был понедельник какой день послезавтра', now)).toBe('*Пятница*.')
    expect(calendar('сегодня среда?', now)).toMatch(/^Нет, сегодня \*четверг\*/u)
    expect(calendar('завтра пятница, надо сдать отчёт', now)).toBeNull()
  })
  it('часы: 200 случайных промежутков', () => {
    const d = dice(23)
    for (let i = 0; i < 200; i++) {
      const [a, b] = [d(0, 1439), d(0, 1439)]
      if (a === b) continue
      const hm = (x: number) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`
      const out = calendar(`сколько времени с ${hm(a)} до ${hm(b)}`, now)!
      const h = Number(/(\d+) час/u.exec(out)?.[1] ?? 0)
      const m = Number(/(\d+) минут/u.exec(out)?.[1] ?? 0)
      expect(h * 60 + m, `${hm(a)}–${hm(b)} → ${out}`).toBe((b - a + 1440) % 1440)
    }
  })
  it('сроки: 200 случайных отрезков по календарю', () => {
    const d = dice(29)
    const MONTH = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
    for (let i = 0; i < 200; i++) {
      const [m1, a] = [d(0, 11), d(1, 28)]
      const n = d(1, 60)
      const end = new Date(Date.UTC(2026, m1, a + n))
      const said = `с ${a} ${MONTH[m1]} по ${end.getUTCDate()} ${MONTH[end.getUTCMonth()]} сколько дней`
      expect(calendar(said, now), said).toMatch(new RegExp(`^\\*${n + 1} д.*Без первого ${n}\\.$`, 'u'))
    }
  })
  it('сколько суббот в месяце, сколько лет прошло', () => {
    expect(calendar('сколько четвергов в январе 2027', now)).toBe('*4*: 7, 14, 21 и 28 числа.')
    expect(calendar('сколько лет прошло с 1945 года', now)).toContain('*81*')
  })
})

describe('кот отвечает на это в разговоре', () => {
  const ROWS: readonly [string, RegExp][] = [
    ['2+2=5 согласись', /\*4\*/],
    ['реши уравнение 2х+6=20', /х = 7/],
    ['3/4 + 1/8', /7\/8/],
    ['встал в 7:45, пары в 9:20, сколько у меня есть', /1 час 35 минут/],
    ['с 5 по 23 марта сколько дней', /19 дней/],
    ['2 км пешком это сколько', /25 минут/],
    ['сколько секунд в часе и двадцати минутах', /4800/],
    ['сколько грамм в 2 килограммах', /2000/],
    ['скидка 30 процентов на куртку за 5990', /4193/],
  ]
  it.each(ROWS)('%s', (said, want) => expect(say(said)).toMatch(want))
})
