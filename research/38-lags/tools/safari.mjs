// Плавность на движке Safari (WebKitGTK) в песочнице: node safari.mjs <порт> <экраны,…|все>
//
// Один раз: apt-get install -y webkit2gtk-driver xvfb dbus-x11. Мерить по одному запуску: два рядом или занятая машина портят
// цифры в разы. Видеокарты здесь нет, рисует процессор, поэтому верить только сравнению двух сборок, а не самим числам.
import { spawn } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { pick, SCREENS, seed } from './people.mjs'

const [, , port = '3000', names = 'все'] = process.argv
const DRIVER = 4499
const DISPLAY = ':97'
const [W, H, SCALE] = [390, 844, 2]
const wait = (ms) => new Promise((go) => setTimeout(go, ms))

const env = {
  ...process.env,
  DISPLAY,
  GDK_SCALE: String(SCALE),
  GDK_BACKEND: 'x11',
  NO_AT_BRIDGE: '1',
  LIBGL_ALWAYS_SOFTWARE: '1',
  WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1',
  http_proxy: '',
  https_proxy: '',
  HTTP_PROXY: '',
  HTTPS_PROXY: '',
}
const screen = spawn('Xvfb', [DISPLAY, '-screen', '0', `${(W + 200) * SCALE}x${(H + 300) * SCALE}x24`, '+extension', 'GLX'], { stdio: 'ignore' })
await wait(600)
const driver = spawn('dbus-run-session', ['--', 'WebKitWebDriver', `--port=${DRIVER}`], { env, stdio: 'ignore', detached: true })
await wait(900)

async function call(method, path, body) {
  const r = await fetch(`http://127.0.0.1:${DRIVER}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  const { value } = await r.json()
  if (value?.error) throw new Error(value.message)
  return value
}

/** время процессора по потокам наших процессов WebKit, мс: главный поток страницы, сборка слоёв, «видеокарта» */
function threads() {
  const out = {}
  for (const pid of readdirSync('/proc').filter((x) => /^\d+$/.test(x)))
    try {
      if (!readFileSync(`/proc/${pid}/environ`, 'utf8').includes(`DISPLAY=${DISPLAY}\0`)) continue
      if (!/\((WebKit|MiniBrowser)/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))) continue
      for (const tid of readdirSync(`/proc/${pid}/task`)) {
        const stat = readFileSync(`/proc/${pid}/task/${tid}/stat`, 'utf8')
        const name = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'))
        const field = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
        out[`${name}|${tid}`] = (+field[11] + +field[12]) * 10
      }
    } catch {
      /* процесс уже ушёл */
    }
  return out
}

try {
  const { sessionId } = await call('POST', '/session', {
    capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } },
  })
  const at = `/session/${sessionId}`
  const go = (url) => call('POST', `${at}/url`, { url })
  const run = (code, ...args) => call('POST', `${at}/execute/sync`, { script: `return (${code}).apply(null, arguments)`, args })
  const size = (width, height) => call('POST', `${at}/window/rect`, { width, height })
  await size(W, H)
  await go('about:blank')
  const [w, h] = await run('function () { return [innerWidth, innerHeight] }')
  await size(2 * W - w, 2 * H - h)
  for (const name of pick(names)) {
    const [path, kind] = SCREENS[name]
    await go(`http://localhost:${port}/robots.txt`)
    await run(`function (k) { localStorage.clear(); sessionStorage.clear(); (${seed})(k) }`, kind)
    await go(`http://localhost:${port}${path}`)
    await wait(4500)
    await run('function () { window.__n = 0; const f = () => { window.__n++; requestAnimationFrame(f) }; requestAnimationFrame(f) }')
    await wait(1000)
    const frames = () => run('function () { return window.__n }')
    const [n0, from, t0] = [await frames(), threads(), Date.now()]
    await wait(3000)
    const [n1, to, ms] = [await frames(), threads(), Date.now() - t0]
    const n = Math.max(1, n1 - n0)
    const each = (re) => (Object.keys(to).filter((k) => re.test(k)).reduce((sum, k) => sum + to[k] - (from[k] ?? 0), 0) / n).toFixed(1).padStart(6)
    console.log(`${name.padEnd(11)} кадров/с ${String(Math.round((n / ms) * 1000)).padStart(3)} | на кадр, мс: страница ${each(/^WebKitWebProces/)} | сборка ${each(/ompositor|^Skia/)} | «видеокарта» ${each(/llvmpipe/)}`)
  }
  await call('DELETE', at).catch(() => {})
} finally {
  process.kill(-driver.pid)
  screen.kill()
}
