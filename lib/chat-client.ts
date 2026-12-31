import type { UIMessage } from 'ai'

/**
 * Разговор с котом на экране: отправить реплику, принять ответ по словам, вернуть инструменту результат, продолжить.
 *
 * Свой вместо библиотеки чата (31.12): она везла на телефон 57 КБ — схемы на все случаи, ход к моделям через шлюз, файлы,
 * подтверждения, — а нашему серверу хватает десятка видов кусков. Поведение то же часть в часть: tests/unit/
 * chat-client.test.ts гоняет обоих на одних ответах и сравнивает каждый шаг. Реплики — в прежнем виде (UIMessage):
 * сохранённые переписки читаются как раньше.
 */
export type ChatStatus = 'ready' | 'submitted' | 'streaming' | 'error'
export type ChatTrigger = 'submit-message' | 'regenerate-message'
export type ToolCall = { toolCallId: string; toolName: string; input?: unknown; dynamic?: boolean; providerExecuted?: boolean }
export type ChatOptions = {
  api: string
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** что уходит на сервер */
  body: (ask: { id: string; messages: UIMessage[]; trigger: ChatTrigger; messageId?: string }) => unknown
  onError: (why: unknown) => void
  /** ждать инструмент внутри нельзя: его ответ встаёт в ту же очередь, что и куски */
  onToolCall: (call: ToolCall) => void
}
export type ChatNow = { readonly messages: UIMessage[]; readonly status: ChatStatus }

type Part = { type: string; toolCallId?: string; state?: string; text?: string; [field: string]: unknown }
type Piece = Part & { id?: string; delta?: string; toolName?: string; messageId?: string; errorText?: string }
/** ответ, который едет: реплика и куски текста, которые ещё не закрыты */
type Draft = { message: UIMessage; open: Map<string, Part> }

const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const newId = () => Array.from({ length: 16 }, () => ABC[(Math.random() * ABC.length) | 0]).join('')
const partsOf = (m: UIMessage) => m.parts as unknown as Part[]
const isTool = (p: Part) => p.type.startsWith('tool-') || p.type === 'dynamic-tool'
/** с последнего шага: у каждого ответа модели он свой */
const step = (parts: Part[]) => parts.slice(parts.findLastIndex((p) => p.type === 'step-start') + 1)
/** новый объект на каждый показ: по нему экран узнаёт, что реплика изменилась */
const copy = (m: UIMessage) => ({ ...m, parts: partsOf(m).map((p) => ({ ...p })) }) as unknown as UIMessage

/** Кот позвал инструменты, все ответили, а слов после них ещё нет — ход за котом */
export function toolsAnswered(m: UIMessage | undefined): boolean {
  if (m?.role !== 'assistant') return false
  const parts = step(partsOf(m))
  const mine = (p: Part) => isTool(p) && !p.providerExecuted
  const last = parts.findLastIndex(mine)
  return (
    last >= 0 &&
    !parts.slice(last + 1).some((p) => p.type === 'text' && p.state !== 'done') &&
    parts.filter(mine).every((p) => (p.state === 'output-available' && p.preliminary !== true) || p.state === 'output-error')
  )
}

/** Кусок ответа ложится в реплику. 'quiet' — без нового состояния, false — показывать нечего */
function take({ message, open }: Draft, c: Piece): boolean | 'quiet' {
  const parts = partsOf(message)
  const opened = () => {
    const part = open.get(c.id ?? '')
    if (!part) throw new Error(`${c.type}: такого куска текста нет`)
    return part
  }
  const tool = (state: string, more: Part | object) => {
    const old = step(parts).find((p) => isTool(p) && p.toolCallId === c.toolCallId) ?? parts.findLast((p) => isTool(p) && p.toolCallId === c.toolCallId)
    if (old) return void Object.assign(old, { state }, more)
    parts.push({ type: c.dynamic ? 'dynamic-tool' : `tool-${c.toolName}`, ...(c.dynamic ? { toolName: c.toolName } : {}), toolCallId: c.toolCallId, state, ...more })
  }
  switch (c.type) {
    case 'start':
      if (c.messageId) message.id = c.messageId
      return c.messageId ? 'quiet' : false
    case 'start-step':
      parts.push({ type: 'step-start' })
      return false
    case 'text-start': {
      const part: Part = { type: 'text', text: '', state: 'streaming' }
      open.set(c.id ?? '', part)
      parts.push(part)
      return true
    }
    case 'text-delta':
      opened().text += c.delta ?? ''
      return true
    case 'text-end':
      opened().state = 'done'
      open.delete(c.id ?? '')
      return true
    case 'tool-input-start':
      tool('input-streaming', { input: undefined })
      return true
    case 'tool-input-available':
      tool('input-available', { input: c.input, ...(c.providerExecuted ? { providerExecuted: true } : {}) })
      return true
    case 'tool-input-error':
      tool('output-error', { input: c.input, errorText: c.errorText })
      return true
    case 'tool-output-available':
      tool('output-available', { output: c.output, ...(c.preliminary ? { preliminary: true } : { preliminary: undefined }) })
      return true
    case 'tool-output-error':
      tool('output-error', { errorText: c.errorText })
      return true
    case 'error':
      throw new Error(c.errorText)
  }
  return false
}

/** Поток «data: {…}»: строка — событие */
async function* pieces(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<Piece> {
  const from = body.getReader()
  const quit = () => void from.cancel().catch(() => {})
  if (signal.aborted) quit()
  signal.addEventListener('abort', quit, { once: true })
  const text = new TextDecoder()
  let rest = ''
  try {
    for (;;) {
      const { done, value } = await from.read()
      if (done) return
      const lines = (rest + text.decode(value, { stream: true })).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : ''
        if (data && data !== '[DONE]') yield JSON.parse(data) as Piece
      }
    }
  } finally {
    signal.removeEventListener('abort', quit)
    // вышли раньше конца (ошибка посреди ответа) — соединение больше не нужно
    quit()
  }
}

