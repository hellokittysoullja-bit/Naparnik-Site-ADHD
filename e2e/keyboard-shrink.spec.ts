import { expect, test, type Page } from '@playwright/test'

/**
 * Клавиатура, которая сжимает окно (13.12, запись экрана владельца из мини-аппа на iPhone): Telegram на iPhone уменьшает
 * само окно, экраны высотой «весь экран» сжимались — мир уезжал вверх, кот обрезался, меню «Дом / Фокус / Мир»
 * всплывало над клавиатурой. Владелец: «ничего не меняется в дизайне, мир не двигается, пока пишу». Теперь экран держит
 * прежнюю высоту, клавиатура ложится поверх, меню прячется (lib/keyboard-open.ts). Клавиатуру стенд изображает так же,
 * как Telegram: фокус в поле и окно ниже на высоту клавиатуры iPhone.
 */
const W = 393
const H = 852
const KB = 336

const nav = (page: Page) => page.locator('nav[data-app-nav]')
const box = async (page: Page, sel: string) => {
  const b = (await page.locator(sel).first().boundingBox())!
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }
}

test.use({ viewport: { width: W, height: H } })

for (const [name, url, field, cat] of [
  ['Дом', '/app', '#home-task', '.home-cat'],
  ['Фокус', '/app/session', 'input[aria-label]', '.vt-cat'],
] as const) {
  test(`${name}: клавиатура сжала окно — кот, поле и сцена стоят где стояли, меню спрятано; закрыли — всё как было`, async ({ page }) => {
    await page.goto(url)
    await expect(nav(page)).toBeVisible()
    await page.waitForTimeout(300)
    const before = { cat: await box(page, cat), field: await box(page, field), scene: await box(page, 'main img, [aria-hidden] img') }
    await page.locator(field).first().focus()
    await page.setViewportSize({ width: W, height: H - KB })
    await expect(nav(page)).toBeHidden()
    await page.waitForTimeout(300)
    expect({ cat: await box(page, cat), field: await box(page, field), scene: await box(page, 'main img, [aria-hidden] img') }).toEqual(before)
    // поле над клавиатурой: строка с курсором видна
    expect(before.field.y + 24).toBeLessThan(H - KB)
    // фокус уходит раньше, чем уезжает клавиатура: пока окно ещё маленькое, экран не перестраивается
    await page.locator(field).first().blur()
    await page.waitForTimeout(150)
    expect({ cat: await box(page, cat), field: await box(page, field), scene: await box(page, 'main img, [aria-hidden] img') }).toEqual(before)
    await page.setViewportSize({ width: W, height: H })
    await expect(nav(page)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--vh'))).toBe('')
    expect({ cat: await box(page, cat), field: await box(page, field), scene: await box(page, 'main img, [aria-hidden] img') }).toEqual(before)
  })

  test(`${name}: окно сжимается по шагам — ни один промежуточный кадр не сдвигает экран`, async ({ page }) => {
    await page.goto(url)
    await page.waitForTimeout(300)
    const before = { cat: await box(page, cat), field: await box(page, field) }
    await page.locator(field).first().focus()
    for (const h of [830, 790, 720, 640, H - KB]) {
      await page.setViewportSize({ width: W, height: h })
      await page.waitForTimeout(40)
      expect({ cat: await box(page, cat), field: await box(page, field) }).toEqual(before)
    }
  })

  test(`${name}: касание неба убирает клавиатуру`, async ({ page }) => {
    await page.goto(url)
    await page.waitForTimeout(300)
    await page.locator(field).first().focus()
    await page.setViewportSize({ width: W, height: H - KB })
    // WebView iPhone сам фокус по касанию мимо поля не снимает (Chromium по клику снимает) — шлём одно касание без клика
    await page.evaluate(([x, y]) => {
      document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))
    }, [W / 2, 20])
    expect(await page.evaluate(() => document.activeElement?.matches('input, textarea') ?? false)).toBe(false)
  })
}

test('в браузере, где клавиатура окно не сжимает (Safari), меню остаётся как было', async ({ page }) => {
  await page.goto('/app/session')
  await page.locator('input[aria-label]').first().focus()
  await page.waitForTimeout(200)
  await expect(nav(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-kb'))).toBe(false)
})
