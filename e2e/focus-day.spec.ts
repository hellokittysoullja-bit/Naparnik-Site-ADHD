import { expect, test, type Page } from '@playwright/test'

// Дневные сцены сессии и режим «Без фона» (владелец 26.12, lib/focus-scenes.ts)

async function running(page: Page, scene?: string) {
  await page.addInitScript((s) => {
    if (s && !localStorage.getItem('naparnik:focusScene')) localStorage.setItem('naparnik:focusScene', s)
    if (localStorage.getItem('naparnik:activeSession')) return
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now() - 7 * 60_000, minutes: 25, task: 'Открыть файл курсовой', startId: 'a' }))
  }, scene)
  await page.goto('/app/session')
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
}

// Старт (владелец 26.12): кот едет с экрана выбора шага прямо на место в сессии — тот же холст, без прыжка в центр, без
// исчезновения и загрузки постера; цифры и кнопки появляются, когда он доехал. Каждый кадр, процессор ×4
for (const scene of ['night', 'glade', 'calm'])
  test(`старт (${scene}): кот плавно едет на своё место, остальное — когда доехал`, async ({ page }) => {
    await page.addInitScript((s) => localStorage.setItem('naparnik:focusScene', s), scene)
    await page.goto('/app/session?step=' + encodeURIComponent('Открыть файл') + '&d=15')
    await expect(page.locator('.focus-cat-host canvas').first()).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(500)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    // сколько кадров эта машина успевает за время переезда (0,76 с), пока кот просто сидит: с этим и сравниваем. Голое число
    // («больше 8») мерило скорость раннера, а не плавность: на GitHub на том же коде выходило то 8, то 9 (29.12)
    const idle = await page.evaluate(
      () =>
        new Promise<number>((res) => {
          let n = 0
          const t0 = performance.now()
          const tick = () => (performance.now() - t0 >= 760 ? res(n) : (n++, requestAnimationFrame(tick)))
          requestAnimationFrame(tick)
        }),
    )
    await page.evaluate(() => {
      type F = { x: number; y: number; w: number; same: boolean; poster: boolean; ui: boolean; flying: boolean }
      const w = window as unknown as { frames: F[] }
      w.frames = []
      const canvas = document.querySelector('.focus-cat-host canvas')
      document.addEventListener('click', () => {
        const tick = () => {
          const host = document.querySelector('.focus-cat-host')
          if (host) {
            const r = host.getBoundingClientRect()
            const done = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Сделал')
            w.frames.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, same: host.querySelector('canvas') === canvas, poster: !!host.querySelector('img'), ui: !!done?.checkVisibility({ visibilityProperty: true }), flying: host.getAnimations().length > 0 })
          }
          if (w.frames.length < 400) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }, { capture: true, once: true })
    })
    await page.getByRole('button', { name: /Начали/ }).click()
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
    const frames = await page.evaluate(() => (window as unknown as { frames: { x: number; y: number; w: number; same: boolean; poster: boolean; ui: boolean; flying: boolean }[] }).frames)
    const fly = frames.filter((f) => f.flying)
    expect(fly.length, `в покое ${idle}, в пути ${fly.length}`).toBeGreaterThanOrEqual(Math.max(4, Math.floor(idle / 2)))
    expect(frames.every((f) => f.same && !f.poster), 'тот же холст, без постера').toBe(true)
    expect(fly.some((f) => f.ui), 'кнопки ждут, пока кот доедет').toBe(false)
    // всю дорогу — по прямой от старта к месту: ни один кадр не в стороне и не назад
    const [a, z] = [frames[0], fly[fly.length - 1]]
    const L = Math.hypot(z.x - a.x, z.y - a.y)
    // трогается с того самого места, где сидел: первый кадр переезда без скачка
    expect(Math.hypot(fly[0].x - a.x, fly[0].y - a.y)).toBeLessThan(Math.max(6, L * 0.12))
    // и садится без скачка: дальше кот стоит
    const rest = frames[frames.length - 1]
    if (scene !== 'calm') expect(Math.hypot(rest.x - z.x, rest.y - z.y)).toBeLessThan(6)
    let last = -1
    for (const f of fly) {
      const t = ((f.x - a.x) * (z.x - a.x) + (f.y - a.y) * (z.y - a.y)) / (L || 1)
      const off = Math.abs((f.x - a.x) * (z.y - a.y) - (f.y - a.y) * (z.x - a.x)) / (L || 1)
      expect(off).toBeLessThan(3)
      expect(t).toBeGreaterThanOrEqual(last - 0.6)
      last = t
    }
  })

test('старт с «уменьшить движение»: сразу сессия, без переезда', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.goto('/app/session?step=' + encodeURIComponent('Открыть файл') + '&d=15')
  await page.getByRole('button', { name: /Начали/ }).click()
  await expect(page.getByRole('timer')).toHaveText(/1[45]:\d\d/)
  expect(await page.evaluate(() => document.querySelector('.focus-cat-host')!.getAnimations().length)).toBe(0)
  await ctx.close()
})

