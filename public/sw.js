// Service worker напарника.
// Единственная механика, которую нельзя сделать в самой вкладке:
// «он пишет первым», когда приложение закрыто. Работает БЕЗ нашего
// сервера и без базы — через Periodic Background Sync прямо в браузере
// пользователя. Ничего никуда не уходит: полная анонимность.

const CHECKIN_TAG = 'companion-checkin'
const DB_NAME = 'naparnik'
const STORE = 'kv'

// Тёплые весточки — тем же голосом, что и на «Доме». Никогда не упрёк,
// никогда не «ты пропал». Только присутствие рядом.
const MESSAGES = [
  'Я на острове, приглядываю за костром. Заходи, когда сможешь.',
  'Ничего не сгорело и не откатилось. Всё ждёт тебя ровно там, где ты оставил.',
  'Смотрел на волны и думал о тебе. Один маленький старт — и я рядом.',
  'Море сегодня тихое. Если захочешь начать — я тут же сяду рядом.',
  'Просто хотел, чтобы ты знал: я здесь. Без спешки, без давления.',
  'Остров стоит, я развёл огонь. Твой следующий старт что-нибудь вырастит.',
]

// Минимальный доступ к IndexedDB — чтобы прочитать имя, которое человек
// дал существу. localStorage в service worker недоступен, поэтому имя
// клиент дублирует сюда.
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function readKey(key) {
  return openDb()
    .then(
      (db) =>
        new Promise((resolve) => {
          const tx = db.transaction(STORE, 'readonly')
          const req = tx.objectStore(STORE).get(key)
          req.onsuccess = () => resolve(req.result ?? null)
          req.onerror = () => resolve(null)
        }),
    )
    .catch(() => null)
}

async function showCheckin() {
  const name = await readKey('companionName')
  // Детерминированный выбор по дню — чтобы весточка не повторялась подряд
  const dayIndex = Math.floor(Date.now() / 86_400_000) % MESSAGES.length
  const body = MESSAGES[dayIndex]
  const title = name ? `${name} машет тебе с острова` : 'Напарник машет тебе с острова'

  await self.registration.showNotification(title, {
    body,
    icon: '/images/app-icon.png',
    badge: '/images/app-icon.png',
    tag: CHECKIN_TAG,
    // Мягко: без вибрации-«тревоги», уведомление можно спокойно закрыть
    requireInteraction: false,
    data: { url: '/app' },
  })
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === CHECKIN_TAG) {
    event.waitUntil(showCheckin())
  }
})

// Клик по весточке — открыть дом (или сфокусировать уже открытую вкладку)
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/app'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(url) && 'focus' in client) return client.focus()
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    }),
  )
})

// ---------- Работа без сети (16.11) ----------
// Без сети раньше не открывалось ничего, даже таймер — хотя всё, что нужно сессии, уже лежит на устройстве (память в
// localStorage). Схема та же, что у веб-приложений Google и Twitter Lite:
//  - страницы и данные экранов — «сначала сеть»: при сети всё ровно как раньше, свежий ответ просто кладётся в кэш;
//    нет сети, она молчит дольше 4 секунд или сервер лёг — отдаём последнюю сохранённую копию;
//  - статика с хэшем или версией в адресе (/_next/static, ?v=…) — «сначала кэш»: она не меняется никогда;
//  - /api и чужие адреса не трогаем вовсе (ИИ без сети и так не работает, а кэш ответа ИИ был бы враньём);
//  - предзагрузка навигации: сеть запрашивается параллельно с запуском воркера, страница не ждёт его;
//  - экран, открытый нажатием, страницу у сервера не запрашивал, и копии у него не было (30.12): обновил в метро или телефон
//    выгрузил вкладку — и вместо идущего таймера ошибка браузера. Поэтому приложение просит сохранить страницы экранов
//    заранее (components/app-scroll.tsx): раз в полдня, в простое, вместе с их кодом и тем, что он подгрузит потом.
const PAGES = 'naparnik-pages-v1'
const STATIC = 'naparnik-static-v1'
const KEEP = [PAGES, STATIC]
const HOUR = 3_600_000
/** ответ получен давнее срока (или неизвестно когда) */
const olderThan = (res, ms) => !(Date.now() - Date.parse(res.headers.get('date') ?? '') < ms)
const isPage = (res) => /text\/html/.test(res.headers.get('content-type') ?? '')

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {})
      const names = await caches.keys()
      await Promise.all(names.filter((n) => n.startsWith('naparnik-') && !KEEP.includes(n)).map((n) => caches.delete(n)))
      await self.clients.claim()
    })(),
  ),
)

