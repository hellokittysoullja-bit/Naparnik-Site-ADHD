import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compile } from '@/lib/ai/agents/compile'
import { DUMP_MAX, HELLO, NO_DEALS, asWritten, cutDump, inOneLine, readDump, splitDump } from '@/lib/dump'
import { careOf, feelingOf } from '@/lib/care'

/**
 * Правило одно на Дом, «Дела», «Мысль» и бота (29.12, №65–68): написанное не пропадает. Проверяется не примерами, а
 * перебором: 36 видов данных × 58 видов фраз, оба разбора — серверный и тот, что работает в телефоне без сети
 */
const FACTS = ['14:30', 'в 9', '89161234567', '8 (916) 123-45-67', '+7 916 123 45 67', '1500 руб', '1.5 млн', '15%', 'кв. 8', 'ул. Ленина, д. 5', 'https://ya.ru/doc?id=1,2', 'marina@site.ru', 'Лене', 'Марине Ивановне', 'Иванову', 'Петербург', '30.12', '5 января', 'завтра', 'в субботу', 'после обеда', 'до пятницы', '№ 4521', 'А4', '3 шт', '2 кг', '10 слайдов', '«Мастер и Маргарита»', 'отчёт_v2.docx', 'каб. 214', '47К8', '10-12', '2026', 'SU 1234', 'СНИЛС', 'Wi-Fi']
const PHRASES = ['купить хлеб F', 'F купить хлеб', 'позвонить F', 'F позвонить', 'отчёт F', 'F отчёт', 'забрать посылку, F', 'F, забрать посылку', 'встреча F у метро', 'мама просила купить F', 'мама просила забрать посылку F', 'клиент просил прислать F', 'не забыть F', 'надо F', 'кончился корм F', 'не сделал отчёт F', 'если не успею, F', 'у Маши F', 'купить: хлеб, F, молоко', 'посуда F', 'стоматолог F', 'хочу F', 'я опять забыл про F', 'сломался принтер F', 'ребёнок кашляет, F врачу позвонить', 'отправить документы F и позвонить маме', 'и F тоже', 'а F', 'экзамен F', 'напомни F', '- F', '1. F\n2. купить хлеб', 'Дела:\nF\nпосуда',
  // метка и список: строкой, через тире, столбиком, со значками, в скобках и рядом со смайликом
  'F: хлеб, молоко', 'Аптека: F, бинт', 'Маша: F', 'Маша: скинуть F, ответить', 'Завтра: F, отчёт', 'F — отчёт', 'отчёт — F', 'Маша — F, позвонить маме', 'Аптека:\nF\nбинт', 'Понедельник\nF\nотчёт', 'Купить:\n- F\n- хлеб', 'Подготовиться к экзамену:\nF\nпрочитать главу',
  'Не забыть: F', 'Вопрос: F', 'отчёт\nF', 'F\nотчёт', 'Купить продукты (хлеб, F)', 'отчёт (F)', '«F, хлеб»', 'Отчёт, т.е. F', 'устал :( F', 'F :) позвонить маме', 'ПОМЫТЬ ПОСУДУ F', 'Дети: Маша — F, Петя — бассейн', 'Работа: F']
const DAY_ALONE = ['надо F', 'хочу F', 'и F тоже', 'а F', '- F', '1. F\n2. купить хлеб', 'Дела:\nF\nпосуда', 'Понедельник\nF\nотчёт', 'устал :( F']
const norm = (t: string) => t.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '')
const start = (w: string) => norm(w).slice(0, Math.max(3, Math.min(5, w.length - 2)))

