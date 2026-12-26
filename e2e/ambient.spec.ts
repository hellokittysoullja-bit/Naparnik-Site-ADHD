import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import ts from 'typescript'

// Владелец 26.12: «костёр и другие звуки слышно только через наушники, а через обычный динамик — нет»

test('звуки слышны из динамика телефона (выше 500 Гц) и не бьют по ушам в наушниках', async ({ page }) => {
  const js = ts.transpileModule(readFileSync('lib/ambient.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  await page.goto('about:blank')
  const db = await page.evaluate(async (code) => {
    const m = await import(/* @vite-ignore */ URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    const level = async (kind: string, phone: boolean) => {
      const ac = new OfflineAudioContext(1, 48_000 * 8, 48_000)
      const out = ac.createGain()
      const hp = ac.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = phone ? 500 : 1
      out.connect(hp).connect(ac.destination)
      m.buildBed(ac, kind, out)
      const d = (await ac.startRendering()).getChannelData(0)
      return 10 * Math.log10(d.reduce((s, x) => s + x * x, 0) / d.length)
    }
    const r: Record<string, { all: number; phone: number }> = {}
    for (const k of ['fire', 'rain', 'noise']) r[k] = { all: await level(k, false), phone: await level(k, true) }
    return r
  }, js)
  for (const [k, v] of Object.entries(db)) {
    // было: костёр −59, ровный шум −47 дБ
    expect(v.phone, `${k}: динамик`).toBeGreaterThan(-32)
    expect(v.all, `${k}: наушники`).toBeLessThan(-22)
  }
})

test('выбранный звук играет и в беззвучном режиме iPhone, «Тишина» возвращает как было', async ({ page }) => {
  await page.addInitScript(() => {
    const s = { type: 'auto' }
    Object.defineProperty(navigator, 'audioSession', { value: s })
    const Real = window.AudioContext
    const w = window as unknown as { acs: AudioContext[] }
    w.acs = []
    window.AudioContext = class extends Real {
      constructor() {
        super()
        w.acs.push(this)
      }
    }
    localStorage.setItem('naparnik:activeSession', JSON.stringify({ startedAt: Date.now() - 60_000, minutes: 25, task: 'Открыть файл', startId: 'a' }))
  })
  const session = () => page.evaluate(() => (navigator as unknown as { audioSession: { type: string } }).audioSession.type)
  await page.goto('/app/session')
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 10_000 })
  expect(await session()).toBe('auto')
  await page.getByRole('button', { name: /^Звук/ }).click()
  await page.getByRole('menuitemradio', { name: 'Костёр' }).click()
  await expect.poll(session).toBe('playback')
  await expect.poll(() => page.evaluate(() => (window as unknown as { acs: AudioContext[] }).acs.some((a) => a.state === 'running'))).toBe(true)
  await page.getByRole('button', { name: /^Звук/ }).click()
  await page.getByRole('menuitemradio', { name: 'Тишина' }).click()
  await expect.poll(session).toBe('auto')
})
