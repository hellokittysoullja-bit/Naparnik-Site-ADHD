import { expect, test, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * Переписка отвечает на палец сразу (01.01, владелец: «переписки летают в прямом смысле этого слова»): открывается с Дома
 * готовой, своя реплика встаёт в ленту раньше, чем кот её разбирает, а длинная история не держит первый кадр.
 */
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })

const box = (page: Page) => page.getByRole('textbox', { name: 'Сообщение напарнику' })
const talk = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: i % 2 ? `Ответ кота номер ${i}.` : `Реплика номер ${i}` }] }))
const seedTalk = (page: Page, n: number) =>
  page.addInitScript((list) => localStorage.getItem('naparnik:chat') ?? localStorage.setItem('naparnik:chat', JSON.stringify(list)), talk(n))

test('к касанию «Поговорить» переписка уже собрана и открывается на месте, «назад» — Дом', async ({ page }) => {
  test.setTimeout(70_000)
  await seedStarts(page, 9)
  await seedTalk(page, 6)
  await page.addInitScript(() => {
    const set = Element.prototype.setAttribute
    Element.prototype.setAttribute = function (name: string, value: string) {
      if (name === 'aria-label' && value === 'Сообщение напарнику') document.documentElement.dataset.chatMade = this.isConnected ? 'на экране' : 'в стороне'
      set.call(this, name, value)
    }
  })
  await page.goto('/app')
  // собрана, пока человек ничего не делает, и в стороне от страницы: второго экрана на ней нет. Переписка собирается последней
  // из четырёх вкладок, каждая ждёт тихой минуты не дольше пяти секунд (whenIdle): занятой машине нужно до 27 секунд
  await expect(page.locator('html')).toHaveAttribute('data-chat-made', 'в стороне', { timeout: 35_000 })
  await expect(box(page)).toHaveCount(0)
  await page.waitForTimeout(300)
  await page.getByRole('link', { name: 'Поговорить с котом' }).click()
  await expect(box(page)).toBeVisible({ timeout: 1500 })
  await expect(page.getByText('Реплика номер 4')).toBeAttached()
  await expect(page).toHaveURL(/\/app\/chat$/)
  await expect(page).toHaveTitle('Разговор с котом — Напарник')
  await expect(page.getByText('Какое дело сейчас висит?')).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByText('Какое дело сейчас висит?')).toBeVisible()
  await expect(box(page)).toHaveCount(0)
})

test('своя реплика видна раньше, чем кот её разобрал', async ({ page }) => {
  await seedStarts(page, 4)
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
  await page.goto('/app/chat')
  await box(page).fill('не хочу жить')
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { __seen: string[] }).__seen = [])
    const look = () => {
      const mine = [...document.querySelectorAll('.chat-bubble-user')].some((e) => e.textContent!.startsWith('не хочу жить'))
      seen.push(`${mine ? 'реплика' : '—'} ${document.querySelector('[data-care-calls]') ? 'ответ' : '—'}`)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.getByRole('button', { name: 'Отправить' }).click()
  await expect(page.locator('[data-care-calls]')).toBeVisible({ timeout: 3000 })
  const seen = [...new Set(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen))]
  expect(seen).toEqual(['— —', 'реплика —', 'реплика ответ'])
})

test('длинная переписка: сначала то, что на экране, хвост следом; новая реплика встаёт сразу', async ({ page }) => {
  await seedStarts(page, 9)
  await seedTalk(page, 60)
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
  await page.addInitScript(() => {
    const seen: number[] = ((window as unknown as { __rows: number[] }).__rows = [])
    new MutationObserver(() => {
      const n = document.querySelectorAll('.chat-bubble-user, .chat-bubble-cat').length
      if (n && n !== seen.at(-1)) seen.push(n)
    }).observe(document, { childList: true, subtree: true })
  })
  await page.goto('/app/chat')
  const rows = () => page.evaluate(() => (window as unknown as { __rows: number[] }).__rows)
  await expect.poll(async () => (await rows()).at(-1)).toBeGreaterThanOrEqual(60)
  // первой бывает одна только реплика дня
  expect((await rows()).find((n) => n > 1)).toBeLessThan(20)
  // к последней реплике ведёт стрелка: она на месте и тогда, когда хвост приехал позже
  await page.getByRole('button', { name: 'К свежим сообщениям' }).click()
  await expect(page.getByText('Ответ кота номер 59.')).toBeInViewport()
  await box(page).fill('спасибо')
  await page.getByRole('button', { name: 'Отправить' }).click()
  await expect(page.locator('.chat-bubble-user', { hasText: 'спасибо' })).toBeInViewport({ timeout: 2000 })
})

test('длинная переписка: своя реплика на экране сразу, а не после поездки через всю историю', async ({ page }) => {
  await seedStarts(page, 9)
  await seedTalk(page, 80)
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
  await page.goto('/app/chat')
  await expect.poll(() => page.locator('.chat-bubble-user, .chat-bubble-cat').count()).toBeGreaterThanOrEqual(80)
  await box(page).fill('спасибо')
  // сколько кадров лента провела посреди истории: не в начале и не у конца
  await page.evaluate(() => {
    const w = window as unknown as { __mid: number }
    w.__mid = 0
    const feed = () => [...document.querySelectorAll('main *')].find((el) => el.scrollHeight > el.clientHeight * 3 && getComputedStyle(el).overflowY === 'auto')
    const look = () => {
      const el = feed()
      if (el && el.scrollTop > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop > el.clientHeight) w.__mid++
      requestAnimationFrame(look)
    }
    look()
  })
  await page.getByRole('button', { name: 'Отправить' }).click()
  await expect(page.locator('.chat-bubble-user', { hasText: 'спасибо' })).toBeInViewport()
  expect(await page.evaluate(() => (window as unknown as { __mid: number }).__mid)).toBeLessThanOrEqual(1)
})

test('«добавь в дела …» — дела правда ложатся в список, и при живой нейросети тоже', async ({ page }) => {
  await seedStarts(page, 4)
  const asked: string[] = []
  await page.route('**/api/companion', (r) => {
    asked.push(r.request().url())
    return r.fulfill({ status: 503, body: '{}' })
  })
  await page.goto('/app/chat')
  await page.waitForTimeout(1200)
  await box(page).fill('добавь в дела купить лампочку и поменять резину')
  await box(page).press('Enter')
  await expect(page.locator('.chat-bubble-cat', { hasText: /(?:Записал|Положил) в Дела/ }).last()).toBeVisible({ timeout: 15_000 })
  const deals = await page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]').map((d: { title: string }) => d.title))
  expect(deals).toEqual(['Купить лампочку', 'Поменять резину'])
  // исполняет сам телефон: нейросеть в его список писать не умеет
  expect(asked).toEqual([])
})
