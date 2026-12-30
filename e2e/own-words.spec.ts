import { expect, test, type Page } from '@playwright/test'
import { seedStarts } from './helpers'

/**
 * Слова человека не теряются и не портятся (29.12, №28, 34, 57, 61, 64–68): набранное ждёт в поле, список ложится целиком,
 * длинное дело не обрывается, молчаливых отказов нет. Нейросети и сервера в этих сценариях нет, если не сказано иначе
 */
type Deal = { title: string; steps: { text: string; done?: boolean }[] }
const deals = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]') as Deal[])
const titles = async (page: Page) => (await deals(page)).map((d) => d.title)
const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })
const paste = (page: Page, selector: string, text: string) =>
  page.locator(selector).evaluate((el, t) => {
    const data = new DataTransfer()
    data.setData('text', t)
    ;(el as HTMLElement).focus()
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
const silent = (page: Page) => page.route('**/api/**', (r) => r.fulfill({ status: 503, json: {} }))
const LONG = `${'Собрать документы на визу: сделать фото, заполнить анкету, взять справку с работы, выписку из банка за полгода и купить страховку; '.repeat(4)}а ещё спросить у Лены про перевод 😀`

test('набранное на Доме, в Фокусе, в «Делах» и в переписке ждёт на месте; положил — поле чистое (№34)', async ({ page }) => {
  await silent(page)
  await seedStarts(page, 9)
  await page.goto('/app')
  await page.locator('#home-task').fill('купить батарейки')
  await nav(page, 'Фокус').click()
  await page.getByLabel('Первый шаг').fill('открыть файл')
  await nav(page, 'Дела').click()
  await page.locator('#dump').fill('отчёт, посуда')
  await page.goto('/app/chat')
  await page.getByLabel('Сообщение напарнику').fill('я вот думаю, что')
  // обновление страницы и закрытая вкладка: слова лежат на устройстве, а не в памяти экрана
  const other = await page.context().newPage()
  await page.close()
  await silent(other)
  await other.goto('/app')
  await expect(other.locator('#home-task')).toHaveValue('купить батарейки')
  await other.goto('/app/session')
  await expect(other.getByLabel('Первый шаг')).toHaveValue('открыть файл')
  await other.goto('/app/chat')
  await expect(other.getByLabel('Сообщение напарнику')).toHaveValue('я вот думаю, что')
  await other.goto('/app/deals')
  await expect(other.locator('#dump')).toHaveValue('отчёт, посуда')
  await other.getByRole('button', { name: /Положить 2 дела/ }).click()
  await expect(other.locator('#dump')).toHaveValue('')
  await other.reload()
  await expect(other.locator('#dump')).toHaveValue('')
  expect(await titles(other)).toHaveLength(2)
})

test('поле Дома после обновления — со словами с первого кадра, без пустого поля и примера', async ({ page }) => {
  await silent(page)
  await seedStarts(page, 9)
  await page.goto('/app')
  await page.locator('#home-task').fill('купить батарейки')
  await page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { __v: string[] }).__v = [])
    const loop = () => {
      const el = document.querySelector<HTMLInputElement>('#home-task')
      if (el && !document.documentElement.hasAttribute('data-hold') && seen.at(-1) !== (el.value || el.placeholder)) seen.push(el.value || el.placeholder)
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  })
  await page.reload()
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => (window as unknown as { __v: string[] }).__v)).toEqual(['купить батарейки'])
})

test('«Вывали всё»: обычные записи ложатся такими, как написаны (№61, 65)', async ({ page }) => {
  await silent(page)
  await page.goto('/app/deals')
  const dump = page.locator('#dump')
  for (const [text, want] of [
    ['Встреча с Леной в 18:30 у метро', ['Встреча с Леной в 18:30 у метро']],
    ['1. Акт сверки с ООО Ромашка\n2. Правки по сайту от Лены\n3. позвонить маме', ['Акт сверки с ООО Ромашка', 'Правки по сайту от Лены', 'Позвонить маме']],
    ['Оплатить https://example.com/pay?id=5,7&x=1', ['Оплатить https://example.com/pay?id=5,7&x=1']],
  ] as const) {
    const before = await titles(page)
    await dump.fill(text)
    await page.waitForTimeout(450)
    await page.getByRole('button', { name: /^Положить/ }).click()
    await expect.poll(async () => (await titles(page)).filter((t) => !before.includes(t)).sort(), { message: text }).toEqual([...want].sort())
    await expect(dump).toHaveValue('')
  }
})

