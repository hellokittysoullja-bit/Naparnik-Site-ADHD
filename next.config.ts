import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { NextConfig } from 'next'
import { ENTRY_VARIANTS } from './content/entry-variants'

// Content-Security-Policy: скрипты, стили, картинки, шрифты и запросы — только со своего домена. Чужой скрипт
// (внедрённый через уязвимость или расширение-«помощник») не загрузится и не отправит данные наружу.
// 'unsafe-inline' для скриптов — осознанно: nonce требует динамического рендера каждой страницы и стоил бы
// статического HTML с CDN (первая отрисовка — см. CLAUDE.md). eval, плагины, подмена <base> и встраивание
// в чужие фреймы запрещены и так. Vercel Toolbar на превью-деплоях получает свои адреса.
// `blob:` и `data:` — только там, где они реально нужны (картинки: вшитый постер кота и шум фона — `data:`). Видео и звук
// идут своими файлами, сервис-воркер — свой скрипт, файл календаря скачивается ссылкой (CSP это не регулирует):
// лишние `blob:`/`data:` в media-src, worker-src и img-src убраны 11.11 (security-audit §2.7).
const isDev = process.env.NODE_ENV !== 'production'
const isPreview = process.env.VERCEL_ENV === 'preview'
const live = isPreview ? ' https://vercel.live' : ''

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}${live}`,
  `style-src 'self' 'unsafe-inline'${live}`,
  `img-src 'self' data:${isPreview ? ' https://vercel.live https://vercel.com' : ''}`,
  `font-src 'self' data:${isPreview ? ' https://vercel.live https://assets.vercel.com' : ''}`,
  `connect-src 'self'${isPreview ? ' https://vercel.live wss://ws-us3.pusher.com' : ''}${isDev ? ' ws:' : ''}`,
  "media-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-src ${isPreview ? 'https://vercel.live' : "'none'"}`,
  // встраивать сайт может только Telegram в браузере (web.telegram.org показывает мини-апп во фрейме, 21.11);
  // в приложениях Telegram фрейма нет. Чужой сайт по-прежнему встроить не может: кликджекинг закрыт так же
  "frame-ancestors https://web.telegram.org",
].join('; ')

// Свой домен (план «школа 1», фаза 0). Пока CANONICAL_HOST не задан в Vercel — ничего не происходит. Когда задан
// (например, «naparnik.ru»), старый адрес уводит на новый тот же путь с теми же параметрами. Вернувшегося (cookie `nid`
// или «свой») — через /api/handoff на старом же адресе: cookie привязаны к домену и сами не переезжают, функция
// переносит их ПОДПИСАННЫМ жетоном (lib/handoff.ts, VISIT_SECRET); статический redirect подписать не может, а голый
// `?_nid=` позволял подставить чужой ID (research/19-perf-security/security-audit.md §2.2). Ответ своему человеку
// свой — поэтому не permanent. API на старом адресе не трогаем (вебхуки бота).
const LEGACY_HOST = 'adhd-naparnik.vercel.app'
function moveToCanonicalHost() {
  const target = process.env.CANONICAL_HOST?.trim().toLowerCase()
  if (!target || target === LEGACY_HOST) return []
  const legacy = { type: 'host' as const, value: LEGACY_HOST }
  const nid = { type: 'cookie' as const, key: 'nid' }
  const home = { type: 'cookie' as const, key: 'naparnik_home', value: '[12]' }
  const source = '/:path((?!api/).*)'
  const handoff = '/api/handoff?to=/:path'
  return [
    { source, has: [legacy, nid], destination: handoff, permanent: false },
    { source, has: [legacy, home], destination: handoff, permanent: false },
    { source, has: [legacy], destination: `https://${target}/:path`, permanent: true },
  ]
}

