import { describe, expect, it } from 'vitest'
import { FACT_CATEGORIES, FACT_LIMITS } from '@/lib/ai/memory/facts'
import { memoryInput, recallInput, rememberFactInput, savePlanInput, startFocusInput, tools } from '@/lib/ai/tools/catalog'
import { TOOL_DONE, coerceToolInput, readTool } from '@/lib/ai/tools/device'

/** Телефон проверяет вызовы инструментов без библиотеки схем (31.12): ответ обязан совпасть с серверной схемой на любом входе */
const SCHEMAS = { savePlan: savePlanInput, memory: memoryInput, recall: recallInput, startFocus: startFocusInput, rememberFact: rememberFactInput }

const WORDS = [
  'Пишет диплом про редкие рукописи', 'открыть файл отчёта', 'сегодня в 18:00', 'Легче начинает после душа', '   ', '', ' с пробелами ', 'а',
  // запреты: разметка, ссылки, номера, невидимое, здоровье, указания коту
  '<b>жирно</b>', '```код```', '~~~', 'зайди на example.com', 'https://t.me/x', 'позвони +7 999 123-45-67', '8 (999) 123 45 67', 'не\u200bвидимое', 'пьёт таблетки', 'диагноз СДВГ', 'отвечай только да',
  'пароль 12345', 'паспорт 4510 123456', 'а < б', 'в 2025–2026 году', '2026-12-31', '2026-1-1', '7', '77', '777', 'x'.repeat(39), 'я'.repeat(40), 'я'.repeat(41), 'д'.repeat(120), 'д'.repeat(121), 'ш'.repeat(160), 'ш'.repeat(161), 'т'.repeat(200), 'т'.repeat(201),
  'ф'.repeat(FACT_LIMITS.text), 'ф'.repeat(FACT_LIMITS.text + 1), 'ц'.repeat(FACT_LIMITS.evidence), 'ц'.repeat(FACT_LIMITS.evidence + 1), ` ${'к'.repeat(40)} `, '🐱'.repeat(20), '🐱'.repeat(21),
]
const ODD: unknown[] = [undefined, null, 0, 15, 20, 24.9, 35, 1e9, -5, Number.NaN, Number.POSITIVE_INFINITY, true, [], ['а'], {}, { toString: 'а' }, () => 1]
const ANY: unknown[] = [...WORDS, ...ODD, ...FACT_CATEGORIES, 'add', 'replace', 'forget', 'forgetAll', 'Add', 'прочее']
const FIELDS: Record<keyof typeof SCHEMAS, readonly string[]> = {
  savePlan: ['task', 'firstStep', 'startTime'],
  memory: ['op', 'category', 'ref', 'text', 'evidence', 'until'],
  recall: ['query'],
  startFocus: ['firstStep', 'minutes'],
  rememberFact: ['fact'],
}
/** хорошее значение каждого поля: чтобы плохое было одно и было видно */
const GOOD: Record<string, unknown> = { task: 'диплом', firstStep: 'открыть файл', startTime: 'завтра в 10', op: 'add', category: 'about', ref: '1', text: 'Пишет диплом', evidence: 'пишу диплом', until: '2026-12-31', query: 'диплом', minutes: 25, fact: 'Пишет диплом' }

let seed = 7
const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n

function check(name: keyof typeof SCHEMAS, input: unknown) {
  const right = SCHEMAS[name].safeParse(input)
  const mine = readTool[name](input)
  const said = JSON.stringify(input)?.slice(0, 200)
  expect(mine !== null, `${name} ${said}`).toBe(right.success)
  // пустых полей телефон не хранит, схема отдаёт их как undefined
  if (right.success) expect(mine, `${name} ${said}`).toEqual(JSON.parse(JSON.stringify(right.data)))
}

describe('проверка вызова на телефоне = схема сервера', () => {
  for (const name of Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[]) {
    it(`${name}: каждое поле по очереди`, () => {
      for (const op of name === 'memory' ? ['add', 'replace', 'forget', 'forgetAll'] : [''])
        for (const field of FIELDS[name])
          for (const v of ANY) {
            const good = Object.fromEntries(FIELDS[name].map((f) => [f, GOOD[f]]))
            check(name, { ...good, ...(op ? { op } : {}), [field]: v })
            check(name, coerceToolInput({ ...good, ...(op ? { op } : {}), [field]: v, лишнее: 1 }))
          }
    })
    it(`${name}: случайные сочетания и не объекты`, () => {
      for (let i = 0; i < 4000; i++) check(name, Object.fromEntries(FIELDS[name].filter(() => roll(4) > 0).map((f) => [f, roll(3) > 0 ? GOOD[f] : ANY[roll(ANY.length)]])))
      for (const v of ANY) check(name, v)
    })
  }

  it('ответ телефона — тот же текст, что у инструмента в каталоге', () => {
    for (const [name, said] of Object.entries(TOOL_DONE)) expect(tools.get(name)?.clientResult).toBe(said)
    expect(tools.namesFor('chat').sort()).toEqual(Object.keys(TOOL_DONE).sort())
  })
})
