import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Что лежит на телефоне для работы без сети, кроме страниц (lib/offline-files.ts, 30.12). Новый рисунок экрана без строки в этом
 * списке без сети пропал бы молча
 */
const load = async (wide: boolean, base = '/pocket/base.js?v=0123456789') => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_POCKET_BASE', base)
  vi.stubGlobal('window', { matchMedia: () => ({ matches: wide }) })
  return import('@/lib/offline-files')
}
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
const file = (url: string) => url.replace(/\?.*/, '')

describe('файлы впрок', () => {
  it.each([{ on: 'телефон', wide: false }, { on: 'компьютер', wide: true }])('каждый файл есть и несёт версию содержимого: $on', async ({ wide }) => {
    const list = (await load(wide)).offlineFiles()
    for (const url of list) {
      // без версии адрес кэшировался бы навсегда вместе со старым рисунком; такие public/sw.js не берёт
      expect(url).toMatch(/^\/[^/][^?]*\?v=[0-9a-f]+$/)
      if (!url.startsWith('/pocket/')) expect(existsSync(`public${file(url)}`), url).toBe(true)
    }
    expect(new Set(list).size).toBe(list.length)
  })

  it('кот, все фоны таймера, маленькие картинки выбора и лапы разбивки — ни один новый рисунок не забыт', async () => {
    const phone = (await load(false)).offlineFiles().map(file)
    const wide = (await load(true)).offlineFiles().map(file)
    for (const dir of ['/scene/day', '/scene/ring', '/mascot/reveal', '/mascot/doll', '/mascot/poster'])
      for (const f of readdirSync(`public${dir}`)) {
        const p = `${dir}/${f}`
        // у экрана с кольцом в выборе фона одна картинка на все
        if (/ring\/(?!blue).*-mini/.test(p)) continue
        if (!/-wide\./.test(p)) (/-mini\./.test(p) || !existsSync(`public${p.replace('.webp', '-wide.webp')}`) ? [phone, wide] : [phone]).forEach((l) => expect(l, p).toContain(p))
        else expect(wide, p).toContain(p)
      }
  })

  it('шрифты, которыми написаны экраны', async () => {
    const list = (await load(false)).offlineFiles()
    // адрес тот же, что в стилях: иначе браузер просил бы свой
    const css = readFileSync('app/fonts.css', 'utf8')
    for (const url of list.filter((u) => u.startsWith('/fonts/'))) expect(css, url).toContain(`url("${url}")`)
    expect(list.filter((u) => u.startsWith('/fonts/manrope-'))).toHaveLength(10)
  })

  it('по важности: мелочи и фоны с кольцом, потом база планов, дневные рисунки последними', async () => {
    const list = (await load(false)).offlineFiles().map(file)
    const base = list.indexOf('/pocket/base.js')
    expect(list.indexOf('/scene/ring/newyear.webp')).toBeLessThan(base)
    expect(list.indexOf('/mascot/reveal/paw.webp')).toBeLessThan(base)
    expect(list.indexOf('/scene/day/glade.webp')).toBeGreaterThan(base)
  })

  it('базы в сборке нет (dev) — остальное всё равно сохраняется', async () => {
    const list = (await load(false, '')).offlineFiles()
    expect(list.some((u) => u.includes('pocket'))).toBe(false)
    expect(list.length).toBeGreaterThan(20)
  })

  it('без сервис-воркера: каждый файл дочитывается до конца, обрыв не роняет экран', async () => {
    const { storeFiles } = await load(false)
    const read: string[] = []
    const get = vi.fn(async (url: string) => {
      if (url === '/c') throw new TypeError('сеть пропала')
      let left = 3
      return { body: { getReader: () => ({ read: async () => (left-- ? { done: false } : (read.push(url), { done: true })) }) } }
    })
    vi.stubGlobal('fetch', get)
    await expect(storeFiles(['/a', '/b', '/c', '/d'])).resolves.toBeUndefined()
    expect(read).toEqual(['/a', '/b'])
    expect(get).toHaveBeenCalledTimes(3)
  })
})
