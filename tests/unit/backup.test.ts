import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hasMemory, makeCopy, mergeCopy, readCopy, returnCopy } from '@/lib/backup'
import { getDeals, markStepDone, sameIdea, sameText, upsertDeal, type Deal, type DealStep } from '@/lib/deals'
import { peekStarts } from '@/lib/memory'
import { installStorage } from './storage-stub'

/** №166: дела и остров жили только на телефоне — сменил его, и всё пропало */
let store: ReturnType<typeof installStorage>
const put = (key: string, value: unknown) => store.data.set(`naparnik:${key}`, typeof value === 'string' ? value : JSON.stringify(value))
/** новый телефон: пустая память */
const newPhone = () => {
  store = installStorage()
  ;(window as unknown as Record<string, unknown>).location = { origin: 'https://naparnik.test' }
}
const start = (id: string, day: number, label = 'Диплом') => ({ id, date: `2026-12-${day}`, startedAt: `2026-12-${day}T10:00:00.000Z`, label, fromPlan: false, minutes: 15 })
const deal = (id: string, title: string, done: boolean[]) => ({ id, title, createdAt: '2026-12-20', steps: done.map((d, i) => ({ text: `Шаг ${i + 1}`, ...(d && { done: true }) })) })

function live() {
  put('starts', [start('s1', 10), start('s2', 11)])
  put('finds', [{ key: 'shell', name: 'Ракушка', rarity: 'rare', seed: 1, date: '2026-12-11', startId: 's2' }])
  put('deals', [deal('d1', 'Диплом', [true, false]), deal('d2', 'Помыть посуду', [])])
  put('onboarding', { sphere: 'study', firstStep: 'Открыть файл' })
  put('facts', [{ id: 'f1', category: 'about', text: 'Учится в медицинском', source: 'stated', createdAt: '2026-12-10', updatedAt: '2026-12-10', status: 'active' }])
  put('chat', [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Привет' }] }])
  put('chatTimes', { m1: '2026-12-10T10:00:00.000Z' })
  put('companionName', 'Тень')
  put('breaks', '7')
  put('worldSeen', 2)
}

describe('копия памяти файлом', () => {
  beforeEach(newPhone)

  it('старый телефон → файл → новый телефон: всё на месте, буква в букву', () => {
    live()
    const before = new Map(store.data)
    const { name, text } = makeCopy(new Date('2026-12-29T12:00:00'))
    expect(name).toBe('Напарник, копия 29 декабря.txt')
    newPhone()
    expect(hasMemory()).toBe(false)
    expect(returnCopy(text)).toEqual({ ok: true, added: true, starts: 2, deals: 2 })
    expect(hasMemory()).toBe(true)
    expect(store.data).toEqual(before)
  })
  it('файл сам говорит, как вернуть, и предупреждает про разговор', () => {
    live()
    const { text } = makeCopy()
    expect(text).toContain('https://naparnik.test/app/world')
    expect(text).toContain('Вернуть из копии')
    expect(text).toContain('не отправляй файл чужим')
    expect(text).not.toMatch(/—/)
  })
  it('пропуск бота, согласие, идущая сессия и ответы теста из телефона не уходят', () => {
    live()
    put('tg', { token: 'СЕКРЕТ', state: { linked: true } })
    put('activeSession', { startedAt: 1, minutes: 15, task: 'x', startId: 's1' })
    put('cookies', 'ok')
    put('sdvg', '#a=012340')
    put('homeAt', '1767000000000')
    put('vaultLinked', '1')
    const { text } = makeCopy()
    for (const secret of ['СЕКРЕТ', 'activeSession', 'naparnik:cookies', '#a=012340', 'homeAt', 'vaultLinked']) expect(text, secret).not.toContain(secret)
    // и из чужого файла они на телефон не придут
    newPhone()
    returnCopy(`{"app":"naparnik","v":1,"data":{"naparnik:tg":"{\\"token\\":\\"чужой\\"}","other":"x","naparnik:starts":"[]"}}`)
    expect(store.data.size).toBe(0)
  })
  it('файл перевернули через мессенджер: BOM, переносы Windows, хвост', () => {
    live()
    const { text } = makeCopy()
    newPhone()
    expect(returnCopy(`\uFEFF${text.replace(/\n/g, '\r\n')}\r\n\r\nОтправлено с iPhone`)).toMatchObject({ ok: true, starts: 2 })
  })
  it('не тот файл, оборванный файл, мусор: телефон не тронут, причина названа', () => {
    live()
    const { text } = makeCopy()
    const before = new Map(store.data)
    const cases: [string, string][] = [
      ['', 'foreign'],
      ['Список покупок: хлеб, молоко', 'foreign'],
      ['{"app":"other","data":{}}', 'foreign'],
      // до телефона дошла половина файла: одни слова сверху или запись без хвоста
      [text.slice(0, 200), 'foreign'],
      [text.slice(0, -40), 'broken'],
      [text.slice(0, text.indexOf('"data"')), 'broken'],
      ['{"app":"naparnik"}', 'broken'],
      ['{"app":"naparnik","data":[1,2]}', 'broken'],
    ]
    for (const [file, why] of cases) {
      expect(returnCopy(file), file.slice(-40)).toEqual({ ok: false, why })
    }
    expect(store.data).toEqual(before)
  })
  it('значения не той формы не ложатся на телефон вместо своих', () => {
    live()
    const before = new Map(store.data)
    returnCopy(JSON.stringify({ app: 'naparnik', v: 1, data: { 'naparnik:deals': '{"a":1}', 'naparnik:starts': '"строка"', 'naparnik:chat': 5, 'naparnik:onboarding': '[]' } }))
    expect(store.data).toEqual(before)
  })
})

describe('на новом телефоне уже что-то есть', () => {
  beforeEach(newPhone)
  const put2 = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [`naparnik:${k}`, JSON.stringify(v)]))
  const read = (m: Record<string, string>, k: string) => JSON.parse(m[`naparnik:${k}`] ?? 'null')

  it('старты складываются по времени, на каком бы телефоне ни начинали', () => {
    const m = mergeCopy(put2({ starts: [start('n1', 15), start('n2', 28)] }), put2({ starts: [start('o1', 10), start('o2', 20)] }))
    expect(read(m, 'starts').map((s: { id: string }) => s.id)).toEqual(['o1', 'n1', 'o2', 'n2'])
  })
  it('дела: своё сверху; то же дело остаётся одно и с большим числом сделанных шагов, номер здешний', () => {
    const m = mergeCopy(
      put2({ deals: [deal('n1', 'Диплом', [false, false]), deal('n2', 'Купить хлеб', [true])] }),
      put2({ deals: [deal('o1', 'диплом.', [true, true, false]), deal('n2', 'Купить хлеб', [false]), deal('o3', 'Паспорт', [])] }),
    )
    const deals = read(m, 'deals') as ReturnType<typeof deal>[]
    expect(deals.map((d) => [d.id, d.title, d.steps.filter((s) => s.done).length])).toEqual([['n1', 'Диплом', 2], ['n2', 'Купить хлеб', 1], ['o3', 'Паспорт', 0]])
  })
  it('имя, знакомство, план и настройки — здешние; счётчики — большие', () => {
    const here = put2({ onboarding: { sphere: 'work' }, companionName: 'Уголёк', plan: { task: 'Отчёт', firstStep: 'Открыть', forDate: '2026-12-30' }, breaks: 2, ridgeSeen: 9 })
    const m = mergeCopy(here, put2({ onboarding: { sphere: 'study' }, companionName: 'Тень', plan: { task: 'x', firstStep: 'y', forDate: '2026-12-01' }, breaks: 7, ridgeSeen: 3, sound: 'on' }))
    expect(m).toEqual(put2({ breaks: 7, sound: 'on' }))
  })
  it('разговор склеивается, повторов нет, моменты реплик целы', () => {
    const msg = (id: string) => ({ id, role: 'user', parts: [] })
    const m = mergeCopy(put2({ chat: [msg('b'), msg('c')], chatTimes: { c: '3' } }), put2({ chat: [msg('a'), msg('b')], chatTimes: { a: '1', c: '0' } }))
    expect(read(m, 'chat').map((x: { id: string }) => x.id)).toEqual(['a', 'b', 'c'])
    expect(read(m, 'chatTimes')).toEqual({ a: '1', c: '3' })
  })
  it('«забудь» на этом телефоне сильнее копии; чужое «забудь всё» не прячет новые ответы', () => {
    const fact = (id: string, text: string) => ({ id, category: 'about', text, source: 'stated', createdAt: '2026-12-01', updatedAt: '2026-12-01T00:00:00.000Z', status: 'active' })
    const copy = put2({ facts: [fact('1', 'Переживает развод'), fact('2', 'Любит кофе')], plan: { task: 'Развод', firstStep: 'x', forDate: '2026-12-01' }, profileForgotten: true })
    const now = '2026-12-20T00:00:00.000Z'
    expect(read(mergeCopy({}, copy, [{ words: ['развод'], at: now }]), 'facts').map((f: { id: string }) => f.id)).toEqual(['2'])
    const all = mergeCopy({}, copy, [{ words: null, at: now }])
    expect(all['naparnik:facts']).toBeUndefined()
    expect(all['naparnik:plan']).toBeUndefined()
    expect(mergeCopy(put2({ onboarding: { sphere: 'work' } }), copy)['naparnik:profileForgotten']).toBeUndefined()
  })
  it('ту же копию вернули дважды — ничего не удвоилось; старая копия не откатывает сделанное', () => {
    live()
    const { text } = makeCopy()
    const before = new Map(store.data)
    expect(returnCopy(text)).toEqual({ ok: true, added: false, starts: 2, deals: 2 })
    expect(store.data).toEqual(before)
    markStepDone('Шаг 2')
    upsertDeal('Полить цветы')
    returnCopy(text)
    expect(getDeals().map((d) => [d.title, d.steps.filter((s) => s.done).length])).toEqual([['Полить цветы', 0], ['Диплом', 2], ['Помыть посуду', 0]])
    expect(peekStarts()).toHaveLength(2)
  })
})

