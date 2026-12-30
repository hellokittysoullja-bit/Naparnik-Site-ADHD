import { expect, test, type Page } from '@playwright/test'

// Честный конец сессии (отзыв человека 29.12): время вышло — кот спрашивает, а не пишет «Сделано» сам; отвлёкся — «Сделаю позже»
const STEP = 'Убрать одну поверхность'
/** «Начал, но не закончил» первые 0,8 с не нажимается намеренно: палец тянулся к паузе (PartAnswer в focus-day.tsx) */
const ANSWERS_LIVE = 1000

async function open(page: Page, agoSec: number, extra: Record<string, unknown> = {}) {
  await page.route('**/api/session-voice', (route) => route.fulfill({ json: { text: null } }))
  await page.addInitScript(([step, ago, more]) => {
    if (localStorage.getItem('seeded')) return
    localStorage.setItem('seeded', '1')
    const now = Date.now()
    const starts = [3, 2, 1].map((i) => ({ id: 's' + i, date: new Date(now).toISOString().slice(0, 10), startedAt: new Date(now - i * 1000).toISOString(), label: 'x', fromPlan: false, minutes: 2 }))
    const seed: Record<string, unknown> = {
      'naparnik:starts': starts,
      'naparnik:deals': [{ id: 'd', title: 'Убраться', createdAt: 1, steps: [{ text: step }, { text: 'Вынести мусор' }] }],
      'naparnik:activeSession': { startedAt: now - (ago as number) * 1000, minutes: 2, task: step, startId: 's1' },
      ...(more as Record<string, unknown>),
    }
    for (const k in seed) localStorage.setItem(k, typeof seed[k] === 'string' ? (seed[k] as string) : JSON.stringify(seed[k]))
  }, [STEP, agoSec, extra] as const)
  await page.goto('/app/session')
}
const memory = (page: Page) =>
  page.evaluate(() => ({
    starts: JSON.parse(localStorage.getItem('naparnik:starts')!).length as number,
    steps: JSON.parse(localStorage.getItem('naparnik:deals')!)[0].steps as { text: string; done?: boolean }[],
    active: JSON.parse(localStorage.getItem('naparnik:activeSession') ?? 'null') as unknown,
  }))

test('время вышло само: экран ждёт ответа и ничего не отмечает', async ({ page }) => {
  await open(page, 116)
  await expect(page.getByRole('timer')).toHaveText(/00:0\d/)
  await expect(page.getByText('Две минуты есть. Как шаг?')).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(5000)
  await expect(page.getByText('Две минуты есть. Как шаг?')).toBeVisible()
  await expect(page.getByText('Сделано.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Сделать паузу' })).toHaveCount(0)
  expect((await memory(page)).steps[0].done).toBeUndefined()
  // обновил страницу — вопрос на месте
  await page.reload()
  await expect(page.getByRole('button', { name: 'Начал, но не закончил' })).toBeVisible()
})