test('в закрытой карточке дела видны и час, и телефон, и адрес: в одну строку они уходили в многоточие (№65, 68)', async ({ page }) => {
  const long = 'Записаться к неврологу в пятницу в 14:30, телефон 8 495 123-45-67, Ленина 15, кабинет 214'
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/app/deals')
  await page.evaluate(
    ([title, huge]) =>
      localStorage.setItem(
        'naparnik:deals',
        JSON.stringify([
          { id: 'a', title, createdAt: new Date().toISOString(), steps: [{ text: 'Найти номер' }, { text: 'Позвонить' }] },
          { id: 'b', title: huge, createdAt: new Date().toISOString(), steps: [] },
          { id: 'c', title: 'Помыть посуду', createdAt: new Date().toISOString(), steps: [] },
        ]),
      ),
    [long, `${'Согласовать макет баннера с отделом '.repeat(8)}`.trim()],
  )
  await page.reload()
  const title = (text: string) => page.locator('.deal-card').filter({ hasText: text }).locator('button[aria-expanded] > span').first()
  await expect(title('неврологу')).toHaveText(long)
  const box = (text: string) => title(text).evaluate((el) => ({ cut: el.scrollHeight > el.clientHeight + 1, wide: el.scrollWidth > el.clientWidth + 1, lines: Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)) }))
  expect(await box('неврологу')).toMatchObject({ cut: false, wide: false })
  // очень длинное — не выше пяти строк, целиком видно в раскрытой карточке; короткое — одна строка, как было
  expect(await box('Согласовать')).toMatchObject({ cut: true, wide: false, lines: 5 })
  expect(await box('посуду')).toMatchObject({ cut: false, lines: 1 })
  await title('Согласовать').click()
  expect(await box('Согласовать')).toMatchObject({ cut: false, wide: false })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('«Вывали всё»: на чувство и на пустое «и» кот отвечает словами, дела «Дело» не бывает (№28, 53, 64, 66)', async ({ page }) => {
  await silent(page)
  await page.goto('/app/deals')
  const dump = page.locator('#dump')
  for (const text of ['мне плохо', 'привет', 'и', 'так всё достало', 'дело']) {
    await dump.fill(text)
    await expect(page.locator('[data-cat-answer]'), text).toBeVisible()
    await expect(page.getByRole('button', { name: 'Положить в Дела' }), text).toBeDisabled()
    // слова остались в поле: ничего не стёрто
    await expect(dump).toHaveValue(text)
  }
  // одни знаки — слов ещё нет: кот молчит, но и дела не выходит
  await dump.fill('...')
  await expect(page.locator('[data-cat-answer]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Положить в Дела' })).toBeDisabled()
  expect(await titles(page)).toEqual([])
})

test('слово без дела на Доме и в Фокусе: кот просит назвать его, карточки «Дело» нет (№28, 64)', async ({ page }) => {
  // сервер настоящий: это он принимал «дело» за описку в «Дела» и отдавал план на завтра
  const asked: string[] = []
  page.on('request', (r) => r.url().includes('/api/breakdown') && asked.push(r.postData() ?? ''))
  const ask = 'Напиши хоть пару слов, что висит. Тогда разломаю'
  await page.goto('/app/session')
  const step = page.getByLabel('Первый шаг')
  for (const text of ['дело', 'что-то', 'дело; ещё дело']) {
    await step.fill(text)
    await page.getByRole('button', { name: 'Раздробить' }).click()
    await expect(page.getByText(ask), text).toBeVisible()
    await expect(step).toHaveValue(text)
  }
  await page.goto('/app')
  for (const text of ['дело', 'моё дело, задача']) {
    await page.locator('#home-task').fill(text)
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    await expect(page.locator('#home-hint'), text).toHaveText(ask)
  }
  expect(new URL(page.url()).pathname).toBe('/app')
  expect(asked).toEqual([])
  expect(await titles(page)).toEqual([])
  // а с делом рядом пустое слово просто не считается: ни «Возьму первое», ни второй карточки
  await page.locator('#home-task').fill('помыть посуду, и всё такое')
  await expect(page.getByText(/Возьму/)).toHaveCount(0)
  await page.getByRole('link', { name: 'Разломать на шаг' }).click()
  await expect(page.getByText('Твой первый шаг:')).toBeVisible({ timeout: 15_000 })
  // карточка одна и зовётся тем, что человек написал
  expect(await titles(page)).toEqual(['Помыть посуду, и всё такое'])
})

