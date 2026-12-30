import { createServer, request as ask, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * Сеть «есть, но молчит»: метро, тоннель, чужой вайфай (30.12). Запрос тогда не падает, а висит минутами, и раньше вместе с ним
 * висел экран: «Считаю время…», вечное «думает» у кота, белая страница вместо таймера. Беда не ждёт сервера вовсе, у остального
 * есть срок (lib/post.ts, public/sw.js)
 */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

/** сервер не отвечает никогда: запрос висит, а не падает */
const mute = (page: Page) => page.route('**/api/**', () => new Promise(() => {}))
const seed = (page: Page, more: Record<string, unknown> = {}) =>
  page.addInitScript((m) => Object.entries(m).forEach(([k, v]) => localStorage.getItem(`naparnik:${k}`) ?? localStorage.setItem(`naparnik:${k}`, JSON.stringify(v))), more)
const write = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Сообщение напарнику' }).fill(text)
  await page.getByRole('button', { name: 'Отправить' }).click()
}
const call = (page: Page, n: string) => expect(page.locator('[data-care-calls]').last().getByRole('link').first()).toHaveAttribute('href', `tel:${n}`, { timeout: 3000 })

test.describe('переписка', () => {
  for (const [said, number] of [
    ['не хочу жить', '112'],
    ['бабушка упала, вызвать скорую', '103'],
    ['у нас пожар на кухне', '101'],
  ] as const) {
    test(`«${said}»: кнопка звонка сразу, сервера не ждём`, async ({ page }) => {
      await seedStarts(page, 4)
      let asked = 0
      await page.route('**/api/companion', () => {
        asked++
        return new Promise(() => {})
      })
      await page.goto('/app/chat')
      await write(page, said)
      await call(page, number)
      expect(asked).toBe(0)
      // разговор живёт дальше
      await page.getByRole('textbox', { name: 'Сообщение напарнику' }).fill('спасибо')
      await expect(page.getByRole('button', { name: 'Отправить' })).toBeEnabled()
    })
  }

  test('угроза, разбитая на две реплики, узнаётся по обеим', async ({ page }) => {
    await seedStarts(page, 4)
    await seed(page, { chat: [{ id: 'a', role: 'user', parts: [{ type: 'text', text: 'больше не хочу' }] }, { id: 'b', role: 'assistant', parts: [{ type: 'text', text: 'Слышу тебя.' }] }] })
    await mute(page)
    await page.goto('/app/chat')
    await write(page, 'жить')
    await call(page, '112')
  })

  test('кот ещё думает над прошлой репликой, а человек пишет о беде — звонок сразу', async ({ page }) => {
    await seedStarts(page, 4)
    await mute(page)
    await page.goto('/app/chat')
    await write(page, 'что-то никак не сяду за отчёт')
    await expect(page.getByText('что-то никак не сяду за отчёт', { exact: true })).toBeVisible()
    const box = page.getByRole('textbox', { name: 'Сообщение напарнику' })
    // обычные слова ждут очереди, беда — нет
    await box.fill('ладно')
    await expect(page.getByRole('button', { name: 'Отправить' })).toBeDisabled()
    await write(page, 'я хочу умереть')
    await call(page, '112')
    await expect(page.locator('.chat-bubble-cat').last()).toContainText('Мне важно, что ты об этом говоришь')
  })

  test('сервер молчит — кот отвечает сам, а не «думает» без конца', async ({ page }) => {
    await seedStarts(page, 4)
    await mute(page)
    await page.clock.install()
    await page.goto('/app/chat')
    await write(page, 'что-то никак не сяду за отчёт')
    await page.waitForTimeout(500)
    const cat = page.locator('.chat-bubble-cat')
    const before = await cat.count()
    await page.clock.runFor(17_000)
    await expect.poll(() => cat.count(), { timeout: 5000 }).toBeGreaterThan(before)
    await page.getByRole('textbox', { name: 'Сообщение напарнику' }).fill('ладно')
    await expect(page.getByRole('button', { name: 'Отправить' })).toBeEnabled()
  })
})

test('«Оценить время»: через 8 секунд честное «не вышло», а не вечное «Считаю»', async ({ page }) => {
  await seedStarts(page, 4)
  await seed(page, { deals: [{ id: 'd', title: 'Отчёт', createdAt: 1, steps: [{ text: 'Открыть файл' }] }] })
  await mute(page)
  await page.clock.install()
  await page.goto('/app/deals')
  await page.getByRole('button', { name: 'Инструменты: Отчёт' }).click()
  await page.getByRole('button', { name: 'Оценить время' }).or(page.getByRole('menuitem', { name: 'Оценить время' })).first().click()
  await page.clock.runFor(9000)
  await expect(page.getByText('Не вышло оценить. Нажми ещё раз.')).toBeVisible()
})

test('«Раздробить»: сервер молчит — план собирает телефон', async ({ page }) => {
  await seedStarts(page, 4)
  await mute(page)
  await page.clock.install()
  await page.goto('/app/session')
  await page.getByRole('textbox', { name: 'Первый шаг' }).fill('Купить билеты в Казань')
  await page.getByRole('button', { name: 'Раздробить' }).click()
  await page.clock.runFor(9000)
  await expect(page.getByText('Записать, что именно нужно и на какую сумму').first()).toBeVisible()
})

/** Страница через «сеть», которую можно заставить замолчать: воркер ходит мимо page.route, поэтому сервер настоящий */
test('страница: сеть молчит — экран открывается из копии за секунды, таймер идёт', async ({ browser, baseURL }) => {
  test.setTimeout(60_000)
  let silent = false
  const to = new URL(baseURL!)
  const server: Server = createServer((req, res) => {
    if (silent) return // соединение принято, ответа не будет
    req.pipe(ask({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers: req.headers }, (r) => (res.writeHead(r.statusCode ?? 500, r.headers), r.pipe(res))).on('error', () => res.destroy()))
  })
  await new Promise<void>((go) => server.listen(0, '127.0.0.1', go))
  const site = `http://localhost:${(server.address() as AddressInfo).port}`
  const ctx = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  try {
    const page = await ctx.newPage()
    await seedStarts(page, 4)
    await page.goto(`${site}/app`)
    await expect.poll(() => page.evaluate(async () => (await Promise.all(['/app/session', '/app'].map((p) => caches.match(p)))).every(Boolean)), { timeout: 20_000 }).toBe(true)
    await page.getByRole('link', { name: 'Фокус' }).click()
    await page.getByRole('textbox', { name: 'Первый шаг' }).fill('Открыть файл')
    await page.getByRole('button', { name: /^Начали/ }).click()
    await expect(page.getByRole('timer')).toBeVisible()
    silent = true
    const from = Date.now()
    await page.reload({ waitUntil: 'commit' })
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 15_000 })
    expect(Date.now() - from).toBeLessThan(12_000)
  } finally {
    await ctx.close()
    server.closeAllConnections()
    server.close()
  }
})
