import { expect, test, type Page } from '@playwright/test'

// Дневные сцены сессии и режим «Без фона» (владелец 26.12, lib/focus-scenes.ts)

async function running(page: Page, scene?: string) {
  await page.addInitScript((s) => {
    if (s && !localStorage.getItem('naparnik:focusScene')) localStorage.setItem('naparnik:focusScene', s)
    if (localStorage.getItem('naparnik:activeSession')) return
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now() - 7 * 60_000, minutes: 25, task: 'Открыть файл курсовой', startId: 'a' }))
  }, scene)
  await page.goto('/app/session')
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
}

test('старт: день по умолчанию, кот запрыгивает и остаётся тем же котом', async ({ page }) => {
  await page.goto('/app/session?step=' + encodeURIComponent('Открыть файл') + '&d=15')
  await page.getByRole('button', { name: /Начали/ }).click()
  await expect(page.locator('[data-day-scene="glade"] .day-hop')).toBeVisible()
  await page.locator('.day-cat').evaluate((el) => ((el as HTMLElement & { same?: boolean }).same = true))
  await expect(page.getByRole('timer')).toHaveText(/14:5\d/, { timeout: 10_000 })
  expect(await page.locator('.day-cat').evaluate((el) => (el as HTMLElement & { same?: boolean }).same)).toBe(true)
  await page.getByRole('button', { name: 'Добавить пять минут' }).click()
  await expect(page.getByRole('timer')).toHaveText(/19:\d\d/)
})

test('фон выбирается, меняется сразу и запоминается', async ({ page }) => {
  await running(page)
  await page.getByRole('button', { name: /^Фон/ }).click()
  await page.getByRole('radio', { name: 'Купе' }).click()
  await expect(page.locator('[data-day-scene="train"]')).toBeAttached()
  await page.reload()
  await expect(page.locator('[data-day-scene="train"]')).toBeAttached()
})

for (const [w, h] of [[360, 640], [390, 664], [390, 844], [430, 932], [1280, 720]] as const)
  test(`сцены ${w}×${h}: пузырь не на ушах, кот не под кнопками, «Сделал» на экране`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await running(page)
    for (const s of ['glade', 'rain', 'roof', 'cloud', 'train', 'snow']) {
      await page.evaluate((k) => localStorage.setItem('naparnik:focusScene', k), s)
      await page.reload()
      await expect(page.locator(`[data-day-scene="${s}"]`)).toBeAttached()
      await expect(page.getByRole('timer')).toBeVisible()
      const r = await page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect()
        const cat = box('.day-cat')
        // уши — 31 % высоты окна куклы, лапы — 98 %
        return { ears: cat.top + cat.height * 0.31, paws: cat.top + cat.height * 0.98, line: box('.day-line').bottom, controls: box('.day-control').top, done: box('.day-done').bottom }
      })
      expect(r.line, s).toBeLessThanOrEqual(r.ears + 2)
      expect(r.paws, s).toBeLessThanOrEqual(r.controls)
      expect(r.done, s).toBeLessThanOrEqual(h)
    }
  })

test('«Без фона»: ничего не движется, время минутами, лишнее гаснет и возвращается касанием', async ({ page }) => {
  await running(page, 'calm')
  await expect(page.getByRole('timer')).toHaveText(/^1[78]мин$/)
  await expect(page.locator('canvas')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Пауза' })).toBeHidden({ timeout: 9000 })
  await expect(page.getByRole('button', { name: 'Сделал' })).toBeVisible()
  await page.waitForTimeout(800)
  const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect as KeyframeEffect).target?.checkVisibility({ visibilityProperty: true })).length)
  expect(moving).toBe(0)
  await page.mouse.click(195, 300)
  await expect(page.getByRole('button', { name: 'Пауза' })).toBeVisible()
})
