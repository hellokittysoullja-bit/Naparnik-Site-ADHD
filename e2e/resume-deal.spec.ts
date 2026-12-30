import { expect, test, type Page } from '@playwright/test'

/**
 * «Дописать диплом» (№34, владелец 30.12: «это если человек уже сделал шаг или он первый раз разбивает?»). Оба случая: дело начато
 * с котом — продолжаем его, без второй карточки; начато без кота — план с места остановки, а не с «Выбрать тему»
 */
const seed = (page: Page, done: number) =>
  page.evaluate((n) => {
    const steps = ['Выбрать тему', 'Найти источники', 'Написать введение', 'Написать первую главу'].map((text, i) => ({ text, minutes: 30, done: i < n }))
    localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd1', title: 'Написать диплом', createdAt: Date.now() - 9e7, steps }, { id: 'd2', title: 'Купить хлеб', createdAt: Date.now(), steps: [] }]))
  }, done)
const titles = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]') as { title: string }[]).map((d) => d.title))

test('дело уже разломано с котом: с Дома — следующий шаг, сделанное на месте, карточка одна', async ({ page }) => {
  await page.goto('/app')
  await seed(page, 2)
  await page.getByRole('textbox').first().fill('дописать диплом')
  await page.getByRole('link', { name: 'Разломать на шаг' }).click()
  await expect(page).toHaveURL(/\/app\/session/)
  await expect(page.locator('.note-card').getByText('Написать введение')).toBeVisible()
  await expect(page.getByText(/Два шага уже есть/)).toBeVisible()
  expect((await titles(page)).filter((t) => /диплом/i.test(t))).toEqual(['Написать диплом'])
})

test('в «Делах»: положили «закончить диплом» — та же карточка, а не вторая', async ({ page }) => {
  await page.goto('/app/deals')
  await seed(page, 1)
  await page.reload()
  await page.getByRole('textbox').first().fill('закончить диплом')
  await page.getByRole('button', { name: 'Положить в Дела' }).click()
  await expect.poll(() => titles(page)).toEqual(['Написать диплом', 'Купить хлеб'])
})

test('начато без кота: план с места остановки, и на таймере не час', async ({ page }) => {
  await page.goto('/app/session?step=' + encodeURIComponent('Дописать диплом') + '&break=1')
  await expect(page.locator('.note-card').getByText('Открыть файл и найти, на чём всё остановилось')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Выбрать тему')).toHaveCount(0)
})

test('первый шаг на часы: на таймере 25 минут, а не час', async ({ page }) => {
  await page.goto('/app/deals')
  await page.evaluate(() => localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd1', title: 'Диплом', createdAt: Date.now(), steps: [{ text: 'Написать первую главу', minutes: 1200 }, { text: 'Написать вторую главу', minutes: 1200 }] }])))
  await page.goto('/app/session?step=' + encodeURIComponent('Написать первую главу') + '&deal=d1')
  await expect(page.getByText(/25 мин/).first()).toBeVisible()
  await expect(page.getByText(/60 мин/)).toHaveCount(0)
})
