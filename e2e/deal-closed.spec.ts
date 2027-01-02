import { expect, test, type Page } from '@playwright/test'

// Праздник закрытого дела (владелец 31.12): последний шаг — листок с печатью вместо обычного «Сделано.»
const NAMES = ['Выбрать тему', 'Найти пять источников', 'Составить план', 'Написать введение', 'Написать первую главу', 'Написать вторую главу', 'Сделать выводы', 'Оформить список литературы', 'Проверить оформление', 'Проверить на антиплагиат', 'Распечатать', 'Купить папку', 'Сложить всё в папку', 'Позвонить на кафедру', 'Записаться на приём', 'Подписать у научрука', 'Приехать на защиту', 'Отдать работу']

async function open(page: Page, { count = 5, left = 1, starts = 14, title = 'Сдать курсовую' } = {}) {
  await page.route('**/api/session-voice', (route) => route.fulfill({ json: { text: null } }))
  await page.addInitScript(
    ([names, n, open, begun, name]) => {
      if (localStorage.getItem('seeded')) return
      localStorage.setItem('seeded', '1')
      const now = Date.now()
      const steps = names.slice(names.length - n)
      const seed: Record<string, unknown> = {
        'naparnik:starts': Array.from({ length: begun }, (_, i) => ({ id: 's' + i, date: '2026-12-01', startedAt: new Date(now - (begun - i) * 864e5).toISOString(), label: 'x', fromPlan: false, minutes: 9 })),
        'naparnik:deals': [{ id: 'd', title: name, createdAt: 1, steps: steps.map((text, i) => (i < n - open ? { text, done: true } : { text })) }],
        'naparnik:activeSession': { startedAt: now - 120_000, minutes: 15, task: steps[n - open], startId: 's' + (begun - 1), deal: 'd' },
        'naparnik:cookies': '1',
      }
      for (const k in seed) localStorage.setItem(k, typeof seed[k] === 'string' ? (seed[k] as string) : JSON.stringify(seed[k]))
    },
    [NAMES, count, left, starts, title] as const,
  )
  await page.goto('/app/session')
  await expect(page.getByRole('button', { name: 'Сделал' })).toBeVisible()
  await page.waitForTimeout(1800) // «Сделал» первые полторы секунды не отвечает, экран праздника докачивается
}
const done = (page: Page) => page.getByRole('button', { name: 'Сделал' }).click()
const party = (page: Page) => page.locator('[data-deal-closed]')

test('последний шаг дела: «Дело закрыто!», все шаги на листке, печать, дальше — новое дело', async ({ page }) => {
  await open(page)
  await done(page)
  await expect(page.getByRole('heading', { name: 'Дело закрыто!' })).toBeVisible()
  await expect(page.getByText('«Сдать курсовую». Все 5 шагов.')).toBeVisible()
  await expect(party(page).getByRole('listitem')).toHaveText(NAMES.slice(-5))
  await expect(page.getByRole('heading', { name: 'Сделано.' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Взять новое дело' })).toBeVisible({ timeout: 6000 })
  await expect(page.getByRole('navigation', { name: 'Основная навигация' })).toBeVisible()
  // печать правда нарисована: красного на холсте заметная доля
  const ink = await party(page).locator('canvas').last().evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 3; i < d.length; i += 4) if (d[i] > 120) n++
    return n / (c.width * c.height)
  })
  expect(ink).toBeGreaterThan(0.2)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals')!)[0].steps.every((s: { done?: boolean }) => s.done))).toBe(true)
  await page.getByRole('button', { name: 'Взять новое дело' }).click()
  await expect(page.getByRole('textbox', { name: 'Первый шаг' })).toHaveValue('')
})

test('шаги ещё есть — финал обычный; первая сессия в жизни — свой финал', async ({ page, browser }) => {
  await open(page, { left: 2 })
  await done(page)
  await expect(page.getByRole('heading', { name: 'Сделано.' })).toBeVisible()
  await expect(party(page)).toHaveCount(0)
  const fresh = await browser.newPage({ locale: 'ru-RU', viewport: { width: 390, height: 844 } })
  await open(fresh, { starts: 1 })
  await done(fresh)
  await expect(fresh.getByRole('heading', { name: 'Первое дело сдвинуто.' })).toBeVisible()
  await fresh.close()
})

test('коснулся экрана — сразу итог; перерыв и «На сегодня всё» не играют праздник заново', async ({ page }) => {
  await open(page, { count: 12 })
  await done(page)
  await expect(page.getByRole('heading', { name: 'Дело закрыто!' })).toBeVisible()
  await page.waitForTimeout(600)
  await page.mouse.click(195, 330)
  await expect(page.locator('[data-dc="actions"]')).toHaveCSS('pointer-events', 'auto', { timeout: 500 })
  await expect(page.locator('[data-dc="stamp"]')).toHaveCSS('opacity', '1', { timeout: 500 })
  await page.getByRole('button', { name: 'Перерыв 5 минут' }).click()
  await expect(page.getByText(/0[45]:\d\d/)).toBeVisible()
  await page.getByRole('link', { name: 'На сегодня всё' }).or(page.getByRole('button', { name: 'На сегодня всё' })).click()
  await expect(page).toHaveURL(/\/app$/)
})

