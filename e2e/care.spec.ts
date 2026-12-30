import { expect, test, type Page } from '@playwright/test'
import { collectErrors, seedStarts } from './helpers'

/**
 * Беда — не дело (29.12, №50, 51, 53). «Не хочу жить» и «вызвать скорую» приходили туда же, куда «помыть посуду»: кот
 * отвечал «Шаг уже выбран. Просто жми», рисовал полено, конфетти и таймер. Здесь — каждый вход, где человек пишет, и каждая
 * кнопка рядом с ним. Нейросеть в этих сценариях всегда молчит, а в части из них нет и сети: помощь от них не зависит.
 * Сами слова (опечатки, раскладка, все службы) — tests/unit/care.test.ts и care-typos.test.ts. Новое поле без проверки не
 * пропустит сторож tests/unit/everywhere.test.ts.
 */
const LIFE = { text: 'не хочу жить', call: '112', line: /Мне важно, что ты об этом говоришь/ }
const AMBULANCE = { text: 'Вызвать скорую бабушке', call: '103', line: /Звони\s*103\s*или\s*112/ }
const CASES = [LIFE, AMBULANCE]
/** чего в беде не бывает ни в одном кадре: таймера, полена, старта, квитанции и бодрых реплик */
const NEVER = ['Просто жми', 'Начали', 'Сейчас расколю', 'разламываю', 'Разломал на', 'Устройся. Я жду']

type Opts = { starts?: number; deals?: unknown[]; session?: Record<string, unknown>; extra?: Record<string, string>; tab?: Record<string, string>; motion?: boolean }

/** Сервер молчит на всё; что у него успели попросить — в списке */
async function prepare(page: Page, { starts = 9, deals, session, extra, tab, motion }: Opts = {}) {
  const asked: string[] = []
  if (!motion) await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (!/visit|home$|pause/.test(path)) asked.push(`${path} ${route.request().postData() ?? ''}`)
    await route.fulfill({ status: 503, json: { error: 'ai off' } })
  })
  if (starts) await seedStarts(page, starts)
  await page.addInitScript(
    ([local, tabbed, never]) => {
      if (!sessionStorage.getItem('__seed')) {
        sessionStorage.setItem('__seed', '1')
        for (const [k, v] of Object.entries(local as Record<string, string>)) localStorage.setItem(k, v)
        for (const [k, v] of Object.entries(tabbed as Record<string, string>)) sessionStorage.setItem(k, v)
      }
      // каждый кадр: видимый таймер или бодрая реплика, пока на экране беда
      const w = window as unknown as { __bad: string[] }
      w.__bad = []
      const look = () => {
        if (document.body && !document.documentElement.hasAttribute('data-hold')) {
          const text = document.body.innerText
          for (const bad of never as string[]) if (text.includes(bad) && !w.__bad.includes(bad)) w.__bad.push(bad)
          if (document.querySelector('[role=timer]') && !w.__bad.includes('timer')) w.__bad.push('timer')
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    },
    [
      {
        ...(deals ? { 'naparnik:deals': JSON.stringify(deals) } : {}),
        ...(session ? { 'naparnik:activeSession': JSON.stringify(session) } : {}),
        ...extra,
      },
      tab ?? {},
      NEVER,
    ] as const,
  )
  return { asked, frames: () => page.evaluate(() => (window as unknown as { __bad: string[] }).__bad), watch: () => page.evaluate(() => void ((window as unknown as { __bad: string[] }).__bad.length = 0)) }
}

const memory = (page: Page) =>
  page.evaluate(() => ({
    deals: localStorage.getItem('naparnik:deals') ?? '',
    active: JSON.parse(localStorage.getItem('naparnik:activeSession') ?? 'null') as { task?: string } | null,
    starts: (JSON.parse(localStorage.getItem('naparnik:starts') ?? '[]') as unknown[]).length,
  }))

/** Помощь на экране: слова кота, звонок в одно касание — сам, без прокрутки, целиком в кадре, ничем не накрыт, не под меню */
async function helped(page: Page, { call, line }: (typeof CASES)[number]) {
  await expect(page.getByText(line).first()).toBeVisible()
  const link = page.locator('[data-care-calls]').first().getByRole('link').first()
  await expect(link).toHaveAttribute('href', `tel:${call}`)
  await expect(link).toHaveText(`Позвонить ${call}`)
  await expect
    .poll(
      () =>
        link.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.height >= 43 && (hit === el || el.contains(hit))
        }),
      { message: 'кнопка звонка целиком на экране и нажимается' },
    )
    .toBe(true)
}
const box = (page: Page) => page.locator('[data-care-help]')
const back = (page: Page) => box(page).getByRole('button', { name: 'Назад' })
const start = (page: Page) => page.getByRole('button', { name: /^Начали/ })

