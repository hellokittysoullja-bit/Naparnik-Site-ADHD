import { expect, test, type Page } from '@playwright/test'

/**
 * Что происходит после «Сделал», «Тяжело», «Сделаю позже» и перерыва (29.12, №1–4, 6, 10, 11, 54, 63, 101): следующий шаг —
 * того же дела и со своим временем, сделанное дело не зовёт обратно, перерыв кончается слышно, минуты не пропадают
 */
type Step = { text: string; minutes?: number; done?: boolean }
type Deal = { id: string; title: string; createdAt: number; steps: Step[] }
const step = (text: string, minutes?: number, done?: boolean): Step => ({ text, ...(minutes ? { minutes } : {}), ...(done ? { done } : {}) })
const deal = (id: string, title: string, steps: Step[]): Deal => ({ id, title, createdAt: 1, steps })
type Open = { deals?: Deal[]; task?: string; deal?: string; minutes?: number; ago?: number; more?: Record<string, unknown>; time?: Date; url?: string; motion?: boolean }

async function open(page: Page, o: Open) {
  await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
  if (!o.motion) await page.emulateMedia({ reducedMotion: 'reduce' })
  if (o.time) await page.clock.install({ time: o.time })
  await page.addInitScript((d) => {
    // вибрация и звук зова: считаем, а не слушаем
    const w = window as unknown as { __buzz: number; __tones: number }
    w.__buzz = 0
    w.__tones = 0
    navigator.vibrate = () => ((w.__buzz += 1), true)
    const make = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      w.__tones += 1
      return make.call(this)
    }
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    const now = Date.now()
    const day = new Date(now)
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    const seed: Record<string, unknown> = {
      starts: [3, 2, 1].map((i) => ({ id: 's' + i, date: key, startedAt: new Date(now - i * 1000).toISOString(), label: 'x', fromPlan: false, minutes: 0, planned: d.minutes ?? 25 })),
      ...(d.deals ? { deals: d.deals } : {}),
      ...(d.task ? { activeSession: { startedAt: now - (d.ago ?? 60) * 1000, minutes: d.minutes ?? 25, task: d.task, startId: 's1', deal: d.deal } } : {}),
      ...d.more,
    }
    for (const k in seed) localStorage.setItem('naparnik:' + k, JSON.stringify(seed[k]))
  }, o as Omit<Open, 'time'>)
  await page.goto(o.url ?? '/app/session')
}
const get = <T>(page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem('naparnik:' + k) ?? 'null') as unknown, key) as Promise<T>
const stepsOf = async (page: Page, i = 0) => (await get<Deal[]>(page, 'deals'))[i].steps.map((s) => `${s.done ? '+' : ''}${s.text}`)
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const field = (page: Page) => page.getByRole('textbox', { name: 'Первый шаг' })
const signals = (page: Page) => page.evaluate(() => window as unknown as { __buzz: number; __tones: number }).then(() => page.evaluate(() => ({ buzz: (window as unknown as { __buzz: number }).__buzz, tones: (window as unknown as { __tones: number }).__tones })))

test('следующий шаг берёт своё время, а не прошлое вместе с «+5» (№4)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Курсовая', [step('Открыть файл', 10), step('Написать главу', 12), step('Сдать')])], task: 'Открыть файл', deal: 'a' })
  await button(page, 'Добавить пять минут').click()
  await expect(page.getByRole('timer')).toHaveText(/2[89]:\d\d/)
  await button(page, 'Сделал').click()
  await button(page, /Следующий шаг · 12 мин.*Написать главу/).click()
  await expect(page.getByRole('timer')).toHaveText(/1[12]:\d\d/)
  expect(await get(page, 'activeSession')).toMatchObject({ minutes: 12, deal: 'a', task: 'Написать главу' })
  // у третьего шага своей оценки нет: он берёт обычные 25, а не 12 прошлого шага и не «+5»
  await button(page, 'Добавить пять минут').click()
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг · 25 мин.*Сдать/)).toBeVisible()
})

