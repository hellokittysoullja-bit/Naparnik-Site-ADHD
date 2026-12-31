import { expect, test, type Page } from '@playwright/test'

/**
 * «Не могу начать» — шаг подходит любому делу, время сдержано, кот не повторяется, а дело в «Делах» остаётся одно
 * (30.12, замечания постоянных пользователей №16, 17, 18, 29). Раньше «Помыть посуду» получала шаг «просто открыть и
 * посмотреть», после обещания «на одну минуту» шло пять, а рядом с делом вырастала вторая карточка «Дело: одна минута».
 */
const KINDS = ['fear', 'unclear', 'tired', 'bored', 'big'] as const

async function open(page: Page, task: string) {
  await page.route('**/api/session-voice', (route) => route.fulfill({ json: { text: null } }))
  await page.addInitScript(() => localStorage.setItem('naparnik:stuckOpener', '2')) // следующий заход — первый вопрос
  await page.goto('/app/stuck?task=' + encodeURIComponent(task))
}
const pick = (page: Page, i: number) => page.getByRole('group', { name: 'Что происходит' }).getByRole('button').nth(i).click()
/** до карточки с шагом, ничего не отвечая */
async function skip(page: Page, i: number) {
  await pick(page, i)
  const past = page.getByRole('button', { name: /^(Пропустить|Уже можно дальше|Ничего, тишина)$/ })
  await past.click()
  await expect(page.getByRole('button', { name: /Готов начать|Разломать|Назвать/ })).toBeVisible()
}
const deals = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]') as { title: string }[]).map((d) => d.title))

test('шаг подходит любому делу: ничего «открыть и посмотреть» у посуды и звонка', async ({ page }) => {
  for (const task of ['Помыть посуду', 'Позвонить в банк']) {
    for (const [i] of KINDS.entries()) {
      await open(page, task)
      await skip(page, i)
      const text = await page.locator('main').innerText()
      expect(text, `${task}, ответ ${i + 1}`).toContain(task)
      expect(text, `${task}, ответ ${i + 1}`).not.toMatch(/открыть и посмотреть|открыть файл|черновик откры/i)
    }
  }
})

test('пропустил вопрос: кот не говорит одну и ту же фразу дважды', async ({ page }) => {
  for (const [i] of KINDS.entries()) {
    await open(page, 'Помыть посуду')
    await skip(page, i)
    await page.waitForTimeout(400) // прежний пузырь ушёл
    const said = (await page.locator('main p').allInnerTexts()).flatMap((t) => t.split(/(?<=[.!?])\s+/)).map((t) => t.trim()).filter((t) => t.length > 12)
    expect(said.filter((t, n) => said.indexOf(t) !== n), `ответ ${i + 1}`).toEqual([])
  }
})

test('«Нет сил»: обещана одна минута, и на часах одна минута; в «Делах» дело одно', async ({ page }) => {
  await open(page, 'Помыть посуду')
  await page.evaluate(() => localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd1', title: 'Помыть посуду', createdAt: Date.now() - 864e5, steps: [] }])))
  await skip(page, KINDS.indexOf('tired'))
  await expect(page.getByText('один шаг · 1 мин')).toBeVisible()
  await page.getByRole('button', { name: 'Готов начать' }).click()
  await expect(page).toHaveURL(/\/app\/session/)
  await expect(page.getByRole('timer')).toHaveText(/0?1:00/, { timeout: 10_000 })
  await page.getByRole('button', { name: 'Поехали' }).click()
  // передумал: дело ждёт в «Делах» одно, без двойника «Помыть посуду: только одна минута»
  await page.getByRole('button', { name: /Сделаю позже|Отложить/ }).first().click()
  await expect.poll(() => deals(page)).toEqual(['Помыть посуду'])
  await page.goto('/app/deals')
  await expect(page.getByText('Помыть посуду').first()).toBeVisible()
  await expect(page.getByText(/только одна минута/)).toHaveCount(0)
})

test('дела в «Делах» ещё не было: после старта оно там одно и называется словами человека', async ({ page }) => {
  await open(page, 'Позвонить в банк')
  await skip(page, KINDS.indexOf('bored'))
  await page.getByRole('button', { name: 'Готов начать' }).click()
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => deals(page)).toEqual(['Позвонить в банк'])
})
