import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyPlan, handleUpdate, reschedule, T, tick, type CatReply, type Deps } from '@/lib/tg/bot'
import { clockText } from '@/lib/tg/call'
import { callBack } from '@/lib/tg/pause'
import { MemoryStore, type TgUser } from '@/lib/tg/store'
import { wallAt } from '@/lib/plan-when'
import { MOVES } from '../fixtures/remind'
import { chatWithBot } from '../helpers/tg-robot'

/**
 * Разговоры о напоминаниях целиком (30.12, находки 8 и 9): что бот сказал и что стоит в его расписании — одно и то же, и
 * просьба не пропадает, какими бы словами ни была сказана. Часы — по Москве, начало — вторник, 3 ноября 2026, 08:00.
 */
const at = (msk: string) => Date.parse(`${msk.replace(' ', 'T')}:00+03:00`)
function chat(reply?: (text: string) => CatReply | null) {
  const store = new MemoryStore()
  let now = at('2026-11-03 08:00')
  let sent: { text: string; keys: string[] }[] = []
  let id = 0
  store.now = () => now
  const deps: Deps = {
    store,
    now: () => now,
    site: 'https://x',
    sign: (v) => v,
    wait: async () => {},
    breakdown: async (task) => ({ steps: [`Начать: ${task}`, 'Дальше'], fallback: false }),
    converse: async (_u, text) => reply?.(text) ?? null,
    send: async (method, body) => {
      if (method !== 'sendMessage') return true
      const rows = (body.reply_markup as { inline_keyboard?: { callback_data?: string }[][] } | undefined)?.inline_keyboard ?? []
      sent.push({ text: String(body.text), keys: rows.flat().flatMap((b) => b.callback_data ?? []) })
      return { message_id: ++id }
    },
  }
  let last = { text: '', keys: [] as string[] }
  /** что бот ответил на этот ход */
  const turn = async (act: () => Promise<unknown>) => {
    sent = []
    await act()
    if (sent.length) last = sent.at(-1)!
    return sent.map((m) => m.text).filter((t) => t !== T.menuHint).join('\n')
  }
  const user = async () => (await store.getUser(1)) as TgUser
  return {
    deps,
    store,
    user,
    keys: () => last.keys,
    say: (text: string) => turn(() => handleUpdate({ message: { chat: { id: 1, type: 'private' }, text } } as never, deps)),
    tap: (data: string, under = last.text) => turn(() => handleUpdate({ callback_query: { id: 'q', data, message: { chat: { id: 1 }, message_id: 1, text: under } } } as never, deps)),
    site: (plan: Parameters<typeof applyPlan>[1]) =>
      turn(async () => {
        const u = await user()
        applyPlan(u, plan, { now, resume: false })
        await reschedule(deps, u)
      }),
    /** наступило это время, прошла рассылка */
    until: (msk: string) => turn(async () => { now = at(msk); await tick(deps) }),
    set: (msk: string) => { now = at(msk) },
    call: () => turn(() => callBack(deps, { chat: 1, app: false })),
    /** ближайший зов, по Москве */
    next: () => { const ms = store.dueAt.get(1); return ms ? wallAt(ms, 180).toISOString().slice(0, 16).replace('T', ' ') : null },
    /** всё, что стоит в расписании */
    plan: async () => ((await user()).promised ?? []).map((c) => `${c.day.slice(5)} ${clockText(c.hour, c.minute)}${c.every ? ` раз в ${c.every}` : ''} ${c.step}`).sort(),
  }
}
/** напоминание о таблетке пришло в 10:00 */
async function pill() {
  const c = chat()
  await c.say('напомни в 10 выпить таблетку')
  expect(await c.until('2026-11-03 10:00')).toContain('«Выпить таблетку»')
  expect(c.next()).toBeNull()
  return c
}

