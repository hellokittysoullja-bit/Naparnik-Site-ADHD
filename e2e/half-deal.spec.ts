import { expect, test, type Page } from '@playwright/test'

/**
 * 31.12. Дело названо наполовину: «дверь» (а что сделать?) и «помыть» (а что?). Раньше «дверь» получала общий план «Достать или
 * открыть то, что для этого нужно», а ответ «окна» на вопрос кота Фокус считал новым делом. Теперь кот спрашивает вторую половину,
 * а дело складывается целиком — и в «Делах» лежит «Починить дверь», а не «Починить»
 */
const field = (page: Page) => page.getByRole('textbox', { name: 'Первый шаг' })
const split = async (page: Page, text: string) => {
  await field(page).fill(text)
  await page.getByRole('button', { name: /Раздробить/ }).click()
}
const deals = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]') as { title: string }[]).map((d) => d.title))

for (const [first, question, second, whole] of [
  ['Дверь', 'Дверь… а что сделать? Помыть, покрасить, починить?', 'починить', 'Починить дверь'],
  ['Мама', 'Мама… а что сделать? Позвонить, навестить, поздравить?', 'Позвонить', 'Позвонить маме'],
  ['помыть', 'Помыть что? Посуду, пол, окна?', 'окна', 'Помыть окна'],
] as const) {
  test(`«${first}» → «${second}»: дело складывается целиком`, async ({ page }) => {
    await page.goto('/app/session')
    await split(page, first)
    await expect(page.getByText(question)).toBeVisible()
    // спросили — ничего в «Дела» не положили
    expect(await deals(page)).toEqual([])
    await split(page, second)
    await expect(page.locator('[data-rv-step]').first()).toBeAttached()
    await expect.poll(() => deals(page)).toEqual([whole])
  })
}

test('«Дверь» уже лежит в «Делах»: она и становится «Починить дверь», второго дела рядом нет', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('naparnik:deals')) localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd1', title: 'Дверь', steps: [], createdAt: 1 }, { id: 'd2', title: 'Купить хлеб', steps: [], createdAt: 1 }]))
  })
  await page.goto('/app/session')
  await split(page, 'Дверь')
  await expect(page.getByText(/^Дверь… а что сделать/)).toBeVisible()
  await split(page, 'починить')
  await expect.poll(() => deals(page)).toEqual(['Починить дверь', 'Купить хлеб'])
})

test('передумал: другое дело после вопроса остаётся собой', async ({ page }) => {
  await page.goto('/app/session')
  await split(page, 'Дверь')
  await expect(page.getByText(/^Дверь… а что сделать/)).toBeVisible()
  await split(page, 'Позвонить стоматологу')
  await expect.poll(() => deals(page)).toEqual(['Позвонить стоматологу'])
})
