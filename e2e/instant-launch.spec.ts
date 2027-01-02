import { createServer, request as ask, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * Мгновенный запуск (01.01, владелец: «запускаются очень быстро… даже с плохим интернетом»). Экран, который целиком лежит на телефоне,
 * открывается с телефона, не дожидаясь сети; новая версия сайта приезжает следом (public/sw.js, lib/new-version.ts). В Telegram на iPhone
 * воркера нет — там то же делает кэш браузера (lib/kept-pages.ts). Сервер здесь подставной: его можно заставить молчать и обновить
 */
// Без записи (02.01): снимки страницы для неё браузер считает касанием человека, а тронутую страницу сайт сам не меняет (calm в
// lib/new-version.ts). С записью «новая версия — сама» не сбывалась бы никогда, а «страницу не трогаем» — сбывалось бы всегда
test.use({ trace: 'off' })

type Net = 'ok' | 'silent'
type Site = { url: string; net: (n: Net) => void; update: () => void; lose: (part: string) => void; asked: string[]; context: BrowserContext }

async function site(browser: Browser, to: URL, run: (page: Page, s: Site) => Promise<void>, { worker = true, home = '' } = {}) {
  let now: Net = 'ok'
  let version = 1
  let lost = ''
  const asked: string[] = []
  const server: Server = createServer((req, res) => {
    const url = req.url ?? '/'
    asked.push(url)
    if (now === 'silent') return // соединение принято, ответа не будет
    if (lost && url.includes(lost)) return void res.writeHead(404, { 'content-type': 'text/plain' }).end('нет такого файла')
    const headers = { ...req.headers, 'accept-encoding': 'identity', 'if-none-match': '' }
    const back = ask({ host: to.hostname, port: to.port, path: url, method: req.method, headers }, (r) => {
      const out = { ...r.headers }
      if (!/text\/html/.test(out['content-type'] ?? '')) return void (res.writeHead(r.statusCode ?? 500, out), r.pipe(res))
      const parts: Buffer[] = []
      r.on('data', (b: Buffer) => parts.push(b)).on('end', () => {
        delete out['content-length']
        delete out['transfer-encoding']
        delete out.etag
        res.writeHead(r.statusCode ?? 500, out).end(Buffer.concat(parts).toString('utf8').replace('</head>', `<meta name="сборка" content="${version}"></head>`))
      })
    })
    back.on('error', () => res.destroy())
    req.pipe(back)
  })
  await new Promise<void>((go) => server.listen(0, '127.0.0.1', go))
  const url = `http://localhost:${(server.address() as AddressInfo).port}`
  const context = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  if (!worker) await context.addInitScript(() => delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker)
  // какие версии открывались по очереди. Записывает сама страница: вопросы теста к странице браузер считает касанием человека,
  // а тронутую страницу сайт сам не меняет
  await context.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => sessionStorage.setItem('сборки', (sessionStorage.getItem('сборки') ?? '') + (document.querySelector<HTMLMetaElement>('meta[name="сборка"]')?.content ?? '?'))),
  )
  if (home) await context.addCookies([{ name: 'naparnik_home', value: home, url }])
  try {
    const page = await context.newPage()
    await seedStarts(page, 5)
    await run(page, { url, net: (n) => (now = n), update: () => void version++, lose: (part) => (lost = part), asked, context })
  } finally {
    now = 'ok'
    server.closeAllConnections()
    await context.close()
    server.close()
  }
}

const button = (page: Page) => page.getByRole('link', { name: 'Разломать на шаг' })
const builds = (page: Page) => page.evaluate(() => sessionStorage.getItem('сборки'))
/** экраны целиком на телефоне: страница с кодом и всем, что он подгрузит */
const whole = (page: Page, paths: string[]) =>
  expect
    .poll(() => page.evaluate(async (all) => (await Promise.all(all.map(async (p) => (await (await caches.open('naparnik-pages-v1')).match(p))?.headers.has('x-naparnik-whole-3')))).every(Boolean), paths), { timeout: 30_000 })
    .toBe(true)