describe('ответ на пришедшее напоминание не теряется', () => {
  it.each([
    ['через час', '2026-11-03 11:00'],
    ['попозже', '2026-11-03 11:00'],
    ['потом', '2026-11-03 11:00'],
    ['не сейчас', '2026-11-03 11:00'],
    ['я за рулём', '2026-11-03 11:00'],
    ['отложи', '2026-11-03 11:00'],
    ['отложи на 2 часа', '2026-11-03 12:00'],
    ['ещё 15 минут', '2026-11-03 10:15'],
    ['через двадцать пять минут', '2026-11-03 10:30'],
    ['в 15', '2026-11-03 15:00'],
    ['лучше вечером', '2026-11-03 19:00'],
    ['завтра', '2026-11-04 10:00'],
    ['не сегодня', '2026-11-04 10:00'],
    ['отложи до завтра', '2026-11-04 10:00'],
    ['перенеси на пятницу в 12', '2026-11-06 12:00'],
    ['перенеси таблетку на 12', '2026-11-03 12:00'],
    ['отложи на неделю', '2026-11-10 10:00'],
  ])('«%s» → %s', async (said, when) => {
    const c = await pill()
    const reply = await c.say(said)
    expect(c.next(), reply).toBe(when)
    expect(reply).toMatch(/^Записал\. Напомню .*«Выпить таблетку»/)
    expect(reply).toContain(clockText(+when.slice(11, 13), +when.slice(14)))
  })
  it('любая фраза из таблицы переноса: либо стоит напоминание, либо сказано, почему нет', async () => {
    const honest = [T.soon, T.moveWhen, T.night, T.gone, T.tooFar, T.askDay, T.askClock, T.badHour, T.notFound, T.nothing, T.late].map((t) => t.slice(0, 18))
    for (const row of MOVES.trim().split('\n')) {
      const said = row.split(' | ')[0]
      const c = await pill()
      const reply = await c.say(said)
      if (c.next()) expect(reply, said).toMatch(/Записал|[Нн]апомню|Договорились/)
      // «отложи телефон», «перенеси файлы» — не о напоминании
      else if (!/ прямо$/.test(row) || row.split(' | ')[3] !== '—') expect(honest.some((h) => reply.includes(h)) || /Такого напоминания у меня нет/.test(reply), `${said} → ${reply}`).toBe(true)
    }
  })
  it('напомнили утром, ответили вечером — это всё ещё про то же', async () => {
    const c = await pill()
    c.set('2026-11-03 19:40')
    expect(await c.say('перенеси на завтра')).toContain('завтра в 10:00')
    expect(c.next()).toBe('2026-11-04 10:00')
  })
  it('на своё приглашение «потом» — «не дави», а «через час» — просьба', async () => {
    const c = chat()
    await c.say('/remind')
    await c.tap('rm:10')
    await c.until('2026-11-03 10:00')
    await c.say('потом')
    expect(c.next()).toBe('2026-11-04 10:00')
    await c.say('через час')
    expect(c.next()).toBe('2026-11-03 11:00')
  })
  it('кот спросил «во сколько созвон?» — «в 15» отвечают ему, а не напоминанию', async () => {
    const c = chat((t) => (t === 'спасибо' ? { text: 'Не за что. А во сколько у тебя созвон?' } : t === 'в 15' ? { text: 'Понял.' } : null))
    await c.say('напомни в 10 выпить таблетку')
    await c.until('2026-11-03 10:00')
    await c.say('спасибо')
    expect(await c.say('в 15')).toBe('Понял.')
    expect(c.next()).toBeNull()
  })
  it('повторяющееся «не сегодня» просто ждёт следующего раза', async () => {
    const c = chat()
    await c.say('напоминай каждый день в 9 пить таблетки')
    await c.until('2026-11-03 09:00')
    expect(await c.say('не сегодня')).toBe(T.skip)
    expect(await c.plan()).toEqual(['11-04 9:00 раз в 1 Пить таблетки'])
  })
  it('рассказ и благодарность напоминаний не заводят', async () => {
    for (const t of ['спасибо', 'в 15 у меня встреча', 'потом расскажу', 'завтра экзамен', 'сделал', 'через час выхожу']) {
      const c = await pill()
      await c.say(t)
      expect(c.next(), t).toBeNull()
    }
  })
  it('пауза в Фокусе: на «Продолжим?» отвечают «через полчаса»', async () => {
    const c = chat()
    await c.say('/start')
    expect(await c.call()).toContain('Продолжим?')
    expect(await c.say('через полчаса')).toContain('Напомню сегодня в 8:30 по Москве: «Вернуться к таймеру в Фокусе»')
    expect(c.next()).toBe('2026-11-03 08:30')
  })
  it('«Стоп» во время паузы — бот не зовёт', async () => {
    const c = chat()
    await c.say('/stop')
    expect(await c.call()).toBe('')
  })
})