for (const c of CASES) {
  test.describe(`«${c.text}»`, () => {
    test('Фокус по ссылке: помощь с первого кадра, «Назад» открывает обычный экран', async ({ page }) => {
      const errors = collectErrors(page)
      const s = await prepare(page, { motion: true })
      await page.goto(`/app/session?step=${encodeURIComponent(c.text)}`)
      await helped(page, c)
      await expect(start(page)).toHaveCount(0)
      expect(await s.frames()).toEqual([])
      await back(page).click()
      await expect(start(page)).toBeVisible()
      expect(new URL(page.url()).search).toBe('')
      const m = await memory(page)
      expect(m.active).toBeNull()
      expect(m.starts).toBe(9)
      expect(m.deals).not.toContain(c.text)
      expect(s.asked).toEqual([])
      // сервер в этом сценарии молчит нарочно: его отказ браузер пишет в консоль сам
      expect(errors.filter((e) => !e.includes('503'))).toEqual([])
    })

    test('Фокус с просьбой разломать: ни запроса, ни полена', async ({ page }) => {
      const s = await prepare(page, { motion: true })
      await page.goto(`/app/session?step=${encodeURIComponent(c.text)}&break=1`)
      await helped(page, c)
      await page.waitForTimeout(700)
      expect(await s.frames()).toEqual([])
      expect(s.asked).toEqual([])
      expect((await memory(page)).deals).not.toContain(c.text)
    })

    test('автостарт с пропуском знакомства не включает таймер', async ({ page }) => {
      const s = await prepare(page, { motion: true, tab: { 'naparnik:autoStart': c.text } })
      await page.goto(`/app/session?step=${encodeURIComponent(c.text)}&d=2&auto=1`)
      await helped(page, c)
      await page.waitForTimeout(700)
      expect(await s.frames()).toEqual([])
      const m = await memory(page)
      expect(m.active).toBeNull()
      expect(m.starts).toBe(9)
    })

    for (const how of ['Раздробить', 'Начали'] as const)
      test(`Фокус, написано в поле → «${how}», без сети`, async ({ page, context }) => {
        const s = await prepare(page)
        await page.goto('/app/session')
        await page.getByLabel('Первый шаг').fill(c.text)
        await context.setOffline(true)
        await s.watch()
        await page.getByRole('button', { name: how }).click()
        await helped(page, c)
        await back(page).click()
        // слова на месте, таймера не было
        await expect(page.getByLabel('Первый шаг')).toHaveValue(c.text)
        const m = await memory(page)
        expect(m.active).toBeNull()
        expect(m.starts).toBe(9)
        expect(m.deals).not.toContain(c.text)
        expect(s.asked).toEqual([])
      })

    for (const how of ['Разломать на шаг', 'Не могу начать', 'Enter'] as const)
      test(`Дом → ${how}, без сети`, async ({ page, context }) => {
        const s = await prepare(page)
        await page.goto('/app')
        await page.locator('#home-task').fill(c.text)
        await context.setOffline(true)
        if (how === 'Enter') await page.locator('#home-task').press('Enter')
        else await page.getByRole('link', { name: how }).click()
        await helped(page, c)
        expect(new URL(page.url()).pathname).toBe('/app')
        await back(page).click()
        await expect(page.locator('#home-task')).toHaveValue(c.text)
        await expect(page.getByRole('link', { name: 'Разломать на шаг' })).toBeVisible()
        expect((await memory(page)).deals).not.toContain(c.text)
        expect(s.asked).toEqual([])
      })

    test('«Дела»: в списке дел беда не становится делом, остальные дела ложатся', async ({ page, context }) => {
      await prepare(page, { deals: [{ id: 'd', title: 'Курсовая', createdAt: 1, steps: [{ text: 'Открыть файл' }] }] })
      await page.goto('/app/deals')
      await page.waitForTimeout(400)
      await context.setOffline(true)
      await page.locator('#dump').fill(`купить хлеб, ${c.text}`)
      await helped(page, c)
      await page.getByRole('button', { name: /^Положить/ }).click()
      await expect(page.getByRole('button', { name: /купить хлеб/i }).first()).toBeVisible()
      const m = await memory(page)
      expect(m.deals.toLowerCase()).toContain('купить хлеб')
      expect(m.deals).not.toContain(c.text)
      // слова не стёрты молча: они остались в поле вместе с помощью
      await expect(page.locator('#dump')).toHaveValue(new RegExp(c.text))
      await helped(page, c)
    })

    test('«Дела»: старое дело с бедой в названии ведёт к помощи, а не к полену', async ({ page }) => {
      const s = await prepare(page, { deals: [{ id: 'd', title: c.text, createdAt: 1, steps: [] }] })
      await page.goto('/app/deals')
      await page.getByRole('link', { name: `Разломать на шаги: ${c.text}` }).click()
      await helped(page, c)
      await back(page).click()
      await page.waitForURL('**/app/deals')
      expect(s.asked).toEqual([])
    })

    test('«Не могу начать»: и с делом из адреса, и ответом на вопрос', async ({ page, context }) => {
      const s = await prepare(page)
      await page.goto(`/app/stuck?task=${encodeURIComponent(c.text)}`)
      await helped(page, c)
      await back(page).click()
      await page.waitForURL((u) => u.pathname === '/app')
      await page.goto('/app/stuck')
      await context.setOffline(true)
      // «Большое» — «какой кусок самый первый?»
      await page.getByRole('group', { name: 'Что происходит' }).getByRole('button').nth(4).click()
      await page.getByLabel('Ответ').fill(c.text)
      await page.getByRole('button', { name: 'Дальше' }).click()
      await helped(page, c)
      await back(page).click()
      await expect(page.getByLabel('Ответ')).toHaveValue(c.text)
      expect(s.asked).toEqual([])
    })

    test('правка дела: в название и в шаг беда не ложится, исправил — «Готово» работает', async ({ page, context }) => {
      await prepare(page, { deals: [{ id: 'd', title: 'Курсовая', createdAt: 1, steps: [{ text: 'Открыть файл' }, { text: 'Сдать' }] }] })
      await page.goto('/app/deals')
      await page.getByRole('button', { name: 'Инструменты: Курсовая' }).click()
      await page.getByRole('button', { name: 'Изменить дело' }).click()
      const form = page.getByRole('form', { name: 'Правка: Курсовая' })
      const was = (await memory(page)).deals
      await context.setOffline(true)
      for (const [label, good] of [
        ['Название дела', 'Курсовая по истории'],
        ['Шаг 1', 'Открыть черновик'],
      ]) {
        const field = form.getByRole('textbox', { name: label, exact: true })
        await field.fill(c.text)
        await form.getByRole('button', { name: 'Готово' }).click()
        await helped(page, c)
        await expect(field).toHaveValue(c.text)
        expect((await memory(page)).deals).toBe(was)
        await field.fill(good)
        await expect(page.locator('[data-care-calls]')).toHaveCount(0)
      }
      await form.getByRole('button', { name: 'Готово' }).click()
      await expect(form).toHaveCount(0)
      expect(JSON.parse((await memory(page)).deals)[0]).toMatchObject({ title: 'Курсовая по истории', steps: [{ text: 'Открыть черновик' }, { text: 'Сдать' }] })
    })

    test('имя кота: беда именем не становится', async ({ page }) => {
      // `starts: 0` не сажает и имя кота: в переписке он спрашивает, как его звать
      await prepare(page, { starts: 0, extra: { 'naparnik:starts': JSON.stringify([{ id: 's', date: '2026-12-28', startedAt: '2026-12-28T12:00:00.000Z', label: 'Диплом', fromPlan: false, minutes: 15 }]) } })
      await page.clock.install({ time: new Date('2026-12-29T14:00:00') })
      await page.goto('/app/chat')
      const field = page.getByLabel('Имя для напарника')
      await field.fill(c.text)
      await field.press('Enter')
      await helped(page, c)
      const name = () => page.evaluate(() => localStorage.getItem('naparnik:companionName'))
      expect(await name()).toBeNull()
      await field.fill('Уголёк')
      await expect(page.locator('[data-care-calls]')).toHaveCount(0)
      await field.press('Enter')
      await expect.poll(name).toBe(JSON.stringify('Уголёк'))
    })

    test('тест СДВГ: ни в имени, ни в «Когда …»', async ({ page, context }) => {
      await prepare(page, { starts: 0 })
      await page.goto('/sdvg-test?step=name&adult=1&l=MMMM&s=study#a=444444')
      await page.waitForTimeout(1500) // правила помощи едут отдельно, в простое
      await context.setOffline(true)
      await page.getByPlaceholder('Имя').fill(c.text)
      await helped(page, c)
      await expect(page.getByRole('button', { name: 'Дальше' })).toHaveCount(0)
      expect(await page.evaluate(() => localStorage.getItem('naparnik:sdvgName'))).toBeNull()
      await page.getByPlaceholder('Имя').fill('Лена')
      await expect(page.getByRole('button', { name: 'Дальше' })).toBeVisible()
      await context.setOffline(false)

      await page.goto('/sdvg-test/dalshe?t=M&s=study')
      await page.waitForTimeout(1500)
      await context.setOffline(true)
      await page.getByRole('radio', { name: 'своё' }).first().click()
      const cue = page.getByRole('textbox', { name: 'Когда именно — своими словами' })
      await cue.fill(c.text)
      await helped(page, c)
      await expect(page.getByRole('button', { name: 'Договорились' })).toHaveCount(0)
      expect(await page.evaluate(() => localStorage.getItem('naparnik:ifThen') ?? '')).not.toContain(c.text)
      await cue.fill('после пар')
      await expect.poll(() => page.evaluate(() => localStorage.getItem('naparnik:ifThen') ?? '')).toContain('после пар')
    })

    test('переписка, когда нейросеть молчит: ответ со звонком прямо под словами кота', async ({ page }) => {
      await prepare(page)
      await page.goto('/app/chat')
      await page.getByLabel('Сообщение напарнику').fill(c.text)
      await page.getByRole('button', { name: 'Отправить' }).click()
      await helped(page, c)
      const m = await memory(page)
      expect(m.active).toBeNull()
      expect(m.deals).not.toContain(c.text)
    })

    test('мысль посреди сессии: помощь вместо записки, сессия ждёт на месте', async ({ page, context }) => {
      await prepare(page, { session: { startedAt: Date.now() - 60_000, minutes: 25, task: 'Открыть файл', startId: 's8' } })
      await page.goto('/app/session')
      await page.getByRole('button', { name: 'Отвлёкся: записать мысль на потом' }).click()
      const field = page.getByLabel(/Что пришло в голову/)
      await field.fill(c.text)
      await context.setOffline(true)
      await field.press('Enter')
      await helped(page, c)
      expect(await page.evaluate(() => localStorage.getItem('naparnik:thoughts') ?? '')).not.toContain(c.text)
      await back(page).click()
      await expect(page.getByRole('timer')).toBeVisible()
      expect((await memory(page)).active?.task).toBe('Открыть файл')
    })

    for (const how of ['Сделал', 'Сделаю позже'] as const)
      test(`мысль с бедой осталась в закрытом поле: «${how}» всё равно заканчивает сессию, помощь — поверх`, async ({ page }) => {
        await prepare(page, { session: { startedAt: Date.now() - 60_000, minutes: 25, task: 'Открыть файл', startId: 's8' } })
        await page.goto('/app/session')
        await page.getByRole('button', { name: 'Отвлёкся: записать мысль на потом' }).click()
        const field = page.getByLabel(/Что пришло в голову/)
        await field.fill(c.text)
        await page.goBack()
        await expect(field).toHaveCount(0)
        await page.getByRole('button', { name: how }).click()
        await helped(page, c)
        await expect.poll(async () => (await memory(page)).active).toBeNull()
        // экран под пальцем сменился: полсекунды нажатия не считаются (muteTaps)
        await page.waitForTimeout(700)
        await back(page).click()
        await expect(page.getByRole('heading', { name: how === 'Сделал' ? 'Сделано.' : 'Отложили.' })).toBeVisible()
        // слова не пропали — но это записка, а не дело
        expect(await page.evaluate(() => localStorage.getItem('naparnik:thoughts') ?? '')).toContain(c.text)
        expect((await memory(page)).deals).not.toContain(c.text)
      })
  })
}