for (const net of ['с сервером', 'без него'] as const)
  test(`жалоба в поле дела: план есть, и карточка зовётся по-человечески, ${net}`, async ({ page }) => {
    if (net === 'без него') await silent(page)
    await page.goto('/app/session')
    await page.getByLabel('Первый шаг').fill('блин, я никак не могу начать')
    await page.getByRole('button', { name: 'Раздробить' }).click()
    await expect(page.getByText('Твой первый шаг:')).toBeVisible({ timeout: 15_000 })
    expect(await titles(page)).toEqual(['Выйти из ступора'])
  })

test('Дом: вставленный список — первое сейчас, об остальных сказано до нажатия, все целы (№67)', async ({ page }) => {
  await silent(page)
  await page.goto('/app')
  const list = ['Позвонить маме', 'Купить корм коту', 'Записаться к врачу', 'Оплатить интернет', 'Ответить Игорю по договору аренды офиса', 'Забрать посылку']
  await paste(page, '#home-task', list.map((t) => `- ${t}`).join('\n'))
  await expect(page.getByText('Возьму «Позвонить маме» сейчас, остальное (5) положу в Дела')).toBeVisible()
  await page.getByRole('link', { name: 'Разломать на шаг' }).click()
  await page.waitForURL('**/app/session**')
  await expect.poll(async () => (await titles(page)).slice().sort(), { timeout: 12_000 }).toEqual([...list].sort())
})

test('Фокус: вставленный список — первое в работу, остальные в «Дела», и кот сказал об этом (№67)', async ({ page }) => {
  await silent(page)
  await page.goto('/app/session')
  await paste(page, 'input[aria-label="Первый шаг"]', 'Помыть посуду\nВынести мусор\nПолить цветы')
  await expect(page.getByText(/Возьму первое\. Остальное \(2\) положу в Дела/)).toBeVisible()
  await page.getByRole('button', { name: /^Начали/ }).click()
  await expect.poll(async () => await page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:activeSession') ?? 'null') as { task: string } | null)?.task)).toBe('Помыть посуду')
  expect((await titles(page)).sort()).toEqual(['Вынести мусор', 'Полить цветы'])
})

for (const from of ['Дом', 'Фокус', 'Дела'] as const)
  test(`длинное дело (${LONG.length} знаков) доходит до разбивки целиком: ${from} (№67)`, async ({ page }) => {
    await silent(page)
    if (from === 'Дом') {
      await page.goto('/app')
      // одно дело, а не список: без «;», запятых и «ещё», по которым Дом делит набранное на дела
      await page.locator('#home-task').fill(LONG.replaceAll(/[;,] (?:а ещё )?/g, ' и ').replaceAll(':', ''))
      await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    } else if (from === 'Фокус') {
      await page.goto('/app/session')
      await page.getByLabel('Первый шаг').fill(LONG.replaceAll(';', ' и'))
      await page.getByRole('button', { name: 'Раздробить' }).click()
    } else {
      await page.addInitScript((t) => {
        if (!localStorage.getItem('naparnik:deals')) localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'x', title: t, createdAt: 1, steps: [] }]))
      }, LONG)
      await page.goto('/app/deals')
      await page.getByRole('link', { name: /^Разломать на шаги/ }).click()
    }
    await expect(page.getByText('Твой первый шаг:')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /^Начали/ })).toBeEnabled({ timeout: 10_000 })
    const all = await deals(page)
    expect(all).toHaveLength(1)
    expect(all[0].title).toContain('про перевод 😀')
    expect(all[0].title.length).toBeGreaterThan(400)
    expect(all[0].steps.length).toBeGreaterThan(1)
    // обновил страницу — та же разбивка
    await page.reload()
    await expect(page.getByText('Твой первый шаг:')).toBeVisible()
    expect(await deals(page)).toHaveLength(1)
  })

test('текст длиннее 4000 знаков: «Вывали всё» кладёт часть, остаток ждёт в поле, а не пропадает', async ({ page }) => {
  await silent(page)
  await page.goto('/app/deals')
  const lines = Array.from({ length: 260 }, (_, i) => `Позвонить клиенту номер ${1000 + i}`)
  await page.locator('#dump').fill(lines.join('\n'))
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(500)
    if (!(await page.locator('#dump').inputValue())) break
    await page.getByRole('button', { name: /^Положить/ }).click()
  }
  await expect(page.locator('#dump')).toHaveValue('')
  expect((await titles(page)).length).toBe(260)
})

