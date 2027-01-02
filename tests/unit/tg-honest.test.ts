import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PrivacyPage from '@/app/privacy/page'
import { handleUpdate, T, type CatReply, type Deps } from '@/lib/tg/bot'
import { canCall, idleCommands } from '@/lib/tg/ready'
import { MemoryStore } from '@/lib/tg/store'
import { remindIn } from '@/lib/remind-ask'
import { scriptedReply } from '@/lib/scripted-companion'
import { POST as status } from '@/app/api/tg/status/route'
import { GET as setup } from '@/app/api/tg/setup/route'
import { botCalls } from '@/lib/tg-link'

/**
 * 29.12, №165: «кот обещает позвать и не зовёт». На боевом сайте у бота не было ни памяти, ни расписания, а он писал
 * «напишу в 10». Правило одно: обещание — только там, где бот правда напишет первым (lib/tg/ready.ts).
 */
const CHAT = 4242
const NOW = Date.UTC(2026, 11, 29, 7)
function rig(calls: boolean, reply?: CatReply) {
  const store = new MemoryStore()
  store.now = () => NOW
  const sent: { method: string; body: Record<string, unknown> }[] = []
  const deps: Deps = {
    store,
    send: async (method, body) => (sent.push({ method, body }), true),
    now: () => NOW,
    site: 'https://adhd-naparnik.vercel.app',
    breakdown: async () => ({ steps: ['Раз', 'Два', 'Три'], fallback: false }),
    converse: async () => reply ?? null,
    sign: (v) => `sig${v}`,
    wait: async () => {},
    calls,
    keeps: calls,
  }
  const msg = (text: string) => handleUpdate({ message: { chat: { id: CHAT, type: 'private' }, text } }, deps)
  const tap = (data: string, text = '') => handleUpdate({ callback_query: { id: 'q', data, message: { chat: { id: CHAT }, message_id: 1, text } } }, deps)
  const texts = () => sent.filter((s) => s.method === 'sendMessage').map((s) => String(s.body.text))
  const buttons = () => sent.flatMap((s) => ((s.body.reply_markup as { inline_keyboard?: { text: string; callback_data?: string }[][] } | undefined)?.inline_keyboard ?? []).flat())
  return { store, sent, deps, msg, tap, texts, buttons, user: () => store.getUser(CHAT) }
}

/** слова, которые обещают написать первым */
const PROMISE = /напишу|напомню|позову|буду звать|когда звать|во сколько позвать|жми \/remind|раз в день/i

describe('бот без памяти или расписания ничего не обещает', () => {
  const PATH: [string, (r: ReturnType<typeof rig>) => Promise<unknown>][] = [
    ['/start', (r) => r.msg('/start')],
    ['сфера', (r) => r.tap('sp:study')],
    ['«Другой шаг»', (r) => r.tap('nx')],
    ['/remind', (r) => r.msg('/remind')],
    ['кнопка часа под старым сообщением', (r) => r.tap('rm:9')],
    ['«Своё время»', (r) => r.tap('rm:own')],
    ['«Не надо»', (r) => r.tap('rm:none')],
    ['/pause', (r) => r.msg('/pause')],
    ['/stop', (r) => r.msg('/stop')],
    ['«Пауза» под напоминанием', (r) => r.tap('pause')],
    ['«Стоп» под напоминанием', (r) => r.tap('stop')],
    ['/help', (r) => r.msg('/help')],
    ['непонятная команда', (r) => r.msg('/abc')],
    ['просьба напомнить', (r) => r.msg('напомни завтра в 10 позвонить врачу')],
    ['«напомни» без дела', (r) => r.msg('напомни мне')],
    ['«разбуди»', (r) => r.msg('разбуди меня в 7')],
    ['дело', (r) => r.msg('Помыть посуду')],
    ['«Разбей …»', (r) => r.msg('разбей помыть посуду')],
  ]
  it.each(PATH)('%s', async (_, run) => {
    const r = rig(false)
    await run(r)
    expect(r.texts().length).toBeGreaterThan(0)
    expect(r.texts().join('\n')).not.toMatch(PROMISE)
    expect(r.buttons().some((b) => b.callback_data?.startsWith('rm:'))).toBe(false)
    // и ждать час после этого бот не остаётся: следующее «10» не превратится в обещание
    expect((await r.user())?.awaiting ?? null).not.toBe('hour')
    expect(r.store.dueAt.get(CHAT) ?? null).toBeNull()
  })
  it('план из разговора с моделью: шаг на месте, обещания нет, кнопка «Сесть» есть', async () => {
    const r = rig(false, { text: 'Держи.', plan: { task: 'Диплом', firstStep: 'Открыть файл', startTime: 'завтра в 10' } })
    await r.msg('давай завтра в 10 диплом')
    expect(r.texts()).toEqual([`Держи.\n\n${T.planNoCalls('Открыть файл')}`])
    expect(r.texts()[0]).not.toMatch(/напишу|позову/i)
    expect(r.buttons().map((b) => b.text)).toContain('Сесть с Котиком 🐈‍⬛')
  })
  it('час, который бот ждал до того, как расписание отключили, не становится обещанием', async () => {
    const r = rig(true)
    await r.tap('rm:own')
    expect((await r.user())?.awaiting).toBe('hour')
    r.deps.calls = false
    r.sent.length = 0
    await r.msg('10')
    expect(r.texts()).toEqual([T.noCalls])
    expect((await r.user())?.awaiting ?? null).toBeNull()
  })
  it('в справке нет команд, за которыми ничего не стоит', async () => {
    const off = rig(false)
    await off.msg('/help')
    expect(off.texts()[0]).not.toMatch(/\/(?:remind|pause|stop|time|tone)/)
    expect(off.texts()[0]).toContain('/step')
    const on = rig(true)
    await on.msg('/help')
    expect(on.texts()).toEqual([T.help])
  })
})

