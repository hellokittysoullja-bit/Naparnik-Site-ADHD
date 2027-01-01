// переходы по вкладкам: node tabs.mjs <порт> <CPU×> [кругов] [подробно] — от касания до готового нового экрана на стекле
import { chromium } from '@playwright/test'
import { SCREENS, seed } from './people.mjs'
const HERE = new URL('.', import.meta.url).pathname, [, , port = 3425, rate = 4, rounds = 2, deep = ''] = process.argv
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, serviceWorkers: 'block' })
const p = await ctx.newPage(), c = await ctx.newCDPSession(p)
await p.route('**/api/**', (r) => r.fulfill({ json: { text: null } })); await p.addInitScript(`(${seed})("old")`)
await p.addInitScript(() => {
  const MARK = { '/app': 'textarea, input', '/app/world': 'canvas,[aria-label*="остров" i]', '/app/deals': 'li.deal-card', '/app/session': 'main textarea, main input' }
  window.__go = (to) => {
    const t0 = performance.now(), r = (window.__r = { long: 0 })
    const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) r.long += e.duration }); po.observe({ type: 'longtask' })
    const look = () => {
      const t = performance.now() - t0, tab = document.querySelector(`nav a[href="${to}"]`)
      if (!r.lit && (tab?.classList.contains('text-primary') || tab?.hasAttribute('data-active'))) r.lit = t
      if (location.pathname === to && !r.shown) {
        const m = [...document.querySelectorAll('[data-app-scroll] ' + MARK[to].split(',').join(', [data-app-scroll] '))].find((x) => x.getClientRects().length)
        if (m) { r.shown = t }
      }
      if (r.shown && r.lit) { r.done = 1; po.disconnect(); return }
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  addEventListener('touchstart', (e) => { const a = e.target.closest?.('nav a'); if (a) window.__go(new URL(a.href).pathname) }, true)
})
await p.goto(`http://localhost:${port}/app`, { waitUntil: 'load' }); await p.waitForTimeout(5000)
await c.send('Emulation.setCPUThrottlingRate', { rate: +rate }); await p.waitForTimeout(800)
const rows = {}
for (let i = 0; i < +rounds; i++) for (const to of ['/app/world', '/app/deals', '/app/session', '/app']) {
  if (deep) { await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 200 }); await c.send('Profiler.start') }
  const x = await p.locator(`nav a[href="${to}"]`).boundingBox(); await p.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2)
  await p.waitForFunction(() => window.__r?.done, null, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(1300)
  const r = await p.evaluate(() => window.__r); (rows[to] ??= []).push(`${Math.round(r.lit)}/${Math.round(r.shown)} (занято ${Math.round(r.long)})`)
  if (deep) {
    const { profile } = await c.send('Profiler.stop'), self = {}, dt = profile.timeDeltas, by = new Map(profile.nodes.map((n) => [n.id, n]))
    profile.samples.forEach((id, k) => { const n = by.get(id); const f = n.callFrame, key = (f.functionName || '(без имени)') + ' ' + f.url.split('/').pop().slice(0, 22) + ':' + f.lineNumber; self[key] = (self[key] || 0) + dt[k] / 1000 })
    console.log(i, to, Object.entries(self).filter(([k]) => !/^\(idle/.test(k)).sort((a, z) => z[1] - a[1]).slice(0, 14).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' | '))
  }
}
console.log(port, `CPU×${rate}`, 'подсветка/экран, мс'); for (const [k, v] of Object.entries(rows)) console.log(k.padEnd(14), v.join('  →  '))
await b.close()
