import { expect, test, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * «Назад» (29.12, №56): кнопка Android, свайп iPhone, стрелка браузера и кнопка Telegram сперва закрывают то, что открыто
 * поверх экрана, и только потом уводят. Набранное при этом не пропадает.
 */
const DEAL = { id: 'd', title: 'Отчёт', createdAt: 1, steps: [{ text: 'Открыть файл', done: true }, { text: 'Написать' }] }

async function prepare(page: Page, more: Record<string, unknown> = {}) {
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, json: {} }))
  await page.route('**/api/breakdown', (r) => r.fulfill({ json: { steps: ['Достать средство', 'Побрызгать', 'Протереть'], minutes: [2, 5, 10], source: 'library', title: 'Убрать ванную' } }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await seedStarts(page, 9)
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const k in d) localStorage.setItem('naparnik:' + k, JSON.stringify(d[k]))
  }, more)
}
/** «назад» браузера без ожидания загрузки: страница остаётся той же */
const back = (page: Page) => page.evaluate(() => history.back())
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })
const step2 = (page: Page) => page.getByRole('textbox', { name: 'Шаг 2', exact: true })

type Case = { name: string; more?: Record<string, unknown>; from: string; to: string; path: string; open: (p: Page) => Promise<void>; shown: (p: Page) => ReturnType<Page['locator']>; stays: (p: Page) => ReturnType<Page['locator']> }
const CASES: Case[] = [
  {
    name: 'лист «Готовые шаги» в Фокусе',
    from: '/app',
    to: 'Фокус',
    path: '/app/session',
    open: (p) => button(p, 'Готовые шаги').click(),
    shown: (p) => p.getByRole('dialog', { name: 'Готовые шаги' }),
    stays: (p) => button(p, 'Раздробить'),
  },
  {
    name: 'правка дела',
    more: { deals: [DEAL] },
    from: '/app',
    to: 'Дела',
    path: '/app/deals',
    open: async (p) => {
      await button(p, 'Инструменты: Отчёт').click()
      await button(p, 'Изменить дело').click()
      await step2(p).fill('Написать введение')
    },
    shown: (p) => p.getByRole('form', { name: /Правка/ }),
    stays: (p) => p.locator('#dump'),
  },
  {
    name: 'меню с молотком в «Делах»',
    more: { deals: [DEAL] },
    from: '/app',
    to: 'Дела',
    path: '/app/deals',
    open: (p) => button(p, 'Инструменты: Отчёт').click(),
    shown: (p) => button(p, 'Изменить дело'),
    stays: (p) => p.locator('#dump'),
  },
  {
    name: 'мысль посреди сессии',
    more: { activeSession: { startedAt: Date.now() - 60_000, minutes: 25, task: 'Открыть файл', startId: 's8' } },
    from: '/app',
    to: 'Фокус',
    path: '/app/session',
    open: async (p) => {
      await button(p, 'Отвлёкся: записать мысль на потом').click()
      await p.getByLabel(/Что пришло в голову/).fill('спросить у Игоря')
    },
    shown: (p) => p.getByLabel(/Что пришло в голову/),
    stays: (p) => button(p, 'Сделал'),
  },
  {
    name: 'список звуков посреди сессии',
    more: { activeSession: { startedAt: Date.now() - 60_000, minutes: 25, task: 'Открыть файл', startId: 's8' } },
    from: '/app',
    to: 'Фокус',
    path: '/app/session',
    open: (p) => button(p, /^Звук: /).click(),
    shown: (p) => p.getByRole('menu'),
    stays: (p) => button(p, 'Сделал'),
  },
  {
    name: 'помощь на Доме',
    from: '/app/world',
    to: 'Дом',
    path: '/app',
    open: async (p) => {
      await p.locator('#home-task').fill('не хочу жить')
      await p.getByRole('link', { name: 'Разломать на шаг' }).click()
    },
    shown: (p) => p.locator('[data-care-help]'),
    stays: (p) => p.locator('#home-task'),
  },
]

