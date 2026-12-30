import { expect, test, type Page } from '@playwright/test'

// Пауза (владелец 29.12): время стоит, даже если приложение закрыли; через 10 минут кот зовёт; пауз сколько угодно.
const pause = (p: Page) => p.getByRole('button', { name: 'Сделать паузу' })
const go = (p: Page) => p.getByRole('button', { name: 'Продолжить' })
const CALL = 'Я тут. Продолжим с того же места?'

async function open(page: Page, scene: string) {
  await page.route('**/api/session-voice', (r) => r.fulfill({ json: { text: null } }))
  await page.clock.install({ time: new Date('2026-12-29T12:00:00') })
  await page.addInitScript((s) => {
    localStorage.setItem('naparnik:focusScene', s)
    if (localStorage.getItem('naparnik:activeSession')) return
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now() - 5 * 60_000, minutes: 25, task: 'Написать план', startId: 'a' }))
  }, scene)
  await page.goto('/app/session')
  await expect(page.getByRole('timer')).toBeVisible()
}

for (const scene of ['night', 'glade', 'calm'])
  test(`${scene}: пауза держит время и после закрытия, через 10 минут кот зовёт, «Продолжить» — с того же места`, async ({ page }) => {
    await open(page, scene)
    await pause(page).click()
    // бота нет — зовёт только открытый экран, и кот говорит это прямо (№165)
    await expect(page.getByText('Можешь отдохнуть. Не закрывай меня, и я напомню.')).toBeVisible()
    await expect(go(page)).toBeVisible()
    const at = await page.getByRole('timer').textContent()
    // девять минут — ещё не зовёт
    await page.clock.fastForward('09:00')
    await expect(page.getByText(CALL)).toHaveCount(0)
    await page.clock.fastForward('01:05')
    await expect(page.getByText(CALL)).toBeVisible()
    // закрыл и вернулся: время то же, кот зовёт сразу
    await page.reload()
    await expect(go(page)).toBeVisible()
    await expect(page.getByText(CALL)).toBeVisible()
    expect(await page.getByRole('timer').textContent()).toBe(at)
    await go(page).click()
    await expect(page.getByText(CALL)).toHaveCount(0)
    expect(Math.abs(parseInt((await page.getByRole('timer').textContent())!) - parseInt(at!))).toBeLessThanOrEqual(1)
    // вторая пауза в той же сессии
    await pause(page).click()
    await expect(go(page)).toBeVisible()
  })

test('закончил прямо с паузы: отдых в отработанные минуты не идёт', async ({ page }) => {
  await open(page, 'night')
  await page.evaluate(() => localStorage.setItem('naparnik:starts', JSON.stringify([{ id: 'a', date: '2026-12-29', startedAt: new Date(Date.now() - 5 * 60_000).toISOString(), label: 'Написать план', fromPlan: false, minutes: 0 }])))
  await pause(page).click()
  await page.clock.fastForward('30:00')
  await page.getByRole('button', { name: 'Сделал' }).click()
  await expect.poll(() => page.evaluate(() => Math.round((JSON.parse(localStorage.getItem('naparnik:starts')!) as { minutes?: number }[])[0].minutes ?? -1))).toBe(5)
})

test('кнопки под таймером не налезают друг на друга', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  for (const scene of ['night', 'glade']) {
    await open(page, scene).catch(() => {})
    await page.evaluate((s) => localStorage.setItem('naparnik:focusScene', s), scene)
    await page.reload()
    const label = async (t: string) => (await page.getByText(t, { exact: true }).boundingBox())!
    const [a, b, c] = [await label('+5 мин'), await label('Сделать паузу'), await label('мысль')]
    expect(a.x + a.width).toBeLessThan(b.x)
    expect(b.x + b.width).toBeLessThan(c.x)
  }
})

test('браузер связан с ботом: пауза просит напомнить, «Продолжить» снимает напоминание — и после закрытия страницы', async ({ page }) => {
  const sent: Record<string, unknown>[] = []
  await page.route('**/api/tg/pause', (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>
    sent.push(body)
    return r.fulfill({ json: { note: body.drop ? null : 'msg_1' } })
  })
  await page.route('**/api/tg/status', (r) => r.fulfill({ json: { available: true, linked: true, active: true } }))
  await page.addInitScript(() => localStorage.setItem('naparnik:tg', JSON.stringify({ token: 'жетон', state: { available: true, linked: true } })))
  await open(page, 'night')
  await pause(page).click()
  // бот позовёт и при закрытом экране
  await expect(page.getByText('Можешь отдохнуть, я напомню.')).toBeVisible()
  await expect.poll(() => sent.length).toBe(1)
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('naparnik:activeSession')!) as { pauseNote?: string }).pauseNote)).toBe('msg_1')
  await page.reload()
  await go(page).click()
  await expect.poll(() => sent).toEqual([{ token: 'жетон' }, { token: 'жетон', drop: 'msg_1' }])
})

test('бота выключили или чат отвязали: кот сразу поправляет обещание (№165)', async ({ page }) => {
  await page.route('**/api/tg/status', (r) => r.fulfill({ json: { available: true, linked: true, active: true } }))
  await page.route('**/api/tg/pause', (r) => r.fulfill({ json: { note: null } }))
  await page.addInitScript(() => localStorage.setItem('naparnik:tg', JSON.stringify({ token: 'жетон', state: { available: true, linked: true } })))
  await open(page, 'night')
  await pause(page).click()
  const honest = page.getByText('Можешь отдохнуть. Не закрывай меня, и я напомню.')
  await expect(honest).toBeVisible()
  // после обновления страницы обещание не возвращается: номера напоминания в памяти нет
  await page.reload()
  await expect(go(page)).toBeVisible()
  await expect(honest).toBeVisible()
  await expect(page.getByText('Можешь отдохнуть, я напомню.')).toHaveCount(0)
})
