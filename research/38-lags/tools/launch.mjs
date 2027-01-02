// запуск: сколько ждать живого экрана. node launch.mjs <порт> <CPU×> <экраны,…> [нет-воркера]
// для каждого экрана: первый раз в жизни / второй раз (хорошая сеть) / второй раз на плохой сети / без сети
import { chromium } from '@playwright/test'
import { SCREENS, seed } from './people.mjs'
import { spawn } from 'node:child_process'
const HERE = new URL('.', import.meta.url).pathname, [, , port = '3425', rate = 4, names = 'дом', nosw = ''] = process.argv
const NETS = { 'LTE': [70, 12000], 'плохая': [600, 700] }
const via = {}; let p0 = 4500 + (+port % 100) * 4
for (const [n, [rtt, kb]] of Object.entries(NETS)) { via[n] = p0++; via[n + '_'] = spawn('node', [HERE + 'slow.mjs', via[n], port, rtt, kb], { stdio: 'inherit' }) }
await new Promise((r) => setTimeout(r, 400))
const b = await chromium.launch()
for (const name of names.split(',')) {
  const [path, kind] = SCREENS[name], row = []
  for (const net of Object.keys(NETS)) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, serviceWorkers: nosw ? 'block' : 'allow' })
    await ctx.addInitScript(`(${seed})(${JSON.stringify(kind)})`)
    // «экран виден»: ничего не придержано, первый кадр уже нарисован; «живой» — код страницы ожил (React повесил обработчики)
    await ctx.addInitScript(() => {
      window.__t = {}
      const look = () => {
        const h = document.documentElement, b = document.body
        if (b && !window.__t.seen && !h.hasAttribute('data-hold') && !h.classList.contains('hero-wait') && b.getClientRects().length && document.querySelector('main,section,h1,textarea,input') && performance.getEntriesByName('first-contentful-paint').length) window.__t.seen = performance.now()
        if (b && !window.__t.live) { const x = document.querySelector('main button, main a, button'); if (x && Object.keys(x).some((k) => k.startsWith('__reactProps'))) window.__t.live = performance.now() }
        if (!window.__t.seen || !window.__t.live) requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    const open = async (offline) => {
      const p = await ctx.newPage(), c = await ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: +rate })
      const url = `http://localhost:${via[net]}${path}`
      if (offline) await ctx.setOffline(true)
      const ok = await p.goto(url, { waitUntil: 'commit', timeout: 60000 }).then(() => 1, (e) => 0)
      const t = ok ? await p.waitForFunction(() => window.__t?.seen && window.__t?.live && window.__t, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => null) : null
      if (offline) await ctx.setOffline(false)
      return [p, t]
    }
    const say = (t) => (t ? `${Math.round(t.seen)}/${Math.round(t.live)}` : 'нет')
    const [p1, first] = await open(); await p1.waitForTimeout(net === 'LTE' ? 12000 : 30000); await p1.close()
    const again = []; for (let i = 0; i < 3; i++) { const [p, t] = await open(); again.push(t); await p.waitForTimeout(700); await p.close() }
    again.sort((x, y) => (x?.live ?? 1e9) - (y?.live ?? 1e9))
    const [p3, off] = nosw ? [null, null] : await open(true); await p3?.close()
    row.push(`${net}: первый раз ${say(first)} | снова ${say(again[1])} | без сети ${say(off)}`)
    await ctx.close()
  }
  console.log(port, name, '|| виден/живой, мс ||', row.join(' || '))
}
await b.close(); for (const n of Object.keys(NETS)) via[n + '_'].kill()