for (const [w, h, sat] of [[360, 640, 0], [390, 664, 0], [390, 844, 93], [360, 640, 70]]) {
  test(`18 шагов на ${w}×${h}${sat ? ' в Telegram' : ''}: всё помещается над меню и не двигается, когда меню возвращается`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await open(page, { count: 18, title: 'Сдать курсовую по истории русской литературы первой половины девятнадцатого века' })
    if (sat) await page.evaluate((v) => document.documentElement.style.setProperty('--sat', `${v}px`), sat)
    await done(page)
    const places = () =>
      page.evaluate(() => ['cat', 'title', 'sub', 'note', 'actions'].map((k) => {
        // место в раскладке, без движения сцены
        let e = document.querySelector<HTMLElement>(`[data-dc="${k}"]`)
        let y = 0
        for (; e; e = e.offsetParent as HTMLElement | null) y += e.offsetTop
        return Math.round(y)
      }))
    await expect(party(page)).toBeVisible()
    const before = await places()
    await expect(page.locator('[data-dc="actions"]')).toHaveCSS('pointer-events', 'auto', { timeout: 6000 })
    await page.waitForTimeout(900)
    expect(await places()).toEqual(before)
    const low = (await page.getByRole('link', { name: 'На сегодня всё' }).boundingBox())!
    const nav = (await page.getByRole('navigation', { name: 'Основная навигация' }).boundingBox())!
    expect(low.y + low.height).toBeLessThanOrEqual(nav.y)
    expect((await page.locator('[data-dc="cat"]').boundingBox())!.y).toBeGreaterThanOrEqual(sat)
    await expect(party(page).getByText(/^и ещё \d+ шаг/)).toBeVisible()
  })
}

test('двигаются только сдвиг, размер и прозрачность, и слоёв разом немного', async ({ page }) => {
  await open(page, { count: 12 })
  await page.evaluate(() => {
    const seen = { props: new Set<string>(), most: 0 }
    Object.assign(window, { seen })
    const look = () => {
      const box = document.querySelector('[data-deal-closed]')
      const live = document.getAnimations().filter((a) => a.playState === 'running' && box?.contains((a.effect as KeyframeEffect | null)?.target ?? null))
      seen.most = Math.max(seen.most, live.length)
      for (const a of live) for (const k of (a.effect as KeyframeEffect).getKeyframes()) for (const p in k) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) seen.props.add(p)
      requestAnimationFrame(look)
    }
    look()
  })
  await done(page)
  await expect(page.getByRole('button', { name: 'Взять новое дело' })).toBeVisible({ timeout: 6000 })
  await page.waitForTimeout(600)
  const seen = await page.evaluate(() => {
    const s = (window as unknown as { seen: { props: Set<string>; most: number } }).seen
    return { props: [...s.props].sort(), most: s.most }
  })
  expect(seen.props).toEqual(['opacity', 'transform'])
  expect(seen.most).toBeLessThanOrEqual(14)
})

test.describe('без сервис-воркера: он достал бы кусок сам, мимо подмены сети', () => {
  test.use({ serviceWorkers: 'block' })
  test('экран праздника не доехал — обычный финал без ожидания и ошибки, дело всё равно закрыто', async ({ page }) => {
    // браузер так и не стал свободен: заранее не скачано ничего
    await page.addInitScript(() => {
      window.requestIdleCallback = () => 0
    })
    await open(page)
    await page.route('**/_next/static/**/chunks/**', (route) => route.abort())
    await done(page)
    await expect(page.getByRole('heading', { name: 'Сделано.' })).toBeVisible({ timeout: 2000 })
    await expect(page.getByRole('button', { name: 'Ещё одна сессия' })).toBeVisible()
    await expect(page.getByText('споткнулся')).toHaveCount(0)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals')!)[0].steps.every((s: { done?: boolean }) => s.done))).toBe(true)
  })
})

test.describe('«уменьшить движение»', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('итог сразу, без сцены', async ({ page }) => {
    await open(page)
    await done(page)
    await expect(page.getByRole('button', { name: 'Взять новое дело' })).toBeVisible({ timeout: 1000 })
    await expect(page.locator('[data-dc="stamp"]')).toHaveCSS('opacity', '1')
    expect(await page.evaluate(() => document.querySelectorAll('body > canvas').length)).toBe(0)
  })
})
