import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACK_BOOT } from '@/lib/back-boot'

/**
 * «Назад» закрывает открытое раньше, чем уводит с экрана (lib/back-stack.ts, №56). История — поддельная, но с правилами
 * настоящей: back() и forward() срабатывают не сразу, popstate приходит уже на новой записи, новая запись стирает всё
 * впереди, а слушатели окна зовутся в том порядке, в каком их поставили (capture не помогает). Роутер Next встаёт раньше,
 * чем приезжает наш код, и обязан не узнавать о заслонке
 */
type Rec = { state: unknown; url: string }
function browser(start = '/app/deals', before: string[] = ['/app']) {
  const recs: Rec[] = [...before.map((url) => ({ state: { __NA: true }, url })), { state: { __NA: true, tree: 'a' }, url: start }]
  let at = recs.length - 1
  const pops: ((e: PopStateEvent) => void)[] = []
  const router: string[] = []
  const abs = (u: string) => new URL(u, 'http://site.ru').href
  const go = (d: number) =>
    setTimeout(() => {
      const next = at + d
      if (next < 0 || next >= recs.length) {
        left.push(next < 0 ? 'вышли с сайта' : 'дальше некуда')
        return
      }
      at = next
      let stopped = false
      const e = { state: recs[at].state, stopImmediatePropagation: () => (stopped = true) } as unknown as PopStateEvent
      for (const f of [...pops]) if (!stopped) f(e)
    }, 5)
  const left: string[] = []
  const own = {
    get state() {
      return recs[at].state
    },
    get length() {
      return recs.length
    },
    pushState: (state: unknown, _t: string, u?: string | URL | null) => {
      recs.splice(at + 1)
      recs.push({ state, url: u ? new URL(String(u), abs(recs[at].url)).pathname + new URL(String(u), abs(recs[at].url)).search : recs[at].url })
      at++
    },
    replaceState: (state: unknown, _t: string, u?: string | URL | null) => {
      const x = u ? new URL(String(u), abs(recs[at].url)) : null
      recs[at] = { state, url: x ? x.pathname + x.search : recs[at].url }
    },
    back: () => go(-1),
    forward: () => go(1),
  }
  const history = Object.defineProperties({}, Object.getOwnPropertyDescriptors(own)) as typeof own
  const window = {
    history,
    location: {
      get href() {
        return abs(recs[at].url)
      },
      get pathname() {
        return new URL(abs(recs[at].url)).pathname
      },
    },
    addEventListener: (name: string, f: (e: PopStateEvent) => void) => void (name === 'popstate' && pops.push(f)),
    removeEventListener: () => {},
  }
  /** страница загрузилась заново: прежний код исчез, история осталась. Строка из <head>, потом роутер, потом наш код */
  const reload = () => {
    pops.length = 0
    delete (window as { __back?: unknown }).__back
    Object.defineProperties(history, Object.getOwnPropertyDescriptors(own))
    new Function('window', 'addEventListener', BACK_BOOT)(window, window.addEventListener)
    pops.push(() => router.push(recs[at].url))
  }
  return { window, recs, router, left, reload, get url() { return recs[at].url }, get at() { return at } }
}

let b: ReturnType<typeof browser>
let back: typeof import('@/lib/back-stack')
/** открыть сайт (или обновить страницу): код заново, история прежняя */
async function open(from?: ReturnType<typeof browser>) {
  b = from ?? browser()
  b.reload()
  vi.resetModules()
  vi.stubGlobal('window', b.window)
  back = await import('@/lib/back-stack')
}
const settle = () => vi.advanceTimersByTimeAsync(200)
/** нажать «назад» телефона */
const press = async () => {
  b.window.history.back()
  await settle()
}
const goTo = async (url: string) => {
  b.window.history.pushState({ __NA: true, tree: url }, '', url)
  await settle()
}