for (const c of CASES)
  test(`«назад» закрывает: ${c.name}; второе «назад» уводит на прошлый экран`, async ({ page }) => {
    await prepare(page, c.more)
    await page.goto(c.from)
    await nav(page, c.to).click()
    await page.waitForURL((u) => u.pathname === c.path)
    await c.open(page)
    await expect(c.shown(page)).toBeVisible()
    await page.waitForTimeout(150)
    await back(page)
    await expect(c.shown(page)).toBeHidden()
    await expect(c.stays(page)).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(c.path)
    // «вперёд» ничего не ломает: экран тот же
    await page.evaluate(() => history.forward())
    await page.waitForTimeout(200)
    expect(new URL(page.url()).pathname).toBe(c.path)
    await expect(c.stays(page)).toBeVisible()
    await back(page)
    await page.waitForTimeout(200)
    if (new URL(page.url()).pathname === c.path) await back(page)
    await page.waitForURL((u) => u.pathname === c.from)
  })

test('переписка: «назад» закрывает меню реплики, следующее уводит из переписки', async ({ page }) => {
  await prepare(page, { chat: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Привет' }] }, { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Я тут, у костра.' }] }] })
  await page.goto('/app')
  await page.getByRole('link', { name: 'Поговорить с котом' }).click()
  await page.waitForURL((u) => u.pathname === '/app/chat')
  // hover ждёт, пока лента встанет на место
  await page.getByText('Я тут, у костра.').first().hover()
  await page.mouse.down()
  const menu = button(page, 'Скопировать')
  await expect(menu).toBeVisible()
  await page.mouse.up()
  await page.waitForTimeout(150)
  await expect(menu).toBeVisible()
  await back(page)
  await expect(menu).toHaveCount(0)
  await expect(page.getByLabel('Сообщение напарнику')).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/app/chat')
  await back(page)
  await page.waitForURL((u) => u.pathname === '/app')
})

test('закрыл лист крестиком — одно «назад» уводит с экрана, лишнего нажатия нет', async ({ page }) => {
  await prepare(page)
  await page.goto('/app')
  await nav(page, 'Фокус').click()
  await page.waitForURL('**/app/session')
  for (let i = 0; i < 3; i++) {
    await button(page, 'Готовые шаги').click()
    const sheet = page.getByRole('dialog', { name: 'Готовые шаги' })
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(100)
    await sheet.getByRole('button', { name: 'Закрыть' }).click()
    await expect(sheet).toBeHidden()
  }
  await back(page)
  await page.waitForURL((u) => u.pathname === '/app')
  await expect(page.locator('#home-task')).toBeVisible()
})

test('правка дела после «назад» ждёт в той же форме', async ({ page }) => {
  await prepare(page, { deals: [DEAL] })
  await page.goto('/app/deals')
  await button(page, 'Инструменты: Отчёт').click()
  await button(page, 'Изменить дело').click()
  await step2(page).fill('Написать введение')
  await page.waitForTimeout(100)
  await back(page)
  await expect(step2(page)).toHaveCount(0)
  await button(page, 'Инструменты: Отчёт').click()
  await button(page, 'Изменить дело').click()
  await expect(step2(page)).toHaveValue('Написать введение')
})

test('круг времени на разбивке: «назад» закрывает круг, следующее — разбивку, дальше — прошлый экран', async ({ page }) => {
  await prepare(page)
  await page.goto('/app')
  await page.locator('#home-task').fill('убрать ванную')
  await page.getByRole('link', { name: 'Разломать на шаг' }).click()
  await expect(page.locator('[data-rv-step]').first()).toBeVisible()
  await expect(page).toHaveURL(/view=plan/)
  await button(page, /Время на первый шаг/).click()
  const dial = page.getByRole('dialog', { name: 'Сколько на первый шаг?' })
  await expect(dial).toBeVisible()
  await page.waitForTimeout(150)
  await back(page)
  await expect(dial).toBeHidden()
  await expect(page.locator('[data-rv-step]').first()).toBeVisible()
  await back(page)
  await expect(button(page, 'Раздробить')).toBeVisible()
  await expect(page.locator('[data-rv-step]')).toHaveCount(0)
  await back(page)
  await page.waitForURL((u) => u.pathname === '/app')
})