describe('написанное не пропадает', () => {
  for (const [name, parse] of [['сервер', compile], ['телефон без сети', splitDump]] as const)
    it(`${name}: номер, час, имя, адрес, ссылка остаются в записи, куда бы их ни поставили`, { timeout: 60_000 }, () => {
      const lost: string[] = []
      for (const phrase of PHRASES)
        for (const fact of FACTS) {
          const text = phrase.replace('F', fact)
          const got = readDump(text, parse)
          const all = norm(got.items.join(' '))
          const gone = (fact.match(/\d+/g) ?? []).some((d) => !all.includes(d)) || (fact.match(/\p{L}{3,}/gu) ?? []).some((w) => !all.includes(start(w)))
          // «надо завтра», «и в субботу тоже» — день без дела: записывать нечего
          const dayAlone = /^(?:завтра|в субботу)$/.test(fact) && DAY_ALONE.includes(phrase)
          if ((gone || !got.items.length) && !dayAlone) lost.push(`${text} → ${got.items.join(' | ')}`)
          if (!got.items.length) expect(got.reply, text).toBeTruthy()
        }
      expect(lost).toEqual([])
    })
  it('ни одна из живых записей не исчезает: либо дело, либо слова кота', () => {
    const file = (f: string) => readFileSync(`research/27-breakdown/batch12/${f}`, 'utf8').split('\n')
    const phrases = [...new Set(file('candidates.txt').map((l) => (l.split('\t')[1] ?? '').trim()).filter(Boolean))].filter((_, i) => i % 4 === 0)
    expect(phrases.length).toBeGreaterThan(300)
    const silent = phrases.filter((t) => {
      const d = readDump(t, compile)
      return !d.items.length && !d.reply
    })
    expect(silent).toEqual([])
    // без дела остаются только чувства, беда и приветствия
    const lost = phrases.filter((t) => !readDump(t, compile).items.length && !feelingOf(t) && !careOf(t) && !HELLO.test(t))
    expect(lost).toEqual([])
  })
})

describe('разбор без сети', () => {
  it('час, дробь и дата не режутся, деталь остаётся у своего дела', () => {
    expect(splitDump('Забрать ребёнка в 18:30, заплатить 1.500,50 до 31.12.2026')).toEqual(['Забрать ребёнка в 18:30', 'Заплатить 1.500,50 до 31.12.2026'])
    expect(splitDump('Презентация, 10 слайдов, до завтра')).toEqual(['Презентация, 10 слайдов, до завтра'])
    expect(splitDump('ул. Ленина, д. 5. Позвонить маме')).toEqual(['Ул. Ленина, д. 5', 'Позвонить маме'])
  })
  it('связка в начале строки — не дело; заголовок списка тоже', () => {
    expect(splitDump('а ещё посуда')).toEqual(['Посуда'])
    expect(splitDump('Дела на сегодня:\n1. посуда\n2) стирка\n☐ отчёт')).toEqual(['Посуда', 'Стирка', 'Отчёт'])
  })
  it('список из 60 строк — 60 дел', () => {
    expect(splitDump(Array.from({ length: 60 }, (_, i) => `${i + 1}. дело номер ${i}`).join('\n'))).toHaveLength(60)
  })
  it('запись — словами человека: «iPhone» и ссылка не меняются', () => {
    expect(asWritten('- купить хлеб')).toBe('Купить хлеб')
    expect(asWritten('iPhone почистить')).toBe('iPhone почистить')
    expect(asWritten('ya.ru/doc')).toBe('ya.ru/doc')
  })
})

describe('чувства и беда рядом с делами', () => {
  it('чувство не становится делом, кот отвечает; дело рядом остаётся', () => {
    expect(readDump('мне плохо')).toEqual({ items: [], reply: feelingOf('мне плохо') })
    expect(readDump('я устала, но надо сдать отчёт', compile).items).toEqual(['Сдать отчёт'])
    expect(readDump('Привет')).toEqual({ items: [], reply: NO_DEALS })
  })
  it('беда: слова о ней не в «Делах», но и не пропали — остаются в поле; остальные дела кладутся', () => {
    const d = readDump('купить хлеб, не хочу жить, позвонить маме')
    expect(d.care).toBe('life')
    expect(d.items).toEqual(['Купить хлеб', 'Позвонить маме'])
    expect(d.left).toMatch(/не хочу жить/)
  })
  it('пустое поле — ни дел, ни слов кота', () => {
    for (const t of ['', '   ', '…', '--', '!!!']) expect(readDump(t)).toEqual({ items: [] })
  })
})

