import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * Без интернета — как с интернетом (30.12, владелец: «всё из базы»). База готовых планов лежит в самом телефоне
 * (lib/pocket-base.ts, public/pocket/base.js), поэтому без сети и при молчащем сервере приходят те же шаги, то же время и те же
 * дела, что отвечает сервер. Все проверки падают на сборке без базы в телефоне
 */
const FILE = '/pocket/base.js'
type Plan = { steps: string[]; minutes?: number[]; title?: string }

async function phone(browser: Browser, run: (page: Page, ctx: BrowserContext) => Promise<void>) {
  const ctx = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  try {
    const page = await ctx.newPage()
    await seedStarts(page, 5)
    await page.goto('/app')
    // файл приехал сам, в простое: человек для этого ничего не делал
    await expect.poll(() => page.evaluate(async (f) => Boolean(await caches.match(f, { ignoreSearch: true })), FILE), { timeout: 40_000 }).toBe(true)
    await run(page, ctx)
  } finally {
    await ctx.close()
  }
}
/** ответ сервера, с которым сверяем телефон; свой адрес — чтобы не делить лимит запросов с соседними проверками */
const online = async (page: Page, path: string, data: unknown) => (await page.request.post(path, { data, headers: { 'x-real-ip': 'pocket-check' } })).json()
/** разбивка, которую видит человек */
const shown = (page: Page) =>
  page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('naparnik:focusPlan') ?? 'null') as { title?: string; steps?: { text: string; minutes?: number }[] } | null
    return p && { title: p.title, steps: p.steps?.map((s) => s.text), minutes: p.steps?.map((s) => s.minutes) }
  })
const crumble = async (page: Page, task: string) => {
  await page.evaluate(() => localStorage.removeItem('naparnik:focusPlan'))
  await page.goto('/app/session')
  await page.getByRole('textbox', { name: 'Первый шаг' }).fill(task)
  await page.getByRole('button', { name: 'Раздробить' }).click()
  await expect(page.getByRole('button', { name: 'Ещё мельче' })).toBeVisible({ timeout: 20_000 })
}

test('без сети дело разбивается на те же шаги с тем же временем: само дело, синоним, опечатка, сленг, предмет, реферат', async ({ browser }) => {
  test.setTimeout(120_000)
  await phone(browser, async (page, ctx) => {
    const said = ['Помыть кофемашину', 'закинуть стирку', 'помыть пасуду', 'сделать дз к истории', 'реферат', 'сходить к психиатру']
    const server: Plan[] = []
    for (const task of said) server.push(await online(page, '/api/breakdown', { task }))
    await ctx.setOffline(true)
    for (const [i, task] of said.entries()) {
      await crumble(page, task)
      expect(await shown(page), task).toEqual({ title: server[i].title, steps: server[i].steps, minutes: server[i].minutes })
    }
  })
})

test('без сети «Оценить время» и «Вывали всё» отвечают как сервер', async ({ browser }) => {
  test.setTimeout(90_000)
  await phone(browser, async (page, ctx) => {
    const text = 'надо маме позвонить, посуда со вчера, отчёт висит, купить корм коту'
    const { items } = (await online(page, '/api/compile', { text })) as { items: string[] }
    const { total } = (await online(page, '/api/estimate', { task: 'Подать налоговый вычет', steps: [] })) as { total: { work: number; wait: number } }
    expect(items).toEqual(['Позвонить маме', 'Помыть посуду', 'Написать отчет', 'Купить корм коту'])
    expect(total.wait).toBeGreaterThan(1440)
    await page.evaluate(() => localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd', title: 'Подать налоговый вычет', createdAt: 1, steps: [] }])))
    await ctx.setOffline(true)
    await page.goto('/app/deals')
    await page.getByRole('button', { name: /^Инструменты/ }).click()
    await page.getByRole('button', { name: 'Оценить время' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: 'Подать налоговый вычет' }).getByText(/^и ждать /)).toBeVisible({ timeout: 20_000 })
    const deals = () => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals')!) as { id: string; title: string; minutes?: number; wait?: number }[])
    expect((await deals()).find((d) => d.id === 'd')).toMatchObject({ minutes: total.work, wait: total.wait })
    await page.locator('#dump').fill(text)
    await page.waitForTimeout(3000)
    await page.getByRole('button', { name: /^Положить/ }).click()
    await expect.poll(async () => (await deals()).map((d) => d.title).filter((t) => t !== 'Подать налоговый вычет').sort()).toEqual([...items].sort())
  })
})

