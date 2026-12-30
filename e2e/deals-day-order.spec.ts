import { expect, test, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * «Дела» по части дня (30.12, владелец, пункты 3 и 4). Утром дела с меткой «Утро» сами стоят первыми, днём и вечером — свои.
 * Карточка не прыгает из-под пальца, когда метку ставят. Мысль, записанная на таймере, — сразу под «Вывали всё», а не под
 * всеми делами
 */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'Europe/Moscow' })
const DEALS = [
  { id: 'a', title: 'Купить подарок маме', createdAt: 5, steps: [{ text: 'Открыть список' }] },
  { id: 'b', title: 'Сдать отчёт', createdAt: 4, steps: [{ text: 'Открыть файл' }] },
  { id: 'e', title: 'Полить цветы', when: 'evening', createdAt: 3, steps: [{ text: 'Набрать воды' }] },
  { id: 'd', title: 'Забрать посылку', when: 'day', createdAt: 2, steps: [{ text: 'Взять паспорт' }] },
  { id: 'm', title: 'Сделать зарядку', when: 'morning', createdAt: 1, steps: [{ text: 'Встать' }] },
]
const open = async (page: Page, at: string, more: Record<string, unknown> = {}) => {
  await page.clock.install({ time: new Date(`2026-08-04T${at}:00+03:00`) })
  await seedStarts(page, 4)
  await page.addInitScript((m) => Object.entries(m).forEach(([k, v]) => localStorage.getItem(`naparnik:${k}`) ?? localStorage.setItem(`naparnik:${k}`, JSON.stringify(v))), { deals: DEALS, ...more })
  await page.goto('/app/deals')
  await expect(page.getByRole('region', { name: 'Дела', exact: true })).toBeVisible()
}
const titles = async (page: Page) => (await page.getByRole('region', { name: 'Дела', exact: true }).getByRole('listitem').allInnerTexts()).map((t) => DEALS.find((d) => t.includes(d.title))?.id ?? '?').join('')

for (const [at, order] of [['08:00', 'mabde'], ['14:00', 'dabme'], ['20:00', 'eabmd'], ['02:00', 'eabmd']] as const)
  test(`в ${at} первыми идут дела этой части дня: ${order}`, async ({ page }) => {
    await open(page, at)
    expect(await titles(page)).toBe(order)
    // рамка — у того же дела, что стоит первым
    await expect(page.locator('.deal-card-now')).toHaveCount(1)
    await expect(page.locator('.deal-card').first()).toHaveClass(/deal-card-now/)
  })

test('переход по меню: порядок утренний с первого кадра', async ({ page }) => {
  await open(page, '08:00')
  await page.getByRole('link', { name: 'Мир' }).click()
  await expect(page).toHaveURL(/world/)
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    new MutationObserver(() => {
      const t = document.querySelector('.deal-card')?.textContent
      if (t && seen.at(-1) !== t) seen.push(t)
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('link', { name: 'Дела' }).click()
  await expect(page.locator('.deal-card').first()).toContainText('Сделать зарядку')
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen.filter((t) => !t.includes('Сделать зарядку')))).toEqual([])
})

test('поставил «Утро» — карточка осталась под пальцем, наверху она в следующий заход', async ({ page }) => {
  await open(page, '08:00')
  const card = page.getByRole('listitem').filter({ hasText: 'Сдать отчёт' })
  await card.getByRole('button', { name: /^Сдать отчёт/ }).click()
  const chip = card.getByRole('button', { name: 'Утро', exact: true })
  // на середину экрана: из-под нижнего меню кнопку докрутил бы сам Playwright, и сдвиг был бы его
  await chip.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(500)
  const before = await chip.boundingBox()
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(700)
  const after = await chip.boundingBox()
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(2)
  expect(await titles(page)).toBe('mabde')
  await page.reload()
  await expect(page.locator('.deal-card').first()).toBeVisible()
  expect(await titles(page)).toBe('bmade')
})

test('экран открыт с утра: вернулся вечером — порядок вечерний', async ({ page }) => {
  await open(page, '08:00')
  await page.clock.setFixedTime(new Date('2026-08-04T20:00:00+03:00'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => titles(page)).toBe('eabmd')
})

test('мысль с таймера — сразу под «Вывали всё», выше всех дел', async ({ page }) => {
  await open(page, '08:00', { thoughts: [{ id: 't', text: 'Спросить Олега про отпуск', at: 1 }] })
  const y = async (l: import('@playwright/test').Locator) => (await l.boundingBox())!
  const thought = await y(page.getByText('Спросить Олега про отпуск'))
  const note = await y(page.locator('.note-card').first())
  const first = await y(page.locator('.deal-card').filter({ hasText: 'Сделать зарядку' }))
  expect(thought.y).toBeGreaterThan(note.y + note.height)
  expect(thought.y + thought.height).toBeLessThan(first.y)
  // видна без прокрутки
  expect(thought.y + thought.height).toBeLessThan(844)
  await page.getByRole('button', { name: 'В дела', exact: true }).click()
  await expect(page.getByText('мысли на потом')).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: 'Спросить Олега про отпуск' })).toBeVisible()
})
