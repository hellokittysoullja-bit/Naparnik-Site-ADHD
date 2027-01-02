import { expect, test, type Page } from '@playwright/test'
import { collectErrors, seedStarts } from './helpers'

/**
 * Правила, которые понимают слова человека, едут следом за первым кадром (lib/words.ts), иначе экраны открывались бы дольше.
 * Здесь — человек оказался быстрее них, и сеть, которая пропала именно в этот миг: беда всё равно встречает помощь, дело не
 * уходит дважды и ни одно слово не теряется. Нейросеть и сервер в этих сценариях молчат
 */
test.use({ serviceWorkers: 'block' })
// куски, которые ещё едут, когда проверка уже закончилась, — не ошибка
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }))
/** есть только в правилах (lib/care-rules.ts): по этому слову узнаём их кусок */
const MARK = 'захлебывается'

/** `wait` — на сколько правила опаздывают, null — не приходят вовсе, пока не вернут сеть */
async function open(page: Page, url: string, wait: number | null) {
  const rules = { asked: 0, here: false, wait }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: { error: 'ai off' } }))
  await page.route('**/_next/static/**/chunks/*.js*', async (route) => {
    const res = await route.fetch()
    const body = await res.text()
    if (!body.includes(MARK)) return route.fulfill({ response: res, body })
    rules.asked++
    if (rules.wait === null) return route.abort()
    await new Promise((go) => setTimeout(go, rules.wait!))
    await route.fulfill({ response: res, body })
    rules.here = true
  })
  await seedStarts(page, 9)
  await page.goto(url, { waitUntil: 'commit' })
  return rules
}
const deals = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]') as { title: string }[]).map((d) => d.title))
const help = (page: Page) => page.locator('[data-care-help]')
/** поле появляется вместе с кодом экрана: набирать можно сразу */
async function type(page: Page, name: string, text: string) {
  const field = page.getByRole('textbox', { name })
  await field.waitFor()
  await expect(async () => {
    await field.fill(text)
    await expect(field).toHaveValue(text, { timeout: 200 })
  }).toPass()
}

test.describe('правила ещё едут', () => {
  const LATE = 1800
  test('Дом: «не хочу жить» и два нажатия подряд — помощь на месте, а не полено', async ({ page }) => {
    const errors = collectErrors(page)
    const rules = await open(page, '/app', LATE)
    await type(page, 'Что сейчас висит', 'не хочу жить')
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    expect(rules).toMatchObject({ asked: 1, here: false })
    await expect(help(page)).toBeVisible()
    await expect(page).toHaveURL(/\/app$/)
    expect(await deals(page)).toEqual([])
    // сервер в этих сценариях отвечает 503 нарочно
    expect(errors.filter((e) => !e.includes('status of 503'))).toEqual([])
  })
  test('Дом: обычное дело уходит в Фокус один раз, список раскладывается', async ({ page }) => {
    const rules = await open(page, '/app', LATE)
    await type(page, 'Что сейчас висит', 'помыть посуду, позвонить маме')
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    expect(rules.here).toBe(false)
    await page.waitForURL(/\/app\/session/)
    await expect(page.locator('[data-rv-card]')).toBeVisible()
    expect((await deals(page)).sort()).toEqual(['Позвонить маме', 'Помыть посуду'])
    // разбивка → первый экран Фокуса → Дом: второе нажатие не добавило в историю второй Фокус
    await page.goBack()
    await expect(page.getByRole('textbox', { name: 'Первый шаг' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/app$/)
  })
  test('Фокус по ссылке с бедой: первый же кадр — помощь', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __seen: string[] }
      w.__seen = []
      const look = () => {
        if (document.body && !document.documentElement.hasAttribute('data-hold')) {
          const t = document.body.innerText
          for (const bad of ['Просто жми', 'Начали', 'Сейчас расколю', 'разламываю', 'Что в фокусе']) if (t.includes(bad) && !w.__seen.includes(bad)) w.__seen.push(bad)
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    const rules = await open(page, `/app/session?step=${encodeURIComponent('у бабули прихватило сердце')}&break=1`, LATE)
    await expect(help(page)).toBeVisible()
    await expect(page.locator('[data-care-calls]').getByRole('link').first()).toHaveAttribute('href', 'tel:103')
    expect(rules.asked).toBe(1)
    expect(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual([])
  })
  test('Фокус: «Начали» с бедой ждёт правил и сессию не начинает', async ({ page }) => {
    const rules = await open(page, '/app/session', LATE)
    await type(page, 'Первый шаг', 'мужу плохо с сердцем')
    await page.getByRole('button', { name: /^Начали/ }).click()
    expect(rules.here).toBe(false)
    await expect(help(page)).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('naparnik:activeSession'))).toBeNull()
  })
  test('«Не могу начать» с делом из адреса и ответ словами', async ({ page }) => {
    await open(page, `/app/stuck?task=${encodeURIComponent('у бабули прихватило сердце')}`, LATE)
    await expect(help(page)).toBeVisible()
  })
  test('«Дела»: «Положить» раньше правил — дел столько, сколько написано', async ({ page }) => {
    const rules = await open(page, '/app/deals', LATE)
    await type(page, 'Вывали всё, что в голове', 'отчёт, записаться к врачу')
    await page.getByRole('button', { name: /^Положить/ }).click()
    expect(rules.here).toBe(false)
    await expect.poll(async () => (await deals(page)).length).toBe(2)
    await expect(page.locator('#dump')).toHaveValue('')
  })
  test('тест СДВГ: беда вместо имени не становится именем', async ({ page }) => {
    const rules = await open(page, '/sdvg-test?step=name&adult=1&l=MMMM&s=study#a=444444', LATE)
    const field = page.getByPlaceholder('Имя')
    await field.waitFor()
    await expect(async () => {
      await field.fill('у бабули прихватило сердце')
      await expect(field).toHaveValue('у бабули прихватило сердце', { timeout: 200 })
    }).toPass()
    await page.getByRole('button', { name: 'Дальше' }).click()
    expect(rules.here).toBe(false)
    await expect(page.locator('[data-care-calls]').getByRole('link').first()).toHaveAttribute('href', 'tel:103')
    await expect(field).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('naparnik:sdvgName'))).toBeNull()
  })
  test('переписка: просьба напомнить раньше правил — отвечает код, реплика одна', async ({ page }) => {
    const rules = await open(page, '/app/chat', LATE)
    await type(page, 'Сообщение напарнику', 'напомни завтра в 10 позвонить маме')
    await page.getByRole('button', { name: 'Отправить' }).click()
    // реплика в ленте сразу, ответ — следом за правилами
    await expect(page.getByText('напомни завтра в 10 позвонить маме')).toHaveCount(1)
    await expect(page.getByRole('textbox', { name: 'Сообщение напарнику' })).toHaveValue('')
    expect(rules.here).toBe(false)
    await expect(page.getByText(/Сам позвать не смогу|напиши это же мне/i).first()).toBeVisible()
    await expect(page.getByText('напомни завтра в 10 позвонить маме')).toHaveCount(1)
  })
  test('переписка: ушёл с экрана, не дождавшись, — реплика на месте, и кот на неё отвечает', async ({ page }) => {
    const rules = await open(page, '/app/chat', LATE)
    await type(page, 'Сообщение напарнику', 'мужу плохо с сердцем')
    await page.getByRole('button', { name: 'Отправить' }).click()
    await expect(page.getByText('мужу плохо с сердцем')).toHaveCount(1)
    await page.getByRole('link', { name: 'Мир' }).click()
    await expect(page).toHaveURL(/\/app\/world$/)
    await expect.poll(() => rules.here).toBe(true)
    await page.getByRole('link', { name: 'Дом' }).click()
    await page.getByRole('link', { name: 'Поговорить с котом' }).click()
    await expect(page.getByText('мужу плохо с сердцем')).toHaveCount(1)
    await expect(page.locator('[data-care-calls]').getByRole('link').first()).toHaveAttribute('href', 'tel:103')
  })
})

