import { expect, test, type Page } from '@playwright/test'
import { stillCats } from './helpers'

/**
 * Таймер без обмана (30.12, список владельца): кнопки в конце сессии стоят на месте, второе нажатие «Поехали» не «Сделал», кот
 * говорит правду о пройденном, длинный шаг читается целиком, выбранное время не теряется, на «дождаться» таймер не зовут,
 * и конец сессии видно из соседней вкладки. Каждый тест на сборке до 30.12 падает
 */
const STEP = 'Убрать одну поверхность'
const LONG = 'Позвонить в управляющую компанию и узнать, когда придёт мастер, какие документы нужны, сколько это стоит и можно ли перенести на субботу после обеда'

async function seed(page: Page, data: Record<string, unknown>) {
  await page.route('**/api/session-voice', (route) => route.fulfill({ json: { text: null } }))
  await page.addInitScript((d) => {
    if (localStorage.getItem('seeded')) return
    localStorage.setItem('seeded', '1')
    const starts = [3, 2, 1].map((i) => ({ id: 's' + i, date: '2026-08-01', startedAt: new Date(Date.now() - i * 1000).toISOString(), label: 'x', fromPlan: false, minutes: 5 }))
    const all: Record<string, unknown> = { 'naparnik:starts': starts, ...d }
    for (const k in all) localStorage.setItem(k, typeof all[k] === 'string' ? (all[k] as string) : JSON.stringify(all[k]))
  }, data)
}
/** идущая сессия: `ago` секунд назад началась */
async function session(page: Page, minutes: number, ago: number, extra: Record<string, unknown> = {}, task = STEP) {
  const now = await page.evaluate(() => Date.now())
  await seed(page, {
    'naparnik:deals': [{ id: 'd', title: 'Убраться', createdAt: 1, steps: [{ text: task }, { text: 'Вынести мусор' }] }],
    'naparnik:activeSession': { startedAt: now - ago * 1000, minutes, task, startId: 's1' },
    ...extra,
  })
  await page.goto('/app/session')
}

const SCENES = { кольцо: 'night', день: 'desk', 'без фона': 'calm' }
for (const [name, scene] of Object.entries(SCENES)) {
  for (const [width, height] of [[360, 640], [390, 844], [1280, 720]]) {
    test(`${name} ${width}×${height}: в 00:00 «Сделал» и «Сделаю позже» не двигаются, нажатие в эту секунду засчитано`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await stillCats(page)
      await session(page, 2, 114, { 'naparnik:focusScene': scene })
      const done = page.getByRole('button', { name: 'Сделал' })
      const later = page.getByRole('button', { name: 'Сделаю позже' })
      await expect(done).toBeVisible()
      await page.waitForTimeout(600)
      const before = [await done.boundingBox(), await later.boundingBox()]
      await expect(page.getByRole('button', { name: 'Начал, но не закончил' })).toBeVisible({ timeout: 10_000 })
      expect([await done.boundingBox(), await later.boundingBox()]).toEqual(before)
      // палец тянулся к «Сделал», когда время вышло: сессия закрыта, а не «нажми ещё раз»
      await page.mouse.click(before[0]!.x + before[0]!.width / 2, before[0]!.y + before[0]!.height / 2)
      await expect(page.getByRole('heading', { name: 'Сделано.' })).toBeVisible()
    })
  }
}

test('палец тянулся к паузе, а там появилось «Начал, но не закончил» — оно не нажимается', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stillCats(page)
  await session(page, 2, 115)
  const part = page.getByRole('button', { name: 'Начал, но не закончил' })
  // нажатие в тот же кадр, когда кнопка появилась
  await page.evaluate(() => {
    new MutationObserver((_, me) => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Начал, но не закончил')
      if (!b) return
      me.disconnect()
      b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    }).observe(document.body, { subtree: true, childList: true })
  })
  await expect(part).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(900)
  await expect(part).toBeVisible()
  await part.click()
  await expect(page.getByRole('heading', { name: 'Начало положено.' })).toBeVisible()
})

