import { expect, test, type Page } from '@playwright/test'

// Короткий шаг (до 5 минут включительно): время стоит, пока человек не нажмёт «Поехали» (владелец 29.12).
const STEP = 'Убрать одну поверхность'

async function open(page: Page, minutes: number, scene = 'night') {
  await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
  await page.addInitScript((s) => localStorage.setItem('naparnik:focusScene', s), scene)
  await page.goto('/app/session?step=' + encodeURIComponent(STEP) + '&d=' + minutes)
  await page.getByRole('button', { name: /Начали/ }).click()
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
}
const starts = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:starts') ?? '[]') as unknown[]).length)
const go = (page: Page) => page.getByRole('button', { name: 'Поехали' })

for (const scene of ['night', 'glade', 'calm'])
  test(`5 минут (${scene}): время стоит до «Поехали», потом идёт с полных пяти`, async ({ page }) => {
    await open(page, 5, scene)
    await expect(go(page)).toBeVisible()
    await expect(page.getByText('Устройся. Я жду, не тороплю.')).toBeVisible()
    const before = await page.getByRole('timer').textContent()
    await page.waitForTimeout(3000)
    expect(await page.getByRole('timer').textContent()).toBe(before)
    // «Поехали» не нажато — старта ещё нет, «Сделал» и паузы тоже
    expect(await starts(page)).toBe(0)
    await expect(page.getByRole('button', { name: 'Сделал' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /пауза/i })).toHaveCount(0)
    await go(page).click()
    await expect(page.getByRole('button', { name: 'Сделал' })).toBeVisible()
    if (scene !== 'calm') await expect(page.getByRole('timer')).toHaveText(/04:5\d/)
    await expect.poll(() => starts(page)).toBe(1)
  })

for (const minutes of [6, 15])
  test(`${minutes} минут: время идёт сразу, «Поехали» нет`, async ({ page }) => {
    await open(page, minutes)
    await expect(page.getByRole('button', { name: 'Сделал' })).toBeVisible()
    await expect(go(page)).toHaveCount(0)
    await expect.poll(() => starts(page)).toBe(1)
  })

test('двойной тап по «Поехали» не заканчивает сессию', async ({ page }) => {
  await open(page, 5)
  const b = (await go(page).boundingBox())!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(150)
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(1000)
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Сделал' })).toBeVisible()
  expect(await starts(page)).toBe(1)
})

test('обновил страницу, пока кот ждёт: ждёт и дальше, время целое', async ({ page }) => {
  await open(page, 5)
  await page.waitForTimeout(2500)
  await page.reload()
  await expect(go(page)).toBeVisible()
  await expect(page.getByRole('timer')).toHaveText('05:00')
  await go(page).click()
  await expect(page.getByRole('timer')).toHaveText(/04:5\d/)
})

test('«Сделаю позже» вместо «Поехали»: старта нет, шаг ждёт в «Делах»', async ({ page }) => {
  await open(page, 5)
  await page.getByRole('button', { name: 'Сделаю позже' }).click()
  await expect(page.getByText('Отложили.')).toBeVisible()
  expect(await starts(page)).toBe(0)
  expect(await page.evaluate(() => localStorage.getItem('naparnik:deals'))).toContain(STEP)
})
