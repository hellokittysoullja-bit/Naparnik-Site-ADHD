import { expect, type Locator, type Page } from '@playwright/test'

/** Ошибки страницы и консоли за весь тест. Шум, которого нет в проде, отфильтрован. */
export function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const t = m.text()
    // Vercel Analytics существует только на Vercel; локально его скрипт — 404
    if (t.includes('_vercel/insights') || (t.includes('404') && t.includes('Failed to load resource'))) return
    // AI-ключа в CI нет: /api/companion отвечает ошибкой, и чат по задумке уходит в скриптовый ответ
    if (t.includes('status of 500') || t.includes('status of 502')) return
    // headless без GPU: WebGL идёт программно, Chromium предупреждает об этом
    if (t.includes('GPU stall') || t.includes('WebGL')) return
    errors.push(`console: ${t}`)
  })
  return errors
}

/** Сумма сдвигов вёрстки без недавнего ввода — та же формула, что у CLS. */
export async function watchLayoutShift(page: Page) {
  await page.addInitScript(() => {
    ;(window as unknown as { __cls: number }).__cls = 0
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
        if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value
    }).observe({ type: 'layout-shift', buffered: true })
  })
  return () => page.evaluate(() => (window as unknown as { __cls: number }).__cls)
}

/** Реалистичная история: N стартов в последние дни (CLAUDE.md §5.2 — не тестировать на пустом сиде). */
export async function seedStarts(page: Page, n: number) {
  await page.addInitScript((n) => {
    if (localStorage.getItem('naparnik:starts')) return
    const starts = []
    for (let i = 0; i < n; i++) {
      const d = new Date(Date.now() - (n - i) * 864e5)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      starts.push({ id: `s${i}`, date: key, startedAt: d.toISOString(), label: `Шаг ${i + 1}`, fromPlan: false, minutes: 15 })
    }
    localStorage.setItem('naparnik:starts', JSON.stringify(starts))
    localStorage.setItem('naparnik:companionName', JSON.stringify('Тень'))
  }, n)
}

/**
 * Знакомство v2 до экрана договора: пять вопросов (первый вариант в каждом) → «твоя цифра» → шаг (предвыбран)
 * → «собираю» → план. Договор («Удерживай, чтобы начать») остаётся на экране.
 */
export async function walkOnboarding(page: Page, opts: { toPlan?: boolean } = {}) {
  // Защита от двойного тапа (400 мс между «Продолжить») не должна съедать клики теста: после каждого шага — пауза
  const pause = () => page.waitForTimeout(500)
  for (let i = 0; i < 5; i++) {
    await page.getByRole('radiogroup').getByRole('radio').first().click()
    await page.getByRole('button', { name: 'Продолжить' }).click()
    await pause()
  }
  await page.getByRole('button', { name: 'Продолжить' }).click() // «твоя цифра»
  await pause()
  await page.getByRole('radiogroup', { name: 'Первый шаг' }).waitFor()
  await page.getByRole('button', { name: 'Продолжить' }).click() // шаг предвыбран
  await page.getByRole('button', { name: /Начать первые/ }).waitFor({ timeout: 6000 }) // после «собираю»
  if (!opts.toPlan) {
    await pause()
    await page.getByRole('button', { name: /Начать первые/ }).click()
  }
}

/** Коты в стенде без видеокарты рисуются программно и съедают кадры: где меряем работу экрана, коты — постеры */
export const stillCats = (page: Page) =>
  page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (get as (...a: unknown[]) => RenderingContext | null).call(this, kind, ...rest)
    } as typeof HTMLCanvasElement.prototype.getContext
  })

/** Сколько миллисекунд экран тратит на одну букву в поле (медиана, процессор вчетверо медленнее) */
export async function letterCost(page: Page, box: Locator, text = 'разобрать почту'): Promise<number> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.evaluate(() => {
    const w = window as unknown as { __proc: number[] }
    w.__proc = []
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceEventTiming[]) {
        if (e.name === 'keydown' || e.name === 'keypress' || e.name === 'input') w.__proc.push(e.processingEnd - e.processingStart)
      }
    }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit)
  })
  await box.click()
  for (const ch of text) {
    await page.keyboard.type(ch)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))))
  }
  await page.waitForTimeout(300)
  const proc = await page.evaluate(() => (window as unknown as { __proc: number[] }).__proc.slice().sort((a, b) => a - b))
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  expect(proc.length, 'события клавиатуры замерены').toBeGreaterThan(10)
  return proc[proc.length >> 1]
}
