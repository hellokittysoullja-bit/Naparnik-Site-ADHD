import { expect, test, type Page } from '@playwright/test'

/**
 * Дело и его шаги — одно целое (29.12, №21–23, 31): свои шаги не подменяются готовыми, правка шага в Фокусе видна в «Делах»,
 * начатое дело продолжается с того шага, на котором остановились, дело без шагов тоже можно закрыть.
 */
type Step = { text: string; minutes?: number; done?: boolean }
type Deal = { id: string; title: string; createdAt: number; steps: Step[] }
const READY = { steps: ['Собрать всю грязную посуду', 'Замочить', 'Помыть'], minutes: [2, 5, 10], source: 'library', title: 'Помыть посуду' }
const OWN: Deal = { id: 'own', title: 'Помыть посуду', createdAt: 1, steps: [{ text: 'Включить музыку', minutes: 1 }, { text: 'Помыть только чашки', minutes: 6 }, { text: 'Остальное' }] }

async function prepare(page: Page, deals: Deal[]) {
  await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
  const asked: unknown[] = []
  await page.route('**/api/breakdown', (r) => {
    asked.push(r.request().postDataJSON())
    return r.fulfill({ json: READY })
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((d) => {
    if (!localStorage.getItem('naparnik:deals')) localStorage.setItem('naparnik:deals', JSON.stringify(d))
  }, deals)
  return asked
}
const deals = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals') ?? '[]') as Deal[])
const steps = async (page: Page, i = 0) => (await deals(page))[i].steps.map((s) => `${s.done ? '+' : ''}${s.text}`)
const session = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:activeSession') ?? 'null') as { task: string; deal?: string; minutes: number } | null)
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const field = (page: Page) => page.getByRole('textbox', { name: 'Первый шаг' })
const plan = (page: Page) => page.getByText(/^(?:Твой первый|Следующий) шаг:$/)

for (const from of ['Дом', 'Фокус: «Раздробить»', 'Фокус: «Начали»'] as const)
  test(`свои шаги не подменяются готовыми: ${from} (№21, 23)`, async ({ page }) => {
    const asked = await prepare(page, [{ ...OWN, steps: [{ ...OWN.steps[0], done: true }, OWN.steps[1], OWN.steps[2]] }])
    if (from === 'Дом') {
      await page.goto('/app')
      await page.locator('#home-task').fill('помыть посуду')
      await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    } else {
      await page.goto('/app/session')
      await field(page).fill('Помыть посуду!')
      await button(page, from.includes('Раздробить') ? 'Раздробить' : /^Начали/).click()
    }
    if (from !== 'Фокус: «Начали»') {
      await expect(plan(page)).toBeVisible()
      await expect(page.locator('[data-rv-card]')).toContainText('Помыть только чашки')
      // один шаг уже сделан — на карточке не «первый шаг», а следующий
      await expect(page.getByText('Следующий шаг:')).toBeVisible()
      await expect(button(page, /Время на первый шаг: 6 мин/)).toBeVisible()
      await button(page, /^Начали/).click()
    }
    // «Начали» без разбивки — сессия на всё дело, как человек и написал, но это то же самое дело, а не новое рядом
    const want = from === 'Фокус: «Начали»' ? { task: 'Помыть посуду!', deal: 'own', minutes: 25 } : { task: 'Помыть только чашки', deal: 'own', minutes: 6 }
    await expect.poll(async () => await session(page)).toMatchObject(want)
    expect(asked).toHaveLength(0)
    expect(await deals(page)).toHaveLength(1)
    expect(await steps(page)).toEqual(['+Включить музыку', 'Помыть только чашки', 'Остальное'])
  })

test('шаг, поправленный «Своими словами», — тот же шаг дела: в «Делах» он отмечен, а не лежит рядом старый (№22)', async ({ page }) => {
  await prepare(page, [])
  // не самый первый старт: у первого в жизни свой финал, без «Следующий шаг»
  await page.addInitScript(() => {
    if (!localStorage.getItem('naparnik:starts')) localStorage.setItem('naparnik:starts', JSON.stringify([{ id: 's0', date: '2026-12-20', startedAt: '2026-12-20T10:00:00.000Z', label: 'x', fromPlan: false, minutes: 5 }]))
  })
  await page.goto('/app/session')
  await field(page).fill('помыть посуду')
  await button(page, 'Раздробить').click()
  await expect(plan(page)).toBeVisible()
  await button(page, 'Своими словами').click()
  const edit = page.getByLabel('Шаг своими словами')
  await edit.fill('Собрать чашки со стола')
  await edit.press('Enter')
  await expect(page.locator('[data-rv-card]')).toContainText('Собрать чашки со стола')
  expect(await steps(page)).toEqual(['Собрать чашки со стола', 'Замочить', 'Помыть'])
  await button(page, /^Начали/).click()
  await button(page, 'Поехали').click()
  // на месте «Поехали» встаёт «Сделал»: полсекунды касания не в счёт (muteTaps)
  await page.waitForTimeout(700)
  await button(page, 'Сделал').click()
  await expect.poll(() => steps(page)).toEqual(['+Собрать чашки со стола', 'Замочить', 'Помыть'])
  await expect(button(page, /Следующий шаг.*Замочить/)).toBeVisible()
})

test('правка шага, которую не подтвердили, не теряется: старт берёт то, что написано (№22, 57)', async ({ page }) => {
  await prepare(page, [])
  await page.goto('/app/session')
  await field(page).fill('помыть посуду')
  await button(page, 'Раздробить').click()
  await expect(plan(page)).toBeVisible()
  await button(page, 'Своими словами').click()
  await page.getByLabel('Шаг своими словами').fill('Собрать чашки со стола')
  await button(page, /^Начали/).click()
  await expect.poll(async () => (await session(page))?.task).toBe('Собрать чашки со стола')
  expect((await steps(page))[0]).toBe('Собрать чашки со стола')
})

// не самый первый старт: у первого в жизни свой финал, без «Следующий шаг»
const seen = (page: Page) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('naparnik:starts')) localStorage.setItem('naparnik:starts', JSON.stringify([{ id: 's0', date: '2026-12-20', startedAt: '2026-12-20T10:00:00.000Z', label: 'x', fromPlan: false, minutes: 5 }]))
  })