/** последний файл списка впрок (lib/offline-files.ts): он на телефоне — значит, и все остальные */
const LAST = '/scene/day/snow.webp'
/** что лежит на телефоне у воркера: адреса страниц, кода и файлов */
const stored = (page: Page) => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))).flat())
/** картинки на месте и нарисованы, а не пустые рамки */
const drawn = (page: Page, where: string, atLeast: number) =>
  page.evaluate(([q, n]) => {
    const all = [...document.querySelectorAll<HTMLImageElement>(q as string)]
    return all.length >= (n as number) && all.every((i) => i.complete && i.naturalWidth > 0)
  }, [where, atLeast] as const)

test('без сети экраны те же: лапы, фоны таймера, картинки выбора и шрифты на месте, переписка и «Не могу начать» открываются', async ({ browser }) => {
  test.setTimeout(120_000)
  await phone(browser, async (page, ctx) => {
    await expect.poll(async () => (await stored(page)).filter((u) => u.includes(LAST) || /\/app\/(?:chat|stuck)$/.test(u)).length, { timeout: 40_000 }).toBe(3)
    const have = new Set(await stored(page))
    const missing = new Set<string>()
    const ask = (url: string, lost: boolean) => {
      const u = new URL(url)
      // предзагрузку соседних страниц, счётчик посещений и сам ролик ночного неба (под ним та же картинка) без сети не ждём
      if (!u.protocol.startsWith('http') || /^\/(?:api|_vercel)\/|night-\w+\.(?:mp4|webm)$/.test(u.pathname) || u.searchParams.has('_rsc')) return
      // своя статика обязана лежать у воркера, а не случайно найтись в обычном кэше браузера: оттуда телефон её выбрасывает
      const ours = u.pathname.startsWith('/_next/static/') || u.searchParams.has('v')
      if (lost || (ours && !have.has(url))) missing.add(`${new URL(page.url()).pathname}: ${u.pathname}`)
    }
    await ctx.setOffline(true)
    page.on('request', (r) => ask(r.url(), false))
    page.on('requestfailed', (r) => ask(r.url(), true))
    await crumble(page, 'Помыть посуду')
    await page.waitForTimeout(1000)
    for (const scene of ['night', 'glade', 'rain', 'roof', 'cloud', 'train', 'snow', 'calm']) {
      await page.evaluate((s) => {
        localStorage.setItem('naparnik:focusScene', s)
        for (const k of ['activeSession', 'focusPlan']) localStorage.removeItem(`naparnik:${k}`)
      }, scene)
      await page.goto('/app/session')
      await page.getByRole('textbox', { name: 'Первый шаг' }).fill('Открыть файл')
      await page.getByRole('button', { name: /^Начали/ }).click()
      await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
      await expect.poll(() => drawn(page, '[data-day-scene] img, .calm-cat img', 1), { message: scene }).toBe(true)
    }
    await page.getByRole('button', { name: /^Фон/ }).click()
    await expect.poll(() => drawn(page, '[role="radiogroup"] img', 7), { timeout: 10_000 }).toBe(true)
    await page.goto('/app/chat')
    await expect(page.getByRole('textbox', { name: 'Сообщение напарнику' })).toBeVisible({ timeout: 10_000 })
    await page.goto('/app/stuck')
    await expect(page).toHaveURL(/\/app\/stuck/)
    await page.waitForTimeout(800)
    expect([...missing]).toEqual([])
    // после обновления сайта сохранённая страница ещё просит прежний рисунок, а на телефоне уже новый: приходит он, а не пустое место
    expect(await page.evaluate(() => fetch('/mascot/reveal/paw.webp?v=0000000000').then((r) => r.ok, () => false))).toBe(true)
  })
})

