import { expect, test, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

// Плавность на слабых телефонах (14.11): то, что двигается постоянно, должна двигать видеокарта, а не главный поток.
// Каждый тест здесь падает на сборке до 14.11.

test('существо у костра дышит целым <svg> (его ведёт видеокарта), а не узлом внутри SVG', async ({ page }) => {
  await page.goto('/app/world')
  await page.waitForTimeout(500)
  const tags = await page.evaluate(() =>
    document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'creature-breathe').map((a) => (a.effect as KeyframeEffect).target?.localName),
  )
  expect(tags.length).toBeGreaterThan(0)
  for (const t of tags) expect(t).toBe('svg')
})

test('Фокус: свечение дуги — фильтр её <svg>, а не <circle>, который перерисовывается каждый кадр', async ({ page }) => {
  // кольцо и дуга — на ночной сцене; днём остаток показывает полоска (e2e/focus-day.spec.ts)
  await page.addInitScript(() => localStorage.setItem('naparnik:focusScene', 'night'))
  await page.goto('/app/session?step=' + encodeURIComponent('Открыть тетрадь'))
  await page.getByRole('button', { name: /Начали/ }).click()
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
  const r = await page.evaluate(() => {
    const arc = document.querySelector('svg.focus-ring-arc') as SVGSVGElement | null
    const circle = arc?.querySelector('circle')
    return { svg: arc ? getComputedStyle(arc).filter : null, circle: circle ? getComputedStyle(circle).filter : null }
  })
  expect(r.svg).toContain('drop-shadow')
  expect(r.circle).toBe('none')
})

test('Дом: нижнее меню без размытия поверх видео; на Мире размытие на месте', async ({ page }) => {
  const blur = () => page.evaluate(() => getComputedStyle(document.querySelector('nav[aria-label="Основная навигация"]')!).backdropFilter)
  await page.goto('/app')
  await expect(page.getByText('Какое дело сейчас висит?')).toBeVisible()
  // метку Дома ставит код страницы: сразу после HTML, до оживления, размытие ещё есть — смотрим установившийся вид
  await expect.poll(blur).toBe('none')
  await page.goto('/app/world')
  await page.waitForTimeout(300)
  expect(await blur()).toContain('blur')
})

test('слои кота качаются один раз и раскодируются вне главного потока (fetch → ImageBitmap)', async ({ page }) => {
  const hits = new Map<string, string[]>()
  page.on('request', (r) => {
    const u = r.url()
    if (u.includes('/mascot/doll/') && u.includes('.webp')) hits.set(u, [...(hits.get(u) ?? []), r.resourceType()])
  })
  await page.goto('/app')
  await page.locator('[data-cat-ready]').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  expect(hits.size).toBeGreaterThan(5)
  for (const [u, types] of hits) {
    expect(types.length, u).toBe(1)
    // предзагрузка Дома (as fetch) Playwright помечает как «other»; главное — не <img> (тот раскодировал в главном потоке)
    expect(['fetch', 'other'], u).toContain(types[0])
  }
})

/**
 * Правила движка Safari — это iPhone и мини-апп Telegram (31.12). Видеокарта двигает только целый слой: HTML-элемент или
 * внешний <svg>. Движение ВНУТРИ рисунка перерисовывает весь рисунок на каждом кадре, а живое размытие считается заново
 * на каждом кадре, где под ним или над ним что-то шевельнулось. «Мир» из-за этого рисовал 1 кадр в секунду, стало 30.
 */