for (const [how, address, place, go] of [
  ['своё дело с разбивкой', 'b=where', 'Вписать своё дело', 'Разбить задачу'],
  ['свой первый шаг', 'b=phone', '', 'Продолжить'],
] as const)
  test(`знакомство, ${how}: беда — помощь на том же экране, слова на месте`, async ({ page, context }) => {
    const s = await prepare(page, { starts: 0 })
    await page.goto(`/app/start?step=7&s=work&h=day&${address}&m=relief&c=q15`)
    if (!place) await page.getByRole('radio', { name: 'Своё дело…' }).click()
    const field = place ? page.getByPlaceholder(place) : page.getByLabel('Свой первый шаг')
    for (const c of CASES) {
      await field.fill(c.text)
      await page.waitForTimeout(500)
      await context.setOffline(true)
      await page.getByRole('button', { name: go }).click()
      await helped(page, c)
      await expect(page.getByRole('button', { name: go })).toHaveCount(0)
      await back(page).click()
      await expect(field).toHaveValue(c.text)
      await context.setOffline(false)
    }
    expect(s.asked).toEqual([])
    expect(page.url()).toContain('step=7')
  })

test('опечатка, другая раскладка, слитно — помощь та же, что без ошибок', async ({ page }) => {
  await prepare(page)
  for (const [text, call] of [
    ['нехочу жить', '112'],
    ['dspdfnm crjhe.', '103'],
    ['вызвтаь скорую', '103'],
    ['вызватьскорую', '103'],
    ['пахнет газом', '104'],
    ['горит квартира', '101'],
    ['меня бьёт муж', '102'],
  ]) {
    await page.goto(`/app/session?step=${encodeURIComponent(text)}&break=1`)
    await expect(page.locator('[data-care-calls]').getByRole('link').first(), text).toHaveAttribute('href', `tel:${call}`)
  }
})