function isStatic(url) {
  return url.pathname.startsWith('/_next/static/') || url.searchParams.has('v')
}

/** Сохранённая копия экрана: та же самая страница или та же без хвоста адреса. Данные экрана не сохранены, а страница его есть —
 *  отказываем, и приложение само открывает страницу обычным переходом (так Next поступает при любом обрыве) */
async function copyOf(request) {
  const cache = await caches.open(PAGES)
  const same = await cache.match(request)
  if (same) return same
  const page = (await cache.matchAll(new URL(request.url).pathname, { ignoreSearch: true })).find(isPage)
  return page && request.mode !== 'navigate' ? Response.error() : page
}
/** копии нет, сети тоже: лучше Дом, чем ошибка браузера */
async function homeFor(request) {
  if (request.mode !== 'navigate' || !/^\/(?:app\/.*)?$/.test(new URL(request.url).pathname)) return undefined
  return (await (await caches.open(PAGES)).match('/app')) ? Response.redirect('/app') : undefined
}

/** Сеть «есть, но молчит» (метро, чужой вайфай): дольше этого человек ждать не должен, если копия уже на телефоне. Замолчала
 *  только что — следующие экраны открываются сразу, пока она не ответит */
const PATIENCE = 4000
let silentAt = 0

async function networkFirst(event) {
  const { request } = event
  let saved
  let answered = false
  const fresh = (async () => {
    const res = (await event.preloadResponse) || (await fetch(request))
    answered = true
    silentAt = 0
    // сервер лёг: у копии экран рабочий, у него — страница ошибки
    if (res.status >= 500) return (await copyOf(request)) || res
    // перенаправления и ошибки не кэшируем: копия должна быть настоящей страницей
    if (res && res.ok && res.type === 'basic' && !res.redirected) {
      const copy = res.clone()
      saved = caches.open(PAGES).then((cache) => cache.put(request, copy))
    }
    return res
  })()
  // опоздавший ответ всё равно ляжет в копию
  event.waitUntil(fresh.then(() => saved).catch(() => {}))
  try {
    const late = new Promise((go) => setTimeout(go, Date.now() - silentAt < 30_000 ? 300 : PATIENCE)).then(() => (answered ? undefined : copyOf(request))).catch(() => undefined)
    const first = (await Promise.race([fresh, late])) || (await fresh)
    if (!answered) silentAt = Date.now()
    return first
  } catch (err) {
    const copy = (await copyOf(request)) || (await homeFor(request))
    if (copy) return copy
    throw err
  }
}

/** Код и страницы прошлых версий сайта копились бы на телефоне вечно: старше двух месяцев — прочь, нужное тут же вернётся */
async function sweep(cache) {
  for (const req of await cache.keys()) if (olderThan(await cache.match(req), 60 * 24 * HOUR)) await cache.delete(req)
}

/** Что код страницы подгрузит потом: листы, итог сессии, словарь. Сохранить уже загруженное мало (30.12): у каждой страницы свой файл
 *  даже для одного и того же листа, и открытая нажатием берёт один, а после обновления просит другой. Без сети «Готовые»
 *  не открывались. Имена этих файлов лежат в самом коде страницы */
const laterIn = (code, from) => [...code.matchAll(/static\/chunks\/[\w.~-]+\.(?:js|css)/g)].map(([file]) => from.replace(/static\/chunks\/[^?]+/, file))

/** Код страницы со всем, что он подгрузит. Нет своего файла — ошибка: такую копию сохранять нельзя; нет отложенного — обойдёмся */
async function keepCode(own, files) {
  const seen = new Set(own)
  let first = true
  for (let round = [...seen]; round.length; first = false) {
    const next = await Promise.all(
      round.map(async (u) => {
        let res = await files.match(u)
        if (!res) {
          res = await fetch(u)
          if (res.ok) await files.put(u, res.clone())
          else if (first) throw new Error(u)
        }
        return res.ok && /\.js(?:\?|$)/.test(u) ? laterIn(await res.text(), u) : []
      }),
    )
    round = [...new Set(next.flat())].filter((u) => !seen.has(u))
    round.forEach((u) => seen.add(u))
  }
}