test('«Начал, но не закончил»: дерево растёт, шаг не отмечен и предлагается снова', async ({ page }) => {
  await open(page, 600)
  await page.waitForTimeout(ANSWERS_LIVE)
  await page.getByRole('button', { name: 'Начал, но не закончил' }).click()
  await expect(page.getByRole('heading', { name: 'Начало положено.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Продолжить.*Убрать одну поверхность/ })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByLabel('Итог сессии').getByText('Начато')).toBeVisible()
  const m = await memory(page)
  expect(m.starts).toBe(3)
  expect(m.steps[0].done).toBeUndefined()
  expect(m.active).toBeNull()
})

test('«Сделал»: шаг отмечен, дальше — следующий', async ({ page }) => {
  await open(page, 600)
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: 'Сделал' }).click()
  await expect(page.getByRole('heading', { name: 'Сделано.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Следующий шаг.*Вынести мусор/ })).toBeVisible({ timeout: 10_000 })
  expect((await memory(page)).steps[0].done).toBe(true)
})

test('«Сделаю позже» посреди сессии: без дерева и без отметки, шаг ждёт в «Делах»', async ({ page }) => {
  await open(page, 20)
  await page.getByRole('button', { name: 'Сделаю позже' }).dblclick()
  await expect(page.getByRole('heading', { name: 'Отложили.' })).toBeVisible()
  // второй тап по той же точке не уводит в меню, выросшее под пальцем
  await page.waitForTimeout(700)
  await expect(page).toHaveURL(/\/app\/session/)
  const m = await memory(page)
  expect(m).toMatchObject({ starts: 2, active: null })
  expect(m.steps[0].done).toBeUndefined()
  await page.getByRole('button', { name: 'Взять другой шаг' }).click()
  await expect(page.getByRole('textbox', { name: 'Первый шаг' })).toHaveValue('')
  await page.goto('/app/deals')
  await expect(page.getByText('Убраться', { exact: true })).toBeVisible()
})

test('вместо дела стояло «дело»: отложили — минуты помнятся, а карточки-заглушки в «Делах» нет (№64)', async ({ page }) => {
  const now = Date.now()
  await open(page, 0, { 'naparnik:activeSession': { startedAt: now - 12 * 60_000, minutes: 25, task: 'дело', startId: 's1' } })
  await page.getByRole('button', { name: 'Сделаю позже' }).click()
  await expect(page.getByRole('heading', { name: 'Отложили.' })).toBeVisible()
  await expect(page.getByText('12 минут работы уже есть, я это помню. Вернёшься, когда захочешь.')).toBeVisible()
  await expect(page.getByRole('link', { name: /ждёт/ })).toHaveCount(0)
  await page.goto('/app/deals')
  await expect(page.getByText('Убраться', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:deals')!) as { title: string }[]).map((d) => d.title))).toEqual(['Убраться'])
})

for (const [w, h, sat] of [[360, 560, 0], [362, 730, 52], [390, 664, 0], [390, 844, 47], [430, 932, 0]] as const)
  test(`${w}×${h}: все кнопки конца сессии видны и над меню`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await page.addInitScript((s) => {
      document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--sat', s + 'px', 'important'))
    }, sat)
    for (const scene of ['night', 'rain', 'snow', 'calm']) {
      await open(page, 600)
      await page.evaluate((s) => localStorage.setItem('naparnik:focusScene', s), scene)
      await page.reload()
      const later = page.getByRole('button', { name: 'Сделаю позже' })
      await expect(later).toBeVisible()
      const g = await page.evaluate(() => {
        const q = (s: string) => document.querySelector(s)?.getBoundingClientRect()
        const done = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Сделал')!.getBoundingClientRect()
        const cat = q('.day-cat')
        const line = (q('.day-line') ?? q('.calm-note'))!
        return { later: q('.session-later')!.bottom, done: done.top, line: line.bottom, paws: cat ? cat.top + cat.height * 0.98 : 0 }
      })
      expect(g.later, scene).toBeLessThanOrEqual(h)
      expect(g.line, scene).toBeLessThanOrEqual(g.done)
      expect(g.paws, scene).toBeLessThanOrEqual(g.done)
    }
    await page.waitForTimeout(ANSWERS_LIVE)
    await page.getByRole('button', { name: 'Начал, но не закончил' }).click()
    const rest = page.getByRole('button', { name: 'На сегодня всё' })
    await expect(rest).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(800)
    // на самом низком экране страница прокручивается, на остальных всё видно сразу
    if (h < 600) await page.evaluate(() => document.querySelector('[data-app-scroll]')!.scrollTo(0, 9999))
    const box = (await rest.boundingBox())!
    const nav = await page.evaluate(() => document.querySelector('nav[aria-label="Основная навигация"]')!.getBoundingClientRect().top)
    expect(box.y + box.height).toBeLessThanOrEqual(nav)
    const title = (await page.getByRole('heading', { name: 'Начало положено.' }).boundingBox())!
    if (h >= 600) expect(title.y).toBeGreaterThanOrEqual(sat)
  })

// Название в две строки выталкивало «Сделаю позже» за нижний край (поймано перед выкладкой 29.12)
for (const [w, h, sat] of [[375, 553, 0], [360, 640, 0], [362, 730, 52], [390, 664, 0]] as const)
  test(`${w}×${h}: длинное название — «Сделаю позже» целиком на экране`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    for (const ago of [20, 600]) {
      await page.addInitScript(([a]) => {
        const task = 'Записаться к врачу через Госуслуги и выбрать удобное время'
        localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now() - a * 1000, minutes: 2, task, startId: 'a' }))
      }, [ago])
      await page.goto('/app/session')
      await page.addStyleTag({ content: `html{--sat:${sat}px!important}` })
      const later = page.getByRole('button', { name: 'Сделаю позже' })
      await expect(later).toBeVisible()
      const box = (await later.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(h)
    }
  })