describe('«напомни …» без ИИ: бот, который умеет звать, ставит напоминание сам', () => {
  it('дело, день и час — из слов человека', async () => {
    const r = rig(true)
    await r.msg('напомни завтра в 10 позвонить врачу')
    expect(r.texts().at(-1)).toBe('Записал. Напомню завтра в 10:00 по Москве: «Позвонить врачу». Если у тебя другой часовой пояс, жми /time.')
    const u = await r.user()
    expect(u?.promised).toMatchObject([{ step: 'Позвонить врачу', day: '2026-12-30', hour: 10, minute: 0, from: 'ask' }])
    // просьба напомнить — не согласие на сообщения каждый день, и дело человека она не подменяет (30.12)
    expect(u?.hour ?? null).toBeNull()
    expect(u?.plan).toBeUndefined()
    // 30 декабря, 10:00 по Москве
    expect(r.store.dueAt.get(CHAT)).toBe(Date.UTC(2026, 11, 30, 7))
  })
  it('часа нет — переспрашивает и говорит, что будет без ответа; ответ «15» переносит напоминание', async () => {
    const r = rig(true)
    await r.msg('напомни оплатить интернет')
    expect(r.texts().at(-1)).toBe('Записал: «Оплатить интернет». Во сколько напомнить? Если не скажешь, напомню завтра в 10:00 по Москве.')
    expect(r.store.dueAt.get(CHAT)).toBe(Date.UTC(2026, 11, 30, 7))
    await r.msg('15')
    expect((await r.user())?.promised).toMatchObject([{ step: 'Оплатить интернет', day: '2026-12-29', hour: 15 }])
    expect(r.store.dueAt.get(CHAT)).toBe(Date.UTC(2026, 11, 29, 12))
  })
  it('дела нет — спрашивает, о чём; рано утром не пишет и говорит об этом', async () => {
    const r = rig(true)
    await r.msg('напомни')
    expect(r.texts().at(-1)).toBe(T.remindWhat)
    await r.msg('разбуди меня в 7')
    expect(r.texts().at(-1)).toBe(T.tooEarly)
    await r.msg('9')
    // сейчас десять утра: девять — завтрашние, а не вечерние
    expect((await r.user())?.promised).toMatchObject([{ step: '', hour: 9, day: '2026-12-30' }])
  })
  it('старая заготовка («хороший зверь», «принял») на просьбу больше не приходит — ни на сайте, ни в боте', () => {
    for (const t of ['напомни завтра в 10 про диплом', 'напомни мне позвонить врачу в 15:00', 'поставь напоминание на завтра', 'можешь напомнить вечером полить цветы?', 'напиши мне завтра в 9']) {
      const said = scriptedReply(t, null, 12)
      expect(said.startStep, t).toBeUndefined()
      expect(said.text, t).toContain('Сам позвать не смогу')
      expect(scriptedReply(t, null, 12, true).text, t).toContain('*в Telegram*')
    }
  })
})

