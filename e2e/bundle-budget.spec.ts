import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'

// Бюджет веса кода по страницам (аудит архитектуры 11.11, §6): 37 КБ постера кота месяцами ехали в общем коде на все
// страницы, и никто не заметил — проверки веса не было. Считаем то, что страница грузит обязательно: скрипты из её HTML
// (`<script src>` в /_next/static), в gzip — так же, как «First Load JS» в отчёте сборки Next. Предел — замер 11.11
// + 5 %: вырос код страницы — тест красный, и рост либо оправдан (поднять предел в том же коммите), либо это утечка.
// 13.11, Дом «Привал»: чат ушёл с Дома на /app/chat — Дом легче на 112 КБ (421 → 310). Остальные страницы выросли на
// 4–10 КБ без нового кода в них: сборщик стал класть карту версий файлов (lib/asset-versions.ts — её теперь берут и сцена
// лендинга на Доме, и кот, и шрифты) в два общих куска сразу. Это перераскладка, а не утечка кода страниц; разобрать —
// отдельной задачей. Пределы — замер 13.11 + запас как раньше.
// 14.11, оптимизация скорости: постер героя ушёл из JS в CSS лендинга и теста (/ 316 → 286, /sdvg-test 280 → 250),
// библиотека анимаций — из первого пакета экранов /app, где она не нужна сразу (/app 307 → 266, /app/world 291 → 250).
// 15.11, ветка «лучшее из восьми»: Фокус вырос на новые возможности экрана (вопрос про силы, круглые кнопки под
// таймером, выбор звука и два новых синтезатора, хранилище дел, карточка итога); листы «Готовые дела», «Как дробить»,
// карточки итога, напоминание в Telegram и файл календаря грузятся отдельно, по требованию (без этого было 336).
// Остальные экраны /app прибавили 1–2 КБ общего кода: вкладка «Дела» и пилюля идущей сессии в меню, просьбы к коту в
// снимке памяти; знакомство — пять текстов «почему так».
// 30.12, тир S: проверка «это беда или дело» и разбор слов работают в самом телефоне, без сети и без нейросети, и весят 50 КБ.
// В первой загрузке они открывали Фокус и «Дела» на 0,5 с позже (3G, CPU ×4), поэтому едут следом за первым кадром
// (lib/words.ts, сторож — tests/unit/everywhere.test.ts). Осталось +0,1…0,2 с на 3G в первый в жизни заход; Дом отвечает раньше
// прежнего. Остальной рост — черновики, «Назад», честный конец сессии, кнопки звонка: они нужны сразу.
// 30.12, база в телефоне: сама она едет отдельным файлом в простое, а страницы стали легче на 3–7 КБ — память тянула за собой на
// каждую из них правила дел, дважды (теперь начало текста — lib/start-of.ts).
// 31.12, лаги: библиотека чата и zod на телефон не едут, 404 и экран ошибки — отдельно, анимации — только нужная часть; пределы опущены до
// замера + 5 % (`research/38-lags/`).
const BUDGET_KB: Record<string, number> = {
  '/': 272, // 11.11: 299; 13.11: 318; 14.11: 286; 31.12: 259
  '/app/start': 331, // 11.11: 298; 13.11: 318; 15.11: 323; 30.12: 330; 31.12: 316
  '/app/session': 353, // 11.11: 297; 13.11: 316; 15.11: 332; 30.12: 340; 31.12: 336
  '/app': 278, // 11.11: 398; 13.11: 421 → 310 (новый Дом, чат на /app/chat); 14.11: 266; 30.12: 268; 31.12: 265
  '/app/chat': 373, // 30.12: 445; 15.11: 438; прежний Дом с перепиской: 13.11 — 432 (421 на /app + та же перераскладка общих кусков); 31.12: 355
  '/app/deals': 322, // 30.12: 318 (до тира S — 299); 31.12: 307
  '/app/stuck': 307, // 30.12: 307 (до тира S — 288); 31.12: 293
  '/app/world': 257, // 11.11: 273; 13.11: 293; 14.11: 250; 30.12: 258; 31.12: 244
  '/sdvg-test': 243, // 11.11: 263; 13.11: 281; 14.11: 250; 30.12: 263; 31.12: 231
  '/app/start/after': 317, // 11.11: 301; 13.11: 321; 15.11: 327; 31.12: 302
}

