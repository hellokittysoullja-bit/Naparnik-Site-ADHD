import { asset } from '@/lib/asset-versions'
import { DAY_SCENES, GARLAND, sceneSrc, WIDE } from '@/lib/focus-scenes'
import { POCKET_URL, wakePocket } from '@/lib/pocket-base'
import { DOLL_LAYERS } from '@/lib/rig/doll-layers'
import { RING_BGS, ringSrc } from '@/lib/ring-bg'

/**
 * Без интернета — как с интернетом (30.12, владелец). Страницы и их код сохраняет public/sw.js, а здесь — всё, что экраны берут
 * уже потом: без сети пропадали отпечаток лапы на карте шагов, лапки на записке и фон таймера, на котором ещё не сидели.
 * По важности, около трёх мегабайт один раз: кот и мелочи каждого экрана, фоны с кольцом, база готовых планов, дневные рисунки.
 * Уже виденное второй раз не качается, а перекладывается из обычного кэша браузера: оттуда телефон может его выбросить.
 * Модуль едет отдельно от экранов: нужен он только в простое (components/app-scroll.tsx)
 */
export function offlineFiles(): string[] {
  const size = window.matchMedia(WIDE).matches ? 'wide' : ''
  const small = [
    '/mascot/poster/neutral.webp',
    ...['rig.json', ...DOLL_LAYERS].map((f) => `/mascot/doll/${f}`),
    ...[400, 500, 600, 700, 800].flatMap((w) => [`/fonts/manrope-${w}-cyr.woff2`, `/fonts/manrope-${w}-lat.woff2`]),
    '/fonts/jetbrains-mono-common.woff2',
    '/fonts/jetbrains-mono-cyrillic.woff2',
    '/mascot/reveal/paw.webp',
    '/mascot/reveal/print.webp',
    '/mascot/reveal/print-cat.svg',
    ...RING_BGS.map((b) => ringSrc(b.key, size)),
    ringSrc('blue', 'mini'),
    ...DAY_SCENES.map((s) => sceneSrc(s.key, 'mini')),
    '/scene/day/cat-still.webp',
    GARLAND,
  ]
  const days = DAY_SCENES.map((s) => sceneSrc(s.key, size))
  return [...small.map(asset), POCKET_URL, ...days.map(asset)].filter(Boolean)
}

/** Курсор в любом поле экрана — база просыпается: к «Раздробить» она уже отвечает за миллисекунды (31.12) */
export function wakeOnTyping(): () => void {
  const wake = (e: FocusEvent) => {
    if ((e.target as Element | null)?.matches?.('input, textarea')) void wakePocket()
  }
  document.addEventListener('focusin', wake)
  return () => document.removeEventListener('focusin', wake)
}

/**
 * То же там, где нет сервис-воркера (Telegram на iPhone): файлы ложатся в обычный кэш браузера, адрес с версией живёт там год.
 * Читаем до конца, но не храним: нужна копия на телефоне, а не файл в памяти
 */
export async function storeFiles(urls: string[]): Promise<void> {
  try {
    for (const url of urls) {
      const from = (await fetch(url, { priority: 'low' })).body?.getReader()
      while (from && !(await from.read()).done);
    }
  } catch {
    // сеть пропала — в следующий заход
  }
}
