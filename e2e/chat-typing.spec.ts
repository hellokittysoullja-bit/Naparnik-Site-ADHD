import { expect, test, type Page } from '@playwright/test'
import { letterCost, stillCats } from './helpers'

/**
 * Набор текста в переписке не перерисовывает ленту (15.11). Раньше текст поля жил в CompanionChat, и каждая буква
 * перерисовывала все пузыри с котами: при 30 репликах и CPU ×4 обработка буквы занимала ~30 мс против ~7 мс в пустом
 * чате. Поле вынесено в ChatComposer. Сравниваем с пустым чатом в том же прогоне — так тест не зависит от скорости
 * машины: длинная лента не должна делать букву заметно дороже.
 */
async function typingCost(page: Page, messages: number): Promise<number> {
  await stillCats(page)
  await page.goto('/app/chat', { waitUntil: 'domcontentloaded' })
  await page.evaluate((n) => {
    localStorage.clear()
    const msgs = []
    const times: Record<string, string> = {}
    const t0 = Date.now() - 3600e3
    for (let i = 0; i < n; i++) {
      const id = `m${i}`
      const user = i % 2 === 0
      msgs.push({
        id,
        role: user ? 'user' : 'assistant',
        parts: [{ type: 'text', text: user ? `Надо разобрать почту, письмо ${i}, но не могу начать` : `Давай откроем самое короткое письмо. Это шаг ${i}.` }],
      })
      times[id] = new Date(t0 + i * 60e3).toISOString()
    }
    localStorage.setItem('naparnik:chat', JSON.stringify(msgs))
    localStorage.setItem('naparnik:chatTimes', JSON.stringify(times))
  }, messages)
  await page.reload({ waitUntil: 'load' })
  const box = page.getByRole('textbox', { name: 'Сообщение напарнику' })
  await expect(box).toBeVisible()
  await page.waitForTimeout(1500)
  return letterCost(page, box)
}

test('буква в поле переписки стоит одинаково при пустой ленте и при 30 репликах', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const empty = await typingCost(page, 0)
  const full = await typingCost(page, 30)
  // было: ~7 мс против ~30 мс (×4); стало: ~7 против ~7
  expect(full, `пустая лента ${empty.toFixed(1)} мс, 30 реплик ${full.toFixed(1)} мс`).toBeLessThan(empty * 2 + 2)
})

/**
 * То же в «Делах» (29.12): текст «Вывали всё» жил в экране, и каждая буква перерисовывала все карточки — при сорока делах
 * буква стоила вдвое дороже. Поле вынесено в components/dump-box.tsx.
 */
async function dumpCost(page: Page, deals: number): Promise<number> {
  await stillCats(page)
  await page.route('**/api/compile', (r) => r.fulfill({ status: 503, body: '{}' }))
  await page.goto('/app/deals', { waitUntil: 'domcontentloaded' })
  await page.evaluate((n) => {
    localStorage.clear()
    const steps = (i: number) => Array.from({ length: 6 }, (_, j) => ({ text: `Шаг ${j} дела ${i}`, minutes: 5, done: j < 2 }))
    localStorage.setItem('naparnik:deals', JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `Дело ${i}: разобрать бумаги`, createdAt: i, steps: steps(i) }))))
  }, deals)
  await page.reload({ waitUntil: 'load' })
  const box = page.locator('#dump')
  await expect(box).toBeVisible()
  await page.waitForTimeout(1500)
  return letterCost(page, box)
}

test('буква в «Вывали всё» стоит одинаково при пустом списке и при 40 делах', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const empty = await dumpCost(page, 0)
  const full = await dumpCost(page, 40)
  expect(full, `пустой список ${empty.toFixed(1)} мс, 40 дел ${full.toFixed(1)} мс`).toBeLessThan(empty * 2 + 2)
})