/**
 * Одно дело на двух телефонах. Раньше побеждало то, где отметок больше, целиком — и шаги, дописанные на этом телефоне, пропадали.
 * Запись: «+ сделан», «- ждёт»; `кот` — план, который человек не трогал; `в 9` — когда дело положили (или взяли снова)
 */
describe('шаги одного дела с двух телефонов', () => {
  const parse = (s: string): Deal => {
    const [, at = '1', by = ''] = /^(?:в (\d+))? ?(кот)?/.exec(s) ?? []
    const steps: DealStep[] = [...s.matchAll(/([+-])([^+-]+)/g)].map(([, sign, text]) => ({ text: text.trim(), ...(sign === '+' && { done: true }) }))
    if (!by) return { id: 'x', title: 'Уборка', createdAt: Number(at), steps }
    // план кота: таким его кладёт сам продукт
    installStorage()
    return { ...upsertDeal('Уборка', steps)!, id: 'x', createdAt: Number(at) }
  }
  const show = (d: Deal) => d.steps.map((s) => `${s.done ? '+' : '-'}${s.text}`).join(' ')
  const mem = (d: Deal) => ({ 'naparnik:deals': JSON.stringify([d]) })
  const join = (mine: Deal, old: Deal): Deal => {
    const out = mergeCopy(mem(mine), mem(old))
    const got = out['naparnik:deals'] ? (JSON.parse(out['naparnik:deals']) as Deal[]) : [mine]
    expect(got).toHaveLength(1)
    // та же копия второй раз ничего не меняет
    expect(mergeCopy(mem(got[0]), mem(old))).toEqual({})
    return got[0]
  }
  it.each([
    // своё дописанное остаётся, сделанное там — сделано и здесь, а чего здесь нет — встаёт на своё место
    ['+раковина -плита -позвать Лену', '+раковина +плита -пол', '+раковина +плита -пол -позвать Лену'],
    ['-раковина -свой шаг', '+раковина', '+раковина -свой шаг'],
    ['+раковина +плита -пол', '+раковина -плита -пол', '+раковина +плита -пол'],
    ['-раковина -плита', '+пыль -раковина -плита', '+пыль -раковина -плита'],
    ['-плита', '-раковина -плита', '-плита -раковина'],
    // те же слова чуть иначе — один шаг, и слова здешние
    ['-Помыть раковину -плита', '+помыть раковину. -плита', '+Помыть раковину -плита'],
    ['-Вытереть чёрный стол -плита', '+Вытереть стол -плита', '+Вытереть чёрный стол -плита'],
    // один и тот же шаг дважды
    ['-ведро -пол -ведро', '+ведро -пол -ведро', '+ведро -пол -ведро'],
    // ничего общего: сделанное там, потом здешнее, потом то, что ждало там
    ['-окна -шторы', '+раковина -плита', '+раковина -окна -шторы -плита'],
    // план кота, который никто не трогал, своему не помеха — ни здесь, ни в копии
    ['кот -раковина -плита', '-окна -шторы', '-окна -шторы'],
    ['-окна -шторы', 'кот -раковина -плита', '-окна -шторы'],
    ['кот -окна -шторы', 'кот -раковина -плита', '-окна -шторы'],
    ['кот -раковина -плита', '+раковина -плита', '+раковина -плита'],
    // план только с одной стороны
    ['', '+раковина -плита', '+раковина -плита'],
    ['+раковина -плита', '', '+раковина -плита'],
    ['', '', ''],
    ['', '+Уборка', '+Уборка'],
    ['-раковина -плита', '+Уборка', '-раковина -плита'],
    // закончено здесь — старая копия не начинает заново; закончено там — закончено
    ['+раковина +плита', '+раковина -плита', '+раковина +плита'],
    ['+раковина', '+раковина -плита', '+раковина'],
    ['-раковина -плита', '+раковина +плита', '+раковина +плита'],
    ['+Уборка', '-раковина -плита', '+Уборка'],
    // взяли снова после того, как закончили: новый раз, прошлые отметки не его
    ['в 9 -раковина -плита', 'в 2 +раковина +плита', '-раковина -плита'],
    ['в 9', 'в 2 +раковина +плита', '-раковина -плита'],
    ['в 9', 'в 2 +Уборка', ''],
    ['в 2 +раковина +плита', 'в 9 -раковина -плита', '-раковина -плита'],
    ['в 2 +раковина +плита', 'в 9', '-раковина -плита'],
    ['в 2 +раковина +плита', 'в 9 +раковина -окна', '+раковина -окна'],
  ])('здесь «%s», в копии «%s» → «%s»', (mine, old, want) => {
    expect(show(join(parse(mine), parse(old)))).toBe(want)
  })
  it('время шага из копии пригождается, своё не заменяется, а сумма для прежних шагов не показывается', () => {
    const got = join(
      { ...parse('-раковина -плита -свой'), estimated: true, wait: 60, steps: [{ text: 'раковина' }, { text: 'плита', minutes: 9 }, { text: 'свой' }] },
      { ...parse(''), steps: [{ text: 'раковина', minutes: 3, done: true }, { text: 'плита', minutes: 20 }, { text: 'пол' }] },
    )
    expect(got).toMatchObject({ title: 'Уборка', steps: [{ text: 'раковина', minutes: 3, done: true }, { text: 'плита', minutes: 9 }, { text: 'пол' }, { text: 'свой' }] })
    expect(got.estimated ?? got.wait).toBeUndefined()
  })
  it('непонятная запись в файле не мешает: слова берутся, мусор нет', () => {
    const out = mergeCopy({}, { 'naparnik:deals': JSON.stringify([null, 'x', { title: 'Паспорт' }, { title: ' ' }, { id: 'z', title: 'Отчёт', when: 'скоро', steps: [null, { text: 'Открыть', minutes: 'час' }, {}] }]) })
    installStorage().data.set('naparnik:deals', out['naparnik:deals'])
    expect(getDeals().map((d) => [d.title, d.when, d.steps])).toEqual([['Паспорт', undefined, []], ['Отчёт', undefined, [{ text: 'Открыть' }]]])
  })
  it('любые два списка: ни один свой шаг и ни одна отметка не пропали, порядок здешних шагов прежний', () => {
    const WORDS = ['раковина', 'плита', 'пол', 'окна', 'шторы', 'пыль', 'полка', 'зеркало', 'Помыть раковину', 'помыть раковины', 'Вытереть стол', 'Вытереть чёрный стол']
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const list = () => Array.from({ length: 2 + rnd(6) }, () => ({ text: WORDS[rnd(WORDS.length)], ...(rnd(3) === 0 && { done: true }) }))
    const like = (a: string, b: string) => sameText(a, b) || sameIdea(a, b) || sameIdea(b, a)
    for (let i = 0; i < 3000; i++) {
      const [mine, old] = [list(), list()]
      const deal = (steps: DealStep[]): Deal => ({ id: 'x', title: 'Уборка', createdAt: 1, steps })
      const got = join(deal(mine), deal(old)).steps
      const at = `${show(deal(mine))} | ${show(deal(old))} → ${show(deal(got))}`
      const finished = mine.every((s) => s.done)
      let from = 0
      for (const s of mine) {
        const k = got.findIndex((g, j) => j >= from && g.text === s.text && (!s.done || g.done))
        expect(k, `пропал или уехал здешний «${s.text}»: ${at}`).toBeGreaterThanOrEqual(from)
        from = k + 1
      }
      if (finished) expect(got, at).toEqual(mine)
      else for (const s of old) expect(got.some((g) => like(g.text, s.text) && (!s.done || g.done)), `пропал «${s.text}» из копии: ${at}`).toBe(true)
      expect(got.length, at).toBeLessThanOrEqual(mine.length + old.length)
    }
  })
})