export class ChatClient {
  readonly id = newId()
  now: ChatNow
  private o!: ChatOptions
  private readonly heard = new Set<() => void>()
  private turn: { stop: AbortController; draft: Draft; over: Promise<void> } | null = null
  /** куски ответа и ответы инструментов ложатся по одному, в порядке прихода */
  private tail: Promise<unknown> = Promise.resolve()
  private stopping = 0
  private left = false

  constructor(messages: UIMessage[] = []) {
    this.now = { messages, status: 'ready' }
  }

  /** обработчики экрана: у каждой его перерисовки они свои, разговор зовёт последние */
  use(o: ChatOptions) {
    this.o = o
  }

  /** экран слушает разговор; ушёл — ответ больше не нужен, и продолжать за инструментами незачем */
  open(heard: () => void): () => void {
    this.left = false
    this.heard.add(heard)
    return () => {
      this.heard.delete(heard)
      this.left = this.heard.size === 0
      if (this.left) void this.stop()
    }
  }

  setMessages = (next: UIMessage[] | ((prev: UIMessage[]) => UIMessage[])) => {
    this.show({ messages: [...(typeof next === 'function' ? next(this.now.messages) : next)] })
  }

  sendMessage = ({ text }: { text: string }): Promise<void> => {
    this.show({ messages: [...this.now.messages, { id: newId(), role: 'user', parts: [{ type: 'text', text }] }] })
    return this.ask('submit-message')
  }

  /** ответить на последнюю реплику человека заново */
  regenerate = async (): Promise<void> => {
    const { messages } = this.now
    if (messages.length === 0) return
    this.show({ messages: messages.at(-1)?.role === 'assistant' ? messages.slice(0, -1) : [...messages] })
    await this.ask('regenerate-message')
  }

  addToolOutput = ({ toolCallId, output }: { toolCallId: string; output: unknown }): Promise<void> =>
    this.job(() => {
      const answered = (m: UIMessage) =>
        ({ ...m, parts: partsOf(m).map((p) => (isTool(p) && p.toolCallId === toolCallId ? { ...p, state: 'output-available', output, errorText: undefined } : p)) }) as unknown as UIMessage
      const at = this.now.messages.findIndex((m) => partsOf(m).some((p) => isTool(p) && p.toolCallId === toolCallId))
      if (at >= 0) this.show({ messages: this.now.messages.map((m, i) => (i === at ? answered(m) : m)) })
      if (this.turn) this.turn.draft.message = answered(this.turn.draft.message)
      // ответ уже дочитан, и ждали только инструмент
      if (at >= 0 && !this.busy) this.goOn(this.now.messages[at].id)
    })

  stop = async (): Promise<void> => {
    this.stopping++
    const { turn } = this
    turn?.stop.abort()
    await turn?.over
    await this.tail
    this.stopping--
  }

  private get busy() {
    return this.now.status === 'submitted' || this.now.status === 'streaming'
  }

  private show(next: Partial<ChatNow>) {
    this.now = { ...this.now, ...next }
    for (const tell of this.heard) tell()
  }

  private job(run: () => void): Promise<void> {
    const next = this.tail.then(run)
    this.tail = next.catch(() => {})
    return next
  }

  private goOn(messageId?: string) {
    if (this.stopping === 0 && !this.left && toolsAnswered(this.now.messages.at(-1))) void this.ask('submit-message', messageId)
  }

  private async ask(trigger: ChatTrigger, messageId?: string): Promise<void> {
    const stop = new AbortController()
    const { signal } = stop
    let over = () => {}
    const { messages } = this.now
    const before = messages.find((m) => m.id === messageId) ?? messages.at(-1)
    const draft: Draft = {
      // кот продолжает свою же реплику, если она ждала инструмент
      message: trigger === 'submit-message' && before?.role === 'assistant' ? copy(before) : { id: newId(), role: 'assistant', parts: [] },
      open: new Map(),
    }
    const turn = { stop, draft, over: new Promise<void>((done) => (over = done)) }
    this.turn = turn
    this.show({ status: 'submitted' })
    let status: ChatStatus = 'ready'
    try {
      const res = await this.o.fetch(this.o.api, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(this.o.body({ id: this.id, messages, trigger, messageId })),
        signal,
      })
      if (!res.ok || !res.body) throw new Error((await res.text()) || 'ответа нет')
      for await (const piece of pieces(res.body, signal))
        await this.job(() => {
          if (signal.aborted) return
          const seen = take(draft, piece)
          if (seen) this.put(copy(draft.message), seen === true)
          if (piece.type === 'tool-input-available' && !piece.providerExecuted) this.o.onToolCall(piece as unknown as ToolCall)
        })
    } catch (why) {
      // остановил сам человек или ушёл с экрана — не ошибка
      if (!signal.aborted && (why as Error)?.name !== 'AbortError') {
        this.o.onError(why)
        status = 'error'
      }
    }
    if (this.turn === turn) this.turn = null
    this.show({ status })
    over()
    if (status === 'ready' && !signal.aborted) this.goOn(this.now.messages.at(-1)?.id)
  }

  /** реплика кота на экране: новая или та же, но с новым словом */
  private put(message: UIMessage, speaking: boolean) {
    const { messages, status } = this.now
    const at = messages.findLastIndex((m) => m.id === message.id)
    this.show({ messages: at >= 0 ? messages.map((m, i) => (i === at ? message : m)) : [...messages, message], status: speaking ? 'streaming' : status })
  }
}