describe('просьба напомнить отделяется от дела', () => {
  it.each([
    ['напомни завтра в 10 про диплом', 'Вспомнить про диплом', 'завтра в 10'],
    ['котик, напомни в семь вечера выпить воды, пожалуйста', 'Выпить воды', 'в семь вечера'],
    ['про диплом напомни завтра', 'Вспомнить про диплом', 'завтра'],
    ['напомни, пожалуйста, завтра оплатить интернет', 'Оплатить интернет', 'завтра'],
    ['напомни мне через полчаса выключить духовку', 'Выключить духовку', 'через полчаса'],
    ['не забудь напомнить мне про встречу в среду', 'Вспомнить про встречу', 'в среду'],
    ['напомни сдать отчёт к 5 числу', 'Сдать отчёт к 5 числу', ''],
    ['напомни на 2 этаже закрыть окно', 'На 2 этаже закрыть окно', ''],
    ['напомни позвонить Лене 89161234567 завтра в 10.30', 'Позвонить Лене 89161234567', 'завтра в 10.30'],
    ['напомни маме про таблетки', 'Напомнить маме про таблетки', ''],
    ['напомни Лене про деньги', 'Напомнить Лене про деньги', ''],
    ['разбуди меня в 9', null, 'в 9'],
    ['напомни', null, ''],
  ] as const)('%s', (t, what, when) => {
    expect(remindIn(t)).toEqual({ what, when })
  })
  it.each(['напомнить маме про таблетки', 'мне надо напомнить клиенту про оплату', 'напомни, что мы решили про диплом', 'напомни, как тебя зовут', 'кот обещал напомнить и не напомнил', 'напиши мне план', 'позови кота на ужин', 'купить будильник'])('не просьба: %s', (t) => {
    expect(remindIn(t)).toBeNull()
  })
})

describe('умеет ли бот звать, решает одно место', () => {
  afterEach(() => vi.unstubAllEnvs())
  const all = { TELEGRAM_BOT_TOKEN: '123:abc', KV_REST_API_URL: 'https://x.test', KV_REST_API_TOKEN: 't', QSTASH_TOKEN: 'q', QSTASH_CURRENT_SIGNING_KEY: 'k' }
  const ask = async () => (await status(new Request('https://x.test/api/tg/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))).json()
  it('нужны токен, память и расписание; без любого из них кнопки «Напоминать в Telegram» нет', async () => {
    for (const missing of [null, ...Object.keys(all)]) {
      for (const [k, v] of Object.entries(all)) vi.stubEnv(k, k === missing ? '' : v)
      expect(await canCall(), String(missing)).toBe(missing === null)
      if (missing) expect(await ask(), missing).toMatchObject({ available: false, linked: false })
    }
  })
  it('меню команд бота — только то, что он умеет', async () => {
    for (const [k, v] of Object.entries({ ...all, KV_REST_API_URL: '', KV_REST_API_TOKEN: '', QSTASH_TOKEN: '' })) vi.stubEnv(k, v)
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://adhd-naparnik.vercel.app')
    const calls: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ method: String(url).split('/').at(-1), ...JSON.parse(String(init.body)) })
      return Response.json({ ok: true, result: { username: 'naparnik_bot' } })
    })
    await setup(new Request('https://adhd-naparnik.vercel.app/api/tg/setup'))
    vi.unstubAllGlobals()
    const menu = (calls.find((c) => c.method === 'setMyCommands')?.commands as { command: string }[]).map((c) => c.command)
    expect(menu).toEqual(['break', 'step', 'forget', 'help'])
    expect(idleCommands(true, true)).toEqual([])
  })
})

describe('сайт обещает «напишу», только когда чат связан', () => {
  afterEach(() => vi.unstubAllGlobals())
  const withState = (state: unknown) =>
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify({ token: 't', state }) } })
  it('связан и бот есть — да; отвязан, бота нет, памяти нет — нет', () => {
    expect(botCalls()).toBe(false)
    withState({ available: true, linked: true, active: true })
    expect(botCalls()).toBe(true)
    withState({ available: true, linked: false })
    expect(botCalls()).toBe(false)
    withState({ available: false, linked: true })
    expect(botCalls()).toBe(false)
    withState(undefined)
    expect(botCalls()).toBe(false)
  })
})

describe('страница о данных называет то хранилище бота, которое подключено', () => {
  afterEach(() => vi.unstubAllEnvs())
  const text = () => renderToStaticMarkup(createElement(PrivacyPage)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

  it('канал: файл в закрытом канале и очередь напоминаний, Upstash не упомянут', () => {
    vi.stubEnv('TG_STORE_CHAT_ID', '-1001234567890')
    expect(text()).toContain('зашифрованный файл в закрытом канале')
    expect(text()).toContain('очередь напоминаний')
    expect(text()).not.toContain('Upstash')
  })
  it('Upstash: он и назван, даже если номер канала остался', () => {
    vi.stubEnv('TG_STORE_CHAT_ID', '-1001234567890')
    vi.stubEnv('KV_REST_API_URL', 'https://kv.test')
    vi.stubEnv('KV_REST_API_TOKEN', 't')
    expect(text()).toContain('Upstash Inc.')
    expect(text()).not.toContain('закрытом канале')
  })
  it('ничего не подключено: хранить негде, и страница этого не обещает', () => {
    expect(text()).not.toMatch(/закрытом канале|Upstash|очеред/)
  })
})
