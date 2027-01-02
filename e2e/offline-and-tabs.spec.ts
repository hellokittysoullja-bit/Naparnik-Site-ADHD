import { expect, test } from '@playwright/test'
import { collectErrors, seedStarts } from './helpers'

/**
 * Без сети таймер открывается: страницы /app «сначала сеть», а без сети — последняя копия (public/sw.js).
 * Две вкладки — одна память: изменение в одной сразу видно в другой (components/app-scroll.tsx, событие storage).
 * Обе проверки падают на сборке без этих правок.
 */
test('без сети Фокус открывается из сохранённой копии, таймер запускается', async ({ browser }) => {
  const ctx = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await page.goto('/app')
  // воркер встал и управляет страницей
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated', null, { timeout: 15_000 })
  await page.reload()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 })
  // онлайн-визит Фокуса кладёт его страницу и код в кэш
  await page.goto('/app/session')
  await expect(page.getByPlaceholder('Открыть файл презентации')).toBeVisible()
  await page.waitForLoadState('networkidle')

  await ctx.setOffline(true)
  await page.reload()
  await expect(page.getByPlaceholder('Открыть файл презентации')).toBeVisible({ timeout: 10_000 })
  await page.getByPlaceholder('Открыть файл презентации').fill('Открыть файл')
  await page.getByRole('button', { name: /Начали/ }).click()
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
  await ctx.close()
})

/** Экран, открытый нажатием, страницу у сервера не запрашивал: копии не было, и обновление без сети показывало ошибку браузера
 *  вместо идущего таймера (30.12, нашла случайная проверка). Теперь экраны сохраняются заранее, в простое */
