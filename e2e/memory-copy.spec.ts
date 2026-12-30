import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/** Копия острова и дел файлом (29.12, №166): сменил телефон — и всё пропадало. Без сервера, без сети, без бота */
const save = (p: Page) => p.getByRole('button', { name: 'Сохранить копию' })
const back = (p: Page) => p.getByRole('button', { name: 'Вернуть из копии' })
const card = (p: Page) => p.getByRole('region', { name: 'Копия острова и дел' })
const get = <T>(p: Page, key: string) => p.evaluate((k) => JSON.parse(localStorage.getItem(`naparnik:${k}`) ?? 'null') as unknown, key) as Promise<T>

const STARTS = Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, date: `2026-12-${10 + i}`, startedAt: `2026-12-${10 + i}T10:00:00.000Z`, label: 'Диплом', fromPlan: false, minutes: 15 }))
const DEALS = [{ id: 'd1', title: 'Диплом', createdAt: 1, steps: [{ text: 'Открыть файл', done: true }, { text: 'Написать абзац' }] }]

async function live(page: Page) {
  await page.addInitScript(
    ([starts, deals]) => {
      if (localStorage.getItem('naparnik:starts')) return
      localStorage.setItem('naparnik:starts', JSON.stringify(starts))
      localStorage.setItem('naparnik:deals', JSON.stringify(deals))
      localStorage.setItem('naparnik:tg', JSON.stringify({ token: 'секретный-жетон' }))
    },
    [STARTS, DEALS] as const,
  )
  await page.goto('/app/world')
}
async function copyOf(page: Page) {
  // имя — у самой ссылки: на машине без UTF-8 браузер сохраняет кириллицу как «download»
  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      document.body.dataset.file = this.download
      click.call(this)
    }
  })
  const file = page.waitForEvent('download')
  await save(page).click()
  await expect(page.locator('body')).toHaveAttribute('data-file', /^Напарник, копия \d+ \S+\.txt$/)
  return readFileSync((await (await file).path())!, 'utf8')
}
const give = async (page: Page, text: string) => {
  const picked = page.waitForEvent('filechooser')
  await back(page).click()
  await (await picked).setFiles({ name: 'Напарник, копия.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
}

test('старый телефон → файл → новый телефон без сети: остров и дела на месте', async ({ page, browser }) => {
  await live(page)
  const text = await copyOf(page)
  await expect(card(page).getByRole('status')).toContainText('в загрузках')
  expect(text).not.toContain('секретный-жетон')

  const phone = await browser.newContext()
  const fresh = await phone.newPage()
  await fresh.goto('/app/world')
  await expect(card(fresh)).toContainText('Остров остался на другом телефоне?')
  await expect(save(fresh)).toHaveCount(0)
  await phone.setOffline(true)
  await give(fresh, text)
  await expect(card(fresh).getByRole('status')).toHaveText('Всё на месте. Стартов: 14, дел: 1.')
  // остров перерисовался сам, без перезагрузки: дневник и число стартов — прежние
  await expect(fresh.getByText('Всего стартов: 14')).toBeVisible()
  await expect(save(fresh)).toBeVisible()
  expect(await get(fresh, 'deals')).toEqual(DEALS)
  // вернул ещё раз — ничего не удвоилось
  await give(fresh, text)
  await expect(card(fresh).getByRole('status')).toHaveText('Тут уже всё это есть. Ничего не потерялось.')
  expect(await get<unknown[]>(fresh, 'starts')).toHaveLength(14)
  await phone.setOffline(false)
  await fresh.goto('/app/deals')
  await expect(fresh.getByText('Диплом')).toBeVisible()
  await phone.close()
})

test('не тот файл и оборванный файл: кот называет причину, на телефоне всё как было', async ({ page }) => {
  await live(page)
  const text = await copyOf(page)
  const before = await page.evaluate(() => JSON.stringify(localStorage))
  await give(page, 'Список покупок: хлеб')
  await expect(card(page).getByRole('status')).toContainText('Это не похоже на мою копию')
  await give(page, text.slice(0, -30))
  await expect(card(page).getByRole('status')).toContainText('Файл пришёл не целиком')
  await give(page, '')
  await expect(card(page).getByRole('status')).toContainText('Файл пришёл не целиком')
  const after = (await page.evaluate(() => JSON.parse(JSON.stringify(localStorage)) as Record<string, string>))
  for (const [k, v] of Object.entries(JSON.parse(before) as Record<string, string>)) expect(after[k], k).toBe(v)
})

test('на телефоне копия уходит через «Поделиться»; закрыл окно — кот молчит', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: string[]; __cancel?: boolean }
    w.__shared = []
    navigator.canShare = () => true
    navigator.share = async (d) => {
      if (w.__cancel) throw new DOMException('нет', 'AbortError')
      w.__shared.push(d!.files![0].name)
    }
  })
  await live(page)
  await page.evaluate(() => ((window as unknown as { __cancel: boolean }).__cancel = true))
  await save(page).click()
  await page.waitForTimeout(300)
  await expect(card(page).getByRole('status')).toHaveCount(0)
  await page.evaluate(() => ((window as unknown as { __cancel: boolean }).__cancel = false))
  await save(page).click()
  await expect(card(page).getByRole('status')).toContainText('Держи её там, где не потеряется')
  expect(await page.evaluate(() => (window as unknown as { __shared: string[] }).__shared)).toEqual([expect.stringMatching(/^Напарник, копия/)])
})

test('после первой сессии: «Файлом на телефон» и правда отдаёт файл', async ({ page }) => {
  await page.addInitScript((s) => {
    localStorage.setItem('naparnik:starts', JSON.stringify([s]))
    localStorage.setItem('naparnik:onboarding', JSON.stringify({ sphere: 'study', firstStep: 'Открыть файл' }))
  }, STARTS[0])
  await page.goto('/app/start/after')
  await page.getByRole('radio', { name: 'Нормально' }).click()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.getByRole('radio', { name: 'Файлом на телефон' }).click()
  await expect(page.getByText('Сохраню остров файлом.')).toBeVisible()
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Дальше' }).click()
  expect(readFileSync((await (await file).path())!, 'utf8')).toContain('Открыть файл')
  await expect(page.getByText('Когда завтра посидим 2 минуты?')).toBeVisible()
})

test('карточка копии целиком над меню на маленьком экране, кнопки не меньше 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await live(page)
  await card(page).scrollIntoViewIfNeeded()
  for (const b of [save(page), back(page)]) {
    const box = (await b.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  }
  await back(page).click({ trial: true })
})