test('второе нажатие «Поехали» — ещё не «Сделал»', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stillCats(page)
  await session(page, 5, 0, { 'naparnik:activeSession': { startedAt: Date.now(), minutes: 5, task: STEP, startId: '', waiting: true, deal: 'd' } })
  const go = page.getByRole('button', { name: 'Поехали' })
  await expect(go).toBeVisible()
  await page.waitForTimeout(600)
  const at = (await go.boundingBox())!
  const press = () => page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  await press()
  await page.waitForTimeout(900)
  await press()
  await page.waitForTimeout(500)
  await expect(page.getByRole('timer')).toHaveText(/04:5\d/)
  await page.waitForTimeout(700)
  await press()
  await expect(page.getByRole('heading', { name: 'Сделано.' })).toBeVisible()
})

test('кот говорит, сколько пройдено на самом деле, и не повторяет «четверть»', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stillCats(page)
  await page.clock.install({ time: new Date('2026-08-01T18:00:00') })
  await session(page, 20, 60)
  const said = page.locator('.ring-line')
  await expect(page.getByRole('timer')).toHaveText(/19:0\d|18:5\d/)
  const at = async (time: string) => {
    await page.clock.runFor(time)
    await page.waitForTimeout(150)
    return (await said.innerText()).replace(/\s+/g, ' ')
  }
  expect(await at('04:05')).toContain('Четверть пути')
  expect(await at('05:00')).toContain('Половина')
  expect(await at('05:00')).not.toContain('Четверть')
  expect(await at('02:05')).toContain('Финишная прямая')
})

test('минута — без реплик посередине', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stillCats(page)
  await page.clock.install({ time: new Date('2026-08-01T18:00:00') })
  await session(page, 1, 5)
  const lines = new Set<string>()
  for (let i = 0; i < 10; i++) {
    await page.clock.runFor(5000)
    lines.add((await page.locator('.ring-line').innerText()).replace(/\s+/g, ' '))
  }
  expect([...lines].filter((t) => /пути|Половина|Финишная/.test(t))).toEqual([])
})

for (const [name, scene] of Object.entries(SCENES))
  test(`${name}: длинный шаг открывается целиком и закрывается, экран стоит на месте`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 })
    await stillCats(page)
    await session(page, 20, 60, { 'naparnik:focusScene': scene }, LONG)
    const time = page.getByRole('timer')
    await expect(time).toBeVisible()
    const was = await time.boundingBox()
    await page.getByRole('button', { name: 'Шаг целиком' }).click()
    const full = page.locator('.step-full')
    await expect(full).toHaveText(LONG)
    const box = (await full.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    expect(box.y + box.height).toBeLessThanOrEqual(664)
    expect(await time.boundingBox()).toEqual(was)
    await page.goBack()
    await expect(full).toHaveCount(0)
    await expect(time).toBeVisible()
    await page.getByRole('button', { name: 'Шаг целиком' }).click()
    await full.click()
    await expect(full).toHaveCount(0)
  })

test('короткий шаг — просто текст, без кнопки', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await session(page, 20, 60)
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Шаг целиком' })).toHaveCount(0)
})

const PLAN = [
  { text: 'Открыть файл', minutes: 5 },
  { text: 'Написать введение', minutes: 20 },
  { text: 'Проверить', minutes: 10 },
]
test.describe('время, которое поставил человек', () => {
  const chip = (page: Page) => page.getByRole('button', { name: /Время на первый шаг/ })
  test('«Готово» сразу после 45 записывает 45, а обновление страницы и соседний шаг его не сбивают', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await seed(page, {
      'naparnik:deals': [{ id: 'd', title: 'Курсовая', createdAt: 1, steps: PLAN }],
      'naparnik:focusPlan': { at: Date.now(), title: 'Курсовая', steps: PLAN, task: 'Открыть файл', receipt: null },
    })
    await page.goto('/app/session?view=plan')
    await expect(chip(page)).toHaveText('5 мин')
    await chip(page).click()
    await page.getByRole('button', { name: '45', exact: true }).click()
    await page.getByRole('button', { name: 'Готово' }).click()
    await expect(chip(page)).toHaveText('45 мин')
    await page.reload()
    await expect(chip(page)).toHaveText('45 мин')
    await page.getByRole('button', { name: 'Написать введение' }).click()
    await expect(chip(page)).toHaveText('20 мин')
    await page.getByRole('button', { name: 'Открыть файл' }).click()
    await expect(chip(page)).toHaveText('45 мин')
  })
  test('ряд 5 / 15 / 25 / 45 на первом экране помнит выбор вместе с набранным делом', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await seed(page, {})
    await page.goto('/app/session')
    await page.getByRole('textbox').fill('Дописать письмо')
    await page.getByRole('button', { name: '45 мин' }).click()
    await page.reload()
    await expect(page.getByRole('textbox')).toHaveValue('Дописать письмо')
    await expect(page.getByRole('button', { name: '45 мин' })).toHaveAttribute('aria-pressed', 'true')
  })
})

