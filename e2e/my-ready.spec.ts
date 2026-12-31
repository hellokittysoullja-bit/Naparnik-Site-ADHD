import { expect, test, type Page } from '@playwright/test'

// Своё готовое дело сохраняли, а убрать не могли (30.12, №24)
const DEAL = { id: 'a', title: 'Полить цветы', createdAt: 1, steps: [{ text: 'Набрать воды' }, { text: 'Полить' }] }
async function seed(page: Page, data: Record<string, unknown>) {
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const [k, v] of Object.entries(d)) localStorage.setItem(`naparnik:${k}`, JSON.stringify(v))
  }, data)
}
const ready = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:my-ready') ?? '[]') as { title: string }[]).map((x) => x.title))
const menu = (page: Page) => page.getByRole('button', { name: /Инструменты/ }).first().click()

test('сохранил своё готовое дело — тем же пунктом меню его и убирают', async ({ page }) => {
  await seed(page, { deals: [DEAL] })
  await page.goto('/app/deals')
  await menu(page)
  await page.getByRole('button', { name: 'Сохранить как готовое дело' }).click()
  await expect.poll(() => ready(page)).toEqual(['Полить цветы'])
  await expect(page.getByText('Теперь лежит в «Готовых шагах».')).toBeVisible()
  // закрыли и открыли меню снова — оно помнит, что дело уже среди готовых
  await menu(page)
  await expect(page.getByRole('group', { name: 'Инструменты' })).toHaveCount(0)
  await menu(page)
  await expect(page.getByRole('button', { name: 'Сохранить как готовое дело' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Убрать из готовых' }).click()
  await expect.poll(() => ready(page)).toEqual([])
  await expect(page.getByRole('button', { name: 'Сохранить как готовое дело' })).toBeVisible()
  // само дело на месте
  await expect(page.getByText('Полить цветы', { exact: true })).toBeVisible()
})

test('крестик в листе «Готовые шаги» убирает своё дело, «Вернуть» возвращает на то же место', async ({ page }) => {
  await seed(page, { 'my-ready': [{ title: 'Полить цветы', steps: DEAL.steps }, { title: 'Собрать рюкзак', steps: DEAL.steps }] })
  await page.goto('/app/deals')
  await page.getByRole('button', { name: /^Готовые/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Готовые шаги' })
  await sheet.getByRole('button', { name: /Убрать.*Полить цветы/ }).click()
  await expect.poll(() => ready(page)).toEqual(['Собрать рюкзак'])
  await sheet.getByRole('button', { name: 'Вернуть' }).click()
  await expect.poll(() => ready(page)).toEqual(['Полить цветы', 'Собрать рюкзак'])
})