test('в поле вместо шага написали соседний: прежний цел, и после сессии кот ведёт обратно к нему', async ({ page }) => {
  await prepare(page, [{ id: 'e', title: 'Экзамен', createdAt: 1, steps: [{ text: 'Прочитать главу 1', minutes: 20 }, { text: 'Сделать конспект', minutes: 15 }] }])
  await seen(page)
  await page.goto(`/app/session?step=${encodeURIComponent('Прочитать главу 1')}&deal=e`)
  await expect(field(page)).toHaveValue('Прочитать главу 1')
  await field(page).fill('Прочитать главу 2')
  await button(page, /^Начали/).click()
  await expect.poll(async () => (await session(page))?.task).toBe('Прочитать главу 2')
  expect(await steps(page)).toEqual(['Прочитать главу 1', 'Сделать конспект'])
  await page.waitForTimeout(700)
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг · 20 мин.*Прочитать главу 1/)).toBeVisible()
  expect(await steps(page)).toEqual(['Прочитать главу 1', 'Сделать конспект'])
})

test('в поле исправили опечатку шага: это тот же шаг — он отмечен, двойника нет (№22)', async ({ page }) => {
  await prepare(page, [{ id: 'e', title: 'Экзамен', createdAt: 1, steps: [{ text: 'Прочтиать главу 1', minutes: 20 }, { text: 'Сделать конспект', minutes: 15 }] }])
  await seen(page)
  await page.goto(`/app/session?step=${encodeURIComponent('Прочтиать главу 1')}&deal=e`)
  await field(page).fill('Прочитать главу 1')
  await expect(button(page, /Время на первый шаг: 20 мин/)).toBeVisible()
  await button(page, /^Начали/).click()
  await expect.poll(async () => await session(page)).toMatchObject({ task: 'Прочитать главу 1', deal: 'e', minutes: 20 })
  await page.waitForTimeout(700)
  await button(page, 'Сделал').click()
  await expect(button(page, /Следующий шаг · 15 мин.*Сделать конспект/)).toBeVisible()
  expect(await steps(page)).toEqual(['+Прочитать главу 1', 'Сделать конспект'])
})

test('дело с опечаткой разломали из «Дел»: оно одно, с правильным названием и шагами', async ({ page }) => {
  await prepare(page, [{ id: 'p', title: 'Помыть пасуду', createdAt: 1, steps: [] }])
  await page.goto('/app/deals')
  await page.getByRole('link', { name: /^Разломать на шаги: Помыть пасуду/ }).click()
  await expect(plan(page)).toBeVisible()
  expect(await deals(page)).toMatchObject([{ id: 'p', title: 'Помыть посуду' }])
  expect(await steps(page)).toEqual(READY.steps)
})

test('шаг с «;» из «Дел» — один шаг: старт его не делит', async ({ page }) => {
  await prepare(page, [{ id: 'm', title: 'Магазин', createdAt: 1, steps: [{ text: 'Купить хлеб; молоко; сыр', minutes: 15 }, { text: 'Разложить по полкам' }] }])
  await page.goto(`/app/session?step=${encodeURIComponent('Купить хлеб; молоко; сыр')}&deal=m`)
  await expect(field(page)).toHaveValue('Купить хлеб; молоко; сыр')
  await button(page, /^Начали/).click()
  await expect.poll(async () => await session(page)).toMatchObject({ task: 'Купить хлеб; молоко; сыр', deal: 'm' })
  expect(await deals(page)).toHaveLength(1)
})