test('время выбрал человек: его берут шаги без оценки, даже если страницу обновили посреди сессии (№4)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Курсовая', [step('Открыть файл'), step('Написать главу', 12), step('Сдать')])] })
  await field(page).fill('Открыть файл')
  await button(page, '45 мин').click()
  await button(page, /^Начали/).click()
  await expect.poll(async () => await get(page, 'activeSession')).toMatchObject({ minutes: 45, deal: 'a' })
  await page.reload()
  await button(page, 'Сделал').click()
  await button(page, /Следующий шаг · 12 мин.*Написать главу/).click()
  await page.waitForTimeout(700)
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг · 45 мин.*Сдать/)).toBeVisible()
})

test('память сломалась посреди конца сессии — итог всё равно наступает, кнопка не умирает', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25), step('Сдать', 10)])], task: 'Написать', deal: 'a' })
  await expect(button(page, 'Сделал')).toBeVisible()
  await page.evaluate(() => {
    // чужое расширение или старая версия испортили запись, пока шла сессия
    localStorage.setItem('naparnik:starts', '[{"id":7},null,"x"]')
    localStorage.setItem('naparnik:finds', '{"не":"список"}')
    localStorage.setItem('naparnik:cards', '5')
    localStorage.setItem('naparnik:stepQueue', '{"task":1}')
  })
  await button(page, 'Сделал').click()
  await expect(page.getByText(/Сделано\.|Первое дело сдвинуто\./)).toBeVisible()
  expect(await get(page, 'activeSession')).toBeNull()
})

test('последний шаг: дело закончено, и к его началу больше не зовут, даже если помнит старая очередь (№3)', async ({ page }) => {
  await open(page, {
    deals: [deal('a', 'Сдать курсовую', [step('Открыть файл', 10, true), step('Отправить', 10)])],
    task: 'Отправить',
    deal: 'a',
    more: { stepQueue: { task: 'Сдать курсовую', steps: ['Открыть файл', 'Отправить'] } },
  })
  await button(page, 'Сделал').click()
  // праздник (e2e/deal-closed.spec.ts) или, если его экран ещё не доехал, обычный финал: дальше оба ведут к чистому листу
  await expect(page.getByRole('heading', { name: 'Дело закрыто!' }).or(page.getByText('Шагов в этом деле больше нет', { exact: false }))).toBeVisible()
  expect(await get(page, 'stepQueue')).toBeNull()
  await button(page, 'Взять новое дело').or(button(page, 'Ещё одна сессия')).click()
  await expect(field(page)).toHaveValue('')
  await page.reload()
  await expect(field(page)).toHaveValue('')
})

test('дело сделано целиком: в «Делах» отмечены все шаги (№101)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Помыть посуду', [step('Собрать'), step('Помыть'), step('Вытереть')])], task: 'помыть посуду', deal: 'a', ago: 600 })
  await button(page, 'Сделал').click()
  await expect(button(page, 'Взять новое дело').or(button(page, 'Ещё одна сессия'))).toBeVisible()
  expect(await stepsOf(page)).toEqual(['+Собрать', '+Помыть', '+Вытереть'])
})

test('дело без шагов: «Сделал» отмечает и его', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Позвонить маме', [])], task: 'Позвонить маме', deal: 'a', ago: 300 })
  await button(page, 'Сделал').click()
  await expect(button(page, 'Ещё одна сессия')).toBeVisible()
  expect(await stepsOf(page)).toEqual(['+Позвонить маме'])
})

test('перерыв переживает обновление, потом зовёт звуком и вибрацией, следующий шаг ждёт (№10, 11)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25), step('Сдать', 10)])], task: 'Написать', deal: 'a', time: new Date('2026-12-29T14:00:00') })
  await button(page, 'Сделал').click()
  await button(page, 'Перерыв 5 минут').click()
  await expect(page.getByText(/0[45]:\d\d/)).toBeVisible()
  await page.reload()
  await expect(page.getByText(/0[45]:\d\d/)).toBeVisible()
  await expect(button(page, /Продолжим: «Сдать» · 10 мин/)).toBeVisible()
  await expect(field(page)).toHaveCount(0)
  // в «Мир» и обратно — перерыв идёт
  await page.getByRole('navigation').getByRole('link', { name: 'Мир' }).click()
  await page.waitForURL('**/app/world')
  await page.getByRole('navigation').getByRole('link', { name: 'Фокус' }).click()
  await expect(button(page, /Продолжим: «Сдать» · 10 мин/)).toBeVisible()
  expect((await signals(page)).buzz).toBe(0)
  await page.clock.fastForward('05:01')
  await expect.poll(async () => (await signals(page)).buzz).toBeGreaterThan(0)
  await expect.poll(async () => (await signals(page)).tones).toBeGreaterThan(0)
  const once = await signals(page)
  await page.clock.fastForward('01:00')
  await page.waitForTimeout(300)
  // позвал один раз, а не каждую секунду
  expect(await signals(page)).toEqual(once)
  await page.reload()
  await expect(field(page)).toHaveValue('Сдать')
  await button(page, /^Начали/).click()
  await expect.poll(async () => await get(page, 'activeSession')).toMatchObject({ minutes: 10, deal: 'a', task: 'Сдать' })
})

