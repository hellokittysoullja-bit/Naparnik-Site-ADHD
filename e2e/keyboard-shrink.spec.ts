import { expect, test, type Page } from '@playwright/test'

/**
 * Клавиатура, которая сжимает окно (13.12, запись экрана владельца из мини-аппа на iPhone): Telegram на iPhone уменьшает
 * само окно, и меню «Дом / Фокус / Мир» всплывало над клавиатурой — на Фокусе ложилось на «Начали», на Доме кот
 * обрезался сверху. Теперь, пока клавиатура открыта, меню спрятано (lib/keyboard-open.ts). Клавиатуру стенд изображает
 * так же, как Telegram: фокус в поле и окно ниже на высоту клавиатуры iPhone.
 */
const W = 393
const H = 852
const KB = 336

async function openKeyboard(page: Page, field: string) {
  await page.locator(field).first().focus()
  await page.setViewportSize({ width: W, height: H - KB })
}

const nav = (page: Page) => page.locator('nav[data-app-nav]')

test.use({ viewport: { width: W, height: H } })

test('Фокус: клавиатура сжала окно — меню спрятано, «Начали» целиком над клавиатурой; закрыли — меню на месте', async ({ page }) => {
  await page.goto('/app/session')
  await expect(nav(page)).toBeVisible()
  await openKeyboard(page, 'input[aria-label]')
  await expect(nav(page)).toBeHidden()
  const start = await page.getByRole('button', { name: /Начали/ }).first().boundingBox()
  expect(start!.y + start!.height).toBeLessThanOrEqual(H - KB)
  await page.locator('input[aria-label]').first().blur()
  await page.setViewportSize({ width: W, height: H })
  await expect(nav(page)).toBeVisible()
})

test('Дом: клавиатура сжала окно — меню спрятано, кот не обрезан сверху', async ({ page }) => {
  await page.goto('/app')
  await openKeyboard(page, '#home-task')
  await expect(nav(page)).toBeHidden()
  const cat = await page.locator('.home-cat').first().boundingBox()
  expect(cat!.y).toBeGreaterThanOrEqual(0)
  const go = await page.getByRole('link', { name: /Разломать на шаг/ }).boundingBox()
  expect(go!.y + go!.height).toBeLessThanOrEqual(H - KB)
})

test('в браузере, где клавиатура окно не сжимает (Safari), меню остаётся как было', async ({ page }) => {
  await page.goto('/app/session')
  await page.locator('input[aria-label]').first().focus()
  await page.waitForTimeout(200)
  await expect(nav(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-kb'))).toBe(false)
})
