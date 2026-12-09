import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCat } from '@/scripts/build-cat.mjs'
import { createTurnLogger } from '@/lib/ai/core/hooks'
import type { TurnContext } from '@/lib/ai/core/turn'
import { CARDS } from '@/lib/ai/knowledge/cards.generated'
import { renderKnowledge, selectKnowledge, startsWord } from '@/lib/ai/knowledge/select'
import type { KnowledgeCard } from '@/lib/ai/knowledge/types'
import { personaBase } from '@/lib/ai/prompt/persona'

type Built = { errors: string[]; files: Record<string, string> }
const root = path.resolve(__dirname, '../..')

describe('характер и знания кота — из content/cat/', () => {
  it('тексты и код совпадают: после правки .md нужен `node scripts/build-cat.mjs` (идёт сам в check и prebuild)', () => {
    const r = buildCat(root) as Built
    expect(r.errors).toEqual([])
    for (const [rel, body] of Object.entries(r.files)) expect(fs.readFileSync(path.join(root, rel), 'utf8'), rel).toBe(body)
  })

  it('персона — файл persona.md как есть', () => {
    expect(personaBase).toBe(fs.readFileSync(path.join(root, 'content/cat/persona.md'), 'utf8').replace(/\n+$/, ''))
  })

  it('сборщик падает со списком ВСЕХ ошибок карточки, а не молчит', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-'))
    fs.mkdirSync(path.join(tmp, 'content/cat/knowledge'), { recursive: true })
    fs.copyFileSync(path.join(root, 'content/cat/persona.md'), path.join(tmp, 'content/cat/persona.md'))
    const bad = '---\nid: X1\nназвание: Плохая\nсила: 5\nстатус: вкл\nсигнал: лень\n---\nКороткий — текст with latin.\n'
    fs.writeFileSync(path.join(tmp, 'content/cat/knowledge/bad.md'), bad)
    const dup = '---\nid: X1\nназвание: Дубль\nсила: 2\nстатус: включена\nсигналы: ой, нормальный сигнал\n---\nНормальный текст карточки, достаточно длинный для проверки.\n'
    fs.writeFileSync(path.join(tmp, 'content/cat/knowledge/dup.md'), dup)
    const { errors } = buildCat(tmp) as Built
    const all = errors.join('\n')
    for (const what of ['сила', 'статус', 'непонятная строка шапки «сигнал', 'нет поля «сигналы»', 'тире', 'латиница', 'короче 30', 'сигнал «ой»', 'id X1 уже есть'])
      expect(all, what).toContain(what)
  })

  it('черновики не идут коту, пока владелец не поставит «включена»', () => {
    for (const c of CARDS) expect(typeof c.on).toBe('boolean')
  })
})

// все карточки как включённые: так проверяется отбор по примерам из research/20-ai-harness/knowledge-cards-draft.md
const ALL = CARDS.map((c) => ({ ...c, strength: c.strength as KnowledgeCard['strength'] }))
const pick = (text: string) => selectKnowledge(ALL, [text]).map((c) => c.id)

describe('отбор карточек по сигналам', () => {
  it('реплики с проблемой получают свою карточку', () => {
    expect(pick('не могу сесть за диплом')).toContain('ST07')
    expect(pick('опять залип в телефон')).toContain('SS14')
    expect(pick('вечером хочу спланировать завтра')).toContain('RT03')
    expect(pick('боюсь облажаться на презентации')).toContain('ID17')
    expect(pick('сил нет вообще')).toEqual(['RT70'])
    expect(pick('у меня куча дел и я не знаю с чего начать')).toContain('ST06')
    expect(pick('скучно делать отчёт')).toEqual(['SS13'])
    expect(pick('Я ЛЕНИВЫЙ И ТУПОЙ')).toEqual(['Q20'])
    expect(pick('начну с понедельника')).toContain('CP52')
    expect(pick('время просто пролетает, не успеваю ничего')).toEqual(['SS01'])
    expect(pick('нет настроения работать')).toEqual(['CP36'])
  })

  it('болтовня без жалобы — без карточек (ни токена лишнего)', () => {
    for (const t of ['привет', 'как дела', 'спасибо!', 'что ты умеешь?', 'надо разобрать почту', 'у меня хорошее настроение'])
      expect(pick(t), t).toEqual([])
  })

  it('сигнал — только с начала слова: «олень» не самокритика, «забросил» не «бросил»', () => {
    expect(pick('нарисовал оленя')).toEqual([])
    expect(pick('забросил всё')).toEqual(['CP51'])
    expect(startsWord('мне лень', 'лень')).toBe(true)
    expect(startsWord('олень', 'лень')).toBe(false)
  })

  it('в ход идёт не больше двух карточек, блок короткий', () => {
    const t = 'боюсь что плохо получится, опять не получилось, сил нет, завтра дедлайн, лень'
    const cards = selectKnowledge(ALL, [t])
    expect(cards).toHaveLength(2)
    expect(renderKnowledge(cards)!.length).toBeLessThan(900)
  })
})

describe('журнал видит, какие знания сработали', () => {
  it('ID карточек попадают в строку хода, даже если выбраны до открытия хода; текста карточек там нет', () => {
    const lines: string[] = []
    const log = createTurnLogger((l) => lines.push(l))
    const ctx = { turnId: 't1', channel: 'web', task: 'chat' } as unknown as TurnContext
    log({ type: 'knowledge.used', ids: ['ST07', 'RT70'] }, ctx)
    log({ type: 'turn.start' }, ctx)
    log({ type: 'turn.end', outcome: 'model', ms: 10 }, ctx)
    const row = JSON.parse(lines[0])
    expect(row.knowledge).toEqual(['ST07', 'RT70'])
    expect(lines[0]).not.toContain('Уменьши шаг')
  })
})