/** Копия с этой меткой полная: код и всё, что он подгрузит, на телефоне. Копия, которую человек открыл сам (networkFirst), — без
 *  метки: он мог уйти раньше, чем скачались листы, и её ещё проверят */
const WHOLE = 'x-naparnik-whole'

async function keepPages(paths) {
  const pages = await caches.open(PAGES)
  const files = await caches.open(STATIC)
  let swept = false
  for (const path of paths) {
    try {
      const had = await pages.match(path)
      const fresh = had && !olderThan(had, 12 * HOUR)
      if (fresh && had.headers.has(WHOLE)) continue
      const res = fresh ? had : await fetch(path)
      if (!fresh && (!res.ok || res.type !== 'basic' || res.redirected || !isPage(res))) continue
      if (!swept) await Promise.all([sweep(files), sweep(pages)])
      swept = true
      // страница без своего кода мертва: сначала код, потом она сама
      const html = await res.text()
      const own = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&')).filter((u) => isStatic(new URL(u, self.location.origin)))
      await keepCode(own, files)
      const headers = new Headers(res.headers)
      headers.set(WHOLE, '1')
      // текст уже распакован: про сжатие и прежнюю длину в копии ни слова
      for (const h of ['content-encoding', 'content-length', 'transfer-encoding']) headers.delete(h)
      await pages.put(path, new Response(html, { headers }))
    } catch (err) {
      if (err instanceof TypeError) return // сеть пропала — попросят в следующий раз
    }
  }
}

/** Всё остальное, без чего экран без сети был бы другим (30.12): кот, шрифты, фоны таймера, лапы и отпечатки, база готовых планов.
 *  Список в порядке важности присылает экран (lib/offline-files.ts), качаем по одному и после страниц. Прежняя версия файла
 *  уходит только тогда, когда новая уже на телефоне */
const POCKET = '/pocket/base.js'
async function keepFiles(urls) {
  const files = await caches.open(STATIC)
  // что уже на телефоне — одним вопросом: список приходит с каждым экраном
  const have = (await files.keys()).map((req) => ({ req, path: new URL(req.url).pathname }))
  for (const url of urls) {
    const mine = new URL(url, self.location.origin)
    if (!have.some((h) => h.req.url === mine.href)) {
      const res = await fetch(url, { priority: 'low' })
      if (!res.ok) continue
      await files.put(url, res)
    }
    for (const h of have) if (h.path === mine.pathname && h.req.url !== mine.href) await files.delete(h.req)
  }
}
/** одно дело за раз: экран меняется, а файлы ещё едут — второй раз их не просим */
let filing = Promise.resolve()
self.addEventListener('message', (event) => {
  const { keep, files } = event.data || {}
  if (!Array.isArray(keep)) return
  const pages = keepPages([...new Set(keep)].filter((p) => /^\/app(?:\/[a-z/]*)?$/.test(p)))
  const mine = (Array.isArray(files) ? files : []).filter((u) => typeof u === 'string' && /^\/[^/][^?]*\?v=[0-9a-f]+$/.test(u))
  event.waitUntil(pages.then(() => (filing = filing.then(() => keepFiles(mine)).catch(() => {}))))
})

async function cacheFirst(request) {
  const cache = await caches.open(STATIC)
  const any = { ignoreSearch: true }
  // база планов — какая есть: сохранённая страница прошлой версии просит свою, а на телефоне уже новая, и отвечает она так же
  const hit = await cache.match(request, new URL(request.url).pathname === POCKET ? any : undefined)
  if (hit) return hit
  try {
    const res = await fetch(request)
    if (res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {})
    return res
  } catch (err) {
    // сети нет, а страница прошлой версии просит прежний рисунок: новый лучше пустого места
    const near = await cache.match(request, any)
    if (near) return near
    throw err
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return
  if (req.headers.has('range')) return
  if (isStatic(url)) {
    event.respondWith(cacheFirst(req))
    return
  }
  event.respondWith(networkFirst(event))
})