test('финал: обновил страницу или заглянул в «Мир» — следующий шаг на месте со своим временем (№11)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25), step('Сдать', 10)])], task: 'Написать', deal: 'a' })
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг · 10 мин/)).toBeVisible()
  await page.reload()
  await expect(field(page)).toHaveValue('Сдать')
  await expect(button(page, /Время на первый шаг: 10 мин/)).toBeVisible()
  // отметили этот шаг в «Делах» — Фокус на него больше не зовёт
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('naparnik:deals')!)
    d[0].steps[1].done = true
    localStorage.setItem('naparnik:deals', JSON.stringify(d))
  })
  await page.reload()
  await expect(field(page)).toHaveValue('')
})

test('«Тяжело»: кнопка и правда разламывает следующий шаг, остальные шаги дела целы (№63)', async ({ page }) => {
  const asked: Record<string, unknown>[] = []
  await page.route('**/api/breakdown', (r) => {
    asked.push(r.request().postDataJSON() as Record<string, unknown>)
    return r.fulfill({ json: { steps: ['Открыть документ', 'Написать абзац'], minutes: [2, 8], source: 'model' } })
  })
  await open(page, { deals: [deal('a', 'Отчёт', [step('Собрать данные', 25), step('Написать', 25), step('Сдать', 10)])], task: 'Собрать данные', deal: 'a' })
  await button(page, 'Сделал').click()
  await button(page, 'Тяжело').click()
  await expect(page.getByText('Давай разломаем мельче', { exact: false })).toBeVisible()
  await button(page, /Разломать мельче.*Написать/).click()
  await expect.poll(() => stepsOf(page)).toEqual(['+Собрать данные', 'Открыть документ', 'Написать абзац', 'Сдать'])
  expect(asked[0]).toMatchObject({ task: 'Написать', more: true, parent: 'Отчёт' })
  await expect(button(page, /Время на первый шаг: 2 мин/)).toBeVisible()
})

test('«Тяжело» без нейросети и без сети: шаг всё равно разломан', async ({ page, context }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Собрать данные', 25), step('Написать черновик', 25), step('Сдать', 10)])], task: 'Собрать данные', deal: 'a' })
  await expect(button(page, 'Сделал')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600)
  await context.setOffline(true)
  await button(page, 'Сделал').click()
  await button(page, 'Тяжело').click()
  await button(page, /Разломать мельче.*Написать черновик/).click()
  await expect.poll(async () => (await stepsOf(page)).length, { timeout: 12_000 }).toBeGreaterThan(3)
  const steps = await stepsOf(page)
  expect(steps[0]).toBe('+Собрать данные')
  expect(steps.at(-1)).toBe('Сдать')
  expect(steps).not.toContain('Написать черновик')
})

test('последний шаг и «Тяжело»: кот не обещает того, чего не сделает (№63)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Сдать', 10)])], task: 'Сдать', deal: 'a' })
  await button(page, 'Сделал').click()
  await button(page, 'Тяжело').click()
  await expect(page.getByText('Такие лучше ломать мельче', { exact: false })).toBeVisible()
  await expect(button(page, 'Ещё одна сессия')).toBeVisible()
  await expect(button(page, /Разломать мельче/)).toHaveCount(0)
})

test('«Сделаю позже» посреди сессии: минуты названы и лежат в «Делах», дерева нет, шаг ждёт (№54)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25), step('Сдать', 5)])], task: 'Написать', deal: 'a', ago: 600 })
  await button(page, 'Сделаю позже').click()
  await expect(page.getByRole('heading', { name: 'Отложили.' })).toBeVisible()
  await expect(page.getByText(/10 минут работы уже есть/)).toBeVisible()
  expect(await get<unknown[]>(page, 'cards')).toMatchObject([{ win: 'Начато: Написать', minutes: 10 }])
  expect(await get<unknown[]>(page, 'starts')).toHaveLength(2)
  expect(await stepsOf(page)).toEqual(['Написать', 'Сдать'])
  expect(await get(page, 'activeSession')).toBeNull()
})

