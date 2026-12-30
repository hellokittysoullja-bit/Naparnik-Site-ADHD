import { expect, test } from '@playwright/test'

/** «Изменить дело» в «Делах» (29.12): раньше опечатку можно было убрать только вместе с делом */
const seed = [
  { id: 'd1', title: 'Сдать отчот', createdAt: 2, steps: [{ text: 'Открыть файл отчёта', done: true }, { text: 'Вписать цифры за неделю' }, { text: 'Отправить' }] },
  { id: 'd2', title: 'Полить цветы', createdAt: 1, steps: [] },
]
test.beforeEach(async ({ page }) => {
  await page.goto('/app/deals')
  await page.evaluate((d) => localStorage.setItem('naparnik:deals', JSON.stringify(d)), seed)
  await page.reload()
})
const saved = (page: import('@playwright/test').Page) => page.evaluate(() => JSON.parse(localStorage.getItem('naparnik:deals')!))

test('правка: название, шаг, новый шаг и крестик; отметка «сделано» остаётся, после обновления всё на месте', async ({ page }) => {
  await page.getByRole('button', { name: 'Инструменты: Сдать отчот' }).click()
  await page.getByRole('button', { name: 'Изменить дело' }).click()
  const form = page.getByRole('form', { name: 'Правка: Сдать отчот' })
  // «Готово» сразу в кадре, а не под нижней панелью
  const nav = page.getByRole('navigation').last()
  const go = form.getByRole('button', { name: 'Готово' })
  await expect.poll(async () => (await nav.boundingBox())!.y - (await go.boundingBox())!.y - (await go.boundingBox())!.height).toBeGreaterThanOrEqual(0)
  await form.getByLabel('Название дела').fill('Сдать отчёт')
  await form.getByLabel('Шаг 2', { exact: true }).fill('Вписать цифры за месяц')
  await form.getByRole('button', { name: 'Убрать шаг 3' }).click()
  await form.getByRole('button', { name: 'Добавить шаг' }).click()
  await expect(form.getByLabel('Шаг 3', { exact: true })).toBeFocused()
  await form.getByLabel('Шаг 3', { exact: true }).fill('Отправить начальнику')
  // до «Готово» ничего не меняется
  expect((await saved(page))[0].title).toBe('Сдать отчот')
  await form.getByRole('button', { name: 'Готово' }).click()
  await expect(form).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: /^Сдать отчёт/ })).toBeVisible()
  expect((await saved(page))[0].steps).toEqual([{ text: 'Открыть файл отчёта', done: true }, { text: 'Вписать цифры за месяц' }, { text: 'Отправить начальнику' }])
})

test('«Отмена» ничего не меняет; занятое название — просьба кота, а не второе такое же дело', async ({ page }) => {
  await page.getByRole('button', { name: 'Инструменты: Сдать отчот' }).click()
  await page.getByRole('button', { name: 'Изменить дело' }).click()
  await page.getByLabel('Название дела').fill('полить цветы')
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(page.getByText('Такое дело уже есть')).toBeVisible()
  // пустое слово вместо названия: по карточке «Дело» его потом не узнать (№64)
  await page.getByLabel('Название дела').fill('дело')
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(page.getByText('Что это за дело?')).toBeVisible()
  await expect(page.getByText('Такое дело уже есть')).toHaveCount(0)
  await page.getByRole('button', { name: 'Отмена' }).click()
  expect(await saved(page)).toEqual(seed)
})

test('длинный шаг в правке виден целиком, а меню нижнего дела не прячется под панелью', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.getByRole('button', { name: 'Инструменты: Полить цветы' }).click()
  const del = page.getByRole('group', { name: 'Инструменты' }).getByRole('button', { name: 'Удалить дело' })
  const nav = page.getByRole('navigation').last()
  await expect.poll(async () => (await nav.boundingBox())!.y - (await del.boundingBox())!.y - (await del.boundingBox())!.height).toBeGreaterThanOrEqual(0)
  await page.getByRole('button', { name: 'Изменить дело' }).click()
  await page.getByRole('button', { name: 'Добавить шаг' }).click()
  const f = page.getByLabel('Шаг 1', { exact: true })
  await f.fill('Набрать воды в лейку, дать ей постоять до комнатной температуры и полить все цветы на окне')
  expect(await f.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
})