test('фон кольца меняется с каждой сессией и не повторяется подряд; обновление страницы его не меняет', async ({ page }) => {
  const seen: string[] = []
  for (let i = 0; i < 4; i++) {
    await page.goto('/app/session?step=' + encodeURIComponent('Открыть файл') + '&d=15')
    await page.getByRole('button', { name: /Начали/ }).click()
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
    const now = await page.locator('[data-ring]').getAttribute('data-ring')
    await expect.poll(() => page.evaluate(() => !!localStorage.getItem('naparnik:activeSession'))).toBe(true)
    await page.reload()
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
    expect(await page.locator('[data-ring]').getAttribute('data-ring')).toBe(now)
    seen.push(now!)
    await page.evaluate(() => localStorage.removeItem('naparnik:activeSession'))
  }
  for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1])
  expect(new Set(seen).size).toBe(4)
})

test('«Снежное утро»: гирлянда ниже кнопок и позади таблички шага; на остальных сценах её нет', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await running(page, 'snow')
  const g = await page.locator('.day-garland').boundingBox()
  const chip = await page.getByRole('button', { name: /^Фон:/ }).boundingBox()
  expect(g!.y).toBeGreaterThanOrEqual(chip!.y + chip!.height)
  // сверху по центру таблички — сама табличка, а не гирлянда
  const task = await page.locator('.day-task').boundingBox()
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.day-task'), [task!.x + task!.width / 2, task!.y + task!.height / 2])).toBe(true)
  await page.evaluate(() => localStorage.setItem('naparnik:focusScene', 'glade'))
  await page.reload()
  await expect(page.locator('[data-day-scene="glade"]')).toBeAttached()
  await expect(page.locator('.day-garland')).toHaveCount(0)
})

test('фон выбирается, меняется сразу и запоминается', async ({ page }) => {
  await running(page)
  await page.getByRole('button', { name: /^Фон/ }).click()
  await page.getByRole('radio', { name: 'Купе' }).click()
  await expect(page.locator('[data-day-scene="train"]')).toBeAttached()
  await page.reload()
  await expect(page.locator('[data-day-scene="train"]')).toBeAttached()
})

for (const [w, h] of [[360, 640], [390, 664], [390, 844], [430, 932], [1280, 720]] as const)
  test(`сцены ${w}×${h}: пузырь не на ушах, кот не под кнопками, «Сделал» на экране`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await running(page)
    for (const s of ['glade', 'rain', 'roof', 'cloud', 'train', 'snow']) {
      await page.evaluate((k) => localStorage.setItem('naparnik:focusScene', k), s)
      await page.reload()
      await expect(page.locator(`[data-day-scene="${s}"]`)).toBeAttached()
      await expect(page.getByRole('timer')).toBeVisible()
      const r = await page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect()
        const cat = box('.day-cat')
        // уши — 31 % высоты окна куклы, лапы — 98 %
        return { ears: cat.top + cat.height * 0.31, paws: cat.top + cat.height * 0.98, line: box('.day-line').bottom, controls: box('.day-control').top, done: box('.day-done').bottom }
      })
      expect(r.line, s).toBeLessThanOrEqual(r.ears + 2)
      expect(r.paws, s).toBeLessThanOrEqual(r.controls)
      expect(r.done, s).toBeLessThanOrEqual(h)
    }
  })

test('«Без фона»: ничего не движется, время минутами, лишнее гаснет и возвращается касанием', async ({ page }) => {
  await running(page, 'calm')
  await expect(page.getByRole('timer')).toHaveText(/^1[78]мин$/)
  await expect(page.locator('canvas')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Сделать паузу' })).toBeHidden({ timeout: 9000 })
  await expect(page.getByRole('button', { name: 'Сделал' })).toBeVisible()
  await page.waitForTimeout(800)
  const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect as KeyframeEffect).target?.checkVisibility({ visibilityProperty: true })).length)
  expect(moving).toBe(0)
  await page.mouse.click(195, 300)
  await expect(page.getByRole('button', { name: 'Сделать паузу' })).toBeVisible()
})

for (const scene of ['night', 'glade'])
  test(`реплика кота (${scene}): видна 4 секунды, тает и сама не возвращается; следующее событие показывает её снова`, async ({ page }) => {
    // без ответа модели: её фраза, придя позже, — своё событие и начинала бы отсчёт заново
    await page.route('**/api/session-voice', (r) => r.abort())
    await running(page, scene)
    const line = page.locator('.day-line')
    await expect(line).toHaveAttribute('data-on', '')
    await expect(line).not.toHaveAttribute('data-on', { timeout: 6000 })
    await expect(line).toHaveCSS('opacity', '0')
    // флаг «мысль записана» живёт 5 секунд — после таяния всплывала прежняя фраза
    await page.getByRole('button', { name: /записать мысль/ }).click()
    await page.locator('#thought').fill('Купить корм')
    await page.getByRole('button', { name: 'В Дела' }).click()
    await expect(line).toHaveText('Положил в Дела. Возвращаемся.')
    await expect(line).toHaveAttribute('data-on', '')
    await page.evaluate(() => {
      const el = document.querySelector('.day-line')!
      ;(window as never as { on: string[] }).on = []
      new MutationObserver(() => (window as never as { on: string[] }).on.push(`${el.hasAttribute('data-on')}`)).observe(el, { attributes: true, attributeFilter: ['data-on'] })
    })
    await page.waitForTimeout(7000)
    expect(await page.evaluate(() => (window as never as { on: string[] }).on)).toEqual(['false'])
  })