test('«Сделаю позже» с паузы: отдых в работу не считается (№54)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25)])], task: 'Написать', deal: 'a', ago: 3600, more: { activeSession: { startedAt: Date.now() - 3600_000, minutes: 25, task: 'Написать', startId: 's1', deal: 'a', pausedAt: Date.now() - 3600_000 + 420_000 } } })
  await button(page, 'Сделаю позже').click()
  await expect(page.getByText(/7 минут работы уже есть/)).toBeVisible()
})

test('▶ у другого дела, пока идёт сессия: кот говорит об этом, и дело идёт следом (№6)', async ({ page }) => {
  await open(page, {
    deals: [deal('a', 'Рубашки', [step('Погладить рубашки', 20)]), deal('b', 'Кран', [step('Вызвать сантехника', 5)])],
    task: 'Погладить рубашки',
    deal: 'a',
    ago: 60,
    url: `/app/session?step=${encodeURIComponent('Вызвать сантехника')}&deal=b`,
  })
  await expect(page.getByRole('timer')).toHaveText(/23:\d\d|24:\d\d/)
  await expect(page.getByText(/Сначала закроем это\. «Вызвать сантехника» следом/)).toBeVisible()
  await button(page, 'Сделал').click()
  await button(page, /Теперь другое дело · 5 мин.*Вызвать сантехника/).click()
  await expect.poll(async () => await get(page, 'activeSession')).toMatchObject({ task: 'Вызвать сантехника', deal: 'b', minutes: 5 })
  expect(await stepsOf(page, 0)).toEqual(['+Погладить рубашки'])
})

test('шаг из «Дел» идёт со своими минутами, а не с 25 (№5)', async ({ page }) => {
  await open(page, { deals: [deal('d1', 'Отчёт', [step('Открыть файл', 7), step('Написать')])], url: `/app/session?step=${encodeURIComponent('Открыть файл')}&deal=d1` })
  await expect(button(page, /Время на первый шаг: 7 мин/)).toBeVisible()
  await expect(page.getByText('Длительность')).toHaveCount(0)
  await button(page, /^Начали/).click()
  await expect.poll(async () => (await get<{ minutes: number }>(page, 'activeSession'))?.minutes).toBe(7)
})

test('длинный шаг из «Дел» идёт целиком, со своим делом и временем', async ({ page }) => {
  const long = `${'Собрать документы на визу и ничего не забыть, '.repeat(9)}а потом сдать`
  await open(page, { deals: [deal('d1', 'Виза', [step(long, 40), step('Сдать')])] })
  await page.goto('/app/deals')
  await page.getByRole('link', { name: /^Начать шаг/ }).click()
  await expect(field(page)).toHaveValue(long)
  await expect(button(page, /Время на первый шаг: 40 мин/)).toBeVisible()
  await button(page, /^Начали/).click()
  await expect.poll(async () => await get(page, 'activeSession')).toMatchObject({ task: long, deal: 'd1', minutes: 40 })
  await page.reload()
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг.*Сдать/)).toBeVisible()
  expect((await stepsOf(page))[0]).toBe(`+${long}`)
})

test('знакомство: палец, который держал «Начать», не отменяет первую сессию (№1)', async ({ page }) => {
  // отпускание пальца приходит уже на экран сессии: клик без нажатия на самом экране
  await open(page, { motion: true, more: {}, url: '/app/session' })
  await page.evaluate(() => {
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now(), minutes: 2, task: 'Открыть файл', startId: 's1' }))
  })
  await page.reload()
  const later = button(page, 'Сделаю позже')
  await expect(later).toBeVisible()
  const at = await later.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const o = { bubbles: true, cancelable: true, detail: 1, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }
    window.dispatchEvent(new PointerEvent('pointerup', o))
    el.dispatchEvent(new MouseEvent('click', o))
    return true
  })
  expect(at).toBe(true)
  await page.waitForTimeout(400)
  await expect(page.getByRole('heading', { name: 'Отложили.' })).toHaveCount(0)
  expect(await get(page, 'activeSession')).toMatchObject({ task: 'Открыть файл' })
  // а настоящее касание работает
  await later.click()
  await expect(page.getByRole('heading', { name: 'Отложили.' })).toBeVisible()
})