for (const [path, kb] of Object.entries(BUDGET_KB)) {
  test(`первая загрузка JS ${path} ≤ ${kb} КБ (gzip)`, async ({ request }) => {
    const html = await (await request.get(path)).text()
    const srcs = [...new Set([...html.matchAll(/<script[^>]+src="([^"]*\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]))]
    expect(srcs.length).toBeGreaterThan(0)
    let bytes = 0
    for (const src of srcs) bytes += gzipSync(await (await request.get(src)).body(), { level: 9 }).length
    const got = Math.round(bytes / 1024)
    expect(got, `${path}: ${got} КБ в ${srcs.length} файлах`).toBeLessThanOrEqual(kb)
  })
}

async function firstLoadScripts(request: import('@playwright/test').APIRequestContext, path: string) {
  const html = await (await request.get(path)).text()
  const srcs = [...new Set([...html.matchAll(/<script[^>]+src="([^"]*\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]))]
  return { html, code: await Promise.all(srcs.map(async (s) => (await request.get(s)).text())) }
}

// 14.11: постер героя (data-URI ~38 КБ) ехал дважды — в HTML и в JS-пакете страницы. Теперь он только в CSS лендинга
// и теста (app/hero-poster.css); в коде страницы его быть не должно.
for (const path of ['/', '/sdvg-test']) {
  test(`постер героя ${path} не в JS и не в HTML — только в CSS страницы`, async ({ request }) => {
    const { html, code } = await firstLoadScripts(request, path)
    expect(code.some((c) => c.includes('data:image/webp;base64'))).toBe(false)
    expect(html.includes('data:image/webp;base64')).toBe(false)
    expect(html).toContain('cat-poster-inline')
  })
}

// 31.12: экран 404 Next клал внутрь каждой страницы вместе с его кодом (небо, гряда, скрипт первого кадра) — ~25 КБ на лендинге и тесте
for (const path of ['/', '/sdvg-test', '/app']) {
  test(`экрана 404 нет внутри ${path}`, async ({ request }) => {
    const { html, code } = await firstLoadScripts(request, path)
    expect([html, ...code].filter((text) => text.includes('такой страницы не знаю'))).toHaveLength(0)
  })
}
test('404: свой экран с котом и дорогой домой, код 404, поисковикам не нужен', async ({ page }) => {
  const answer = await page.goto('/takoy-stranitsy-net')
  expect(answer!.status()).toBe(404)
  await expect(page.getByText('Хм, я такой страницы не знаю.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Напарник растерян' })).toBeVisible()
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await page.getByRole('link', { name: 'Домой, к котику' }).or(page.getByRole('button', { name: 'Домой, к котику' })).click()
  await expect(page).toHaveURL(/\/app$/)
})

// 14.11: на Доме библиотека анимаций нужна только пилюле меню, и та грузит её отдельно после загрузки страницы
test('Дом: библиотеки анимаций нет в первом пакете кода', async ({ request }) => {
  const { code } = await firstLoadScripts(request, '/app')
  expect(code.some((c) => c.includes('framerAppearId'))).toBe(false)
})

// 14.11: слои кота на Доме объявлены в HTML (иначе начинали качаться после разбора всего кода, ~3 с на 3G); на
// лендинге и в знакомстве — нет: там они отнимали сеть у кода и главного текста
test('слои куклы предзагружаются только на Доме', async ({ request }) => {
  const head = async (p: string) => (await (await request.get(p)).text()).slice(0, 20000)
  expect(await head('/app')).toMatch(/<link[^>]+rel="preload"[^>]+mascot\/doll\/rig\.json/)
  expect(await head('/app')).toMatch(/<link[^>]+rel="preload"[^>]+mascot\/doll\/body\.webp/)
  for (const p of ['/?intro=1', '/app/start']) expect(await head(p)).not.toContain('mascot/doll/')
})

// 14.11: подпись Дома была моноширинной, и Google тянул латинский файл (40 КБ) ради «?» и пробела. С 17.11 подпись —
// Manrope 800 (как строка над кнопкой, только жирнее, владелец): латинские файлы Дому не нужны ни моноширинного, ни Manrope 800
test('Дом: подпись своим шрифтом без латинских файлов', async ({ page }) => {
  const fonts: string[] = []
  page.on('request', (r) => { if (r.url().includes('/fonts/')) fonts.push(r.url()) })
  await page.goto('/app')
  await expect(page.getByText('Какое дело сейчас висит?')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => fonts.some((f) => f.includes('manrope-800-cyr'))).toBe(true)
  expect(fonts.some((f) => f.includes('jetbrains-mono-latin.') || f.includes('manrope-800-lat'))).toBe(false)
  expect(await page.getByText('Какое дело сейчас висит?').evaluate((e) => getComputedStyle(e).fontWeight)).toBe('800')
})
