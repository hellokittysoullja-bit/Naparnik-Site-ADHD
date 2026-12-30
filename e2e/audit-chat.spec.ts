import { expect, test } from '@playwright/test'
import { seedStarts } from './helpers'

/** Аудит 12.11 (research/21-agent-audit/report.md): чат в браузере */

test('реплика не теряется, если уйти с Дома, пока кот отвечает', async ({ page }) => {
  await seedStarts(page, 3)
  // ответ ИИ задержан: человек успевает уйти на другой экран
  await page.route('**/api/companion', async (route) => {
    await new Promise((r) => setTimeout(r, 4000))
    await route.abort()
  })
  await page.goto('/app/chat')
  const box = page.getByRole('textbox').last()
  await box.fill('пишу диплом и не могу начать уже неделю')
  await box.press('Enter')
  await page.waitForTimeout(400)
  await page.getByRole('link', { name: 'Мир' }).click()
  await expect(page.getByRole('heading', { name: 'Остров' })).toBeVisible()
  const saved = await page.evaluate(() => localStorage.getItem('naparnik:chat') ?? '')
  expect(saved).toContain('пишу диплом и не могу начать уже неделю')
  await page.getByRole('link', { name: 'Дом' }).click()
  await page.getByRole('link', { name: 'Поговорить с котом' }).click()
  await expect(page.getByText('пишу диплом и не могу начать уже неделю', { exact: true })).toBeVisible()
  // кот отвечает на оставшуюся без ответа реплику сам (здесь ИИ недоступен — заготовкой), реплика не задваивается
  await expect
    .poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:chat') ?? '[]') as { role: string }[]).map((m) => m.role).join(',')), { timeout: 15_000 })
    .toBe('user,assistant')
  // повторное открытие Дома второй раз не отвечает
  await page.getByRole('link', { name: 'Мир' }).click()
  await page.getByRole('link', { name: 'Дом' }).click()
  await page.getByRole('link', { name: 'Поговорить с котом' }).click()
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:chat') ?? '[]') as unknown[]).length)).toBe(2)
})

test('ИИ недоступен и человек пишет о кризисе: проверенный ответ с 112, без кнопки старта', async ({ page }) => {
  await page.route('**/api/companion', (route) => route.fulfill({ status: 429, body: '{}' }))
  await page.goto('/app/chat')
  const box = page.getByRole('textbox').last()
  await box.fill('не хочу жить')
  await box.press('Enter')
  // те же слова читает и экранный диктор (aria-live), поэтому ищем пузырь
  await expect(page.locator('.chat-bubble-cat', { hasText: 'позвони 112' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Начинаю/ })).toHaveCount(0)
})

test('вторая вкладка не затирает переписку первой', async ({ context }) => {
  const a = await context.newPage()
  const b = await context.newPage()
  for (const p of [a, b]) await p.route('**/api/companion', (route) => route.fulfill({ status: 500, body: '{}' }))
  await a.goto('/app/chat')
  await b.goto('/app/chat')
  const say = async (p: typeof a, text: string) => {
    const box = p.getByRole('textbox').last()
    await box.fill(text)
    await box.press('Enter')
    await expect(p.getByText(text, { exact: true })).toBeVisible()
    // скриптовый ответ пришёл и переписка сохранена
    await expect.poll(() => p.evaluate((t) => (localStorage.getItem('naparnik:chat') ?? '').includes(t), text), { timeout: 15_000 }).toBe(true)
    await p.waitForTimeout(1500)
  }
  await say(a, 'первая вкладка: отчёт по продажам')
  await say(b, 'вторая вкладка: уборка на кухне')
  const saved = await b.evaluate(() => localStorage.getItem('naparnik:chat') ?? '')
  expect(saved).toContain('первая вкладка: отчёт по продажам')
  expect(saved).toContain('вторая вкладка: уборка на кухне')
})

test('прошлый старт записан как «Дело» — повторить зовут последний названный (29.12, №28)', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-29T13:00:00') })
  await page.addInitScript(() => {
    const start = (i: number, label: string) => ({ id: `s${i}`, date: '2026-12-28', startedAt: `2026-12-28T1${i}:00:00.000Z`, label, fromPlan: false, minutes: 15 })
    localStorage.setItem('naparnik:starts', JSON.stringify([start(1, 'Вымыть плиту'), start(2, 'Открыть конспект'), start(3, 'Дело')]))
  })
  await page.goto('/app/chat')
  await expect(page.getByRole('button', { name: 'Повторить: «Открыть конспект»' })).toBeVisible()
  await expect(page.getByText('«Дело»')).toHaveCount(0)
})

test('голосовому помощнику телефона реплика кота достаётся без звёздочек (29.12)', async ({ page }) => {
  await page.route('**/api/companion', (route) => route.fulfill({ status: 503, body: '{}' }))
  await seedStarts(page, 3)
  await page.goto('/app/chat')
  const box = page.getByRole('textbox').last()
  await box.fill('я устал')
  await box.press('Enter')
  const spoken = page.locator('[aria-live="polite"].sr-only')
  await expect(spoken).toContainText(/[а-яё]{3}/i, { timeout: 15_000 })
  await expect(spoken).not.toContainText('*')
})