for (const [when, now, date, morning] of [
  ['Сегодня вечером', '2026-12-29T14:00:00', '2026-12-29', 'вечером'],
  ['Завтра утром', '2026-12-29T14:00:00', '2026-12-30', 'утром'],
  ['Завтра вечером', '2026-12-29T23:30:00', '2026-12-30', 'вечером'],
] as const)
  test(`план «${when}» ложится на свой день, и кот говорит о нём по-русски (№2)`, async ({ page }) => {
    await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25), step('Сдать', 10)])], task: 'Написать', deal: 'a', time: new Date(now) })
    await button(page, 'Сделал').click()
    await button(page, 'На сегодня всё').click()
    await button(page, when).click()
    // договорённостей может быть несколько: у каждого дела своя (30.12)
    await expect.poll(async () => await get(page, 'plan')).toMatchObject([{ firstStep: 'Сдать', forDate: date }])
    await expect(page.getByText(new RegExp(`Договорились: ${when.toLowerCase()}`))).toBeVisible()
    // в переписке кот зовёт в этот день, без «в Завтра утром» и «в сегодня вечером»
    await page.clock.setFixedTime(new Date(`${date}T10:00:00`))
    await page.goto('/app/chat')
    await expect(page.getByText('Сдать').first()).toBeVisible()
    const text = await page.locator('main').innerText()
    expect(text).not.toMatch(/ в (завтра|сегодня|утром|вечером|днём)/i)
    expect(text.toLowerCase()).toContain(morning)
  })

test('поздно вечером «Сегодня вечером» уже не предлагают (№2)', async ({ page }) => {
  await open(page, { deals: [deal('a', 'Отчёт', [step('Написать', 25), step('Сдать', 10)])], task: 'Написать', deal: 'a', time: new Date('2026-12-29T23:30:00') })
  await button(page, 'Сделал').click()
  await button(page, 'На сегодня всё').click()
  await expect(page.getByText('Когда следующий раз?')).toBeVisible()
  await expect(button(page, 'Сегодня вечером')).toHaveCount(0)
})

test('сеть пропала раньше, чем итог успел скачаться: итог открывается без ошибки, карточки встают, когда сеть вернулась (№11, 63)', async ({ page, context }) => {
  // браузер так и не стал свободен: заранее не скачано ничего
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0
  })
  await open(page, { deals: [deal('a', 'Отчёт', [step('Собрать данные', 25), step('Сдать', 10)])], task: 'Собрать данные', deal: 'a' })
  await expect(page.getByRole('timer')).toBeVisible()
  await context.setOffline(true)
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг · 10 мин.*Сдать/)).toBeVisible()
  await expect(button(page, 'Перерыв 5 минут')).toBeVisible()
  await expect(page.getByText('споткнулся')).toHaveCount(0)
  await expect(button(page, 'Тяжело')).toHaveCount(0)
  await context.setOffline(false)
  await expect(button(page, 'Тяжело')).toBeVisible()
  expect(await stepsOf(page)).toEqual(['+Собрать данные', 'Сдать'])
})

test.describe('без сервис-воркера: он достал бы кусок сам, мимо подмены сети', () => {
  test.use({ serviceWorkers: 'block' })
  test('сеть «есть», но карточки не доехали: через несколько секунд они встают сами (№11, 63)', async ({ page }) => {
    await page.addInitScript(() => {
      window.requestIdleCallback = () => 0
    })
    await open(page, { deals: [deal('a', 'Отчёт', [step('Собрать данные', 25), step('Сдать', 10)])], task: 'Собрать данные', deal: 'a' })
    await expect(page.getByRole('timer')).toBeVisible()
    let broken = true
    await page.route('**/_next/static/**/chunks/**', (route) => (broken ? route.abort() : route.continue()))
    await button(page, 'Сделал').click()
    await expect(button(page, /Следующий шаг · 10 мин.*Сдать/)).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(button(page, 'Тяжело')).toHaveCount(0)
    // события «сеть вернулась» не будет: телефон и не замечал, что она пропадала
    broken = false
    await expect(button(page, 'Тяжело')).toBeVisible({ timeout: 10_000 })
  })
})