test.describe('экран открывается с телефона', () => {
  test.beforeEach(() => test.setTimeout(60_000))

  test('сеть молчит: Дом, «Дела» и главная открываются сразу, а не через четыре секунды', async ({ browser, baseURL }) => {
    await site(browser, new URL(baseURL!), async (page, { url, net }) => {
      await page.goto(`${url}/app`)
      await whole(page, ['/app', '/app/deals'])
      await page.goto(`${url}/app`) // воркер уже держит страницу и знает, что человек «свой»
      await page.waitForTimeout(500)
      net('silent')
      for (const [path, ready] of [
        ['/app', button(page)],
        ['/app/deals', page.locator('#dump')],
        ['/', button(page)],
      ] as const) {
        const from = Date.now()
        await page.goto(url + path, { waitUntil: 'commit' })
        await expect(ready).toBeVisible({ timeout: 3000 })
        expect(Date.now() - from, path).toBeLessThan(3000)
      }
    })
  })

  test('сайт обновился: прежняя версия сразу, новая — сама, пока человек ничего не нажал, и один раз', async ({ browser, baseURL }) => {
    await site(browser, new URL(baseURL!), async (page, { url, update }) => {
      await page.goto(`${url}/app`)
      await whole(page, ['/app', '/app/deals'])
      update()
      await page.goto(`${url}/app`, { waitUntil: 'commit' })
      await page.waitForEvent('load') // прежняя, с телефона
      await page.waitForEvent('load', { timeout: 15_000 }) // новая
      expect(await builds(page)).toBe('112')
      await expect(button(page)).toBeVisible()
      // остальные экраны обновились вместе с ним
      await expect.poll(() => page.evaluate(async () => /content="2"/.test((await (await (await caches.open('naparnik-pages-v1')).match('/app/deals'))?.text()) ?? '')), { timeout: 15_000 }).toBe(true)
      // следующая версия в те же десять минут страницу не дёргает: откроется в следующий заход
      update()
      await page.goto(`${url}/app`, { waitUntil: 'commit' })
      await page.waitForTimeout(5000)
      expect(await builds(page)).toBe('1122')
      await page.goto(`${url}/app`)
      expect(await builds(page)).toBe('11223')
    })
  })

  test('человек уже пишет: страницу не трогаем, новая откроется в следующий заход', async ({ browser, baseURL }) => {
    await site(browser, new URL(baseURL!), async (page, { url, update }) => {
      await page.goto(`${url}/app/deals`)
      await whole(page, ['/app/deals', '/app/session'])
      update()
      await page.goto(`${url}/app/deals`, { waitUntil: 'commit' })
      await page.locator('#dump').click()
      await page.keyboard.type('помыть посуду', { delay: 30 })
      await page.waitForTimeout(5000)
      await expect(page.locator('#dump')).toHaveValue('помыть посуду')
      expect(await builds(page)).toBe('11')
      await page.goto(`${url}/app/deals`)
      expect(await builds(page)).toBe('112')
    })
  })

  test('идёт сессия: страницу не трогаем', async ({ browser, baseURL }) => {
    await site(browser, new URL(baseURL!), async (page, { url, update }) => {
      await page.goto(`${url}/app/session?step=${encodeURIComponent('Открыть файл')}`)
      await page.getByRole('button', { name: /^Начали/ }).click()
      await expect(page.getByRole('timer')).toBeVisible()
      await whole(page, ['/app/session'])
      update()
      await page.goto(`${url}/app/session`, { waitUntil: 'commit' })
      await page.waitForTimeout(5000)
      expect(await builds(page)).toBe('11')
      await expect(page.getByRole('timer')).toBeVisible()
    })
  })

  // 02.01, проверка перехода со старой версии: экраны, которые лежали на телефоне до обновления, ещё раз открывались старыми
  const LEFT: [string, Record<string, string>][] = [
    ['целая, с меткой прошлого воркера', { 'x-naparnik-whole': '1' }],
    ['целая, но собранная без листов', { 'x-naparnik-whole-2': '1' }],
    ['которую человек открывал сам', {}],
  ]
  for (const [kind, mark] of LEFT) {
    test(`на телефоне копия прошлой версии, ${kind}: после обновления экран сразу новый`, async ({ browser, baseURL }) => {
      await site(browser, new URL(baseURL!), async (page, { url, net }) => {
        await page.goto(`${url}/app`)
        await whole(page, ['/app', '/app/deals'])
        const plant = () =>
          page.evaluate(async (own) => {
            const pages = await caches.open('naparnik-pages-v1')
            const html = (await (await pages.match('/app/deals'))!.text()).replace('name="сборка" content="1"', 'name="сборка" content="прошлая"')
            await pages.put('/app/deals', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', date: new Date().toUTCString(), ...own } }))
          }, mark)
        // открыли этот экран первым
        await plant()
        await page.goto(`${url}/app/deals`, { waitUntil: 'commit' })
        await expect(page.locator('#dump')).toBeVisible()
        expect(await builds(page)).toBe('11')
        // открыли сначала Дом: воркер проверил и этот экран, целой стала новая страница, а не найденная
        await whole(page, ['/app/deals'])
        await plant()
        await page.goto(`${url}/app`)
        await whole(page, ['/app/deals'])
        await page.goto(`${url}/app/deals`, { waitUntil: 'commit' })
        await expect(page.locator('#dump')).toBeVisible()
        expect(await builds(page)).toBe('1111')
        // сети нет, а другой копии ещё не было: старый экран лучше ошибки браузера
        net('silent')
        await plant()
        await page.goto(`${url}/app/deals`, { waitUntil: 'commit' })
        await expect(page.locator('#dump')).toBeVisible({ timeout: 8000 })
        expect(await builds(page)).toBe('1111прошлая')
      })
    })
  }

  test('сайт переехал: копия уходит, следующий запуск идёт к серверу', async ({ browser, baseURL }) => {
    await site(browser, new URL(baseURL!), async (page, { url, asked, lose }) => {
      await page.goto(`${url}/app`)
      await whole(page, ['/app'])
      lose('/app')
      await page.goto(`${url}/app`, { waitUntil: 'commit' })
      await expect(button(page)).toBeVisible()
      await expect.poll(() => page.evaluate(async () => Boolean(await (await caches.open('naparnik-pages-v1')).match('/app'))), { timeout: 10_000 }).toBe(false)
      asked.length = 0
      await page.goto(`${url}/app`, { waitUntil: 'commit' }).catch(() => {})
      expect(asked).toContain('/app')
    })
  })
})

test.describe('Telegram на iPhone: воркера нет', () => {
  test.beforeEach(() => test.setTimeout(60_000))

  test('сеть молчит: главная и Дом открываются из кэша браузера', async ({ browser, baseURL }) => {
    await site(
      browser,
      new URL(baseURL!),
      async (page, { url, net, context }) => {
        await page.goto(`${url}/app`)
        await expect.poll(async () => (await context.cookies()).find((c) => c.name === 'naparnik_home')?.value).toBe('2')
        await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('np-kept') ?? '{}')).length), { timeout: 30_000 }).toBeGreaterThanOrEqual(7)
        net('silent')
        for (const path of ['/app', '/', '/app/deals']) {
          const from = Date.now()
          await page.goto(url + path, { waitUntil: 'commit' })
          await expect(path === '/app/deals' ? page.locator('#dump') : button(page)).toBeVisible({ timeout: 4000 })
          expect(Date.now() - from, path).toBeLessThan(4000)
        }
      },
      { worker: false, home: '2' },
    )
  })
})

