import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installStorage } from './storage-stub'
import { startOf, stepHref, TASK_MAX } from '@/lib/break-task'
import { dealIdOf, focusHref, getDeals, getMyReady, inFull, keepStep, keepWhole, markStepDone, saveMyReady, upsertDeal } from '@/lib/deals'
import { readFocusPlan, saveFocusPlan } from '@/lib/focus-plan'
import { readNextUp, saveNextUp } from '@/lib/next-up'
import { clearAllDrafts, clearDraft, readDraft, saveDraft } from '@/lib/draft'
import { icsStart, icsText, icsStamp } from '@/lib/calendar'
import { trimLabel } from '@/lib/utils'
import { pushPlanToTg } from '@/lib/tg-link'

/**
 * Слова человека доезжают до экрана целиком (№65–68, 34, 57): длинное дело не обрывается в адресе, черновик переживает
 * уход, половинка эмодзи не ломает адрес, а боту уходит столько, сколько он примет
 */
let store: ReturnType<typeof installStorage>
beforeEach(() => {
  store = installStorage()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const LONG = 'Собрать документы на визу: сделать фото, заполнить анкету, взять справку с работы, выписку из банка за полгода, купить страховку, распечатать бронь отеля и билетов, записаться в визовый центр на утро и не забыть старый паспорт, потому что в нём прошлые визы, а ещё спросить у Лены, нужен ли перевод справки 😀'
const stepOf = (href: string) => new URL(href, 'http://x').searchParams.get('step') ?? ''

describe('адрес Фокуса', () => {
  it('короткий шаг едет как есть; пустые поля в адрес не попадают', () => {
    expect(stepHref('  Открыть файл  ', { minutes: 5, deal: null, from: '' })).toBe(`/app/session?${new URLSearchParams({ step: 'Открыть файл', minutes: '5' })}`)
  })
  it('эмодзи на краю не режется пополам ни при какой длине', () => {
    for (let n = TASK_MAX - 3; n <= TASK_MAX + 1; n++) {
      const t = 'а'.repeat(n) + '😀👨‍👩‍👧 хвост'
      expect(() => encodeURIComponent(startOf(t)), String(n)).not.toThrow()
      expect(stepOf(stepHref(t)).includes('\uFFFD'), String(n)).toBe(false)
    }
  })
  it('длинное дело: в адресе начало и номер, в Фокусе — слова целиком', () => {
    const href = focusHref(LONG, { minutes: 25 })
    const id = new URL(href, 'http://x').searchParams.get('deal')
    expect(stepOf(href).length).toBeLessThanOrEqual(TASK_MAX)
    expect(id).toBe(getDeals()[0].id)
    expect(inFull(stepOf(href), id)).toBe(LONG)
    // ссылка без номера (старая, из бота) — слова всё равно находятся
    expect(inFull(stepOf(href))).toBe(LONG)
  })
  it('два длинных дела с одинаковым началом не путаются', () => {
    const [a, b] = [`${LONG} и первое`, `${LONG} и второе`]
    const [ha, hb] = [focusHref(a), focusHref(b)]
    const id = (h: string) => new URL(h, 'http://x').searchParams.get('deal')
    expect(id(ha)).not.toBe(id(hb))
    expect(inFull(stepOf(ha), id(ha))).toBe(a)
    expect(inFull(stepOf(hb), id(hb))).toBe(b)
  })
  it('повторный старт длинного дела не плодит копии в «Делах»', () => {
    for (let i = 0; i < 4; i++) focusHref(LONG)
    focusHref(startOf(LONG))
    expect(getDeals()).toHaveLength(1)
    expect(keepWhole(LONG)).toBe(getDeals()[0].id)
  })
  it('длинный шаг внутри дела узнаётся по началу: отметка «сделано» ложится на него', () => {
    const deal = upsertDeal('Виза', [{ text: 'Открыть сайт' }, { text: LONG }])!
    const start = stepOf(focusHref(LONG, { deal: deal.id }))
    expect(dealIdOf(inFull(start, deal.id), { id: deal.id })).toBe(deal.id)
    markStepDone(inFull(start, deal.id), deal.id)
    expect(getDeals()[0].steps[1].done).toBe(true)
  })
  it('дело длиннее подписи старта: «Повторить» узнаёт его по началу, а не кладёт второй раз', () => {
    const huge = LONG.repeat(20)
    focusHref(huge)
    focusHref(huge.slice(0, 4000))
    expect(getDeals().map((d) => d.title)).toEqual([huge])
  })
  it('хранилище закрыто — слова держатся в памяти страницы до конца визита', () => {
    store.state.blocked = true
    const href = focusHref(LONG)
    expect(inFull(stepOf(href), new URL(href, 'http://x').searchParams.get('deal'))).toBe(LONG)
  })
  it('«Сделаю позже» с длинным шагом кладёт его целиком', () => {
    keepStep(LONG)
    expect(getDeals().flatMap((d) => [d.title, ...d.steps.map((s) => s.text)])).toContain(LONG)
  })
})

describe('подпись на кнопке', () => {
  it('режется по слову, эмодзи на краю целый, короткая не меняется', () => {
    expect(trimLabel('Открыть файл', 30)).toBe('Открыть файл')
    expect(trimLabel(LONG, 40)).toMatch(/^Собрать документы на визу: .*…$/)
    for (let n = 8; n < 14; n++) expect(() => encodeURIComponent(trimLabel('Праздник😀😀😀😀😀😀', n))).not.toThrow()
  })
})

describe('черновики', () => {
  it('набранное ждёт сутки, потом исчезает', () => {
    vi.useFakeTimers()
    saveDraft('home', 'купить хл')
    vi.advanceTimersByTime(23 * 3_600_000)
    expect(readDraft('home')).toBe('купить хл')
    vi.advanceTimersByTime(2 * 3_600_000)
    expect(readDraft('home')).toBe('')
  })
  it('пробелы черновиком не считаются; отправил — черновика нет; «Забудь всё» стирает все, а память не трогает', () => {
    store.data.set('naparnik:deals', '[]')
    saveDraft('chat', '   ')
    expect(readDraft('chat')).toBe('')
    saveDraft('chat', 'привет')
    clearDraft('chat')
    expect(readDraft('chat')).toBe('')
    saveDraft('home', 'а')
    saveDraft('dump', 'б')
    clearAllDrafts()
    expect([readDraft('home'), readDraft('dump'), store.data.has('naparnik:deals')]).toEqual(['', '', true])
  })
  it('чужая запись, битый JSON и закрытое хранилище — пустое поле, а не падение', () => {
    for (const raw of ['{', '"текст"', 'null', '{"text":5,"at":1}', '{"text":"a"}']) {
      store.data.set('naparnik-draft:home', raw)
      expect(readDraft('home'), raw).toBe('')
    }
    store.state.blocked = true
    expect(() => saveDraft('home', 'x')).not.toThrow()
    expect(readDraft('home')).toBe('')
    expect(() => clearAllDrafts()).not.toThrow()
  })
  it('черновик не уходит в облако Telegram: ключ не из памяти', () => {
    saveDraft('home', 'секрет')
    expect([...store.data.keys()].filter((k) => k.startsWith('naparnik:'))).toEqual([])
  })
})

describe('событие в календаре — в тот же день, что и план (№2)', () => {
  const at = (when: string, time: string, now: string) => icsStamp(icsStart(when, time, new Date(now)))
  it('днём «завтра» — завтра, «сегодня вечером» — сегодня', () => {
    expect(at('Завтра утром', '09:00', '2026-12-29T14:00:00')).toBe('20261230T090000')
    expect(at('Сегодня вечером', '20:00', '2026-12-29T14:00:00')).toBe('20261229T200000')
  })
  it('в два ночи «завтра утром» — это наступающее утро, а не через сутки', () => {
    expect(at('Завтра утром', '09:00', '2026-12-30T02:10:00')).toBe('20261230T090000')
    expect(at('Завтра вечером', '20:00', '2026-12-30T00:30:00')).toBe('20261230T200000')
  })
  it('час уже прошёл — следующие сутки, событие в прошлом не ставится никогда', () => {
    expect(at('Сегодня вечером', '20:00', '2026-12-29T21:30:00')).toBe('20261230T200000')
    for (let h = 0; h < 24; h++) for (const when of ['Сегодня вечером', 'Завтра утром', 'в пятницу', 'после пары']) for (const time of ['00:00', '09:00', '23:59']) {
      const now = new Date(2026, 11, 31, h, 17)
      expect(icsStart(when, time, now).getTime(), `${h} ${when} ${time}`).toBeGreaterThan(now.getTime())
    }
  })
  it('последний день месяца и года: событие не уезжает и не теряется', () => {
    expect(at('Завтра утром', '09:00', '2026-12-31T14:00:00')).toBe('20270101T090000')
    expect(icsText('20261231T235900', 'завтра, после пары', 'Шаг; первый', 'https://x', new Date('2026-12-31T10:00:00'))).toMatch(/DTEND:20270101T000100[\s\S]*SUMMARY:Шаг\\; первый/)
  })
})

describe('план боту', () => {
  it('длинные слова обрезаются до запроса, день и пояс едут вместе со временем', async () => {
    store.data.set('naparnik:tg', JSON.stringify({ token: 't', state: { available: true, linked: true, active: true }, at: Date.now() }))
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await pushPlanToTg({ task: LONG.repeat(20), firstStep: LONG.repeat(20), startTime: 'завтра в 14', forDate: '2026-12-30' })
    const body = String(fetchMock.mock.calls[0]?.[1]?.body)
    expect(new TextEncoder().encode(body).length).toBeLessThan(4096)
    expect(JSON.parse(body)).toMatchObject({ token: 't', plan: { forDate: '2026-12-30', startTime: 'завтра в 14', tz: expect.any(Number) } })
  })
})

describe('после обновления страницы на месте всё, какой бы длины оно ни было', () => {
  const HUGE = LONG.repeat(9)
  it('следующий шаг с финала', () => {
    for (const step of [LONG, HUGE]) {
      saveNextUp({ step, minutes: 25, deal: 'd1' })
      expect(readNextUp()).toMatchObject({ step, minutes: 25, deal: 'd1' })
    }
  })
  it('открытая разбивка: длинное название, длинный шаг, полсотни шагов', () => {
    const steps = [...Array.from({ length: 60 }, (_, i) => ({ text: `Шаг ${i}` })), { text: HUGE, minutes: 10 }]
    saveFocusPlan({ title: HUGE, steps, task: HUGE, receipt: null })
    const was = readFocusPlan()
    expect(was?.title).toBe(HUGE)
    expect(was?.task).toBe(HUGE)
    expect(was?.steps).toHaveLength(61)
  })
  it('свои готовые дела: сотое не выбрасывает первое', () => {
    for (let i = 0; i < 100; i++) expect(saveMyReady({ id: `d${i}`, title: `Дело ${i}`, createdAt: i, steps: [{ text: 'Шаг' }] })).toBe(true)
    expect(getMyReady()).toHaveLength(100)
    expect(getMyReady().at(-1)?.title).toBe('Дело 0')
  })
})