/**
 * Часы страницы стоят (02.01): прошло три секунды и ни мигом больше, срок в восемь не наступит никогда. Раньше считали
 * настоящие секунды, и на медленной машине GitHub в них входили нажатие, загрузка базы и полено: 8,3 вместо 7,5
 */
test('сервер молчит: план из базы приходит через три секунды, а не через восемь, и он тот же', async ({ page }) => {
  await seedStarts(page, 5)
  const server = (await online(page, '/api/breakdown', { task: 'Помыть кофемашину' })) as Plan
  await page.route('**/api/**', () => new Promise(() => {}))
  // базы на телефоне ещё нет: иначе он ответит первым и сервер не спросит вовсе
  await page.addInitScript((file) => {
    const match = caches.match.bind(caches)
    caches.match = (ask, opts) => (String(ask instanceof Request ? ask.url : ask).includes(file) ? Promise.resolve(undefined) : match(ask, opts))
  }, FILE)
  await page.clock.install()
  await page.goto('/app/session')
  await page.getByRole('textbox', { name: 'Первый шаг' }).fill('Помыть кофемашину')
  const ours = (r: { url: () => string }) => r.url().endsWith('/api/breakdown')
  const asked = page.waitForRequest(ours)
  // телефон ответил — запрос к серверу снят, срок тут ни при чём
  const dropped = page.waitForEvent('requestfailed', { predicate: ours })
  await page.getByRole('button', { name: 'Раздробить' }).click()
  await asked
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 3000)
  await dropped
  await page.clock.resume()
  await expect(page.getByRole('button', { name: 'Ещё мельче' })).toBeVisible({ timeout: 15_000 })
  expect((await shown(page))?.steps).toEqual(server.steps)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('Telegram на iPhone: сервис-воркера нет, файл ждёт в кэше браузера и без сети отвечает', async ({ browser }) => {
  test.setTimeout(60_000)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await ctx.addInitScript(() => {
    delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker
  })
  const page = await ctx.newPage()
  await seedStarts(page, 5)
  const got = page.waitForEvent('requestfinished', { predicate: (r) => r.url().includes(FILE), timeout: 40_000 })
  await page.goto('/app/session')
  expect(await page.evaluate(() => 'serviceWorker' in navigator)).toBe(false)
  await got
  const server = (await online(page, '/api/breakdown', { task: 'Помыть кофемашину' })) as Plan
  await ctx.setOffline(true)
  await page.getByRole('textbox', { name: 'Первый шаг' }).fill('Помыть кофемашину')
  await page.getByRole('button', { name: 'Раздробить' }).click()
  await expect(page.getByRole('button', { name: 'Ещё мельче' })).toBeVisible({ timeout: 20_000 })
  expect((await shown(page))?.steps).toEqual(server.steps)
  await ctx.close()
})

test('новая версия базы: старая уходит, только когда новая уже на телефоне; старая страница получает новую', async ({ browser }) => {
  test.setTimeout(60_000)
  await phone(browser, async (page) => {
    const keys = () => page.evaluate(async (f) => (await (await caches.open('naparnik-static-v1')).keys()).map((r) => r.url).filter((u) => u.includes(f)), FILE)
    const [mine] = await keys()
    expect(mine).toMatch(/\?v=[0-9a-f]{10}$/)
    // на телефоне лежит прошлая версия, а этой ещё нет
    await page.evaluate(async (url) => {
      const c = await caches.open('naparnik-static-v1')
      await c.put(url.replace(/v=.*/, 'v=old'), (await c.match(url))!)
      await c.delete(url)
    }, mine)
    // пока новая не приехала, страница обходится прежней
    expect(await page.evaluate(async (url) => (await fetch(url)).ok, mine)).toBe(true)
    await page.reload()
    await expect.poll(keys, { timeout: 40_000 }).toEqual([mine])
  })
})
