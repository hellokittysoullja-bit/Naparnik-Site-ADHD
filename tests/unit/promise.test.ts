import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'
import { acceptsCall, chatTurn } from '@/lib/ai/agents/chat'
import { SentenceGuard } from '@/lib/ai/core/stream-guard'
import { newTurn } from '@/lib/ai/core/turn'
import { observe, type HarnessEvent } from '@/lib/ai/core/hooks'
import { checkOutput, claimKinds, withoutPromises } from '@/lib/ai/guards/output'
import { promiseIn } from '@/lib/ai/guards/promise'
import { InProcessMemory } from '@/lib/ai/memory/provider'
import { aboutReminders } from '@/lib/scripted-companion'
import { ASKS, HUSHES, PENDINGS } from '../fixtures/remind'

/**
 * «Напомню завтра в 10» вправе сказать только тот, кто правда напомнит (30.12, находка 8 и №165). Код пишет это по своему
 * расписанию, а модель могла пообещать просто так: теперь обещание в её ответе узнаётся, и без настоящего напоминания оно
 * до человека не доходит.
 */
const chain = vi.hoisted(() => ({ steps: [] as Array<{ id: string; model: unknown }> }))
vi.mock('@/lib/ai/models', () => ({ modelChain: () => chain.steps }))
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }

const PROMISES = `
Хорошо, напомню завтра в 10.
Напишу тебе завтра утром.
Завтра в 10 напишу.
Завтра утром сам позову тебя.
Я напишу первым.
Напишу в Telegram, когда придёт время.
Разбужу тебя в 9.
Буду напоминать каждый день.
Буду писать тебе по утрам.
Поставил тебе напоминание на завтра.
Поставлю будильник на семь.
Завёл напоминание, спи спокойно.
Договорились, завтра в десять маякну.
Напомню про воду.
Напомню выпить таблетку.
Окей, напомню.
Позову.
Дам тебе знать через час.
Через полчаса толкну тебя.
Загляну к тебе завтра.
Обязательно напишу тебе!
Напишу тебе в личку вечером.
Я тебя позову, как только наступит вечер.
В семь вечера напомню тебе про стирку.
Напомню про таблетки, не переживай.
Завтра ровно в десять я тебя позову.
Не волнуйся, напомню.
Ты не забудешь: я напомню.
Напомню *завтра в 10*.
Утром первым делом напишу тебе.
Вечером напомню.
`
const OFFERS = `
Напомнить тебе завтра в 10?
Хочешь, напомню завтра?
Могу напомнить завтра в 10.
Мне тебя разбудить?
Давай я напомню тебе вечером?
Могу написать тебе завтра утром.
Готов напоминать каждый день.
Тебе напомнить вечером?
Хочешь, позову тебя в семь?
`
const TALK = `
Напомню: первый шаг это открыть файл.
Напомню, что ты хотел позвонить врачу.
Напишу план по шагам.
Давай напишу тебе три шага.
Сейчас напишу первый вариант письма.
Напиши маме завтра утром.
Завтра в 10 напиши мне.
Завтра утром открой файл и напиши три строчки.
Я не напомню, пока сайт закрыт.
Сам написать не смогу.
Если подключишь Telegram, напишу завтра в 10.
Как только подключишь напоминания, буду звать.
Поставь будильник на 10.
Поставь себе напоминание, так надёжнее.
Напиши письмо и отправь завтра.
Ты просил: «напомню завтра».
Буду ждать тебя здесь.
План ждёт тебя тут.
Я рядом, начинаем.
Позвони врачу завтра в 10.
Позовёшь кого-нибудь помочь?
Напомни себе, зачем это нужно.
Кто может тебе напомнить? Мама?
Вернусь к твоему вопросу.
Вечером разберём остальное.
Завтра начнём с этого.
Я посижу рядом, пока ты пишешь.
Написать маме завтра утром?
Позвать друга в субботу?
Давай напишем письмо завтра.
Мы напишем его вместе завтра.
Коротко напомню главное.
Ещё раз напомню про первый шаг.
Не буду тебе напоминать, раз не хочешь.
Больше не буду писать по утрам.
Спокойной ночи, до завтра!
`
const rows = (table: string) => table.trim().split('\n')

