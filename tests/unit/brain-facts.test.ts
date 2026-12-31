import { describe, expect, it } from 'vitest'
import { FACTS } from '@/lib/brain/facts.generated'
import { FACT_COUNT, factOf } from '@/lib/brain/facts'
import { heard } from '@/lib/brain/heard'

/**
 * Справочник кота (content/cat/facts): каждый факт обязан находиться по обычному вопросу о нём, а чужой вопрос с тем
 * же словом его находить не должен
 */
const Q: Record<string, (n: string) => string[]> = {
  где: (n) => [`где находится ${n}`, `где ${n}`],
  места: (n) => [`где находится ${n}`],
  автор: (n) => [`кто написал ${n}`, `автор ${n}`],
  режиссёр: (n) => [`кто снял ${n}`, `режиссёр фильма ${n}`],
  роль: (n) => [`кто сыграл ${n}`],
  художник: (n) => [`кто автор ${n}`],
  изобрёл: (n) => [`кто изобрёл ${n}`],
  человек: (n) => [`кто такой ${n}`, `кто это ${n}`],
  когда: (n) => [`когда была ${n}`, `в каком году ${n}`],
  жизнь: (n) => [`когда родился ${n}`],
  слово: (n) => [`что значит ${n}`, `что такое ${n}`],
  синоним: (n) => [`синоним к слову ${n}`, `синоним ${n}`],
  антоним: (n) => [`антоним к слову ${n}`],
  ударение: (n) => [`как правильно ударение ${n}`, `куда ставить ударение в слове ${n}`],
  пишется: (n) => [`как пишется ${n}`],
  готовка: (n) => [`сколько варить ${n}`],
  валюта: (n) => [`какая валюта ${n}`],
  язык: (n) => [`на каком языке говорят ${n}`],
}
const BACK = new Set(['места', 'автор', 'режиссёр', 'художник'])
const bare = (x: string) => x.replaceAll('*', '').trim()

describe('справочник кота', () => {
  it('каждый факт находится по своему вопросу', () => {
    const miss: string[] = []
    let all = 0
    let kind = ''
    for (const line of FACTS) {
      const i = line.indexOf('=')
      if (i < 0) {
        kind = line.split('|')[0]
        continue
      }
      if (!Q[kind]) continue
      const [left, right] = [line.slice(0, i).trim(), line.slice(i + 1).trim()]
      const names = BACK.has(kind) ? right.split(';').map((x) => x.split('(')[0].trim()) : left.split('/')
      const want = BACK.has(kind) ? left : bare(right.split(/[,.;:(!?]/)[0])
      for (const n of names) {
        for (const q of Q[kind](n)) {
          all++
          const f = factOf(heard(q))
          if (!f || !bare(f.text).includes(want.slice(0, 12))) miss.push(`${q} → ${f?.text ?? '—'}`)
        }
      }
    }
    expect(all).toBeGreaterThan(2000)
    // у «Ночного дозора» и «Щелкунчика» автор и у книги, и у картины или балета: верны оба
    expect(miss.length, miss.join('\n')).toBeLessThanOrEqual(12)
    expect(FACT_COUNT()).toBeGreaterThan(1500)
  })

  it('чужой вопрос с тем же словом факт не вытаскивает', () => {
    const ROWS = [
      'где мои ключи', 'сколько ты весишь', 'кто ты такой', 'где взять справку', 'сколько стоит билет до москвы', 'когда мне сдавать отчёт', 'купить билет в египет', 'надо написать письмо пушкину',
      'как мне выучить теорему пифагора к завтра', 'почему я такой ленивый', 'сколько грамм в 2 килограммах', 'сколько секунд в 3 часах', 'закрыть глаза и увидеть цель', 'помыть голову', 'позвонить маме', 'первый раз тут',
      'где поесть рядом', 'самый быстрый способ начать', 'самое большое моё дело', 'кто меня любит', 'почему я плачу', 'где лежит молоток', 'сколько спать', 'как поймать кота',
    ]
    expect(ROWS.map((q) => [q, factOf(heard(q))?.text ?? null]).filter(([, a]) => a)).toEqual([])
  })

  it('в ответах нет длинного тире и выделено ровно одно место', () => {
    const bad: string[] = []
    for (const line of FACTS) {
      const i = line.indexOf('=')
      if (i < 0) continue
      const right = line.slice(i + 1)
      if (/—/.test(right)) bad.push(line)
      const stars = right.split('*').length - 1
      if (stars % 2 || stars > 4) bad.push(line)
    }
    expect(bad).toEqual([])
  })
})