beforeEach(async () => {
  vi.useFakeTimers()
  await open()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('«назад» закрывает открытое, а экран стоит', () => {
  it('один лист: «назад» закрывает его, роутер ничего не знает; ещё раз — уходит с экрана', async () => {
    const closed: string[] = []
    const off = back.pushBack(() => {
      closed.push('лист')
      off()
    })
    await settle()
    expect(b.url).toBe('/app/deals')
    await press()
    expect(closed).toEqual(['лист'])
    expect(b.url).toBe('/app/deals')
    expect(b.router).toEqual([])
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('лист поверх листа закрывается по одному, сверху вниз', async () => {
    const closed: string[] = []
    const open1 = (name: string) => {
      const off = back.pushBack(() => {
        closed.push(name)
        off()
      })
    }
    open1('правка')
    open1('помощь')
    await settle()
    await press()
    expect(closed).toEqual(['помощь'])
    await press()
    expect(closed).toEqual(['помощь', 'правка'])
    expect(b.url).toBe('/app/deals')
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('закрыли крестиком — лишнего «назад» не нужно: одно нажатие уводит с экрана', async () => {
    const off = back.pushBack(() => {})
    await settle()
    off()
    await settle()
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('открыли и закрыли десять раз — записи в истории не копятся', async () => {
    const before = b.window.history.length
    for (let i = 0; i < 10; i++) {
      const off = back.pushBack(() => {})
      await settle()
      off()
      await settle()
    }
    expect(b.window.history.length).toBeLessThanOrEqual(before + 1)
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('из открытого листа перешли на другой экран: «назад» возвращает, а второй раз не нужен впустую', async () => {
    const off = back.pushBack(() => {})
    await settle()
    off()
    await goTo('/app/session?step=x')
    await press()
    expect(b.url).toBe('/app/deals')
    await press()
    expect(b.router.at(-1)).toBe('/app')
  })
  it('страница обновилась с открытым листом: заслонка осталась одна — «назад» проходит её насквозь', async () => {
    back.pushBack(() => {})
    await settle()
    const old = b
    await open(old)
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('пока лист открыт, адрес экрана поменялся (ответ в знакомстве) — после «назад» адрес новый', async () => {
    const off = back.pushBack(() => off())
    await settle()
    b.window.history.replaceState({ __NA: true, tree: 'b' }, '', '/app/deals?step=3')
    await press()
    expect(b.url).toBe('/app/deals?step=3')
    expect(b.router).toEqual([])
  })
  it('шаги мастера: «назад» идёт по шагам, а не выходит — заслонка встаёт снова сама', async () => {
    let step = 0
    const enter = () => {
      step++
      const off = back.pushBack(() => {
        step--
        off()
      })
    }
    enter()
    await settle()
    enter()
    await settle()
    enter()
    await settle()
    expect(step).toBe(3)
    await press()
    await press()
    await press()
    expect(step).toBe(0)
    expect(b.router).toEqual([])
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('экран открыт первым на сайте: «назад» закрывает лист и не выбрасывает с сайта', async () => {
    await open(browser('/app/deals', []))
    let closed = 0
    const off = back.pushBack(() => {
      closed++
      off()
    })
    await settle()
    await press()
    expect([closed, b.url, b.left]).toEqual([1, '/app/deals', []])
  })
  it('без открытого — история не трогается вовсе', async () => {
    const recs = JSON.stringify(b.recs)
    await settle()
    expect(JSON.stringify(b.recs)).toBe(recs)
    await press()
    expect(b.router).toEqual(['/app'])
  })
  it('«вперёд» после закрытого листа не открывает пустую копию экрана как новый экран', async () => {
    const off = back.pushBack(() => off())
    await settle()
    await press()
    b.window.history.forward()
    await settle()
    expect(b.url).toBe('/app/deals')
    await press()
    await press()
    expect(b.router.at(-1)).toBe('/app')
  })
  it('Safari запретил новые записи: лист работает, «назад» уводит с экрана, ничего не падает', async () => {
    b.window.history.pushState = () => {
      throw new DOMException('100 per 30 seconds', 'SecurityError')
    }
    expect(() => back.pushBack(() => {})).not.toThrow()
    await settle()
    await press()
    expect(b.router).toEqual(['/app'])
  })
})

describe('есть ли куда возвращаться', () => {
  it('открыли по ссылке — некуда; перешли на другой экран — есть; вернулись — снова некуда; «вперёд» — есть', async () => {
    await open(browser('/app/session?step=x', []))
    const none = vi.fn()
    back.goBack(none)
    expect(none).toHaveBeenCalledOnce()
    expect(back.canGoBack()).toBe(false)
    await goTo('/app/deals')
    expect(back.canGoBack()).toBe(true)
    back.goBack(none)
    await settle()
    expect([b.url, back.canGoBack()]).toEqual(['/app/session?step=x', false])
    expect(none).toHaveBeenCalledOnce()
    b.window.history.forward()
    await settle()
    expect(back.canGoBack()).toBe(true)
  })
  it('обновили страницу, сменился адрес того же экрана или экран на его месте — счёт не сбился', async () => {
    await open(browser('/app', []))
    await goTo('/app/deals')
    await goTo('/app/session?step=x&break=1')
    b.window.history.replaceState({ __NA: true }, '', '/app/session')
    await open(b)
    expect(back.canGoBack()).toBe(true)
    b.window.history.replaceState({ __NA: true }, '', '/app/world')
    await press()
    expect([b.url, back.canGoBack()]).toEqual(['/app/deals', true])
    await press()
    expect([b.url, back.canGoBack()]).toEqual(['/app', false])
  })
  it('заслонка листа — не экран: из-за неё «назад» не выбросит с сайта', async () => {
    await open(browser('/app/deals', []))
    const off = back.pushBack(() => off())
    await settle()
    expect(back.canGoBack()).toBe(false)
    off()
    expect(back.canGoBack()).toBe(false)
    await goTo('/app/session')
    expect(back.canGoBack()).toBe(true)
    await press()
    expect(back.canGoBack()).toBe(false)
  })
})

describe('стек без истории (кнопка «Назад» Telegram)', () => {
  it('в Telegram заслонок нет: закрывает closeTop, история не тронута', async () => {
    const tg = browser()
    Object.assign(tg.window, { __tg: { p: {} } })
    await open(tg)
    const before = b.window.history.length
    let closed = 0
    const seen: number[] = []
    back.onBackStack(() => seen.push(back.backStackSize()))
    const off = back.pushBack(() => {
      closed++
      off()
    })
    await settle()
    expect(b.window.history.length).toBe(before)
    expect(back.closeTop()).toBe(true)
    expect(back.closeTop()).toBe(false)
    expect([closed, seen]).toEqual([1, [1, 0]])
  })
  it('в Telegram кнопка узнаёт о каждом переходе: видна, пока есть куда вернуться', async () => {
    const tg = browser('/app', [])
    Object.assign(tg.window, { __tg: { p: {} } })
    await open(tg)
    const seen: boolean[] = []
    back.onBackStack(() => seen.push(back.canGoBack()))
    await goTo('/app/deals')
    await goTo('/app/session')
    await press()
    await press()
    expect(seen).toEqual([true, true, true, false])
  })
})