test.describe('сеть пропала после первого же захода на Дом', () => {
  const visit = async (browser: import('@playwright/test').Browser) => {
    const ctx = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    await seedStarts(page, 5)
    await page.goto('/app')
    await expect.poll(() => page.evaluate(async () => (await Promise.all(['/app/session', '/app', '/app/deals', '/app/world'].map((p) => caches.match(p)))).every(Boolean)), { timeout: 20_000 }).toBe(true)
    return { ctx, page }
  }
  test('открыл Фокус нажатием, начал, обновил — таймер идёт дальше', async ({ browser }) => {
    const { ctx, page } = await visit(browser)
    await page.getByRole('link', { name: 'Фокус' }).click()
    await page.getByRole('textbox', { name: 'Первый шаг' }).fill('Открыть файл')
    await page.getByRole('button', { name: /^Начали/ }).click()
    await expect(page.getByRole('timer')).toBeVisible()
    await ctx.setOffline(true)
    await page.reload()
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText('Открыть файл').first()).toBeVisible()
    await page.getByRole('button', { name: 'Сделать паузу' }).click()
    await expect(page.getByRole('button', { name: 'Продолжить' })).toBeVisible()
    await ctx.close()
  })
  test('обновил без сети: беду узнаёт полный словарь, а дело не из базы получает свой план', async ({ browser }) => {
    const { ctx, page } = await visit(browser)
    await page.getByRole('link', { name: 'Фокус' }).click()
    const field = page.getByRole('textbox', { name: 'Первый шаг' })
    await expect(field).toBeVisible()
    await page.waitForLoadState('networkidle')
    await ctx.setOffline(true)
    await page.reload()
    // этих слов простые правила не знают: нужен словарь, который приехал отдельно от экрана
    await field.fill('папе плохо с сердцем')
    await page.getByRole('button', { name: 'Раздробить' }).click()
    await expect(page.locator('[data-care-calls] a[href="tel:103"]').first()).toBeVisible({ timeout: 10_000 })
    await page.reload()
    await field.fill('Согласовать макет баннера с Олегом')
    await page.getByRole('button', { name: 'Раздробить' }).click()
    await expect(page.getByRole('button', { name: 'Ещё мельче' })).toBeVisible({ timeout: 15_000 })
    await ctx.close()
  })
  // Лист качается отдельно от экрана, и у каждой страницы он лежит в своём файле: открытая нажатием берёт один, а после обновления
  // просит другой. Поэтому сохраняется всё, что код страницы может подгрузить (keepCode в public/sw.js)
  test('«Готовые» в «Делах» и в Фокусе: лист открывается и до, и после обновления, хотя сеть пропала раньше первого нажатия', async ({ browser }) => {
    const { ctx, page } = await visit(browser)
    await page.getByRole('link', { name: 'Дела' }).click()
    await expect(page.locator('#dump')).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)
    await ctx.setOffline(true)
    const sheet = page.getByRole('dialog', { name: 'Готовые шаги' })
    const pick = async (n: number) => {
      await page.getByRole('button', { name: /^Готовые/ }).click()
      await expect(sheet).toBeVisible({ timeout: 10_000 })
      const row = sheet.getByRole('listitem').getByRole('button').nth(n)
      const title = await row.locator('span.truncate').innerText()
      await row.click()
      await expect(sheet).toBeHidden()
      return title
    }
    await expect(page.getByRole('button', { name: new RegExp(`^${await pick(0)}`) }).first()).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: new RegExp(`^${await pick(1)}`) }).first()).toBeVisible()
    await page.goto('/app/session')
    await pick(2)
    await expect(page.getByRole('button', { name: 'Своими словами' })).toBeVisible()
    await ctx.close()
  })
  test('каждая вкладка открывается по адресу, а незнакомый экран ведёт домой', async ({ browser }) => {
    const { ctx, page } = await visit(browser)
    await ctx.setOffline(true)
    const errors = collectErrors(page)
    // всё, что экран подгружает потом (листы, словарь, простые планы, итог сессии), тоже на телефоне: ни один файл не просится в сеть
    const missing: string[] = []
    page.on('requestfailed', (r) => void (r.url().includes('/_next/static/') && missing.push(`${new URL(page.url()).pathname}: ${r.url().split('/').pop()}`)))
    for (const [path, see] of [['/app/deals', '#dump'], ['/app/world', 'h1'], ['/app/session', '[aria-label="Первый шаг"]'], ['/app', '#home-task']] as const) {
      await page.goto(path)
      await expect(page.locator(see).first(), path).toBeVisible({ timeout: 10_000 })
      const later = () => {
        const shown = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).loadEventEnd
        return performance.getEntriesByType('resource').filter((e) => /\/_next\/static\/.*chunks\//.test(e.name) && e.startTime > shown).length
      }
      await expect.poll(() => page.evaluate(later), { timeout: 10_000, message: `${path}: отложенные файлы так и не попросили` }).toBeGreaterThan(1)
      await page.waitForTimeout(800)
    }
    expect(missing).toEqual([])
    await page.goto('/app/start/after')
    await expect(page).toHaveURL(/\/app$/)
    await expect(page.locator('#home-task')).toBeVisible()
    expect(errors.filter((e) => !/net::ERR|Failed to load|RSC payload/.test(e))).toEqual([])
    await ctx.close()
  })
})

test('две вкладки: шаг, отмеченный в одной, сразу отмечен в другой', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const a = await ctx.newPage()
  await a.addInitScript(() => {
    if (localStorage.getItem('naparnik:deals')) return
    localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd1', title: 'Записаться к врачу', createdAt: 1, steps: [{ text: 'Открыть запись', minutes: 1 }, { text: 'Выбрать время', minutes: 2 }] }]))
  })
  await a.goto('/app/deals')
  const b = await ctx.newPage()
  await b.goto('/app/deals')
  await b.getByRole('button', { name: /^Записаться к врачу/ }).click()
  await expect(b.getByRole('checkbox', { name: 'Сделано: Открыть запись' })).toBeVisible()
  // отмечаем в первой вкладке
  await a.getByRole('button', { name: /^Записаться к врачу/ }).click()
  await a.getByRole('checkbox', { name: 'Сделано: Открыть запись' }).click()
  // вторая вкладка узнаёт без перезагрузки
  await expect(b.getByRole('checkbox', { name: 'Снять отметку: Открыть запись' })).toBeVisible({ timeout: 5_000 })
  await ctx.close()
})