// 29.12, №64: «дело» ложилось делом «Составить список дел на завтра», а «что-то» — как есть
describe('пустые слова — не дело', () => {
  it.each(['дело', 'дела', 'дел много', 'что-то', 'всё', 'не знаю', 'привет', 'мне надо', 'ок'])('«%s»: ничего не ложится, кот отвечает', (t) => {
    for (const read of [compile, splitDump]) expect(readDump(t, read), t).toMatchObject({ items: [], reply: NO_DEALS })
  })
  it('рядом с делами они не превращаются в чужое дело и карточкой не ложатся', () => {
    // до 30.12 «Дело» оставалось записью: терять в нём нечего, а карточка «Дело» — та самая болезнь
    for (const read of [compile, splitDump]) expect(readDump('дело, позвонить маме', read).items).toEqual(['Позвонить маме'])
    expect(readDump('дела на сегодня: посуда, стирка', compile).items).toEqual(['Помыть посуду', 'Постирать бельё'])
    for (const read of [compile, splitDump]) expect(JSON.stringify(readDump('дело, позвонить маме', read))).not.toContain('Составить список')
  })
  it('«хоть что-нибудь» и «хотя бы час» — суть дела, а не слова-паразиты', () => {
    for (const t of ['Сделать хоть что-нибудь', 'Начать хоть с чего-то', 'Сделать хотя бы минимум', 'Позаниматься хотя бы час']) expect(readDump(t.toLowerCase(), compile).items, t).toEqual([t])
    for (const t of ['помыть хоть посуду', 'помыть хотя бы посуду', 'хотя бы посуду помыть']) expect(readDump(t, compile).items, t).toEqual(['Помыть посуду'])
  })
  it('вопрос с предлогом впереди остаётся вопросом: слова не переставляются', () => {
    for (const t of ['На чём поехать в аэропорт', 'О чём написать эссе', 'В чём пойти на свадьбу', 'С чего начать диплом', 'К кому обратиться по налогам']) expect(readDump(t.toLowerCase(), compile).items).toEqual([t])
  })
})

describe('длинный и вставленный текст', () => {
  it('список, вставленный в поле для одного дела, не слипается в одно', () => {
    expect(inOneLine('1. хлеб\r\n2. молоко\n\n- яйца')).toBe('хлеб; молоко; яйца')
    expect(splitDump(inOneLine('хлеб\nмолоко\nяйца'))).toEqual(['Хлеб', 'Молоко', 'Яйца'])
    expect(inOneLine('одно дело')).toBe('одно дело')
  })
  it('длиннее предела — хвост остаётся, а не обрезается молча; граница по строке', () => {
    const line = 'позвонить в домоуправление по поводу счётчика'
    const text = Array.from({ length: 200 }, (_, i) => `${line} ${i}`).join('\n')
    const [now, later] = cutDump(text)
    expect(now.length).toBeLessThanOrEqual(DUMP_MAX)
    expect(now.endsWith('\n')).toBe(true)
    expect(`${now}${later}`).toBe(text)
    // ни одной записи не потеряно, пока хвост дочитывается по частям
    let rest = text
    let n = 0
    while (rest) {
      const [a, b] = cutDump(rest)
      n += splitDump(a).length
      rest = b
    }
    expect(n).toBe(200)
    expect(cutDump('коротко')).toEqual(['коротко', ''])
    // без единой границы — режем по пределу, хвост цел
    const solid = 'а'.repeat(DUMP_MAX + 50)
    expect(cutDump(solid).join('')).toBe(solid)
  })
})
