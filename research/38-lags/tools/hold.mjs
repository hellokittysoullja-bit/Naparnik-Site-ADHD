// сколько от касания до нового экрана в разметке и на экране, с замершим котом и без: node hold.mjs <порт> <CPU×> <0|1> [раз] [ссылка] [откуда] [признак]
import { chromium } from '@playwright/test'
import { SCREENS, seed } from './people.mjs'
const HERE = new URL('.', import.meta.url).pathname, [, , port = '3426', rate = 4, hold = '0', laps = '3', label = 'Поговорить', from = '/app', mark = '.chat-input-dock'] = process.argv
const b = await chromium.launch(), out = []
for (let i = 0; i < +laps; i++) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true }), p = await ctx.newPage(), c = await ctx.newCDPSession(p)
  await p.addInitScript(`(${seed})("old")`)
  await p.addInitScript(([hold, mark]) => {
    const raf = window.requestAnimationFrame.bind(window); let till = 0, t0 = 0
    if (hold === '1') window.requestAnimationFrame = (f) => performance.now() < till ? setTimeout(() => raf(f), till - performance.now()) : raf(f)
    addEventListener('click', () => { t0 = performance.now(); till = t0 + 600; const o = new MutationObserver(() => { if (!document.querySelector(mark)) return; o.disconnect(); till = 0; const a = performance.now() - t0; raf(() => setTimeout(() => { window.__r = [Math.round(a), Math.round(performance.now() - t0)] }, 0)) }); o.observe(document.body, { childList: true, subtree: true }) }, { capture: true, once: true })
  }, [hold, mark])
  await p.goto(`http://localhost:${port}${from}`, { waitUntil: 'load' }); await p.waitForTimeout(4500)
  await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency: 600, downloadThroughput: 50e3, uploadThroughput: 20e3 }); await c.send('Emulation.setCPUThrottlingRate', { rate: +rate }); await p.waitForTimeout(400)
  const x = await p.getByRole('link', { name: new RegExp(label) }).first().boundingBox(); await p.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2)
  out.push(await p.waitForFunction(() => window.__r, null, { timeout: 8000 }).then((h) => h.jsonValue()).catch(() => ['—', '—'])); await ctx.close()
}
console.log(hold === '1' ? 'кот замер ' : 'как сейчас', out.map((x) => x.join('→')).join('  ')); await b.close()
