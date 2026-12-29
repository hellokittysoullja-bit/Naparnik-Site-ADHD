import { describe, expect, it } from 'vitest'
import { compile, lost } from '@/lib/ai/agents/compile'
import { splitDump } from '@/lib/dump'
import { goesOn, hangs } from '@/lib/hangs'
import { DETAILS } from '../fixtures/details'

/**
 * Уточнение остаётся у своего дела (29.12, №67–68). До этого «купить куртку, тёплую, с капюшоном» становилось тремя
 * карточками, «узнать, какие анализы нужны» — двумя, а «купить хлеб, торт, свечи» теряло торт
 */
const words = (t: string): string[] => t.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) ?? []

describe('дело и его подробности', () => {
  it(`сервер: во фразе столько дел, сколько назвал человек (${DETAILS.length})`, () => {
    const wrong = DETAILS.filter(([t, n]) => compile(t).length !== n).map(([t, n]) => `${t} → ${n}: ${compile(t).join(' | ')}`)
    expect(wrong).toEqual([])
  })
  it('телефон без сети: то же правило', () => {
    const wrong = DETAILS.filter(([t, n, p]) => splitDump(t).length !== (p ?? n)).map(([t, n, p]) => `${t} → ${p ?? n}: ${splitDump(t).join(' | ')}`)
    expect(wrong).toEqual([])
  })
  it('телефон не теряет ни слова', () => {
    // «и», «а», «ещё» между делами — связка, а не слово дела
    const link = /^(?:и|а|но|еще|потом|затем|также|надо|нужно|мне)$/
    const gone = DETAILS.map(([t]) => [t, words(t).filter((w) => !link.test(w) && !words(splitDump(t).join(' ')).includes(w))] as const).filter(([, w]) => w.length)
    expect(gone).toEqual([])
  })
  it('сервер не теряет ни слова со своим смыслом', () => {
    const reason = /а то |потому что|если не заплачу|пока не забыл|устала|не успеваю|болит|срочно в банк/
    expect(DETAILS.filter(([t]) => !reason.test(t) && lost(t, compile(t).join(' '))).map(([t]) => `${t} → ${compile(t).join(' | ')}`)).toEqual([])
  })
})

/** То, чего в списке выше нет: любые вещи под любым глаголом. Числа свои, чтобы каждый прогон был одинаковым */
describe('списки из случайных вещей', () => {
  const VERBS = 'купить забрать отнести помыть почистить найти заказать отдать продать собрать подготовить проверить обсудить посмотреть прочитать распечатать отправить записать нарисовать повесить'.split(' ')
  const THINGS =
    'хлеб молоко торт свечи отчёт таблица балкон зеркало картошка рюкзак зарядка договор справка кроссовки шторы полка велосипед ноутбук посылка книга письмо анкета билет лекарство подушка кастрюля чайник гитара пылесос духовка плита куртка сапоги паспорт карта фотография варенье огурцы макароны рис гречка соль перец масло клей краска обои плитка люстра розетка шкаф комод зеркала одеяла простыни полотенца носки ремень очки часы кольцо серьги шампунь мыло порошок губка мусор коробки'.split(' ')
  let seed = 20261229
  const next = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed % n
  }
  const lists = Array.from({ length: 400 }, () => {
    const things = Array.from({ length: 2 + next(5) }, () => THINGS[next(THINGS.length)])
    const uniq = [...new Set(things)]
    const verb = next(4) ? `${VERBS[next(VERBS.length)]} ` : ''
    return [verb + uniq.join(next(5) ? ', ' : ' и '), uniq] as const
  })
  it('сервер: каждая вещь есть в записях', () => {
    expect(lists.filter(([t]) => lost(t, compile(t).join(' '))).map(([t]) => `${t} → ${compile(t).join(' | ')}`)).toEqual([])
  })
  it('телефон: каждая вещь есть в записях, и ни одной чужой', () => {
    const wrong = lists.filter(([t, things]) => {
      const kept = words(splitDump(t).join(' '))
      return !things.every((x) => kept.includes(words(x)[0])) || kept.some((w) => !words(t).includes(w))
    })
    expect(wrong.map(([t]) => `${t} → ${splitDump(t).join(' | ')}`)).toEqual([])
  })
})

describe('общее правило без словаря', () => {
  it('новое дело не приклеивается: глагол, вещь, место', () => {
    for (const t of ['позвонить маме', 'молоко', 'красивая открытка', 'новый телефон', 'в банк', 'на почту', 'к врачу', 'что подарить маме', 'где ключи', 'грузчиков', 'архив', 'перерыв', 'кредит', 'салат'])
      expect([t, hangs(t, 'Купить хлеб')]).toEqual([t, false])
  })
  it('подробность приклеивается: какой, для кого, как, когда, чем', () => {
    for (const t of ['свежий', 'для мамы', 'без глютена', 'срочно', 'если будет время', 'который просила мама', 'чтобы хватило', 'взяв с собой пакет', 'не торопясь', 'кончился ещё вчера'])
      expect([t, hangs(t, 'Купить хлеб')]).toEqual([t, true])
  })
  it('один предлог на всех: «с уроками, рефератами», «к друзьям, коллегам»; «к врачу» и «хлам» — нет', () => {
    expect(goesOn('коллегам', 'Обратиться к друзьям')).toBe(true)
    expect(goesOn('слоями и компонентами', 'Изучить работу с фреймами')).toBe(true)
    expect(goesOn('хлам', 'Зайти к друзьям')).toBe(false)
    expect(goesOn('молоко', 'Зайти к друзьям')).toBe(false)
  })
})