test('кусок кода исчез вместе с прошлой версией: страница один раз открывается заново, а не молчит', async ({ browser, baseURL }) => {
  await site(browser, new URL(baseURL!), async (page, { url, asked }) => {
    await page.goto(`${url}/app`)
    await expect(button(page)).toBeVisible()
    asked.length = 0
    const again = page.waitForEvent('load', { timeout: 15_000 })
    await page.evaluate(() => {
      const s = document.createElement('script')
      s.src = '/_next/static/immutable/chunks/prezhnyaya-versiya.js'
      document.head.append(s)
    })
    await again
    await expect(button(page)).toBeVisible()
    // второй раз — уже нет: файла нет и у новой версии
    await page.evaluate(() => {
      ;(window as unknown as { same: number }).same = 1
      const s = document.createElement('script')
      s.src = '/_next/static/immutable/chunks/prezhnyaya-versiya.js'
      document.head.append(s)
    })
    await page.waitForTimeout(2500)
    expect(await page.evaluate(() => (window as unknown as { same?: number }).same)).toBe(1)
  })
})

test('полчаса на Доме, а сеть еле дышит: «Разломать на шаг» открывает Фокус, не дожидаясь сервера', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL: baseURL!, viewport: { width: 390, height: 844 }, locale: 'ru-RU', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.clock.install({ time: new Date('2027-01-01T12:00:00') })
  await page.goto('/app')
  await page.clock.resume()
  const go = page.getByRole('link', { name: /Разломать на шаг/ })
  await expect(go).toBeVisible()
  await page.waitForLoadState('networkidle') // соседние страницы уже приехали
  await page.clock.fastForward('30:00')
  await page.route(/_rsc=/, async (r) => {
    await new Promise((d) => setTimeout(d, 9000))
    await r.continue().catch(() => {})
  })
  await page.locator('textarea, input').first().fill('помыть посуду')
  await go.click()
  await expect(page).toHaveURL(/\/app\/session/, { timeout: 5000 })
  await ctx.close()
})
