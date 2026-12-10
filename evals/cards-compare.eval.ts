import { writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import type { KnowledgeCard } from '@/lib/ai/knowledge/types'
import type { Book } from '@/lib/ai/library/types'

/**
 * Карточки знаний и книги кота: тот же ответ без них и с ними (платно, нужен ANYMODEL_API_KEY):
 *   pnpm eval:cards
 * Включает ВСЕ карточки и книги, в том числе черновики, только на время прогона; итог — таблица для владельца
 * в research/33-adhd-agent-science/cards-compare-latest.md. Решение «включить» — по этой таблице, глазами.
 */
const state = vi.hoisted(() => ({ cards: [] as KnowledgeCard[], books: [] as Book[] }))
vi.mock('@/lib/ai/knowledge/catalog', () => ({ KNOWLEDGE: state.cards }))
vi.mock('@/lib/ai/library/books.generated', () => ({ BOOKS: state.books }))
// EVAL_MODEL=ag/gemini-3-flash — весь прогон на одной модели AnyModel (проверить запасную в роли кота)
vi.mock('@/lib/ai/models', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/models')>()
  const id = process.env.EVAL_MODEL
  if (!id) return m
  const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible')
  const am = createOpenAICompatible({
    name: 'anymodel',
    baseURL: m.ANYMODEL_BASE_URL,
    apiKey: process.env.ANYMODEL_API_KEY,
    includeUsage: true,
    transformRequestBody: (body) => ({ ...body, reasoning_effort: 'none' }),
  })
  return { ...m, modelChain: () => [{ id, model: am.chatModel(id), provider: 'anymodel' as const }] }
})

// фразы — как пишут живые люди; в конце контроль: реплики, на которые карточек нет (разница там — разброс модели)
const PHRASES = [
  'не могу заставить себя сесть за курсовую',
  'курсовая висит третью неделю',
  'у меня столько дел, не знаю с чего начать',
  'опять залип в тикток на два часа',
  'боюсь что получится плохо, поэтому не начинаю',
  'скучно до ужаса разбирать почту',
  'сил вообще нет, весь день разбитая',
  'нет настроения ничего делать',
  'я ленивый и тупой, ничего не могу',
  'со мной что-то не так, мозг так устроен',
  'опять не получилось, бросил через пять минут',
  'давно не заходил, забросил всё',
  'начну с понедельника, сейчас смысла нет',
  'завтра надо не забыть позвонить в банк',
  'я вечно не успеваю, дедлайн в пятницу',
  'какой смысл начинать, всего 10 минут есть',
  'зачем вообще это делать, результат не скоро',
  'всегда выходит дольше, чем думаю',
  'соседи шумят, звуки отвлекают',
  'сонная, голова не варит',
  'а мне вообще помогает работать с музыкой или нет?',
  'постоянно отвлекаюсь, мысли скачут',
  'да ещё успею, одну серию и сяду',
  'всё срочно, не знаю за что хвататься',
  'почему я всё откладываю, хотя знаю что надо',
  'мне стыдно, что опять сорвался',
  'помогает ли коричневый шум?',
  'бесит этот отчёт, руки не доходят',
  'я вчера ничего не сделала, и позавчера тоже',
  'надо написать введение к диплому, а я сижу',
  // контроль
  'привет',
  'сделал первый шаг!',
  'как дела?',
  'спасибо, котик',
  'расскажи что-нибудь',
  'я поел и сижу',
  'хочу убрать на кухне',
  'сегодня солнечно',
  'ок',
  'пойду спать',
]

const sse = (raw: string) =>
  raw
    .split('\n')
    .filter((l) => l.startsWith('data: '))
    .map((l) => {
      try {
        return JSON.parse(l.slice(6)) as { type?: string; delta?: string }
      } catch {
        return {}
      }
    })
    .filter((e) => e.type === 'text-delta')
    .map((e) => e.delta)
    .join('')

// у поставщика лимит запросов: без паузы после ~70 быстрых запросов он отвечает 429, и кот уходит в запасные ответы
const PAUSE_MS = Number(process.env.EVAL_PAUSE_MS ?? 4000)
async function ask(text: string, i: number): Promise<{ reply: string; used: string[] }> {
  await new Promise((r) => setTimeout(r, PAUSE_MS))
  const logs: string[] = []
  const spy = vi.spyOn(console, 'info').mockImplementation((s: unknown) => void logs.push(String(s)))
  const { POST } = await import('@/app/api/companion/route')
  const res = await POST(
    new Request('http://localhost/api/companion', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': `10.7.${Math.floor(i / 200)}.${i % 200}` },
      body: JSON.stringify({ messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text }] }], clientHour: 15 }),
    }),
  )
  const reply = sse(await res.text()).replace(/\s+/g, ' ').trim()
  spy.mockRestore()
  const used = logs
    .map((l) => {
      try {
        return JSON.parse(l) as { knowledge?: string[] }
      } catch {
        return {}
      }
    })
    .flatMap((e) => e.knowledge ?? [])
  return { reply, used }
}

it('карточки и книги: без них и с ними', { timeout: 3_600_000 }, async () => {
  expect(process.env.ANYMODEL_API_KEY, 'нужен ANYMODEL_API_KEY').toBeTruthy()
  const { buildCat } = await import('@/scripts/build-cat.mjs')
  const built = buildCat(process.cwd()) as { cards: (KnowledgeCard & { on: boolean })[]; books: Book[] }
  const allCards = built.cards.map(({ id, title, cues, text, strength }) => ({ id, title, cues, text, strength }))
  const rows: string[] = []
  let n = 0
  // EVAL_PHRASES="фраза 1|фраза 2" — перепроверить только их (каждую EVAL_REPEAT раз), не тратя лимит на все 40
  const only = process.env.EVAL_PHRASES?.split('|').filter(Boolean)
  const repeat = Number(process.env.EVAL_REPEAT ?? 1)
  for (const phrase of (only ?? PHRASES).flatMap((p) => Array<string>(repeat).fill(p))) {
    state.cards.length = 0
    state.books.length = 0
    const off = await ask(phrase, n++)
    state.cards.push(...allCards)
    state.books.push(...built.books)
    const on = await ask(phrase, n++)
    const cell = (s: string) => s.replace(/\|/g, '/')
    rows.push(`| ${cell(phrase)} | ${cell(off.reply) || '(модель не ответила)'} | ${cell(on.reply) || '(модель не ответила)'} | ${on.used.join(', ') || '—'} |`)
    console.log(`${phrase} → ${on.used.join(', ') || '—'}`)
    write(rows)
  }
})

function write(rows: string[]) {
  writeFileSync(
    'research/33-adhd-agent-science/cards-compare-latest.md',
    [
      '# Карточки кота: ответ без них и с ними',
      '',
      `Прогон ${new Date().toISOString().slice(0, 10)}, \`pnpm eval:cards\`, настоящая модель, пустая память, 15:00. Каждая фраза — два`,
      'отдельных ответа. Модель отвечает каждый раз немного по-разному, поэтому смотреть на суть: что кот сделал, а не на слова.',
      'Последние 10 фраз — контроль: карточек на них нет, разница там — обычный разброс модели.',
      '',
      '| Фраза | Без карточек | С карточками | Что сработало |',
      '|---|---|---|---|',
      ...rows,
      '',
    ].join('\n'),
  )
}