/** Человек, который с нами давно: полярное сияние, шестьдесят находок, полные «Дела» и переписка. На пустой памяти лагов не видно */
async function seedOld(page: Page) {
  await seedStarts(page, 14)
  await page.addInitScript(() => {
    if (localStorage.getItem('naparnik:finds')) return
    const set = (k: string, v: unknown) => localStorage.setItem('naparnik:' + k, JSON.stringify(v)), now = Date.now(), day = 864e5
    const keys = ['aurora', 'whale', 'firefly', 'bird', 'mushrooms', 'flowers', 'stone', 'bush']
    set('finds', Array.from({ length: 60 }, (_, i) => ({ key: keys[i % 8], name: 'Находка', rarity: i % 8 < 2 ? 'rare' : 'common', seed: i * 37, date: '2026-11-01', startId: 'f' + i })))
    set('deals', Array.from({ length: 24 }, (_, i) => ({ id: 'd' + i, title: 'Дело ' + i, createdAt: now - i * day, steps: Array.from({ length: 4 }, (_, j) => ({ text: `Шаг ${i}-${j}`, minutes: 5, ...(i > 15 || j < i % 4 ? { doneAt: now - i * day } : {}) })) })))
    set('chat', Array.from({ length: 24 }, (_, i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: 'Реплика номер ' + i }] })))
    set('cards', Array.from({ length: 4 }, (_, i) => ({ id: 'c' + i, at: now - i * day, win: 'разобрал стол', next: 'ящик', insight: 'утром легче' })))
    set('cookies', '1')
  })
}

const CALM = ['/app', '/app/chat', '/app/world', '/app/deals', '/app/stuck', '/app/session?step=' + encodeURIComponent('Открыть тетрадь'), '/?intro=1']
for (const path of CALM) {
  test(`в покое на ${path.split('?step')[0]} двигаются только целые слои, и ни один не размывается на ходу`, async ({ page }) => {
    await seedOld(page)
    await page.goto(path)
    await page.waitForLoadState('load')
    await page.waitForTimeout(1500)
    const bad = await page.evaluate(() => {
      const out: string[] = []
      const name = (e: Element) => `<${e.localName} class="${(e.getAttribute('class') ?? '').slice(0, 60)}">`
      const seen = (e: Element) => e.getClientRects().length > 0
      for (const a of document.getAnimations()) {
        const effect = a.effect as KeyframeEffect, el = effect.target
        // только вечное движение: разовые появления и отклик на касание заканчиваются сами
        if (!el || a.playState !== 'running' || effect.getTiming().iterations !== Infinity || !seen(el)) continue
        const inside = el instanceof SVGElement && !!el.ownerSVGElement
        if (inside) out.push('движется внутри рисунка: ' + name(el))
        for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
          const c = getComputedStyle(e)
          if (c.filter !== 'none') out.push(`на ходу пересчитывается фильтр ${c.filter.slice(0, 40)}: ${name(e)} из-за ${name(el)}`)
        }
        // вечное вращение без своей рамки: Safari не знает, докуда оно дотянется, и делает отдельным слоем ВСЁ, что стоит после
        if (effect.getKeyframes().some((k) => /rotate/.test(String(k.transform ?? '') + String(k.rotate ?? '')))) {
          let e: Element | null = effect.pseudoElement ? el : el.parentElement // ::before крутится внутри самого элемента
          while (e && e !== document.body && getComputedStyle(e).overflow === 'visible') e = e.parentElement
          const box = e && e !== document.body ? e.getBoundingClientRect() : null
          if (!box || box.width * box.height > 120 * 120) out.push('вращается без своей рамки с обрезкой: ' + name(el))
        }
      }
      return [...new Set(out)]
    })
    expect(bad).toEqual([])
    // Отыграло — отпустило. Анимация, которая держит последний кадр (fill: forwards, both), держит и живой слой видеокарты,
    // пока открыт экран: в «Делах» таких было 53, в переписке 80. Конец равен обычному виду — значит, backwards
    await expect
      .poll(() => page.evaluate(() => [...new Set(document.getAnimations().filter((a) => a.playState === 'finished').map((a) => (a as CSSAnimation).animationName ?? 'анимация из кода'))]), { timeout: 8000 })
      .toEqual([])
  })
}

/**
 * Страницы собираются один раз, а открывают их в любой день и в любом часовом поясе. Дата, попавшая в готовую разметку,
 * не совпадает с настоящей, и React молча рисует ВЕСЬ экран заново: «Дела» так открывались вдвое дольше (31.12).
 */