test('правка дела переживает «Назад», другой экран и обновление страницы (№57)', async ({ page }) => {
  await silent(page)
  await page.addInitScript(() => {
    if (!localStorage.getItem('naparnik:deals')) localStorage.setItem('naparnik:deals', JSON.stringify([{ id: 'd', title: 'Отчёт', createdAt: 1, steps: [{ text: 'Открыть файл', done: true }, { text: 'Написать' }] }]))
  })
  await page.goto('/app/deals')
  const openEditor = async () => {
    await page.getByRole('button', { name: 'Инструменты: Отчёт' }).click()
    await page.getByRole('button', { name: 'Изменить дело' }).click()
  }
  await openEditor()
  await page.getByRole('textbox', { name: 'Шаг 2', exact: true }).fill('Написать введение и выводы')
  // ушёл на Дом и вернулся — форма открыта, слова на месте
  await nav(page, 'Дом').click()
  await nav(page, 'Дела').click()
  await expect(page.getByRole('textbox', { name: 'Шаг 2', exact: true })).toHaveValue('Написать введение и выводы')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Шаг 2', exact: true })).toHaveValue('Написать введение и выводы')
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect.poll(async () => (await deals(page))[0].steps).toEqual([{ text: 'Открыть файл', done: true }, { text: 'Написать введение и выводы' }])
  await openEditor()
  await expect(page.getByRole('textbox', { name: 'Шаг 2', exact: true })).toHaveValue('Написать введение и выводы')
})

test('мысль посреди сессии не пропадает: другой экран, обновление, конец сессии (№57)', async ({ page }) => {
  await silent(page)
  await seedStarts(page, 9)
  await page.addInitScript(() => {
    if (localStorage.getItem('naparnik:activeSession')) return
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now() - 60_000, minutes: 25, task: 'Открыть файл', startId: 's8' }))
  })
  await page.goto('/app/session')
  await page.getByRole('button', { name: 'Отвлёкся: записать мысль на потом' }).click()
  await page.getByLabel(/Что пришло в голову/).fill('спросить у Игоря про')
  await page.reload()
  await expect(page.getByLabel(/Что пришло в голову/)).toHaveValue('спросить у Игоря про')
  await page.getByRole('button', { name: 'Сделал' }).click()
  await expect(page.getByRole('heading', { name: 'Сделано.' })).toBeVisible()
  const kept = await page.evaluate(() => localStorage.getItem('naparnik:thoughts') ?? '')
  expect(kept).toContain('спросить у Игоря про')
})

test('имя кота, имя и свой шаг в тесте СДВГ, свой план «Когда …» — на месте после обновления (№34)', async ({ page }) => {
  await silent(page)
  await page.clock.install({ time: new Date('2026-12-29T14:00:00') })
  await page.addInitScript(() => {
    const starts = [{ id: 's', date: '2026-12-28', startedAt: '2026-12-28T12:00:00.000Z', label: 'Диплом', fromPlan: false, minutes: 15 }]
    localStorage.setItem('naparnik:starts', JSON.stringify(starts))
  })
  await page.goto('/app/chat')
  await page.getByLabel('Имя для напарника').fill('Уго')
  await page.reload()
  await expect(page.getByLabel('Имя для напарника')).toHaveValue('Уго')
  await page.getByLabel('Имя для напарника').fill('Уголёк')
  await page.getByRole('button', { name: 'Так и зовут' }).click()
  await expect(page.getByLabel('Имя для напарника')).toHaveCount(0)
  // подошло — черновика больше нет
  expect(await page.evaluate(() => localStorage.getItem('naparnik-draft:name'))).toBeNull()

  const at = (step: string) => `/sdvg-test?step=${step}&adult=1&l=MMMM&s=study#a=444444`
  await page.goto(at('name'))
  await page.getByPlaceholder('Имя').fill('Лен')
  await page.reload()
  await expect(page.getByPlaceholder('Имя')).toHaveValue('Лен')

  await page.goto(at('result'))
  const own = page.getByRole('button', { name: 'Написать свой шаг' })
  await own.click()
  const step = page.getByRole('textbox', { name: 'Написать свой шаг' })
  await step.fill('Открыть папку с дипломом')
  await page.reload()
  await expect(step).toHaveValue('Открыть папку с дипломом')

  await page.goto('/sdvg-test/dalshe?t=M&s=study')
  await page.getByRole('radio', { name: 'вечером' }).click()
  const cue = page.getByRole('textbox', { name: 'Когда именно — своими словами' })
  await cue.fill('вечером после ужина')
  await page.getByRole('radio', { name: '19:00' }).click()
  await page.reload()
  await expect(cue).toHaveValue('вечером после ужина')
  await expect(page.getByRole('radio', { name: '19:00' })).toBeChecked()
})
