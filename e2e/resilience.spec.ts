import { expect, test } from '@playwright/test'
import { collectErrors, seedStarts } from './helpers'

test('хранилище заблокировано (Safari «Блокировать все cookie»): Дом работает как первый визит', async ({ page }) => {
  await page.addInitScript(() => {
    const deny = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    }
    Storage.prototype.getItem = deny
    Storage.prototype.setItem = deny
    Storage.prototype.removeItem = deny
  })
  const errors = collectErrors(page)
  await page.goto('/app')
  await expect(page.getByText('Какое дело сейчас висит?')).toBeVisible()
  await page.goto('/app/chat')
  await expect(page.getByRole('textbox', { name: 'Сообщение напарнику' })).toBeVisible()
  await expect(page.getByText('Я споткнулся')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('испорченная память не роняет ни один экран', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('naparnik:starts', '{"a":1}')
    localStorage.setItem('naparnik:finds', '"x"')
    // реплика старого формата AI SDK (без parts) — раньше Дом навсегда открывался страницей ошибки
    localStorage.setItem('naparnik:chat', '[{"role":"user","content":"привет"}]')
    localStorage.setItem('naparnik:activeSession', '{"startedAt":"вчера"}')
    localStorage.setItem('naparnik:onboarding', '{"step":"abc"}')
    // сырой текст вместо JSON — раньше проходил «планом»/«очередью» мимо проверки формы
    localStorage.setItem('naparnik:plan', 'abc')
    localStorage.setItem('naparnik:stepQueue', 'abc')
  })
  const errors = collectErrors(page)
  // не только «нет страницы ошибки», но и «экран дорисовался», а не завис на скелетоне
  const ready: Record<string, string> = {
    '/app': 'Разломать на шаг',
    '/app/chat': 'Следующий старт вырастит',
    '/app/session': 'Фокус-сессия: выбери первый шаг',
    '/app/world': 'С каждым стартом новый кусочек',
    '/app/start': 'Продолжить',
  }
  for (const [path, text] of Object.entries(ready)) {
    await page.goto(path)
    await expect(page.getByText(text).first(), path).toBeVisible()
    await expect(page.getByText('Я споткнулся'), path).toHaveCount(0)
  }
  expect(errors).toEqual([])
})

test('переход по табу на Дом: готовый экран с первого кадра, без скелетона', async ({ page }) => {
  await seedStarts(page, 4)
  await page.goto('/app/world')
  await expect(page.getByRole('heading', { name: 'Остров' })).toBeVisible()
  await page.evaluate(() => {
    const w = window as unknown as { __sk: number[] }
    w.__sk = []
    const tick = () => {
      w.__sk.push(document.querySelectorAll('.skeleton-pulse').length)
      if (w.__sk.length < 40) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.getByRole('link', { name: 'Дом' }).click()
  await expect(page.getByRole('link', { name: 'Разломать на шаг' })).toBeVisible()
  await page.waitForTimeout(600)
  const frames = await page.evaluate(() => (window as unknown as { __sk: number[] }).__sk)
  expect(Math.max(...frames)).toBe(0)
})

test('чат без ключа ИИ: напарник отвечает скриптом, а не молчит', async ({ page }) => {
  await page.goto('/app/chat')
  const box = page.getByRole('textbox').last()
  await box.fill('не могу начать отчёт')
  await box.press('Enter')
  await expect(page.locator('.chat-bubble-cat')).toHaveCount(2, { timeout: 15_000 })
})

test('испорченная память и переход по табу: Дом не падает в страницу ошибки', async ({ page }) => {
  await seedStarts(page, 3)
  await page.addInitScript(() => {
    localStorage.setItem('naparnik:plan', 'abc')
    localStorage.setItem('naparnik:stepQueue', 'abc')
  })
  await page.goto('/app/world')
  await expect(page.getByRole('heading', { name: 'Остров' })).toBeVisible()
  await page.getByRole('link', { name: 'Дом' }).click()
  await expect(page.getByRole('link', { name: 'Разломать на шаг' })).toBeVisible()
  await expect(page.getByText('Я споткнулся')).toHaveCount(0)
  // переписка (теперь на /app/chat) с той же испорченной памятью тоже открывается
  await page.getByRole('link', { name: 'Поговорить с котом' }).click()
  await expect(page.getByText('Следующий старт вырастит')).toBeVisible()
  await expect(page.getByText('Я споткнулся')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Сообщение напарнику' })).toBeVisible()
})

// 31.12: небо и кот экрана ошибки ехали с каждой страницей сайта; теперь приходят, когда он открылся, а слова и кнопка есть сразу
test('экран ошибки: слова и кнопка сразу, небо и кот следом, вёрстка не прыгает, «Попробовать снова» возвращает экран', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window)
    // роняем первый же эффект экрана, который спрашивает ширину
    window.matchMedia = (query) => {
      if (/width/.test(query) && !(window as unknown as { healed?: boolean }).healed) throw new Error('проба')
      return real(query)
    }
  })
  await page.goto('/?intro=1')
  const words = page.getByText('Ой. Я споткнулся.')
  await expect(words).toBeVisible()
  const before = await words.boundingBox()
  await expect(page.getByRole('img', { name: 'Напарник споткнулся' })).toBeVisible()
  await expect(page.locator('main svg').first()).toBeAttached()
  expect(await words.boundingBox()).toEqual(before)
  await page.evaluate(() => ((window as unknown as { healed: boolean }).healed = true))
  await page.getByRole('button', { name: 'Попробовать снова' }).click()
  await expect(words).toHaveCount(0)
  await expect(page.getByRole('link', { name: /Давай/ }).or(page.getByRole('button', { name: /Давай/ })).first()).toBeVisible()
})