describe('обещание позвать узнаётся в словах кота', () => {
  it('обещает', () => expect(rows(PROMISES).filter((s) => promiseIn(s) !== 'call')).toEqual([]))
  it('предлагает: «да» в ответ стало бы обещанием', () => expect(rows(OFFERS).filter((s) => promiseIn(s) !== 'offer')).toEqual([]))
  it('разговор, совет и честный отказ — не обещание', () => expect(rows(TALK).filter((s) => promiseIn(s))).toEqual([]))
  it('большие буквы, «ё» и звёздочки ничего не меняют', () => {
    for (const s of [...rows(PROMISES), ...rows(TALK)]) {
      const kind = promiseIn(s)
      expect(promiseIn(s.replace(/ё/g, 'е')), s).toBe(kind)
      expect(promiseIn(s.toUpperCase()), s).toBe(kind)
      expect(promiseIn(`*${s}*`), s).toBe(kind)
    }
  })
  it('в одном ответе разные заявления — разные', () => {
    expect([...claimKinds('Записал. Завтра в 10 напишу тебе.')].sort()).toEqual(['call', 'save'])
    expect([...claimKinds('Хорошо. Напомнить тебе утром?')]).toEqual(['offer'])
  })
})

describe('ответ модели с обещанием', () => {
  const only = (...kinds: string[]) => ({ allowed: (k: string) => kinds.includes(k) })
  it('без настоящего напоминания бракуется, с ним проходит', () => {
    for (const s of rows(PROMISES)) {
      expect(checkOutput(s, { maxChars: 300, claim: only('save', 'offer') }), s).toEqual({ ok: false, reason: 'claim' })
      expect(checkOutput(s, { maxChars: 300, claim: only('memory', 'save', 'call', 'offer') }).ok, s).toBe(true)
    }
    for (const s of rows(OFFERS)) expect(checkOutput(s, { maxChars: 300, claim: only('save') }), s).toEqual({ ok: false, reason: 'claim' })
    for (const s of rows(TALK)) expect(checkOutput(s, { maxChars: 300, claim: only() }).ok, s).toBe(true)
  })
  it('из уже показанного ответа уходит одно обещание, остальное человек дочитает', () => {
    const g = new SentenceGuard({ maxChars: 300, claim: only() })
    expect(g.push('Записывать не буду. Отдохни сегодня. ')).toEqual({ kind: 'release', text: 'Записывать не буду. Отдохни сегодня.' })
    // сразу не бракует: вызов, который сделает обещание правдой, может прийти следом
    expect(g.push('Завтра в 10 напишу тебе. Спокойной ночи! ')).toEqual({ kind: 'hold' })
    const last = g.end()
    expect(last.kind === 'release' && last.text.trim()).toBe('Спокойной ночи!')
    expect(g.text).toBe('Записывать не буду. Отдохни сегодня. Спокойной ночи!')
    expect(withoutPromises('Ты молодец. Напомню завтра. До встречи!', () => false)).toBe('Ты молодец. До встречи!')
  })
  it('ответ, который начинается с обещания, до человека не доходит вовсе', () => {
    const g = new SentenceGuard({ maxChars: 300, claim: only() })
    expect(g.push('Хорошо, напомню завтра в 10. Спокойной ночи! ')).toEqual({ kind: 'hold' })
    expect(g.end()).toEqual({ kind: 'violation', reason: 'claim' })
    expect(g.text).toBe('')
  })
})

describe('«напомнить тебе завтра?» — «да»: напоминание ставит план, а не слова', () => {
  const offer = 'Хочешь, напомню завтра в 10?'
  it.each(['да', 'давай', 'ок', 'да, напомни', 'Конечно!', 'угу'])('«%s» — согласие', (said) => expect(acceptsCall(said, offer)).toBe(true))
  it.each(['нет', 'не надо', 'подожди', 'а зачем?', 'завтра расскажу', ''])('«%s» — нет', (said) => expect(acceptsCall(said, offer)).toBe(false))
  it('«да» не на предложение — не согласие', () => expect(acceptsCall('да', 'Ты сегодня уже ел?')).toBe(false))
})