describe('перенести обещанное', () => {
  const three = async () => {
    const c = chat()
    await c.say('напомни завтра в 10 позвонить врачу')
    await c.say('напомни завтра в 19 полить цветы')
    await c.say('напомни в пятницу в 12 сдать отчёт')
    c.set('2026-11-03 10:00')
    return c
  }
  const VR = '11-04 10:00 Позвонить врачу'
  const TS = '11-04 19:00 Полить цветы'
  const OT = '11-06 12:00 Сдать отчёт'
  it.each([
    ['перенеси врача на пятницу', [TS, '11-06 10:00 Позвонить врачу', OT]],
    ['сдвинь отчёт на час раньше', [VR, TS, '11-06 11:00 Сдать отчёт']],
    ['перенеси отчёт на неделю', [VR, TS, '11-13 12:00 Сдать отчёт']],
    ['перенеси с 10 на 12', ['11-04 12:00 Позвонить врачу', TS, OT]],
    ['перенеси с пятницы на субботу', [VR, TS, '11-07 12:00 Сдать отчёт']],
    ['перенеси вечернее на 21', [VR, '11-04 21:00 Полить цветы', OT]],
    ['перенеси второе на 20', [VR, '11-04 20:00 Полить цветы', OT]],
    ['перенеси последнее на понедельник', [VR, TS, '11-09 12:00 Сдать отчёт']],
    ['можно перенести цветы на послезавтра?', [VR, '11-05 19:00 Полить цветы', OT]],
  ])('«%s»', async (said, left) => {
    const c = await three()
    const reply = await c.say(said)
    expect((await c.plan()).sort(), reply).toEqual([...left].sort())
    expect(reply).toMatch(/^Записал\. Напомню /)
  })
  it('какое именно, непонятно — спрашивает кнопками, а сказанное время помнит', async () => {
    const c = await three()
    expect(await c.say('перенеси на понедельник')).toContain(T.moveWhich)
    expect(c.keys()).toEqual(['mv:1', 'mv:2', 'mv:3'])
    expect(await c.tap('mv:2')).toContain('в понедельник в 19:00')
    expect(await c.plan()).toEqual([VR, OT, '11-09 19:00 Полить цветы'])
  })
  it('на «какое?» можно ответить и словами', async () => {
    const c = await three()
    await c.say('перенеси на понедельник')
    expect(await c.say('врача')).toContain('в понедельник в 10:00')
    await c.say('перенеси завтрашнее')
    expect(await c.say('цветы на 20')).toContain('завтра в 20:00')
  })
  it('«на когда перенести?» — «не надо»: остаётся как было, а не пропадает', async () => {
    const c = chat()
    await c.say('напомни завтра в 10 позвонить врачу')
    expect(await c.say('перенеси')).toBe(T.moveWhen)
    expect(await c.say('не надо')).toContain('завтра в 10:00')
    expect(await c.plan()).toEqual([VR])
    await c.say('перенеси')
    expect(await c.say('в субботу')).toContain('в субботу в 10:00')
  })
  it('каждый день в два часа: сдвигаются оба и ритм остаётся', async () => {
    const c = chat()
    await c.say('напоминай каждый день в 9 и в 21 пить таблетки')
    await c.say('сдвинь таблетки на час позже')
    expect(await c.plan()).toEqual(['11-03 10:00 раз в 1 Пить таблетки', '11-03 22:00 раз в 1 Пить таблетки'])
  })
  it('отложили сегодняшнее, потом перенесли всё: одно «каждый день», а не два в один час', async () => {
    const c = chat()
    await c.say('напоминай каждый день в 9 пить таблетки')
    await c.until('2026-11-03 09:00')
    await c.say('через час')
    expect(await c.say('перенеси таблетки на 11')).toBe('Записал. Буду напоминать каждый день в 11:00 по Москве: «Пить таблетки». Первый раз сегодня.')
    expect(await c.plan()).toEqual(['11-03 11:00 раз в 1 Пить таблетки'])
  })
  it('час «раз в день», выбранный только что', async () => {
    const c = chat()
    await c.say('/remind')
    await c.tap('rm:12')
    expect(await c.say('сдвинь на 12 часов')).toBe(T.badHour)
    expect((await c.user()).hour).toBe(12)
    expect(await c.say('на час раньше')).toContain('в 11:00')
    expect(await c.say('не сегодня')).toContain('завтра в 11:00')
    expect(c.next()).toBe('2026-11-04 11:00')
  })
  it('напоминания нет — говорит прямо, а не ломает «перенеси встречу» на шаги', async () => {
    const c = chat()
    expect(await c.say('перенеси встречу на завтра')).toBe(T.notThere('встречу'))
    expect(await c.say('перенеси на завтра')).toBe(T.nothing)
    await c.say('напомни завтра в 10 позвонить врачу')
    await c.say('/stop')
    expect(await c.say('перенеси врача на пятницу')).toBe(T.nothing)
    expect(c.next()).toBeNull()
  })
  it('своё дело человека — по-прежнему дело: «перенести встречу»', async () => {
    const c = chat()
    expect(await c.say('Перенести встречу на завтра')).not.toContain('напоминани')
  })
  it('речь шла о деле, а не о напоминании: «отложи на завтра» — напомнить о нём', async () => {
    const c = chat()
    await c.say('разбей помыть посуду')
    expect(await c.say('отложи на завтра')).toContain('Напомню завтра в 10:00')
    expect(await c.plan()).toEqual(['11-04 10:00 Начать: помыть посуду'])
  })
})