test('«Не могу начать»: «назад» идёт по вопросам, ответы на месте; с первого вопроса — туда, откуда пришёл', async ({ page }) => {
  await prepare(page)
  await page.goto('/app')
  await page.locator('#home-task').fill('позвонить в банк')
  await page.getByRole('link', { name: 'Не могу начать' }).click()
  await page.waitForURL((u) => u.pathname === '/app/stuck')
  const kinds = page.getByRole('group', { name: 'Что происходит' })
  await expect(kinds).toBeVisible()
  await kinds.getByRole('button').first().click()
  const answer = page.getByLabel('Ответ')
  await expect(answer).toBeVisible()
  await answer.fill('Нагрубят')
  await page.waitForTimeout(100)
  await back(page)
  await expect(kinds).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/app/stuck')
  await kinds.getByRole('button').first().click()
  await expect(answer).toHaveValue('Нагрубят')
  await page.waitForTimeout(100)
  await back(page)
  await expect(kinds).toBeVisible()
  await back(page)
  await page.waitForURL((u) => u.pathname === '/app')
  await expect(page.locator('#home-task')).toHaveValue('позвонить в банк')
})

test('Telegram: «Назад» сперва закрывает лист и форму, потом уводит с экрана', async ({ page }) => {
  await prepare(page, { deals: [DEAL] })
  await page.addInitScript(() => {
    const w = window as unknown as { __ev: [string, unknown][]; TelegramWebviewProxy: unknown; Telegram?: { WebView?: { receiveEvent?: (t: string, d: unknown) => void } } }
    w.__ev = []
    w.TelegramWebviewProxy = {
      postEvent(type: string, raw: string) {
        const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
        w.__ev.push([type, data])
        if (type === 'web_app_invoke_custom_method') setTimeout(() => w.Telegram?.WebView?.receiveEvent?.('custom_method_invoked', { req_id: data.req_id, result: data.method === 'getStorageValues' ? {} : true }), 5)
      },
    }
  })
  const press = () => page.evaluate(() => (window as unknown as { Telegram: { WebView: { receiveEvent: (t: string, d: unknown) => void } } }).Telegram.WebView.receiveEvent('back_button_pressed', null))
  const visible = () => page.evaluate(() => (window as unknown as { __ev: [string, { is_visible?: boolean }][] }).__ev.filter((e) => e[0] === 'web_app_setup_back_button').at(-1)?.[1]?.is_visible)
  const hash = new URLSearchParams({ tgWebAppData: `user=${encodeURIComponent(JSON.stringify({ id: 7, first_name: 'Аня' }))}&auth_date=${Math.floor(Date.now() / 1000)}&hash=${'a'.repeat(64)}`, tgWebAppVersion: '8.0', tgWebAppPlatform: 'ios' })
  await page.goto('/app/deals#' + hash.toString())
  await expect.poll(visible).toBe(false)
  await button(page, 'Инструменты: Отчёт').click()
  await button(page, 'Изменить дело').click()
  await step2(page).fill('Написать введение')
  // открыта форма — «Назад» появляется даже на первом экране
  await expect.poll(visible).toBe(true)
  await press()
  await expect(step2(page)).toHaveCount(0)
  await expect.poll(visible).toBe(false)
  expect(new URL(page.url()).pathname).toBe('/app/deals')
  await nav(page, 'Фокус').click()
  await page.waitForURL('**/app/session')
  await button(page, 'Готовые шаги').click()
  await expect(page.getByRole('dialog', { name: 'Готовые шаги' })).toBeVisible()
  await press()
  await expect(page.getByRole('dialog', { name: 'Готовые шаги' })).toBeHidden()
  expect(new URL(page.url()).pathname).toBe('/app/session')
  await press()
  await page.waitForURL((u) => u.pathname === '/app/deals')
})