test.describe('шаг, на котором остаётся только ждать', () => {
  const steps = [
    { text: 'Подать заявление', minutes: 15 },
    { text: 'Дождаться готовности справки', minutes: 7200 },
    { text: 'Забрать справку', minutes: 40 },
  ]
  test('кот зовёт на шаг после него, и таймер включается на этом шаге', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await stillCats(page)
    await session(page, 15, 1000, {
      'naparnik:deals': [{ id: 'd', title: 'Получить справку', createdAt: 1, steps }],
      'naparnik:activeSession': { startedAt: Date.now() - 1_000_000, minutes: 15, task: 'Подать заявление', startId: 's1', deal: 'd' },
    })
    await page.waitForTimeout(900)
    await page.getByRole('button', { name: 'Сделал' }).click()
    await expect(page.getByLabel('Итог сессии')).toContainText('Дождаться готовности справки', { timeout: 10_000 })
    const next = page.getByRole('button', { name: /Когда дождёшься · 40 мин.*Забрать справку/ })
    await expect(next).toBeVisible()
    await next.click()
    await expect(page.locator('.step-title')).toHaveText(/Забрать справку/)
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals')!)[0].steps as { text: string; done?: boolean }[])
    expect(saved.map((s) => !!s.done)).toEqual([true, true, false])
  })
  test('▶ в «Делах» ведёт к шагу, который ждёт рук', async ({ page }) => {
    await seed(page, { 'naparnik:deals': [{ id: 'd', title: 'Получить справку', createdAt: 1, steps: [{ ...steps[0], done: true }, steps[1], steps[2]] }] })
    await page.goto('/app/deals')
    await expect(page.getByRole('link', { name: 'Начать шаг: Забрать справку' })).toBeVisible()
  })
})

test('сколько осталось и что время вышло, видно на вкладке; ушёл с экрана — название прежнее', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stillCats(page)
  await page.clock.install({ time: new Date('2026-08-01T18:00:00') })
  await session(page, 13, 5)
  await expect(page).toHaveTitle('13 мин · Фокус')
  await page.clock.fastForward('02:00')
  await expect(page).toHaveTitle('11 мин · Фокус')
  await page.getByRole('button', { name: 'Сделать паузу' }).click()
  await expect(page).toHaveTitle('Пауза · Фокус')
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.getByRole('button', { name: 'Спрятать цифры' }).click()
  await expect(page).toHaveTitle('Время идёт · Фокус')
  await page.clock.fastForward('11:00')
  await expect(page).toHaveTitle('Время вышло · Напарник')
  await page.getByRole('button', { name: 'Сделал' }).click()
  await expect(page).toHaveTitle('Фокус — Напарник')
})

test('страницу обновили посреди сессии — на вкладке по-прежнему время, а у другого экрана своё название', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stillCats(page)
  await session(page, 13, 5)
  await expect(page.getByRole('timer')).toBeVisible()
  // Next ставит своё название уже после первого кадра
  await page.waitForTimeout(2000)
  expect(await page.title()).toBe('13 мин · Фокус')
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('naparnik:activeSession')!)
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ ...s, startedAt: Date.now() - 14 * 60_000 }))
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Начал, но не закончил' })).toBeVisible()
  await page.waitForTimeout(2000)
  expect(await page.title()).toBe('Время вышло · Напарник')
  await page.getByRole('button', { name: 'Сделал' }).click()
  await page.getByRole('button', { name: 'Перерыв 5 минут' }).click()
  await expect(page).toHaveTitle('Перерыв · Напарник')
  await page.getByRole('link', { name: 'Мир' }).click()
  await expect(page).toHaveURL(/\/app\/world/)
  await page.waitForTimeout(1200)
  expect(await page.title()).toMatch(/^Мир/)
})
