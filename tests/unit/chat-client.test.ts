import { Chat } from '@ai-sdk/react'
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { ChatClient, toolsAnswered, type ChatStatus } from '@/lib/chat-client'

/**
 * Свой клиент переписки против библиотеки, которую он заменил (31.12): оба ведут один и тот же разговор на одних и тех же
 * ответах сервера, и сравнивается всё, что видно снаружи, — каждое состояние экрана по порядку, тела запросов, вызовы
 * инструментов и ошибки. Библиотека осталась только здесь и на сервере.
 */
type Reply = { pieces?: object[]; raw?: string; status?: number; fail?: Error; hold?: boolean }
type Seen = { screens: string[]; asked: string[]; calls: string[]; errors: number }
type Talk = {
  say: (text: string) => Promise<void>
  again: () => Promise<void>
  stop: () => Promise<void>
  answer: (id: string, output: string) => Promise<void>
  put: (next: (prev: UIMessage[]) => UIMessage[]) => void
  now: () => { messages: UIMessage[]; status: ChatStatus }
  seen: Seen
}
type OnTool = (id: string, name: string, talk: Talk) => void

const SSE = (pieces: object[]) => pieces.map((p) => `data: ${JSON.stringify(p)}\n\n`).join('') + 'data: [DONE]\n\n'
/** поток режется где попало: посреди слова, посреди буквы из двух байт */
function server(replies: Reply[], seen: Seen, cut: number) {
  let turn = 0
  return async (_: unknown, init?: RequestInit): Promise<Response> => {
    seen.asked.push(String(init?.body))
    const r = replies[turn++] ?? {}
    if (r.fail) throw r.fail
    const bytes = new TextEncoder().encode(r.raw ?? SSE(r.pieces ?? []))
    let at = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(to) {
        await new Promise((go) => setTimeout(go, 0))
        if (init?.signal?.aborted) return to.error(new DOMException('отменено', 'AbortError'))
        if (at >= bytes.length) return r.hold ? new Promise<void>((_, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('отменено', 'AbortError')))) : to.close()
        to.enqueue(bytes.slice(at, (at += cut)))
      },
    })
    return new Response(body, { status: r.status ?? 200 })
  }
}

/** номера реплик у каждого свои, порядок полей тоже; пустых полей в памяти телефона (JSON) нет ни у кого */
function plain(messages: UIMessage[], ids: Map<string, string>) {
  const sorted = (_: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)
  return JSON.stringify(
    messages.map((m) => {
      if (!ids.has(m.id)) ids.set(m.id, `№${ids.size}`)
      return { ...m, id: ids.get(m.id), metadata: undefined }
    }),
    sorted,
  )
}
const note = (list: string[], line: string) => void (list.at(-1) !== line && list.push(line))