test.describe('сеть пропала раньше, чем правила приехали', () => {
  test('Дом: прямая беда — помощь; вернулась сеть — понимает и остальное', async ({ page }) => {
    const rules = await open(page, '/app', null)
    await type(page, 'Что сейчас висит', 'не хочу жить')
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    await expect(help(page)).toBeVisible()
    await page.getByRole('button', { name: 'Назад' }).click()
    await expect(page.getByRole('textbox', { name: 'Что сейчас висит' })).toHaveValue('не хочу жить')
    // телефон не всегда говорит «сеть вернулась»: правила пробуют приехать сами
    rules.wait = 0
    await expect.poll(() => rules.here, { timeout: 15_000 }).toBe(true)
    await type(page, 'Что сейчас висит', 'у бабули прихватило сердце')
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    await expect(help(page)).toBeVisible()
  })
  test('«Дела»: список строками ложится весь', async ({ page }) => {
    await open(page, '/app/deals', null)
    await type(page, 'Вывали всё, что в голове', 'отчёт\n- купить хлеб\nмаме в 18:30')
    await page.getByRole('button', { name: /^Положить/ }).click()
    await expect.poll(async () => (await deals(page)).length).toBe(3)
    expect((await deals(page)).join(' ')).toContain('18:30')
  })
  test('Фокус: сессия начинается, экран не падает', async ({ page }) => {
    const errors = collectErrors(page)
    await open(page, '/app/session', null)
    await type(page, 'Первый шаг', 'Открыть файл')
    await page.getByRole('button', { name: '25 мин' }).click()
    await page.getByRole('button', { name: /^Начали/ }).click()
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 8000 })
    expect(errors.filter((e) => !/Failed to load|ChunkLoadError|net::ERR|status of 503/.test(e))).toEqual([])
  })
  test('переписка: беда встречает звонок, на остальное кот отвечает', async ({ page }) => {
    await open(page, '/app/chat', null)
    await type(page, 'Сообщение напарнику', 'не хочу жить')
    await page.getByRole('button', { name: 'Отправить' }).click()
    await expect(page.locator('[data-care-calls]').getByRole('link').first()).toHaveAttribute('href', 'tel:112')
    await type(page, 'Сообщение напарнику', 'надо помыть посуду')
    await page.getByRole('button', { name: 'Отправить' }).click()
    // база кота лежит в телефоне: без сети он не говорит «связь пропала», а даёт первый шаг этого дела (31.12)
    await expect(page.locator('.chat-bubble-cat', { hasText: /посуд/i }).last()).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Начинаю' }).or(page.getByRole('button', { name: /^На утро/ })).last()).toBeVisible()
    await expect(page.locator('.chat-bubble-cat', { hasText: 'Связь пропала' })).toHaveCount(0)
  })
})
