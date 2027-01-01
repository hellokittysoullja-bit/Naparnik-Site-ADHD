import { expect, test, type Page } from '@playwright/test'
import { collectErrors, seedStarts } from './helpers'

// Вкладки собраны заранее и открываются следующим кадром после касания (01.01, components/tabs.tsx)

const nav = (page: Page, href: string) => page.locator(`nav a[href="${href}"]`)
/** соседние вкладки собираются, когда экран затих */
const settled = (page: Page) => page.waitForTimeout(2600)
const deals = (...titles: string[]) => titles.map((title, i) => ({ id: `d${title}`, title, createdAt: 1_790_000_000_000 - i, steps: [{ text: `Открыть: ${title}` }, { text: 'Сделать' }] }))

test('подсветка вкладки отвечает на касание, а не на готовый экран; палец уехал — возвращается', async ({ page }) => {
  await page.goto('/app')
  await settled(page)
  const box = (await nav(page, '/app/world').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(nav(page, '/app/world')).toHaveClass(/text-primary/, { timeout: 500 })
  await expect(nav(page, '/app')).not.toHaveClass(/text-primary/)
  await expect(page).toHaveURL(/\/app$/)
  await page.mouse.move(box.x, box.y - 200)
  await page.mouse.up()
  await expect(nav(page, '/app')).toHaveClass(/text-primary/)
  await expect(nav(page, '/app/world')).not.toHaveClass(/text-primary/)
})

test('заготовка — не на странице: ни второго экрана, ни повторяющихся id; новый экран появляется без пустого кадра', async ({ page }) => {
  await seedStarts(page, 30)
  await page.addInitScript((list) => localStorage.setItem('naparnik:deals', JSON.stringify(list)), deals('Сдать курсовую', 'Помыть посуду'))
  await page.goto('/app')
  await settled(page)
  const twice = () => page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id)
    return { mains: document.querySelectorAll('main').length, ids: ids.filter((id, i) => ids.indexOf(id) !== i), deals: document.body.textContent!.includes('Сдать курсовую') }
  })
  expect(await twice()).toEqual({ mains: 1, ids: [], deals: false })
  // каждый кадр после касания: либо прежний экран, либо новый — но не пустота
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { __seen: string[] }).__seen = [])
    const look = () => {
      const mains = [...document.querySelectorAll('main')].filter((m) => m.getClientRects().length)
      seen.push(`${mains.length} ${mains[0]?.textContent?.includes('Сдать курсовую') ? 'дела' : 'дом'}`)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await nav(page, '/app/deals').click()
  await expect(page.getByText('Сдать курсовую')).toBeVisible()
  await page.waitForTimeout(300)
  const seen = [...new Set(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen))]
  expect(seen).toEqual(['1 дом', '1 дела'])
  expect((await twice()).ids).toEqual([])
})

test('адрес, название страницы, «назад», «вперёд» и обновление — как у обычных страниц', async ({ page }) => {
  const errors = collectErrors(page)
  await seedStarts(page, 9)
  await page.goto('/app')
  await settled(page)
  const at = async (path: string, title: string, sign: ReturnType<Page['locator']>) => {
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page).toHaveTitle(`${title} — Напарник`)
    await expect(sign).toBeVisible()
    await expect(nav(page, path)).toHaveAttribute('aria-current', 'page')
  }
  const home = page.getByText('Какое дело сейчас висит?'), list = page.getByText('Вывали всё, что в голове'), world = page.getByRole('img', { name: /остров/i }).first(), focus = page.getByRole('button', { name: /Начали/ })
  await at('/app', 'Дом', home)
  await nav(page, '/app/deals').click()
  await at('/app/deals', 'Дела', list)
  await nav(page, '/app/world').click()
  await at('/app/world', 'Мир', world)
  await page.goBack()
  await at('/app/deals', 'Дела', list)
  await page.goBack()
  await at('/app', 'Дом', home)
  await page.goForward()
  await at('/app/deals', 'Дела', list)
  await nav(page, '/app/session').click()
  await at('/app/session', 'Фокус', focus)
  await page.reload()
  await at('/app/session', 'Фокус', focus)
  await page.goBack()
  await at('/app/deals', 'Дела', list)
  // переписка — тоже заготовка, хоть её и нет в меню
  await nav(page, '/app').click()
  await at('/app', 'Дом', home)
  await page.getByRole('link', { name: /Поговорить с котом/ }).click()
  await expect(page).toHaveURL(/\/app\/chat$/)
  await expect(page).toHaveTitle('Разговор с котом — Напарник')
  await nav(page, '/app/world').click()
  await at('/app/world', 'Мир', world)
  await page.goBack()
  await expect(page).toHaveURL(/\/app\/chat$/)
  await expect(page).toHaveTitle('Разговор с котом — Напарник')
  await expect(page.getByRole('textbox')).toBeVisible()
  expect(errors).toEqual([])
})

