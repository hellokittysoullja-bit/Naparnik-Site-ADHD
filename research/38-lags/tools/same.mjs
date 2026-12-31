// Та же ли картинка у двух сборок, до пикселя: node same.mjs <порт было> <порт стало> <экраны,…|все>
//
// Часы, случайность и анимации остановлены в одном моменте, кот (WebGL) и видео спрятаны: их кадры от запуска к запуску разные.
// SIZES=390x844@3,1280x800@1  HOURS=21,12  T=4000 (момент анимаций, мс)  SCROLL=0,0.5,1  RM=1 («уменьшить движение»)  OUT=папка
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { pick, SCREENS, seed } from './people.mjs'

const [, , was, now, names = 'все'] = process.argv
const env = process.env
const numbers = (v, or) => (v ?? or).split(',').map(Number)
const sizes = (env.SIZES ?? '390x844@3').split(',').map((s) => s.split(/[x@]/).map(Number))
const hours = numbers(env.HOURS, '21')
const times = numbers(env.T, '4000')
const scrolls = numbers(env.SCROLL, '0')
const dir = env.OUT ?? join(tmpdir(), 'naparnik-same')
mkdirSync(dir, { recursive: true })

// плотность экрана настоящая: подделка deviceScaleFactor ставит слои по целым точкам CSS, а телефон — по пикселям
const browsers = new Map()
function browser([w, h, dpr = 1]) {
  const key = `${w}x${h}@${dpr}`
  if (!browsers.has(key)) browsers.set(key, chromium.launch({ args: [`--force-device-scale-factor=${dpr}`, `--window-size=${w},${h}`, '--hide-scrollbars'] }))
  return browsers.get(key)
}

async function shots(port, name, size, hour, t, tag) {
  const [path, kind] = SCREENS[name]
  const ctx = await (await browser(size)).newContext({ viewport: null, locale: 'ru-RU', hasTouch: size[0] < 700, serviceWorkers: 'block', reducedMotion: env.RM ? 'reduce' : 'no-preference' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('  ошибка на', port, String(e).slice(0, 160)))
  await page.clock.install({ time: new Date(2026, 10, 20, hour, 5) })
  await page.route('**/api/**', (r) => r.fulfill({ json: { text: null } }))
  await page.addInitScript(() => {
    let s = 7
    Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  })
  await page.addInitScript(`(${seed})(${JSON.stringify(kind)})`)
  await page.addInitScript(() => localStorage.setItem('naparnik:ridgeSeen', '9'))
  await page.goto(`http://localhost:${port}${path}`, { waitUntil: 'load' })
  await page.clock.runFor(2500)
  await page.waitForTimeout(700)
  await page.evaluate((t) => {
    for (const a of document.getAnimations()) {
      a.pause()
      a.currentTime = t
    }
  }, t)
  await page.addStyleTag({ content: 'video, [data-cat-ready] canvas { visibility: hidden !important } * { caret-color: transparent !important }' })
  const files = []
  for (const k of scrolls) {
    await page.evaluate((k) => {
      const long = (e) => e.scrollHeight - e.clientHeight
      const scrolls = [...document.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY))
      const box = [document.scrollingElement, ...scrolls].sort((a, b) => long(b) - long(a))[0]
      box.scrollTop = long(box) * k
    }, k)
    await page.waitForTimeout(200)
    files.push(join(dir, `${tag}-${k}.png`))
    await page.screenshot({ path: files.at(-1) })
  }
  await ctx.close()
  return files
}

const COMPARE = `
import sys, numpy as np
from PIL import Image
a, b = (np.asarray(Image.open(f).convert('RGB')).astype(int) for f in sys.argv[1:3])
d = np.abs(a - b).max(2)
Image.fromarray(np.clip(d * 8, 0, 255).astype('uint8')).save(sys.argv[3])
print('наибольшая %3d  средняя %.3f  >8: %.4f%%  >24: %.4f%%' % (d.max(), d.mean(), (d > 8).mean() * 100, (d > 24).mean() * 100))
`
for (const name of pick(names))
  for (const size of sizes)
    for (const hour of hours)
      for (const t of times) {
        const tag = `${name}-${size.join('x')}-${hour}ч-${t}`
        const [a, b] = await Promise.all([shots(was, name, size, hour, t, `${tag}-было`), shots(now, name, size, hour, t, `${tag}-стало`)])
        a.forEach((file, i) => {
          const said = execFileSync('python3', ['-c', COMPARE, file, b[i], file.replace('-было', '-разница')]).toString().trim()
          console.log(tag.padEnd(34), 'прокрутка', String(scrolls[i]).padEnd(4), said)
        })
      }
for (const b of browsers.values()) await (await b).close()