function theirs(saved: UIMessage[], replies: Reply[], onTool: OnTool, cut: number): Talk {
  const seen: Seen = { screens: [], asked: [], calls: [], errors: 0 }
  const ids = new Map<string, string>()
  const chat: Chat<UIMessage> = new Chat<UIMessage>({
    messages: saved,
    transport: new DefaultChatTransport({
      api: '/api/companion',
      fetch: server(replies, seen, cut) as typeof fetch,
      prepareSendMessagesRequest: ({ messages, trigger }) => ({ body: { messages: plain(messages, ids), trigger } }),
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onError: () => void seen.errors++,
    onToolCall: ({ toolCall }) => {
      seen.calls.push(`${toolCall.toolName} ${JSON.stringify(toolCall.input)}`)
      onTool(toolCall.toolCallId, toolCall.toolName, talk)
    },
  })
  const talk: Talk = {
    say: (text) => chat.sendMessage({ text }),
    again: () => chat.regenerate(),
    stop: () => chat.stop(),
    answer: async (toolCallId, output) => chat.addToolOutput({ tool: 'x', toolCallId, output } as unknown as Parameters<typeof chat.addToolOutput>[0]),
    put: (next) => void (chat.messages = next(chat.messages)),
    now: () => ({ messages: chat.messages, status: chat.status }),
    seen,
  }
  const look = () => note(seen.screens, `${chat.status} ${plain(chat.messages, ids)}`)
  chat['~registerMessagesCallback'](look)
  chat['~registerStatusCallback'](look)
  return talk
}

function ours(saved: UIMessage[], replies: Reply[], onTool: OnTool, cut: number): Talk {
  const seen: Seen = { screens: [], asked: [], calls: [], errors: 0 }
  const ids = new Map<string, string>()
  const chat = new ChatClient(saved)
  chat.use({
    api: '/api/companion',
    fetch: server(replies, seen, cut),
    body: ({ messages, trigger }) => ({ messages: plain(messages, ids), trigger }),
    onError: () => void seen.errors++,
    onToolCall: (call) => {
      seen.calls.push(`${call.toolName} ${JSON.stringify(call.input)}`)
      onTool(call.toolCallId, call.toolName, talk)
    },
  })
  const talk: Talk = {
    say: (text) => chat.sendMessage({ text }),
    again: () => chat.regenerate(),
    stop: () => chat.stop(),
    answer: (toolCallId, output) => chat.addToolOutput({ toolCallId, output }),
    put: (next) => chat.setMessages(next),
    now: () => chat.now,
    seen,
  }
  chat.open(() => note(seen.screens, `${chat.now.status} ${plain(chat.now.messages, ids)}`))
  return talk
}

/** разница только в том, что своя меняет реплику и состояние одним разом: промежуточный «прежний текст — новое состояние» и наоборот не считаем */
function same(a: Talk, b: Talk) {
  const words = (t: Talk) => t.seen.screens.map((s) => s.slice(s.indexOf(' ') + 1)).filter((s, i, all) => s !== all[i - 1])
  const states = (t: Talk) => t.seen.screens.map((s) => s.slice(0, s.indexOf(' '))).filter((s, i, all) => s !== all[i - 1])
  expect(words(b)).toEqual(words(a))
  expect(states(b)).toEqual(states(a))
  expect(b.seen.asked).toEqual(a.seen.asked)
  expect(b.seen.calls).toEqual(a.seen.calls)
  expect(b.seen.errors).toBe(a.seen.errors)
  expect(b.now().status).toBe(a.now().status)
}

const text = (id: string, ...words: string[]) => [{ type: 'text-start', id }, ...words.map((delta) => ({ type: 'text-delta', id, delta })), { type: 'text-end', id }]
const step = (...inside: object[]) => [{ type: 'start-step' }, ...inside, { type: 'finish-step' }]
const whole = (...inside: object[]) => [{ type: 'start' }, ...inside, { type: 'finish' }]
const call = (toolCallId: string, toolName: string, input: object) => ({ type: 'tool-input-available', toolCallId, toolName, input })
/** ждёт, пока разговор замрёт: на занятой машине паузы в 60 мс не хватало, и тест падал сам по себе (31.12) */
async function settle(t: Talk) {
  let was = ''
  for (let quiet = 0; quiet < 12; ) {
    await new Promise((go) => setTimeout(go, 5))
    const now = `${t.seen.screens.length} ${t.seen.asked.length} ${t.now().status}`
    quiet = now === was ? quiet + 1 : 0
    was = now
  }
}
const SAVED: UIMessage[] = [
  { id: 'a', role: 'user', parts: [{ type: 'text', text: 'привет' }] },
  { id: 'b', role: 'assistant', parts: [{ type: 'step-start' }, { type: 'text', text: 'Привет!', state: 'done' }] },
]

const CASES: { name: string; replies: Reply[]; saved?: UIMessage[]; onTool?: OnTool; play: (t: Talk) => Promise<unknown> }[] = [
  { name: 'обычный ответ по словам', replies: [{ pieces: whole(...step(...text('1', 'Дав', 'ай ', '*вместе*.'))) }], play: (t) => t.say('как начать?') },
  { name: 'разговор продолжается с сохранённой перепиской', saved: SAVED, replies: [{ pieces: whole(...step(...text('1', 'Да'))) }, { pieces: whole(...step(...text('1', 'Ага'))) }], play: async (t) => (await t.say('раз'), t.say('два')) },
  { name: 'два куска текста вперемешку', replies: [{ pieces: whole({ type: 'start-step' }, { type: 'text-start', id: '1' }, { type: 'text-start', id: '2' }, { type: 'text-delta', id: '2', delta: 'второй' }, { type: 'text-delta', id: '1', delta: 'первый' }, { type: 'text-end', id: '1' }, { type: 'text-end', id: '2' }) }], play: (t) => t.say('а') },
  { name: 'ответ с номером реплики от сервера', replies: [{ pieces: [{ type: 'start', messageId: 'srv-1' }, ...step(...text('1', 'слово')), { type: 'finish' }] }], play: (t) => t.say('а') },
  {
    name: 'инструмент ответил, пока ответ ещё едет: кот продолжает сам',
    replies: [{ pieces: whole(...step(...text('1', 'Сейчас'), call('t1', 'savePlan', { task: 'диплом' }))) }, { pieces: whole(...step(...text('1', 'Записал'))) }],
    onTool: (id, _, t) => void t.answer(id, 'План сохранён.'),
    play: (t) => t.say('сохрани'),
  },
  {
    name: 'инструмент ответил после конца ответа',
    replies: [{ pieces: whole(...step(call('t1', 'recall', { query: 'диплом' }))) }, { pieces: whole(...step(...text('1', 'Вспомнил'))) }],
    play: async (t) => {
      await t.say('помнишь?')
      await t.answer('t1', 'было')
    },
  },
  {
    name: 'два инструмента: кот ждёт обоих',
    replies: [{ pieces: whole(...step(call('t1', 'memory', { op: 'add' }), call('t2', 'startFocus', { firstStep: 'открыть' }))) }, { pieces: whole(...step(...text('1', 'Готово'))) }],
    // отвечают после того, как ответ доехал, и не в том порядке, в каком их звали
    play: async (t) => {
      await t.say('давай')
      await t.answer('t2', 'ок')
      await t.answer('t1', 'ок')
    },
  },
  {
    name: 'инструмент зовут дважды подряд',
    replies: [{ pieces: whole(...step(call('t1', 'memory', { op: 'add' }))) }, { pieces: whole(...step(call('t2', 'memory', { op: 'forget', ref: '1' }))) }, { pieces: whole(...step(...text('1', 'Всё'))) }],
    onTool: (id, _, t) => void t.answer(id, 'ок'),
    play: (t) => t.say('запомни'),
  },
  {
    name: 'слова после инструмента в том же шаге',
    replies: [{ pieces: whole(...step(call('t1', 'startFocus', { firstStep: 'открыть' }), ...text('1', 'Жми'))) }, { pieces: whole(...step(...text('1', 'Удачи'))) }],
    onTool: (id, _, t) => void t.answer(id, 'кнопка'),
    play: (t) => t.say('начнём'),
  },
  { name: 'инструмент, который исполнил сервер', replies: [{ pieces: whole(...step({ ...call('t1', 'search', { q: 'x' }), providerExecuted: true }, { type: 'tool-output-available', toolCallId: 't1', output: 'нашёл' }, ...text('1', 'Вот'))) }], play: (t) => t.say('найди') },
  { name: 'сервер отказал инструменту', replies: [{ pieces: whole(...step(call('t1', 'x', {}), { type: 'tool-output-error', toolCallId: 't1', errorText: 'нет' })) }, { pieces: whole(...step(...text('1', 'Ладно'))) }], play: (t) => t.say('а') },
  { name: 'негодный вызов', replies: [{ pieces: whole(...step({ type: 'tool-input-error', toolCallId: 't1', toolName: 'x', input: 'мусор', errorText: 'форма' })) }, { pieces: whole(...step(...text('1', 'Ладно'))) }], play: (t) => t.say('а') },
  { name: 'ошибка посреди ответа', replies: [{ pieces: [{ type: 'start' }, { type: 'start-step' }, { type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'Нач' }, { type: 'error', errorText: 'HARNESS' }] }], play: (t) => t.say('а') },
  { name: 'сервер ответил 500', replies: [{ status: 500, raw: '{"error":"x"}' }], play: (t) => t.say('а') },
  { name: 'сети нет', replies: [{ fail: new TypeError('Failed to fetch') }], play: (t) => t.say('а') },
  { name: 'в ответе не JSON', replies: [{ raw: 'data: {"type":"start"}\n\ndata: <html>\n\n' }], play: (t) => t.say('а') },
  { name: 'слово для куска, которого не было', replies: [{ pieces: whole(...step({ type: 'text-delta', id: '9', delta: 'х' })) }], play: (t) => t.say('а') },
  { name: 'ответ оборвался без конца', replies: [{ raw: SSE([{ type: 'start' }, { type: 'start-step' }, { type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'Пол' }]).replace('data: [DONE]\n\n', '') }], play: (t) => t.say('а') },
  { name: 'пустой ответ', replies: [{ pieces: [] }], play: (t) => t.say('а') },
  {
    name: 'после ошибки реплику ставит заготовка, и разговор идёт дальше',
    replies: [{ status: 429, raw: 'много' }, { pieces: whole(...step(...text('1', 'Снова тут'))) }],
    play: async (t) => {
      await t.say('а')
      t.put((prev) => [...prev, { id: 'scripted', role: 'assistant', parts: [{ type: 'text', text: 'Я рядом' }] }])
      await t.say('б')
    },
  },
  { name: 'ответить заново: прежний ответ убирается', saved: SAVED, replies: [{ pieces: whole(...step(...text('1', 'Иначе'))) }], play: (t) => t.again() },
  { name: 'ответить на реплику без ответа', saved: SAVED.slice(0, 1), replies: [{ pieces: whole(...step(...text('1', 'Привет'))) }], play: (t) => t.again() },
  {
    name: 'остановили посреди ответа',
    replies: [{ pieces: [{ type: 'start' }, { type: 'start-step' }, { type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'Нача' }], hold: true }],
    play: async (t) => {
      const told = t.say('а')
      await settle(t)
      await t.stop()
      await told
    },
  },
  {
    name: 'остановили раньше первого слова, а реплику поставили свою',
    saved: SAVED,
    replies: [{ pieces: [], hold: true }],
    play: async (t) => {
      const told = t.say('мне плохо')
      await settle(t)
      await t.stop()
      t.put((prev) => [...prev, { id: 'own', role: 'assistant', parts: [{ type: 'text', text: 'Позвони 112' }] }])
      await told
    },
  },
]

describe('свой клиент переписки ведёт себя как библиотека, которую заменил', () => {
  for (const c of CASES)
    for (const cut of [7, 64, 100_000])
      it(`${c.name}; куски по ${cut}`, async () => {
        const run = async (make: typeof ours) => {
          const t = make(structuredClone(c.saved ?? []), structuredClone(c.replies.map((r) => ({ ...r, fail: undefined }))).map((r, i) => ({ ...r, fail: c.replies[i].fail })), c.onTool ?? (() => {}), cut)
          await c.play(t)
          await settle(t)
          return t
        }
        same(...((await Promise.all([run(theirs), run(ours)])) as [Talk, Talk]))
      })

  it('ход за котом: ответы инструментов считаются так же', () => {
    const parts: object[][] = [
      [],
      [{ type: 'text', text: 'а', state: 'done' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'input-available' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-available' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-available', preliminary: true }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-error' }, { type: 'text', text: 'а', state: 'streaming' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-available' }, { type: 'text', text: 'а', state: 'done' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-available' }, { type: 'step-start' }, { type: 'text', text: 'а', state: 'done' }],
      [{ type: 'step-start' }, { type: 'dynamic-tool', toolCallId: '1', toolName: 'x', state: 'output-available' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-available' }, { type: 'tool-y', toolCallId: '2', state: 'input-available' }],
      [{ type: 'tool-x', toolCallId: '1', state: 'output-available', providerExecuted: true }],
    ]
    for (const role of ['user', 'assistant'] as const)
      for (const p of parts) {
        const m = { id: '1', role, parts: p } as unknown as UIMessage
        expect(toolsAnswered(m), JSON.stringify(m)).toBe(lastAssistantMessageIsCompleteWithToolCalls({ messages: [m] }))
      }
    expect(toolsAnswered(undefined)).toBe(false)
  })
})

describe('чего библиотека не умела', () => {
  it('незнакомый кусок ответа пропускается, а не роняет весь ответ', async () => {
    const t = ours([], [{ pieces: whole(...step({ type: 'новое-чудо', x: 1 }, ...text('1', 'слово'))) }], () => {}, 64)
    await t.say('а')
    expect(t.seen.errors).toBe(0)
    expect(t.now().messages.at(-1)?.parts.at(-1)).toMatchObject({ text: 'слово', state: 'done' })
  })

  it('ушёл с экрана, пока инструмент работал: второго запроса в пустоту нет', async () => {
    const asked: unknown[] = []
    let answer = () => {}
    const chat = new ChatClient()
    chat.use({
      api: '/x',
      fetch: async (_, init) => {
        asked.push(init.body)
        return new Response(SSE(whole(...step(call('t1', 'savePlan', { task: 'а' })))))
      },
      body: () => ({}),
      onError: () => {},
      onToolCall: ({ toolCallId }) => void (answer = () => void chat.addToolOutput({ toolCallId, output: 'ок' })),
    })
    const leave = chat.open(() => {})
    await chat.sendMessage({ text: 'сохрани' })
    leave()
    answer()
    await new Promise((go) => setTimeout(go, 60))
    expect(asked).toHaveLength(1)
    expect(chat.now.messages.at(-1)?.parts.at(-1)).toMatchObject({ state: 'output-available', output: 'ок' })
  })
})