describe('телефон не даёт писать', () => {
  beforeEach(newPhone)
  it('место кончилось посередине — на телефоне ровно то, что было', () => {
    live()
    const { text } = makeCopy()
    newPhone()
    put('starts', [start('n1', 28)])
    const before = new Map(store.data)
    let writes = 0
    const set = window.localStorage.setItem
    ;(window as unknown as Record<string, unknown>).localStorage = new Proxy(window.localStorage, {
      get: (t, k) => (k === 'setItem' ? (key: string, v: string) => { if (++writes === 4) throw new DOMException('full', 'QuotaExceededError'); set(key, v) } : Reflect.get(t, k)),
    })
    expect(returnCopy(text)).toEqual({ ok: false, why: 'room' })
    expect(store.data).toEqual(before)
  })
  it('хранилище закрыто — честный ответ, а несохранённые дела в файл попадают', () => {
    store.state.blocked = true
    expect(returnCopy('{"app":"naparnik","v":1,"data":{}}')).toEqual({ ok: false, why: 'closed' })
    upsertDeal('Дело без места')
    expect(hasMemory()).toBe(true)
    const copy = readCopy(makeCopy().text)
    expect(typeof copy === 'object' && copy['naparnik:deals']).toContain('Дело без места')
  })
})

/** Новая запись в памяти попадает в копию сама; секрет или метка браузера обязаны попасть в HERE_ONLY осознанно */
describe('ни один ключ памяти не забыт', () => {
  const NOT_COPIED = ['tg', 'tgwa', 'vaultLinked', 'activeSession', 'cookies', 'homeAt', 'visit', 'pendingAttribution', 'autoStart', 'onb-break', 'sdvg']
  // события и ключи вкладки (sessionStorage) — не память телефона
  const NOT_KEYS = ['memory', 'cookie-consent', 'tgRestored', 'vaultRestored']
  it('список того, что в копию не идёт, совпадает с этим', () => {
    const keys = new Set<string>()
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (/\.tsx?$/.test(e.name)) for (const m of readFileSync(p, 'utf8').matchAll(/['"`]naparnik:([\w-]+)['"`]/g)) keys.add(m[1])
      }
    }
    for (const d of ['lib', 'components', 'hooks', 'app']) walk(d)
    newPhone()
    for (const k of keys) put(k, '[1]')
    const copy = readCopy(makeCopy().text)
    const left = [...keys].filter((k) => typeof copy === 'object' && !(`naparnik:${k}` in copy))
    expect(left.sort()).toEqual(NOT_COPIED.filter((k) => keys.has(k)).sort())
    expect(NOT_KEYS.every((k) => keys.has(k))).toBe(true)
  })
})
vi.setConfig({ testTimeout: 10_000 })