test('«Ещё мельче»: шаг заменён кусками на своём месте, сделанное и остальное целы', async ({ page }) => {
  await prepare(page, [{ ...OWN, steps: [{ ...OWN.steps[0], done: true }, OWN.steps[1], OWN.steps[2]] }])
  await page.goto('/app/session')
  await field(page).fill('помыть посуду')
  await button(page, 'Раздробить').click()
  await expect(plan(page)).toBeVisible()
  await button(page, 'Ещё мельче').click()
  await expect.poll(() => steps(page)).toEqual(['+Включить музыку', ...READY.steps, 'Остальное'])
})

test('одинаковые шаги в одном плане: строки не двоятся и не пропадают, сделанным становится один', async ({ page }) => {
  const TWICE = ['Вдох', 'Пауза', 'Выдох', 'Пауза', 'Повторить']
  await prepare(page, [{ id: 'q', title: 'Подышать', createdAt: 1, steps: TWICE.map((text) => ({ text, minutes: 1 })) }])
  await page.goto('/app/session')
  await field(page).fill('подышать')
  await button(page, 'Раздробить').click()
  await expect(plan(page)).toBeVisible()
  const rows = page.locator('[data-rv-list] > button')
  const listed = async (card: string) => {
    await expect(page.locator('[data-rv-card] [data-rv-step]').last()).toHaveText(card)
    const rest = [...TWICE]
    rest.splice(TWICE.indexOf(card), 1)
    await expect.poll(async () => (await rows.allInnerTexts()).map((t) => t.replace(/^\s*\d+\s*/, '').trim())).toEqual(rest)
  }
  await listed('Вдох')
  for (const next of ['Выдох', 'Повторить', 'Пауза', 'Вдох', 'Пауза']) {
    await rows.filter({ hasText: next }).last().click()
    await listed(next)
  }
  await button(page, /^Начали/).click()
  await button(page, 'Поехали').click()
  await page.waitForTimeout(700)
  await button(page, 'Сделал').click()
  await expect.poll(() => steps(page)).toEqual(['Вдох', '+Пауза', 'Выдох', 'Пауза', 'Повторить'])
})

test('законченное дело берут снова: по своим шагам, с самого начала', async ({ page }) => {
  const asked = await prepare(page, [{ ...OWN, steps: OWN.steps.map((s) => ({ ...s, done: true })) }])
  await page.goto('/app/session')
  await field(page).fill('помыть посуду')
  await button(page, 'Раздробить').click()
  await expect(plan(page)).toBeVisible()
  await expect(page.locator('[data-rv-card]')).toContainText('Включить музыку')
  expect(asked).toHaveLength(0)
  expect(await deals(page)).toHaveLength(1)
  expect(await steps(page)).toEqual(['Включить музыку', 'Помыть только чашки', 'Остальное'])
})

test('дело без шагов закрывается в «Делах» одним касанием и возвращается тем же (№31)', async ({ page }) => {
  await prepare(page, [
    { id: 'a', title: 'Позвонить маме', createdAt: 2, steps: [] },
    { id: 'b', title: 'Купить хлеб', createdAt: 1, steps: [] },
  ])
  await page.goto('/app/deals')
  await button(page, /^Позвонить маме/).first().click()
  await page.getByRole('checkbox', { name: 'Позвонить маме' }).click()
  await expect.poll(async () => (await deals(page)).find((d) => d.id === 'a')?.steps).toEqual([{ text: 'Позвонить маме', done: true }])
  await page.reload()
  await expect(page.getByText(/Сделано · 1/)).toBeVisible()
  expect((await deals(page)).find((d) => d.id === 'b')?.steps).toEqual([])
})

test('кот на Доме и в Фокусе зовёт к следующему несделанному шагу, а не к сделанному (№3, 23)', async ({ page }) => {
  await prepare(page, [{ ...OWN, steps: [{ ...OWN.steps[0], done: true }, { ...OWN.steps[1], done: true }, OWN.steps[2]] }])
  await page.addInitScript(() => localStorage.setItem('naparnik:stepQueue', JSON.stringify({ task: 'Помыть посуду', steps: ['Включить музыку', 'Помыть только чашки', 'Остальное'], createdAt: new Date().toISOString() })))
  await page.goto('/app/session')
  await expect(button(page, 'Раздробить')).toBeVisible()
  await expect(page.locator('main')).not.toContainText('Включить музыку')
  await expect(page.locator('main')).not.toContainText('Помыть только чашки')
})