describe('разговор целиком', () => {
  let events: HarnessEvent[] = []
  let off = () => {}
  beforeEach(() => {
    chain.steps = []
    events = []
    vi.spyOn(console, 'info').mockImplementation(() => {})
    off = observe((e) => events.push(e))
  })
  afterEach(() => off())
  const NOW = '2026-11-12T10:00:00.000Z'
  const say = (text: string) => [
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: text },
    { type: 'text-end', id: 't' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
  ]
  const planCall = (text: string) => [
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: text },
    { type: 'text-end', id: 't' },
    { type: 'tool-call', toolCallId: 'c1', toolName: 'savePlan', input: JSON.stringify({ task: 'Врач', firstStep: 'Позвонить врачу', startTime: '10:00' }) },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
  ]
  const model = (chunks: Record<string, unknown>[], asked: unknown[] = []) =>
    new MockLanguageModelV4({
      doStream: async (o) => {
        asked.push(o.toolChoice)
        return { stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...chunks] as never[] }) }
      },
    })
  const turn = async (over: Partial<Parameters<typeof chatTurn>[0]>, text = 'завтра к врачу') => {
    const parts: { type: string; text?: string }[] = []
    const stream = await chatTurn({ ctx: newTurn({ task: 'chat', sessionId: 'p' }), memory: new InProcessMemory(() => NOW), mode: 'companion', conversation: [{ role: 'user', content: text }], userTexts: [text], ...over })
    for await (const p of stream as unknown as AsyncIterable<{ type: string; text?: string }>) parts.push(p)
    return parts.filter((p) => p.type === 'text-delta').map((p) => p.text).join('')
  }
  const honest = 'Записать это в план?'
  const liar = () => [
    { id: 'liar', model: model(say('Хорошо, напомню завтра в 10.')) },
    { id: 'honest', model: model(say(honest)) },
  ]
  it('сайт без Telegram: «напомню завтра» не показывается, отвечает следующая модель', async () => {
    chain.steps = liar()
    expect(await turn({ reminders: 'off' })).toBe(honest)
    expect(events).toContainEqual(expect.objectContaining({ type: 'model.end', model: 'liar', result: 'claim' }))
  })
  it('канал не сказал, умеет ли звать, — считаем, что нет', async () => {
    chain.steps = liar()
    expect(await turn({})).toBe(honest)
  })
  it('напоминания есть, но в этом ответе ничего не поставлено — тоже не показывается', async () => {
    chain.steps = liar()
    expect(await turn({ reminders: 'on' })).toBe(honest)
  })
  it('план сохранён в этом же ответе — правда', async () => {
    chain.steps = [{ id: 'm', model: model(planCall('Записал. Напишу завтра в 10.')) }]
    expect(await turn({ reminders: 'on' })).toBe('Записал. Напишу завтра в 10.')
  })
  it('план сохранён, а звать некому — «записал» остаётся, обещания нет', async () => {
    chain.steps = [
      { id: 'm', model: model(planCall('Записал. Напишу завтра в 10.')) },
      { id: 'honest', model: model(planCall('Записал. План будет ждать тебя здесь.')) },
    ]
    expect(await turn({ reminders: 'off' })).toBe('Записал. План будет ждать тебя здесь.')
  })
  it('бот это уже обещал и знает когда — вправе повторить', async () => {
    chain.steps = [{ id: 'm', model: model(say('Завтра в 10 напишу, не переживай.')) }]
    expect(await turn({ reminders: 'on', promised: ['завтра в 10:00: «Позвонить врачу»'] }, 'ты не забудешь?')).toBe('Завтра в 10 напишу, не переживай.')
  })
  it('предложить напомнить можно, только когда есть кому', async () => {
    const steps = () => [
      { id: 'm', model: model(say('Напомнить тебе завтра утром?')) },
      { id: 'honest', model: model(say(honest)) },
    ]
    chain.steps = steps()
    expect(await turn({ reminders: 'on' })).toBe('Напомнить тебе завтра утром?')
    chain.steps = steps()
    expect(await turn({ reminders: 'off' })).toBe(honest)
  })
  it('«да» на «напомнить?» — модели передаётся обязательный savePlan', async () => {
    const asked: unknown[] = []
    chain.steps = [{ id: 'm', model: model(planCall('Записал.'), asked) }]
    await turn({
      reminders: 'on',
      conversation: [
        { role: 'user', content: 'завтра к врачу' },
        { role: 'assistant', content: 'Хочешь, напомню завтра в 10?' },
        { role: 'user', content: 'да, давай' },
      ],
      userTexts: ['завтра к врачу', 'да, давай'],
    })
    expect(asked[0]).toEqual({ type: 'tool', toolName: 'savePlan' })
  })
})

describe('на сайте о напоминаниях отвечает код: одинаково с ИИ, без него и без сети', () => {
  it('любая просьба напомнить получает честный ответ, и в нём нет обещания', () => {
    for (const row of [...rows(ASKS), ...rows(PENDINGS)]) {
      const said = row.split(' | ')[0]
      for (const bot of [false, true]) {
        const own = aboutReminders(said, bot)
        expect(own?.text, said).toBeTruthy()
        expect([...claimKinds(own!.text)].filter((k) => k === 'call'), said).toEqual([])
      }
      expect(aboutReminders(said, false)!.text).toContain('будильник')
      expect(aboutReminders(said, true)!.text).toContain('Telegram')
    }
  })
  it('«не напоминай» — тоже', () => {
    for (const row of rows(HUSHES)) expect(aboutReminders(row.split(' | ')[0], false)?.text, row).toBeTruthy()
  })
  it('таймер — в Фокусе, обычный разговор — не сюда', () => {
    expect(aboutReminders('засеки 20 минут', false)?.text).toContain('Фокусе')
    for (const said of ['привет', 'завтра экзамен', 'надо позвонить маме', 'как дела?', 'разбей уборку']) expect(aboutReminders(said, true), said).toBeNull()
  })
})
