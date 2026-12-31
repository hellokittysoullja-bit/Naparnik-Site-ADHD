import { describe, expect, it } from 'vitest'
import { talkReply } from '@/lib/brain/answer'
import { ANSWERS } from '@/lib/brain/answers.generated'
import { find } from '@/lib/brain/find'
import { fuse } from '@/lib/brain/fuse'
import { heard } from '@/lib/brain/heard'
import { meaning, sense } from '@/lib/brain/sense'
import { shelfOfAll, sift } from '@/lib/brain/thread'
import { STRANGERS } from '../fixtures/brain-questions'

/**
 * Модель смысла (31.12): узнаёт сказанное другими словами. Поиск по словам находил верную карточку в 50 вопросах из 143, вместе со
 * смыслом — в двух третях. Здесь — что она не сломалась при пересборке, не решает за слова и не хватает чужое
 */
const now = Date.parse('2026-12-31T11:20:00Z')
const ask = (said: string) => talkReply({ said, turns: [], now, tz: 180, memo: null, where: { place: 'site', calls: false } })!
const near = (a: string, b: string) => {
  const x = meaning(a)!
  const y = meaning(b)!
  return x.reduce((s, v, i) => s + v * y[i], 0)
}

describe('смысл фразы', () => {
  it('одно и то же другими словами ближе, чем похожие слова о другом', () => {
    expect(near('не могу уснуть, мысли крутятся', 'лежу ночью и думаю обо всём')).toBeGreaterThan(near('не могу уснуть, мысли крутятся', 'не могу найти ключи'))
    expect(near('забываю всё на свете', 'вылетает из головы')).toBeGreaterThan(near('забываю всё на свете', 'всё на свете надоело'))
    expect(near('страшно идти к врачу', 'боюсь зубного')).toBeGreaterThan(near('страшно идти к врачу', 'идти в магазин лень'))
  })
  it('опечатка и другое окончание смысла не меняют', () => {
    // ближе к себе с тремя опечатками, чем к любой соседней беде
    for (const other of ['не могу уснуть', 'не могу начать разговор', 'не знаю с чего начать уборку', 'не успеваю сдать отчёт'])
      expect(near('не могу начать курсовую', 'не магу начат курсавую'), other).toBeGreaterThan(near('не могу начать курсовую', other))
    expect(near('прокрастинирую целый день', 'прокрастинировала целыми днями')).toBeGreaterThan(near('прокрастинирую целый день', 'целый день убираюсь'))
  })
  it('пустое и одни знаки — без смысла, но и без ошибки', () => {
    for (const x of ['', '   ', '!!!', '🙂']) expect(sense(x)).toBeNull()
  })
  it('своя живая формулировка почти всегда ведёт к своей карточке', () => {
    const cards = ANSWERS.filter((c) => c.part !== 'aside' && c.ask.length)
    let first = 0
    let all = 0
    for (const [i, card] of cards.entries()) {
      if (i % 3) continue
      const s = sense(card.ask[0])!
      const own = s.of(card)
      all++
      if (cards.filter((c) => s.of(c) > own).length < 3) first++
    }
    expect(first / all).toBeGreaterThan(0.93)
  })
})

describe('слова и смысл вместе', () => {
  it('вопрос незнакомого человека находит свою карточку', () => {
    const shelf = shelfOfAll().all
    const lost: string[] = []
    for (const [said, cards] of STRANGERS) {
      const h = heard(said)
      const rows = find(shelf, said)
      const top = fuse(shelf, rows, sift(rows, h, said), h, said).list.slice(0, 3).map((x) => x.card.id)
      if (!top.some((id) => cards.split(' ').includes(id))) lost.push(`${said} → ${top.join(' ')}, ждали ${cards}`)
    }
    // три четверти сразу или среди трёх первых; остальное — вопросы, где слов мало и карточек на них две-три
    expect(lost.length / STRANGERS.length, lost.join('\n')).toBeLessThan(0.25)
  })
  it('и ответ даёт она, а не соседняя', () => {
    const right = STRANGERS.filter(([said, cards]) => cards.split(' ').includes(ask(said).key ?? ''))
    expect(right.length / STRANGERS.length).toBeGreaterThan(0.68)
  })
  it('чужой вопрос про «кнопку», «дерево», «звук» в приложение не ведёт, свой разговорный ведёт', () => {
    for (const x of ['как обновить аватарку', 'почему остров бали дорогой', 'как поставить памятник', 'звук стиралки странный', 'как удалить аккаунт в игре у сына']) expect(ask(x).kind, x).not.toBe('app')
    for (const [x, id] of [
      ['СТОП как на паузу поставить в дверь звонят', 'fok-pauza'],
      ['как включить дождик вместо костра', 'fok-zvuk'],
      ['хочу чтоб тебя звали Гоша', 'app-imya-kota'],
      ['у меня экран тухнет через 30 секунд и я не вижу сколько осталось', 'fok-ekran'],
      ['как добавить подругу чтоб вместе сидеть в фокусе', 'app-ostrov-obshchiy'],
    ]) expect(ask(x).key, x).toBe(id)
  })
})
