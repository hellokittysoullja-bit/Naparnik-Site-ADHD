import { expect, test, type Page } from '@playwright/test'

/**
 * Мини-апп во весь экран: сверху часы телефона и плавающие кнопки Telegram («Назад», «⋯»). Реплика кота на разбивке лежала
 * под ними (29.12, №58). Проверяется не один экран, а правило: пока ничего не прокручено, ни одно слово и ни одна кнопка
 * ни на одном экране не выше `--sat`.
 */
const STEP = 'Собрать со стола все кружки, тарелки и ложки, которые копились с понедельника'
const STEPS = [STEP, 'Замочить в горячей воде', 'Помыть чашки', 'Помыть тарелки', 'Помыть сковородку', 'Вытереть стол', 'Вынести мусор', 'Повесить полотенце сушиться']
const DEALS = [{ id: 'd1', title: 'Помыть посуду', createdAt: 1, steps: STEPS.map((text, i) => ({ text, minutes: 3 + i })) }]
const running = (more: object = {}) => ({ activeSession: { startedAt: Date.now() - 60_000, minutes: 25, task: STEP, startId: 's0', deal: 'd1', ...more } })

type Case = { name: string; url: string; memory?: () => Record<string, unknown>; then?: (p: Page) => Promise<void>; motion?: boolean }
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name })
const CASES: Case[] = [
  { name: 'Лендинг', url: '/' },
  { name: 'Политика', url: '/privacy' },
  { name: 'Условия', url: '/terms' },
  { name: 'Помогает', url: '/pomogaet' },
  { name: 'Помогает: одна страница', url: '/pomogaet/skuchno' },
  { name: 'Тест', url: '/sdvg-test' },
  { name: 'После сессии теста', url: '/sdvg-test/dalshe' },
  { name: 'Дом', url: '/app' },
  { name: 'Дом: беда в поле', url: '/app', then: (p) => p.locator('#home-task').fill('не хочу жить') },
  { name: 'Переписка', url: '/app/chat' },
  { name: 'Дела', url: '/app/deals' },
  { name: 'Мир', url: '/app/world' },
  { name: 'Не могу начать', url: '/app/stuck' },
  { name: 'Фокус', url: '/app/session' },
  { name: 'Фокус: беда в поле', url: '/app/session', then: (p) => p.getByLabel('Первый шаг').fill('я хочу умереть') },
  { name: 'Фокус: полено ждёт', url: '/app/session?step=Помыть посуду&break=1&wait=1', motion: true, then: (p) => p.waitForTimeout(600) },
  { name: 'Фокус: разбивка', url: '/app/session?step=Помыть посуду&break=1', then: async (p) => expect(p.getByText('Твой первый шаг:')).toBeVisible({ timeout: 12_000 }) },
  {
    name: 'Фокус: правка шага в разбивке',
    url: '/app/session?step=Помыть посуду&break=1',
    then: async (p) => {
      await button(p, 'Своими словами').click({ timeout: 12_000 })
      await p.getByLabel('Шаг своими словами').fill(`${STEP}, а потом ещё ${STEP.toLowerCase()}`)
    },
  },
  ...['night', 'glade', 'calm'].map((scene): Case => ({ name: `Сессия (${scene})`, url: '/app/session', memory: () => ({ ...running(), focusScene: scene }) })),
  { name: 'Сессия: ждёт «Поехали»', url: '/app/session', memory: () => running({ waiting: true, startId: '', minutes: 2 }) },
  { name: 'Сессия: пауза', url: '/app/session', memory: () => running({ pausedAt: Date.now() - 1000 }) },
  { name: 'Сессия: время вышло', url: '/app/session', memory: () => running({ startedAt: Date.now() - 26 * 60_000 }) },
  { name: 'Финал', url: '/app/session', memory: () => running(), then: async (p) => (await button(p, 'Сделал').click(), expect(button(p, 'Перерыв 5 минут')).toBeVisible()) },
  { name: 'Отложили', url: '/app/session', memory: () => running(), then: async (p) => (await button(p, 'Сделаю позже').click(), expect(p.getByText('Отложили.')).toBeVisible()) },
]

/** Слова и кнопки, которые видны выше черты. Прокрученное и рисунки не в счёт */
const above = (p: Page) =>
  p.evaluate(() => {
    const line = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tg-sat'))
    const out: string[] = []
    const seen = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('[aria-hidden="true"],.sr-only,svg')
    // у строки текста сверху пустое место до самих букв (пятая часть высоты): мерим по буквам
    const add = (r: DOMRect, what: string, text = false) => {
      if (r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.left < innerWidth && r.top + (text ? r.height / 5 : 0) < line - 1) out.push(`${what} — ${Math.round(r.top)}…${Math.round(r.bottom)} при черте ${line}`)
    }
    for (const e of document.querySelectorAll('button,a,input,textarea')) if (seen(e)) add(e.getBoundingClientRect(), `<${e.localName}> ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 50)}`)
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.nodeValue?.trim() || !n.parentElement || !seen(n.parentElement)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) add(r, `«${n.nodeValue.trim().slice(0, 50)}»`, true)
    }
    return { line, out: [...new Set(out)] }
  })

// iPhone во весь экран: часы 59 + ряд кнопок Telegram 46; маленький Android: 24 + 46
for (const [w, h, top] of [[390, 844, 105], [360, 640, 70]] as const)
  for (const c of CASES)
    test(`${w}×${h}: ${c.name} — под часами и кнопками Telegram пусто`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h })
      if (!c.motion) await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
      await page.route('**/api/companion', (r) => r.abort())
      await page.route('**/api/breakdown', async (r) => {
        if (c.motion) return
        return r.fulfill({ json: { steps: STEPS, minutes: STEPS.map(() => 4), source: 'library', title: 'Помыть посуду' } })
      })
      await page.addInitScript(
        ([memory]) => {
          ;(window as unknown as { TelegramWebviewProxy: unknown }).TelegramWebviewProxy = { postEvent() {} }
          for (const k in memory) if (localStorage.getItem('naparnik:' + k) === null) localStorage.setItem('naparnik:' + k, JSON.stringify(memory[k]))
        },
        [
          {
            starts: Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, date: `2026-12-${10 + i}`, startedAt: `2026-12-${10 + i}T10:00:00.000Z`, label: 'Диплом', fromPlan: false, minutes: 15 })),
            onboarding: { sphere: 'study', firstStep: 'Открыть файл' },
            ...(c.url.includes('break=1') ? {} : { deals: DEALS }),
            ...c.memory?.(),
          } as Record<string, unknown>,
        ] as const,
      )
      const start = new URLSearchParams({ tgWebAppData: 'user=x&hash=y', tgWebAppVersion: '8.0', tgWebAppPlatform: 'ios' })
      await page.goto(`${c.url}#${start}`)
      await page.evaluate((t) => {
        const say = (window as unknown as { Telegram: { WebView: { receiveEvent: (n: string, d: unknown) => void } } }).Telegram.WebView.receiveEvent
        say('safe_area_changed', { top: t - 46, bottom: 34 })
        say('content_safe_area_changed', { top: 46, bottom: 0 })
      }, top)
      await expect(page.locator('html')).not.toHaveAttribute('data-hold', /.*/)
      await c.then?.(page)
      await page.waitForTimeout(400)
      const r = await above(page)
      expect(r.line).toBe(top)
      expect(r.out).toEqual([])
    })
