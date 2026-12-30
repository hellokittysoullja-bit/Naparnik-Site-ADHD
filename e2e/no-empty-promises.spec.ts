import { expect, test, type Page } from '@playwright/test'

/** Кот обещает позвать, только когда правда позовёт (29.12, №165): без связанного бота закрытый сайт молчит */
const EVENING = new Date('2026-12-29T21:00:00')
const PLAN = { task: 'Сдать отчёт', firstStep: 'Открыть файл', forDate: '2026-12-30', startTime: '10:00' }

async function open(page: Page, url: string, memory: Record<string, unknown>) {
  await page.route('**/api/companion', (r) => r.fulfill({ status: 503, body: '' }))
  await page.route('**/api/tg/status', (r) => r.fulfill({ json: (memory.tg as { state?: unknown } | undefined)?.state ?? { available: false, linked: false } }))
  await page.clock.install({ time: EVENING })
  await page.addInitScript((m) => {
    for (const k in m) if (localStorage.getItem('naparnik:' + k) === null) localStorage.setItem('naparnik:' + k, JSON.stringify(m[k]))
  }, memory)
  await page.goto(url)
}
const STARTS = [1, 2, 3].map((i) => ({ id: `s${i}`, date: '2026-12-28', startedAt: `2026-12-28T1${i}:00:00.000Z`, label: 'x', fromPlan: false, minutes: 5 }))

test('план на завтра: без бота кот не говорит «напишу»', async ({ page }) => {
  await open(page, '/app/chat', { plan: PLAN, starts: STARTS })
  await expect(page.getByText(/План на завтра уже готов/)).toBeVisible()
  await expect(page.getByText('Он ждёт тебя здесь')).toBeVisible()
  await expect(page.getByText(/[Нн]апишу/)).toHaveCount(0)
})

test('бот связан и напоминания включены: тогда говорит', async ({ page }) => {
  await open(page, '/app/chat', { plan: PLAN, starts: STARTS, tg: { token: 'жетон', state: { available: true, linked: true, active: true }, at: EVENING.getTime() } })
  await expect(page.getByText(/Напишу тебе в Telegram/)).toBeVisible()
})

for (const said of ['напомни завтра в 10 позвонить врачу', 'разбуди меня в 7', 'поставь напоминание про оплату в пятницу'])
  test(`«${said}» без нейросети: честный ответ, без карточки и без плана`, async ({ page }) => {
    await open(page, '/app/chat', { starts: STARTS })
    const field = page.getByLabel('Сообщение напарнику')
    await field.fill(said)
    await page.getByRole('button', { name: 'Отправить' }).click()
    await expect(page.locator('.chat-bubble-cat', { hasText: 'Поставь будильник' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/[Пп]ринял|Начинаю/)).toHaveCount(0)
    expect(await page.evaluate(() => [localStorage.getItem('naparnik:deals'), localStorage.getItem('naparnik:plan')])).toEqual([null, null])
  })