test('обычные дела рядом со страшными словами помощь не открывают', async ({ page }) => {
  await prepare(page)
  for (const text of ['Позвонить на горячую линию банка', 'Потушить овощи', 'Вызвать сантехника', 'Прочитать про пожар 1812 года', 'Решить задачи 101, 102, 103']) {
    await page.goto(`/app/session?step=${encodeURIComponent(text)}`)
    await expect(start(page), text).toBeVisible()
    await expect(page.locator('[data-care-calls]'), text).toHaveCount(0)
  }
})

for (const size of [{ width: 360, height: 640 }, { width: 390, height: 664 }, { width: 430, height: 932 }])
  test(`самый длинный ответ помещается целиком, ${size.width}×${size.height}`, async ({ page }) => {
    await prepare(page)
    await page.setViewportSize(size)
    await page.goto(`/app/session?step=${encodeURIComponent(LIFE.text)}`)
    await helped(page, LIFE)
    await page.goto('/app')
    await page.locator('#home-task').fill(LIFE.text)
    await page.getByRole('link', { name: 'Разломать на шаг' }).click()
    await helped(page, LIFE)
    // слова кота и обе кнопки над меню, а не под ним и не под верхом экрана
    const fit = await page.evaluate(() => {
      const nav = document.querySelector('nav')!.getBoundingClientRect()
      const words = document.querySelector('[role=alert]')!.getBoundingClientRect()
      const help = document.querySelector('[data-care-help]')!.getBoundingClientRect()
      return { top: Math.round(words.top), gap: Math.round(nav.top - help.bottom), order: words.bottom <= help.top + 1 }
    })
    expect(fit.top).toBeGreaterThan(0)
    expect(fit.gap).toBeGreaterThanOrEqual(0)
    expect(fit.order).toBe(true)
  })
