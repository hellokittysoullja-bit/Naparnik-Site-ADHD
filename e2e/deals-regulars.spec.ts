import { expect, test, type Page } from '@playwright/test'

// Постоянные пользователи (29.12): повтор дела, сделанное внизу, «Вернуть», длинные названия и списки, старый план, экран не гаснет
const LONG = 'Написать преподавателю по поводу пересдачи экзамена в январе'
const DEALS = [
  { id: 'a', title: 'Помыть посуду', createdAt: 1, steps: [{ text: 'Собрать', done: true }, { text: 'Помыть', done: true }] },
  { id: 'b', title: LONG, createdAt: 1, steps: [{ text: 'Открыть ноутбук' }, { text: 'Написать' }] },
  { id: 'c', title: 'Отчёт', createdAt: 1, steps: [{ text: 'Открыть ноутбук' }, { text: 'Сдать' }] },
]
async function seed(page: Page, data: Record<string, unknown>) {
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const [k, v] of Object.entries(d)) localStorage.setItem(`naparnik:${k}`, JSON.stringify(v))
  }, data)
}
const deals = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals')!) as { title: string; steps: { done?: boolean }[] }[])

test('сделанное свёрнуто внизу, а положенное снова — живое, с кнопкой старта', async ({ page }) => {
  await seed(page, { deals: DEALS })
  await page.goto('/app/deals')
  await expect(page.getByRole('heading', { name: '2 дела' })).toBeVisible()
  await expect(page.getByText('Помыть посуду', { exact: true })).toHaveCount(0)
  const past = page.getByRole('button', { name: 'Сделано · 1' })
  await past.click()
  await expect(page.getByText('Помыть посуду', { exact: true })).toBeVisible()
  await page.locator('#dump').fill('помыть посуду')
  await page.getByRole('button', { name: 'Положить в Дела' }).click()
  await expect(past).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Начать шаг: Собрать' })).toBeVisible()
})

test('последний шаг отметили — карточка остаётся на месте до следующего захода', async ({ page }) => {
  await seed(page, { deals: [{ ...DEALS[2], steps: [{ text: 'Сдать' }] }] })
  await page.goto('/app/deals')
  await page.getByRole('button', { name: /Отчёт/ }).first().click()
  await page.getByRole('button', { name: /Сдать/ }).or(page.getByRole('checkbox', { name: /Сдать/ })).first().click()
  await expect.poll(async () => (await deals(page))[0].steps[0].done).toBe(true)
  await expect(page.getByText('Отчёт', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Сделано · 1' })).toBeVisible()
})

test('длинное название в открытой карточке видно целиком; удалил — «Вернуть» возвращает на место', async ({ page }) => {
  await seed(page, { deals: DEALS })
  await page.goto('/app/deals')
  const title = page.getByText(LONG, { exact: true })
  await title.click()
  await expect.poll(() => title.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Убрать дело' }).click()
  await expect(page.getByText(`Убрал «${LONG}»`)).toBeVisible()
  expect(await deals(page)).toHaveLength(2)
  // карточка уходит за 0,16 с; «Вернуть» раньше этого вернуло бы её раскрытой, и касание ниже закрыло бы её
  await expect(page.getByRole('button', { name: 'Убрать дело' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Вернуть' }).click()
  await expect(title).toBeVisible()
  expect((await deals(page)).map((d) => d.title)).toEqual(DEALS.map((d) => d.title))
  // не вернул — через 5 секунд строка уходит сама
  await title.click()
  await page.getByRole('button', { name: 'Убрать дело' }).click()
  await page.waitForTimeout(3500)
  await expect(page.getByRole('button', { name: 'Вернуть' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Вернуть' })).toHaveCount(0, { timeout: 3000 })
})

test('длинная диктовка не обрывается', async ({ page }) => {
  await seed(page, { deals: [] })
  await page.goto('/app/deals')
  const text = Array.from({ length: 22 }, (_, i) => `позвонить клиенту номер ${i + 1}`).join(', ')
  expect(text.length).toBeGreaterThan(400)
  // ждём настоящий ответ разборщика: до него кнопка считает по запятым, и его собственный предел был бы не виден
  const compiled = page.waitForResponse('**/api/compile')
  await page.locator('#dump').fill(text)
  expect(((await (await compiled).json()) as { items: string[] }).items).toHaveLength(22)
  await expect(page.locator('#dump')).toHaveValue(text)
  await page.getByRole('button', { name: 'Положить 22 дела' }).click()
  await expect.poll(async () => (await deals(page)).length).toBe(22)
})

test('шаг из «Дел» отмечается только в своём деле', async ({ page }) => {
  await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
  await seed(page, { deals: DEALS, focusScene: 'night' })
  await page.goto('/app/deals')
  await page.locator('a[href*="deal=c"]').click()
  await page.getByRole('button', { name: /Начали/ }).click()
  await page.getByRole('button', { name: 'Сделал' }).click()
  await expect.poll(async () => (await deals(page)).slice(1).map((d) => d.steps.map((s) => Boolean(s.done)))).toEqual([[false, false], [true, false]])
})

test('план с прошедшего дня не «на завтра», и его можно снять', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-29T13:00:00') })
  await seed(page, {
    plan: { forDate: '2026-12-21', task: 'Курсовая', firstStep: 'Открыть файл', createdAt: '2026-12-20T10:00:00Z' },
    starts: [{ id: 's', date: '2026-12-20', startedAt: '2026-12-20T10:00:00.000Z', label: 'Курсовая', fromPlan: false, minutes: 10 }],
  })
  await page.goto('/app/chat')
  await expect(page.getByText('Ещё нужно?')).toBeVisible()
  await expect(page.getByText('На завтра у нас')).toHaveCount(0)
  await page.getByRole('button', { name: 'Уже не нужно' }).click()
  await expect(page.getByText('Ещё нужно?')).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:plan')!))).toBeNull()
})

test('пока идёт время, экран не гаснет; сессия кончилась — отпускаем', async ({ page }) => {
  await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
  await page.addInitScript(() => {
    const w = window as unknown as { held: number }
    w.held = 0
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          w.held++
          const lock = { released: false, release: async () => { if (!lock.released) { lock.released = true; w.held-- } } }
          return lock
        },
      },
    })
  })
  await page.clock.install({ time: new Date('2026-12-29T12:00:00') })
  await seed(page, { activeSession: { startedAt: new Date('2026-12-29T11:55:00').getTime(), minutes: 25, task: 'План', startId: 'a' } })
  await page.goto('/app/session')
  const held = () => page.evaluate(() => (window as unknown as { held: number }).held)
  await expect.poll(held).toBe(1)
  await page.clock.fastForward('21:00')
  await expect(page.getByText('Как шаг?')).toBeVisible()
  await expect.poll(held).toBe(0)
})

test('реплика кота в переписке сразу целиком, без «Дочитать»', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-29T13:00:00') })
  await seed(page, {
    plan: { forDate: '2026-12-30', task: 'Сдать курсовую по логистике', firstStep: 'Открыть файл', createdAt: '2026-12-29T10:00:00Z' },
    starts: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, date: '2026-12-28', startedAt: `2026-12-28T1${i}:00:00.000Z`, label: 'Курсовая', fromPlan: false, minutes: 10 })),
  })
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/app/chat')
  const line = page.getByText('На завтра у нас уже лежит план')
  await expect(line).toBeVisible()
  expect(await line.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(2)
  await expect(page.getByText('начать что-то маленькое')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Дочитать' })).toHaveCount(0)
})