/** `?src=reel-phone` → /v/reel-phone. Ключ без учёта регистра и пробелов по краям — как entryVariantKey. */
export function entryVariantRewrites() {
  const anyCase = (key: string) => key.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`)
  return Object.keys(ENTRY_VARIANTS).map((key) => ({
    source: '/',
    has: [{ type: 'query' as const, key: 'src', value: `\\s*${anyCase(key)}\\s*` }],
    destination: `/v/${key}`,
  }))
}

// Экраны, которым не место в поиске (план «школа 1», фаза 1): приложение, воронка, личные страницы.
// В индексе остаются лендинг и публичные страницы.
const NOINDEX = ['/app', '/app/:path*', '/start', '/plan/:path*', '/session/:path*', '/save', '/today', '/login', '/v/:path*']

/**
 * Адрес базы готовых планов для телефона (lib/pocket-base.ts) с версией содержимого. Файл собирает scripts/build-pocket.mjs в
 * prebuild и в git не лежит; нет его (dev без сборки) — нет и базы, без сети работают простые планы
 */
function pocketBase() {
  try {
    return `/pocket/base.js?v=${createHash('sha256').update(readFileSync('public/pocket/base.js')).digest('hex').slice(0, 10)}`
  } catch {
    return ''
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // На живом сайте Vercel сам включает это и кладёт код в static/immutable/chunks, а у нас и на GitHub он лежал в static/chunks.
  // Из-за этой разницы тесты проходили, а на живом сайте без сети не открывались листы (02.01). Теперь раскладка везде одна
  ...(process.env.VERCEL ? {} : { supportsImmutableAssets: true }),
  env: { NEXT_PUBLIC_POCKET_BASE: pocketBase() },
  // Проверка типов — часть сборки: ошибка типа больше не уезжает в прод молча (раньше стоял ignoreBuildErrors).
  images: {
    unoptimized: true,
  },
  experimental: {
    // экран 404 — своя страница (app/global-not-found.tsx), а не довесок к каждой
    globalNotFound: true,
    // Страницы /app у всех одинаковые и заранее уже в телефоне, но Next через пять минут забывал их и по нажатию снова шёл к
    // серверу: посидел на Доме, а сеть еле дышит — «Разломать» молчит, пока она не ответит (01.01). Новая версия сайта
    // и так откроется заново (lib/new-version.ts)
    staleTimes: { static: 24 * 3600 },
    // Сборщик склеивает мелкие куски, чтобы было меньше запросов, и при этом кладёт одни и те же модули в несколько кусков:
    // общий код памяти и разбивки (~12 КБ gzip) ехал на каждую страницу трижды (29.12, 30 КБ лишнего). У сайта HTTP/2,
    // лишний запрос почти ничего не стоит: цена запроса ниже, экраны /app открывают вместе. Ещё мельче (10 000 / 15 000) —
    // на треть больше запросов, а страницы не легче: замерено
    turbopackChunking: { clusters: [[/^\/app/]], requestCost: 40_000, minChunkSize: 20_000 },
  },
  // Базовые security-заголовки, которых не было вообще.
  // Permissions-Policy НАРОЧНО не глушит microphone: голосовой ввод
  // (hooks/use-dictation.ts, Web Speech API) — реальная, проверенная рендером
  // рабочая фича продукта, глухой запрет `microphone=()` сломал бы её молча.
  // camera/geolocation продукт не использует нигде — им можно быть строгими.
  // Вернувшийся (метка naparnik_home из lib/memory.ts, markHome) — сразу домой, до загрузки лендинга или знакомства.
  // Редирект на уровне маршрутизации Vercel: без функции и без задержки; ?intro=1 — посмотреть лендинг всё равно
  // (именно со значением: пустой ?intro маршрутизатор считает отсутствующим). У метки «2» (браузер без сервис-воркера)
  // развилку решает сама страница (components/returning-redirect.tsx): перенаправление в кэше не лежит, а лендинг лежит —
  // и запуск мини-аппа обходится без сети.
  async redirects() {
    const home = [{ type: 'cookie' as const, key: 'naparnik_home', value: '1' }]
    const intro = [{ type: 'query' as const, key: 'intro' }]
    return [
      ...moveToCanonicalHost(),
      { source: '/', has: home, missing: intro, destination: '/app', permanent: false },
      { source: '/app/start', has: home, destination: '/app', permanent: false },
      // Короткие ссылки для роликов и шапки профиля (план «школа 1», фаза 1). Параметры (utm_*, src) идут дальше.
      // /test — тест «Что мешает тебе начинать дела?» (/sdvg-test, research/14); /razbit пока ведёт в Фокус.
      { source: '/test', destination: '/sdvg-test', permanent: true },
      { source: '/razbit', destination: '/app/session', permanent: true },
    ]
  },
  // Лендинг под ролик (`/?src=<ключ>`, content/entry-variants.ts): статический HTML варианта прямо из CDN, адрес не
  // меняется. Раньше подставлял proxy.ts — функция на первом визите каждого нового посетителя (research/19 §1.3).
  // beforeFiles: `/` — сама страница, обычные rewrites после файлов её бы не перехватили.
  async rewrites() {
    return { beforeFiles: entryVariantRewrites(), afterFiles: [], fallback: [] }
  },
  async headers() {
    // Своя статика с версией содержимого в адресе (?v=хэш, scripts/asset-versions.mjs): шрифты и кот кэшируются
    // на год без перепроверки — повторный визит не переспрашивает сервер про ~20 файлов. Адреса без ?v не затронуты.
    const immutable = (source: string) => ({
      source,
      has: [{ type: 'query' as const, key: 'v' }],
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    })
    return [
      ...NOINDEX.map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] })),
      immutable('/fonts/:path*'),
      immutable('/mascot/:path*'),
      immutable('/scene/:path*'),
      immutable('/pomogaet/:path*'),
      immutable('/pocket/:path*'),
      // «Свой» без сервис-воркера (Telegram на iPhone, метка naparnik_home=2): страница открывается из кэша браузера, не дожидаясь
      // сети, а сверяется с сервером уже потом (lib/kept-pages.ts). Данные переходов (заголовок rsc) — как раньше
      ...['/', '/app', '/app/:path*'].map((source) => ({
        source,
        has: [{ type: 'cookie' as const, key: 'naparnik_home', value: '2' }],
        missing: [{ type: 'header' as const, key: 'rsc' }],
        headers: [{ key: 'Cache-Control', value: 'private, max-age=604800' }],
      })),
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Content-Security-Policy', value: csp },
          // X-Frame-Options не ставим (21.11): он умеет только «никому» или «себе», а мини-апп в Telegram в браузере —
          // фрейм web.telegram.org. Встраивание решает frame-ancestors в CSP выше (браузеры без него — IE).
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(self), geolocation=()',
          },
        ],
      },
    ]
  },
}

export default nextConfig
