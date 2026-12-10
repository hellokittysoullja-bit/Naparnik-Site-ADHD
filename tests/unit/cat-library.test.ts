import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCat, chunkText } from '@/scripts/build-cat.mjs'
import { renderLibrary, searchLibrary, stem } from '@/lib/ai/library/search'
import type { Book } from '@/lib/ai/library/types'
import { assemble } from '@/lib/ai/prompt/assemble'

// учебная «книга» для проверки поиска; настоящие книги кладёт владелец в content/cat/library
const BOOK: Book = {
  id: 'test',
  title: 'Учебная книга',
  author: 'Автор',
  chunks: [
    'Прокрастинация чаще всего связана не с ленью, а с тем, как человек переживает неприятное чувство перед задачей. Откладывание снимает это чувство на минуту.',
    'Сон влияет на внимание сильнее, чем кажется: после короткой ночи труднее удерживать фокус и переключаться между задачами.',
    'Когда задача кажется огромной, помогает разделить её на шаг, который занимает две минуты. Маленький шаг снимает страх перед началом.',
    'Утренний свет и короткая прогулка помогают проснуться и задать ритм дню.',
  ],
}
const ids = (q: string) => searchLibrary([BOOK], q).map((p) => p.chunk)

describe('книги кота: поиск отрывков', () => {
  it('находит отрывок о том же, разными формами слов', () => {
    expect(ids('почему я всё время откладываю задачи и прокрастинирую')[0]).toBe(0)
    expect(ids('после короткой ночи не держится фокус')[0]).toBe(1)
    expect(ids('задача огромная, страшно начинать')[0]).toBe(2)
  })

  it('болтовня и случайное одно слово — ничего (ни одного лишнего токена)', () => {
    for (const q of ['привет', 'ок', 'спасибо, давай', 'как дела?', 'у меня задача']) expect(ids(q), q).toEqual([])
  })

  it('в ход идёт не больше трёх отрывков, перед последней репликой, не в систему', () => {
    const many: Book = { ...BOOK, chunks: Array.from({ length: 10 }, (_, i) => `Фокус и внимание, отрывок ${i}: фокус держится, когда внимание не дёргают.`) }
    const found = searchLibrary([many], 'как держать фокус и внимание')
    expect(found).toHaveLength(3)
    const block = renderLibrary(found)!
    const r = assemble({ taskSystem: 'X', library: block, conversation: [{ role: 'user', content: 'фокус' }] })
    expect(r.instructions).not.toContain('отрывок')
    expect(r.messages.map((m) => m.content)).toEqual([block, 'фокус'])
  })

  it('основа слова: формы одного слова сходятся', () => {
    expect(stem('прокрастинация')).toBe(stem('прокрастинацию'))
    expect(stem('задачами')).toBe(stem('задачи'))
  })
})

describe('книги кота: сборка', () => {
  it('режет книгу целыми абзацами по ~700 знаков, длинный абзац — по предложениям', () => {
    const para = 'Это предложение о деле и внимании. '.repeat(60)
    const chunks = chunkText(`Глава 1\n\n${para}\n\nКороткий абзац о том, как начинать дела без страха и стыда.`)
    expect(chunks.length).toBeGreaterThan(2)
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000)
    expect(chunks.join(' ')).not.toMatch(/^Глава 1$/m)
  })

  it('черновик не попадает в код, включённая книга — попадает', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-'))
    fs.mkdirSync(path.join(tmp, 'content/cat/library'), { recursive: true })
    fs.copyFileSync(path.resolve(__dirname, '../../content/cat/persona.md'), path.join(tmp, 'content/cat/persona.md'))
    const text = 'Абзац про внимание и фокус, достаточно длинный, чтобы стать отрывком книги для кота.'
    fs.writeFileSync(path.join(tmp, 'content/cat/library/a.md'), `---\nназвание: А\nавтор: Я\nстатус: включена\n---\n${text}\n`)
    fs.writeFileSync(path.join(tmp, 'content/cat/library/b.md'), `---\nназвание: Б\nавтор: Я\nстатус: черновик\n---\n${text}\n`)
    const r = buildCat(tmp) as { errors: string[]; files: Record<string, string> }
    expect(r.errors).toEqual([])
    const lib = r.files['lib/ai/library/books.generated.ts']
    expect(lib).toContain('"title": "А"')
    expect(lib).not.toContain('"title": "Б"')
  })
})

describe('книги кота: конспект про СДВГ (09.12)', () => {
  const r = buildCat(process.cwd()) as { books: Book[]; errors: string[] }
  const book = r.books.find((b) => b.id === 'sdvg-nauka')!
  const hit = (q: string) => searchLibrary([book], q).map((p) => p.text)

  it('собирается без ошибок', () => {
    expect(r.errors).toEqual([])
    expect(book.chunks.length).toBeGreaterThan(5)
  })

  it('живые реплики находят свой отрывок, хотя половины слов в книге нет', () => {
    expect(hit('почему я всё откладываю, хотя знаю что надо').join(' ')).toMatch(/Откладывание это часто про чувства/)
    expect(hit('постоянно отвлекаюсь на мысли').join(' ')).toMatch(/Отложить отвлечение/)
    expect(hit('помогает ли коричневый шум').join(' ')).toMatch(/коричневый шум/)
  })

  it('«привет, как дела» и «ок» — ничего', () => {
    expect(hit('привет как дела')).toEqual([])
    expect(hit('ок')).toEqual([])
    // живой прогон 09.12: «сегодня», «ничего», «дел» тянули случайный абзац
    expect(hit('сегодня солнечно')).toEqual([])
    expect(hit('нет настроения ничего делать')).toEqual([])
    expect(hit('у меня столько дел')).toEqual([])
    // ревью 09.12, раунд 2: обычные реплики тянули по 1200 знаков чужих абзацев
    for (const q of ['получилось!', 'у меня всё хорошо', 'а что лучше: кофе или чай?', 'лучше чем ничего', 'мама опять звонила, бесит', 'я опоздал на работу', 'я забыл позвонить врачу', 'сколько дней до пятницы']) {
      expect(hit(q), q).toEqual([])
    }
  })
})