test('через несколько дней после сборки экраны не рисуются дважды', async ({ browser, baseURL }) => {
  test.setTimeout(60_000)
  const bad: string[] = []
  await Promise.all([['Europe/Moscow', '21:30:00Z'], ['Asia/Vladivostok', '03:00:00Z']].map(async ([timezoneId, at]) => {
    const ctx = await browser.newContext({ baseURL, timezoneId, locale: 'ru-RU' }), page = await ctx.newPage()
    let now = ''
    page.on('pageerror', (e) => bad.push(`${now} ${timezoneId}: ${e.message.slice(0, 80)}`))
    await page.clock.install({ time: new Date(new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 11) + at) })
    await page.clock.resume()
    await seedOld(page)
    for (now of ['/app', '/app/session', '/app/deals', '/app/world', '/app/chat', '/app/stuck', '/app/start', '/?intro=1']) {
      await page.goto(now)
      await page.waitForTimeout(700)
    }
    await ctx.close()
  }))
  expect(bad).toEqual([])
})

test('под репликами кота, полем переписки и островом фон не размывается: он там всё равно закрыт', async ({ page }) => {
  await seedStarts(page, 14)
  const blur = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backdropFilter)
  await page.goto('/app/chat')
  await page.locator('.chat-input-dock').waitFor()
  expect(await blur('.chat-input-dock')).toBe('none')
  expect(await blur('.chat-bubble-cat')).toBe('none')
  await page.goto('/app/world')
  expect(await blur('button:has([role="img"][aria-label^="Остров"])')).toBe('none')
})

test('дуга таймера рисуется по шагам, пока её сдвиг меньше пикселя, и плавно, когда он виден', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('naparnik:focusScene', 'night'))
  await page.clock.install()
  // плавный ход длится около секунды: его записывает сама страница — опрос на занятой машине приходил уже после (02.01)
  await page.addInitScript(() => {
    const w = window as unknown as { __pace: string[] }
    w.__pace = []
    new MutationObserver(() => {
      const arc = document.querySelector('svg.focus-ring-arc circle')
      const now = arc && getComputedStyle(arc).transitionTimingFunction
      if (now && now !== w.__pace.at(-1)) w.__pace.push(now)
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  })
  const paces = () => page.evaluate(() => (window as unknown as { __pace: string[] }).__pace.join(' → '))
  await page.goto('/app/session?d=25&step=' + encodeURIComponent('Открыть тетрадь'))
  await page.getByRole('button', { name: /Начали/ }).click()
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
  await expect.poll(paces).toMatch(/steps\(\d+[^→]*$/)
  // телефон лежал с погашенным экраном: дуга сдвигается сразу на десять минут — это видно
  const before = (await paces()).length
  await page.clock.fastForward('10:00')
  await expect.poll(async () => (await paces()).slice(before)).toMatch(/linear.*steps[^→]*$/)
  const again = (await paces()).length
  await page.getByRole('button', { name: 'Добавить пять минут' }).click()
  await expect.poll(async () => (await paces()).slice(again)).toMatch(/linear/)
})

test('кот печатает, не перерисовывая ноутбук: лапы и свет экрана — отдельные слои', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('naparnik:focusScene', 'night'))
  await page.goto('/app/session?d=25&step=' + encodeURIComponent('Открыть тетрадь'))
  await page.getByRole('button', { name: /Начали/ }).click()
  const paw = page.locator('[data-prop="paw-l"]')
  await expect(paw).toBeAttached({ timeout: 10_000 })
  // за 10 секунд кот хоть раз печатает: лапа поднимается своим transform, а у обёртки кота переменных больше нет
  await expect.poll(() => paw.evaluate((e: SVGElement) => e.style.transform), { timeout: 15_000, intervals: [40] }).toMatch(/translateY\(-\d/)
  expect(await page.locator('.focus-cat-host .cat-doll').evaluate((e: HTMLElement) => e.style.getPropertyValue('--paw-l'))).toBe('')
})