describe('щели, которые нашёл робот', () => {
  it('план на 22:30: позовёт в 22:30, но ежедневным зовом это не станет', async () => {
    const c = chat()
    await c.say('/start')
    await c.site({ firstStep: 'Налоги', startTime: '22:30' })
    expect(c.next()).toBe('2026-11-03 22:30')
    const u = await c.user()
    expect(u.hour == null || u.hour <= 21).toBe(true)
  })
  it('ответ на старый вопрос не стирает новый план с сайта', async () => {
    const c = chat()
    await c.say('/start')
    await c.site({ firstStep: 'Открыть файл', startTime: 'завтра в 10' })
    await c.say('перенеси')
    await c.site({ firstStep: 'Собрать сумку', startTime: 'завтра в 12' })
    await c.say('5 января')
    expect(await c.plan()).toContain('11-04 12:00 Собрать сумку')
  })
  it('«каждый день в 10 и в 20» о плане — оба раза каждый день', async () => {
    const c = chat()
    await c.say('/start')
    await c.site({ firstStep: 'Открыть файл', startTime: 'завтра в 10' })
    await c.say('перенеси')
    await c.say('каждый день в 10 и в 20')
    expect((await c.plan()).filter((p) => p.endsWith('раз в 1 Открыть файл')).map((p) => p.slice(6, 11))).toEqual(['10:00', '20:00'])
  })
  it.each([
    ['каждый день в 22:30', '22:30'],
    ['каждый день в 8 утра', '8:00'],
  ])('«%s» о плане — раньше бот отвечал «каждый день», а звал один раз', async (said, clock) => {
    const c = chat()
    await c.say('/start')
    await c.site({ firstStep: 'Налоги', startTime: 'завтра в 12' })
    await c.say('перенеси')
    expect(await c.say(said)).toContain(`каждый день в ${clock}`)
    const mine = (await c.plan()).filter((p) => p.endsWith('Налоги'))
    expect(mine.map((p) => p.slice(6))).toEqual([`${clock} раз в 1 Налоги`])
    await c.until(`2026-11-04 ${clock.padStart(5, '0')}`)
    expect(await c.until(`2026-11-05 ${clock.padStart(5, '0')}`)).toContain('«Налоги»')
  })
  it('просьба, скопированная из переписки: в напоминание не едет время чужого сообщения', async () => {
    const c = chat()
    await c.say('/start')
    expect(await c.say('напомни завтра в 10 [29.10.2026, 21:15] Лена: забери посылку')).toContain('«Лена: забери посылку»')
    expect((await c.plan()).at(-1)).toBe('11-04 10:00 Лена: забери посылку')
  })
  it('«Не сегодня» под списком из нескольких строк берёт одну строку, а не всё сообщение', async () => {
    const c = chat()
    await c.say('напомни в 10 выпить таблетку')
    await c.until('2026-11-03 10:00')
    await c.tap('skip:10:0', 'Вот когда я напишу:\nсегодня в 10:00: «Выпить таблетку»\nзавтра в 12:00: «Позвонить врачу»')
    expect((await c.plan()).every((p) => !p.includes('\n') && p.length < 60)).toBe(true)
  })
  it('опоздал — говорит об этом, и про повторяющееся тоже', async () => {
    const c = chat()
    await c.say('напоминай каждый день в 9 пить таблетки')
    expect(await c.until('2026-11-03 11:00')).toBe(T.overdue('Пить таблетки', 'сегодня в 9:00'))
    expect(c.next()).toBe('2026-11-04 09:00')
  })
  it('«через час» среди ночи: в два часа бот не говорит «Утро»', async () => {
    const c = chat()
    c.set('2026-11-03 01:00')
    await c.say('напомни через час выключить стиралку')
    const call = await c.until('2026-11-03 02:00')
    expect(call).toContain('«Выключить стиралку»')
    expect(call).not.toMatch(/Утро|День|Вечер/)
  })
  it('«напомни» → «завтра в 10» → «позвонить врачу»: время не забыто', async () => {
    const c = chat()
    expect(await c.say('напомни')).toBe(T.remindWhat)
    expect(await c.say('завтра в 10')).toBe(T.remindAbout)
    expect(await c.say('позвонить врачу')).toContain('Напомню завтра в 10:00 по Москве: «Позвонить врачу»')
    expect(await c.plan()).toEqual(['11-04 10:00 Позвонить врачу'])
  })
  it('не ответили на «в какой день?», напоминание уже пришло — вопрос снят, «завтра» теперь про него', async () => {
    const c = chat()
    expect(await c.say('напомни на неделе купить лампочки')).toContain('Если не скажешь, напомню завтра в 10:00')
    await c.until('2026-11-04 10:00')
    expect(await c.say('завтра')).toContain('Напомню завтра в 10:00')
    expect(c.next()).toBe('2026-11-05 10:00')
  })
})

describe('робот: 80 случайных разговоров по 40 ходов, и каждое слово бота сходится с расписанием', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('рассылка раз в четверть часа', { timeout: 60_000 }, async () => {
    for (let seed = 1; seed <= 80; seed++) await chatWithBot(seed)
  })
  it('свой будильник, минута в минуту', { timeout: 60_000 }, async () => {
    vi.stubEnv('TG_STORE_CHAT_ID', '-1001234567890')
    for (let seed = 1; seed <= 80; seed++) await chatWithBot(seed)
  })
})