test('«назад» сразу после касания: на экране то, что в адресе, даже если роутер о касании узнать не успел', async ({ page }) => {
  await seedStarts(page, 9)
  await page.goto('/app')
  await settled(page)
  const home = page.getByText('Какое дело сейчас висит?'), list = page.getByText('Вывали всё, что в голове')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  for (let i = 0; i < 3; i++) {
    await nav(page, '/app/deals').click()
    await page.waitForURL('**/app/deals')
    await page.goBack()
    await expect(page).toHaveURL(/\/app$/)
    await expect(home).toBeVisible()
    await expect(list).toHaveCount(0)
    await expect(page).toHaveTitle('Дом — Напарник')
    await expect(nav(page, '/app')).toHaveAttribute('aria-current', 'page')
  }
})

test('экран показывает то, что в памяти сейчас, даже если заготовка собрана раньше', async ({ page }) => {
  await page.addInitScript((list) => localStorage.getItem('naparnik:deals') ?? localStorage.setItem('naparnik:deals', JSON.stringify(list)), deals('Старое дело'))
  await page.goto('/app')
  await settled(page)
  // память поменялась и сразу касание: собрать заново никто не успел (и события о записи не было — как из другой вкладки)
  await page.evaluate((list) => localStorage.setItem('naparnik:deals', JSON.stringify(list)), deals('Новое дело'))
  await nav(page, '/app/deals').click()
  await expect(page.getByText('Новое дело')).toBeVisible()
  await expect(page.getByText('Старое дело')).toHaveCount(0)
})

test('каждый заход — новый экран, а набранное в поле ждёт', async ({ page }) => {
  await page.addInitScript((list) => localStorage.setItem('naparnik:deals', JSON.stringify(list)), deals('Сдать курсовую'))
  await page.goto('/app/deals')
  await settled(page)
  await page.getByRole('textbox').first().fill('купить хлеб и позвонить')
  await page.getByText('Сдать курсовую').click()
  await expect(page.getByText('Открыть: Сдать курсовую')).toBeVisible()
  await nav(page, '/app').click()
  await expect(page.getByText('Какое дело сейчас висит?')).toBeVisible()
  await settled(page)
  await nav(page, '/app/deals').click()
  await expect(page.getByText('Сдать курсовую')).toBeVisible()
  await expect(page.getByRole('textbox').first()).toHaveValue('купить хлеб и позвонить')
  await expect(page.getByText('Открыть: Сдать курсовую')).toHaveCount(0)
})

test('экран после касания открыт с самого верха', async ({ page }) => {
  await seedStarts(page, 40)
  await page.goto('/app/world')
  await settled(page)
  await page.evaluate(() => document.querySelector('[data-app-scroll]')!.scrollTo(0, 500))
  await nav(page, '/app/deals').click()
  await expect(page.getByText('Вывали всё, что в голове')).toBeVisible()
  expect(await page.evaluate(() => document.querySelector('[data-app-scroll]')!.scrollTop)).toBe(0)
})
