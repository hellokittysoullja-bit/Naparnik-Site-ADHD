import { expect, test, type Page } from '@playwright/test'

// Имя кота давали один раз и навсегда: опечатка оставалась с ним до «Забудь всё» (30.12, №42)
const STARTS = [{ id: 's', date: '2026-12-20', startedAt: '2026-12-20T10:00:00.000Z', label: 'Курсовая', fromPlan: false, minutes: 10 }]
async function seed(page: Page, data: Record<string, unknown>) {
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const [k, v] of Object.entries(d)) localStorage.setItem(`naparnik:${k}`, JSON.stringify(v))
  }, data)
}
const name = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:companionName') ?? 'null') as string | null)
const settings = async (page: Page) => {
  await page.goto('/app/deals')
  await page.getByRole('button', { name: /Как дробить/ }).click()
  return page.getByRole('dialog', { name: 'Как дробить' })
}

test('имя кота меняется в настройках, и на Доме он зовётся по-новому', async ({ page }) => {
  await seed(page, { companionName: 'Мурзк', starts: STARTS })
  const sheet = await settings(page)
  const field = sheet.getByLabel('Имя для напарника')
  await expect(field).toHaveValue('Мурзк')
  const save = sheet.getByRole('button', { name: 'Так и зовут' })
  // менять ещё нечего
  await expect(save).toBeDisabled()
  await field.fill('  Мурзик ')
  await save.click()
  await expect(sheet.getByText('Запомнил. Теперь я Мурзик.')).toBeVisible()
  expect(await name(page)).toBe('Мурзик')
  await page.goto('/app/chat')
  await expect(page.getByText('Мурзик').first()).toBeAttached()
  await expect(page.getByText('Мурзк')).toHaveCount(0)
})

test('беда вместо имени — помощь, а кот остаётся собой; недописанное ждёт', async ({ page }) => {
  await seed(page, { companionName: 'Мурзик', starts: STARTS })
  let sheet = await settings(page)
  await sheet.getByLabel('Имя для напарника').fill('не хочу жить')
  await sheet.getByRole('button', { name: 'Так и зовут' }).click()
  await expect(sheet.locator('[data-cat-answer]')).toBeVisible()
  expect(await name(page)).toBe('Мурзик')
  await sheet.getByLabel('Имя для напарника').fill('Бар')
  sheet = await settings(page)
  await expect(sheet.getByLabel('Имя для напарника')).toHaveValue('Бар')
  expect(await name(page)).toBe('Мурзик')
})

test('кот просит имя в переписке, и оно сразу его', async ({ page }) => {
  // ночью он об имени не спрашивает (экран ведёт в сон), и без своего часа тест падал бы каждую ночь
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00'))
  await seed(page, { starts: STARTS })
  await page.goto('/app/chat')
  await page.getByLabel('Имя для напарника').fill('Барсик')
  await page.getByRole('button', { name: 'Так и зовут' }).click()
  await expect(page.getByLabel('Имя для напарника')).toHaveCount(0)
  expect(await name(page)).toBe('Барсик')
})
