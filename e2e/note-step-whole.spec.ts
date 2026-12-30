import { expect, test, type Page } from '@playwright/test'

/**
 * Первый шаг на записке читается целиком (30.12, тот же корень, что у №13: длинный шаг на таймере). Раньше шаг длиннее двух строк
 * молча обрывался — «Определить тип щётки (механическая или» — и дочитать его было негде: так у четверти готовых планов.
 * Записка при этом постоянной высоты: кнопки и список под ней не двигаются.
 */
const STEPS = [
  'Открыть файл',
  'Определить тип щётки (механическая или электрическая)',
  'Собрать необходимые документы: паспорт, заявление, справку о доходах и копию трудовой книжки',
  'Согласовать дальнейшие действия с учебным отделом или деканатом по возобновлению обучения после отпуска',
  'Согласовать дальнейшие действия с учебным отделом или деканатом по возобновлению обучения после академического отпуска, взять справку',
]
async function plan(page: Page, w: number, h: number, first: number) {
  await page.setViewportSize({ width: w, height: h })
  await page.addInitScript(
    ([steps, task]) => {
      localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd', title: 'Дела', createdAt: 1, steps }]))
      localStorage.setItem('naparnik:focusPlan', JSON.stringify({ at: Date.now(), title: 'Дела', steps, task, receipt: null }))
    },
    [STEPS.map((text) => ({ text, minutes: 5 })), STEPS[first]] as const,
  )
  await page.goto('/app/session?view=plan')
  await expect(page.locator('.note-step')).toHaveText(STEPS[first])
}
/** обрезано ли что-нибудь и всё ли внутри записки */
const look = (page: Page) =>
  page.evaluate(() => {
    const step = document.querySelector<HTMLElement>('.note-step')!
    const card = step.closest('.note-card')!.getBoundingClientRect()
    const words = [...step.querySelectorAll('.wood-word')].map((w) => w.getBoundingClientRect())
    const buttons = [...step.closest('.note-card')!.querySelectorAll('.note-btn')].map((b) => b.getBoundingClientRect())
    const title = step.previousElementSibling!.getBoundingClientRect()
    return {
      cut: step.scrollHeight - step.clientHeight,
      // таблички не прилипают ни к кнопкам под ними, ни к подписи над ними
      out: words.filter((r) => r.left < card.left || r.right > card.right || r.bottom > buttons[0].top - 4 || r.top < title.bottom - 3).length,
      height: Math.round(card.height),
      // пунктирная строчка — в 9 px от края
      low: Math.max(...buttons.map((b) => b.bottom)) - (card.bottom - 9),
      rows: [...document.querySelectorAll<HTMLElement>('[data-rv-list] [data-rv-step]')].filter((e) => e.scrollHeight > e.clientHeight + 1).length,
    }
  })

for (const [w, h] of [[390, 844], [360, 640], [1280, 720]] as const)
  test(`${w}×${h}: шаг любой длины виден целиком, записка той же высоты`, async ({ page }) => {
    for (const [i, text] of STEPS.entries()) {
      // самый узкий телефон: четыре строки вмещают около 110 знаков. Первый шаг длиннее — у 26 готовых планов из 7951
      if (w < 390 && text.length > 110) continue
      await plan(page, w, h, i)
      await expect.poll(async () => (await look(page)).cut, { message: text }).toBeLessThanOrEqual(1)
      const got = await look(page)
      expect(got, text).toMatchObject({ out: 0, height: 180, rows: 0 })
      expect(got.low, text).toBeLessThanOrEqual(0)
    }
  })

test('выбрал длинный шаг из списка — он встаёт на записку целиком, кнопка старта на месте', async ({ page }) => {
  await plan(page, 390, 844, 0)
  const start = page.getByRole('button', { name: /Начали/ })
  const was = await start.boundingBox()
  await page.getByRole('button', { name: STEPS[2] }).click()
  await expect(page.locator('.note-step').last()).toHaveText(STEPS[2])
  await expect.poll(async () => (await look(page)).cut).toBeLessThanOrEqual(1)
  await page.waitForTimeout(400)
  expect(await start.boundingBox()).toEqual(was)
})
