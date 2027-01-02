'use client'

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { LivePiece, placeOn } from '@/components/live-piece'
import { useClientMount } from '@/hooks/use-client-mount'
import { drawFinds } from '@/lib/island-canvas'
import { LANDMARK_COUNT } from '@/lib/island-elements'
import {
  ISLAND_COLORS as c,
  findPosition,
  findSprites,
  GHOST_TINT,
  landmarkKeys,
  landmarkNodes,
  landmarkParts,
  pulseVars,
  type Box,
  type LivePart,
} from '@/lib/island-sprites'
import type { IslandFindEntry } from '@/lib/memory'
import { useReducedMotion } from '@/lib/reduced-motion'

/**
 * Картинка острова: Мир (components/island.tsx) и финал сессии (components/reveal-island.tsx).
 *
 * Собрана слоями, чтобы в покое её не приходилось рисовать заново (31.12): неподвижная земля и постройки — один SVG;
 * всё, что качается и мерцает, — маленькие отдельные <svg> поверх (components/live-piece.tsx); находки, которых бывают
 * сотни, — холст (lib/island-canvas.ts). Раньше это был один SVG, и любое мерцание звезды перерисовывало его целиком.
 */

/** звёзды: каждая мерцает в своём ритме */
const STARS: LivePart[] = [
  [24, 18, 1.1], [58, 40, 0.8], [96, 14, 1.3], [132, 52, 0.7],
  [168, 24, 1.0], [205, 44, 0.8], [242, 12, 1.2], [262, 56, 0.7],
  [292, 30, 1.0], [348, 20, 1.1], [362, 58, 0.8], [30, 66, 0.7],
].map(([x, y, r], i) => ({
  key: `star-${i}`,
  box: [x - r - 1, y - r - 1, 2 * r + 2, 2 * r + 2],
  className: 'sv-pulse',
  vars: pulseVars(0.25, 0.75, 2.6 + (i % 5) * 0.9, (i % 7) * 0.5),
  rest: 0.5,
  node: <circle cx={x} cy={y} r={r} fill="var(--color-muted-foreground)" />,
}))

/** блики на воде: медленно дышат */
const GLINTS: LivePart[] = [
  [52, 190, 26], [136, 198, 34], [230, 192, 22], [312, 200, 30], [180, 206, 40],
].map(([x, y, w], i) => ({
  key: `glint-${i}`,
  box: [x - 2, y - 2, w + 4, 4],
  className: 'sv-pulse',
  vars: pulseVars(0.1, 0.35, 3.4 + i * 0.7, i * 0.8),
  rest: 0.25,
  node: <line x1={x} y1={y} x2={x + w} y2={y} stroke="var(--color-muted-foreground)" strokeWidth="1.4" strokeLinecap="round" />,
}))

/** Непрозрачность золотого ореола редкой находки: мерцает между lo и hi, без движения стоит посередине */
const HALO = { lo: 0.08, hi: 0.2, rest: 0.16, seconds: 3.2 }
/** Ещё не построенное — призрак: видно, куда ведут старты, но наградой он не притворяется */
const GHOST = 0.13

type Props = {
  /** какая часть рисунка видна: x, y, ширина, высота */
  view: Box
  /** сколько ориентиров построено; null — память ещё не прочитана: видно то, что скажет <html data-island> */
  count: number | null
  finds: readonly IslandFindEntry[]
  /** Мир: небо, море, призраки будущего и золотой ореол редких. Без него — только сам остров */
  world?: boolean
  /** ориентир, который вырос сегодня: прорастает и трижды пульсирует */
  grow?: number
  /** чего здесь не рисовать: ориентир или находку (номер старта) рисует `children` */
  without?: { landmark?: number; find?: string | null }
  className?: string
  style?: CSSProperties
  label: string
  children?: ReactNode
}

const sizes = new Map<string, number>()
const sizeKey = (width: number) => `${width} ${window.innerWidth} ${window.devicePixelRatio}`

export function IslandScene({ view, count, finds, world = false, grow = -1, without, className = '', style, label, children }: Props) {
  const still = !!useReducedMotion()
  const root = useRef<HTMLDivElement>(null), ground = useRef<HTMLCanvasElement>(null), glow = useRef<HTMLCanvasElement>(null)
  // пикселей экрана на единицу рисунка: по ним стоят живые детали и холст — иначе между слоями был бы сдвиг в полпикселя
  // (в ширине окна картинка всегда одна и та же: открыта второй раз — её размер уже известен, и сцена сразу стоит на месте, а не
  // собирается дважды)
  const known = useClientMount()
  const [scale, setScale] = useState(() => (known ? (sizes.get(sizeKey(view[2])) ?? 0) : 0))
  const [grown, setGrown] = useState(false)
  const [vx, vy, vw, vh] = view
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    // ширина по вёрстке: нажатая карточка или переход между экранами на неё не влияют
    const measure = () => {
      const now = ((parseFloat(getComputedStyle(el).width) || 0) / vw) * Math.min(3, window.devicePixelRatio || 1)
      sizes.set(sizeKey(vw), now)
      setScale(now)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [vw])

  const skip = without?.find
  const rare = world && finds.some((f) => f.rarity === 'rare' && f.startId !== skip)
  useLayoutEffect(() => {
    if (!scale || !ground.current) return
    const halo = !rare ? null : still ? { lo: HALO.rest, hi: HALO.rest } : HALO
    drawFinds(ground.current, glow.current, { finds, view: [vx, vy, vw, vh], scale, halo, skip })
  }, [finds, scale, rare, still, skip, vx, vy, vw, vh])

  const dpr = typeof window === 'undefined' ? 1 : Math.min(3, window.devicePixelRatio || 1)
  const snap = scale
    ? ([x, y, w, h]: Box) => {
        const x0 = Math.floor((x - vx) * scale), y0 = Math.floor((y - vy) * scale), x1 = Math.ceil((x + w - vx) * scale), y1 = Math.ceil((y + h - vy) * scale)
        return {
          box: [vx + x0 / scale, vy + y0 / scale, (x1 - x0) / scale, (y1 - y0) / scale] as const,
          // +0,05 пикселя: вёрстка режет дробные места вниз до 1/64, и слой у половины пикселя округлялся не в ту сторону
          style: { left: (x0 + 0.05) / dpr, top: (y0 + 0.05) / dpr, width: (x1 - x0) / dpr, height: (y1 - y0) / dpr },
        }
      }
    : undefined
  const piece = (part: LivePart, dim = 1, frozen = false) => <LivePiece key={part.key} part={part} view={view} dim={dim} snap={snap} still={frozen} />

  const next = world && count !== null && count < LANDMARK_COUNT ? count : -1
  const box = `${vx} ${vy} ${vw} ${vh}`
  const growing = grow >= 0 && !grown && !still
  /** до чтения памяти у каждого места оба варианта — постройка и призрак; лишний прячут правила ISLAND_PREPAINT_CSS */
  const variants = (i: number): ('real' | 'ghost')[] => (count === null ? ['real', 'ghost'] : i < count ? ['real'] : world && i !== next ? ['ghost'] : [])

  return (
    <div
      ref={root}
      role="img"
      aria-label={label}
      data-island-pre={count === null ? '' : undefined}
      className={`relative ${className}`}
      style={{ aspectRatio: `${vw} / ${vh}`, ...style }}
    >
      <svg viewBox={box} className="absolute inset-0 block size-full [border-radius:inherit]" aria-hidden="true">
        {world && <Night haze={count === null || count >= LANDMARK_COUNT} />}
        {/* остров: песчаная кромка, объёмный холм травы, тень берега */}
        <ellipse cx="190" cy="156" rx="146" ry="26" fill={c.ground} />
        <path
          d="M50 156
             Q66 132 108 136 Q128 124 160 130 Q190 118 222 130
             Q254 122 276 134 Q312 130 330 156
             Q300 172 190 174 Q80 172 50 156 Z"
          fill={c.groundDark}
          opacity="0.7"
        />
        <ellipse cx="190" cy="160" rx="140" ry="17" fill={c.groundDark} opacity="0.35" />
        {landmarkParts.map(({ still: drawing }, i) =>
          i === without?.landmark ? null : i === grow && growing ? (
            // прорастает только новое, заработанное сегодня (CLAUDE.md §4 «одна прорисовка роста — один раз»); остальное
            // стоит сразу: раньше при каждом входе в Мир весь остров 0,7 с вырастал из пустого (16.11, владелец)
            <g key={i} data-island-i={i} className="island-grow island-new-element" onAnimationEnd={(e) => e.animationName === 'island-new-pulse' && setGrown(true)}>
              {landmarkNodes[i]}
            </g>
          ) : (
            <g key={i} data-island-i={i}>
              {variants(i).map((v) =>
                v === 'real' ? (
                  <g key={v} data-island-real="">{drawing}</g>
                ) : (
                  <g key={v} data-island-ghost="" aria-hidden="true" opacity={GHOST} style={GHOST_TINT}>{drawing}</g>
                ),
              )}
            </g>
          ),
        )}
      </svg>
      {world && [...STARS, ...GLINTS].map((p) => piece(p, 1, still))}
      {landmarkParts.map(({ live }, i) =>
        !live.length || i === without?.landmark || (i === grow && growing) ? null : (
          <div key={landmarkKeys[i]} data-island-i={i} className="contents">
            {variants(i).map((v) => (
              <div key={v} {...{ [`data-island-${v}`]: '' }} className="contents" style={v === 'ghost' ? GHOST_TINT : undefined}>
                {live.map((p) => piece(p, v === 'ghost' ? GHOST : 1))}
              </div>
            ))}
          </div>
        ),
      )}
      {/* следующий по очереди призрак «дышит»: предвкушение конкретной награды. Ровно один — иначе сигнал тонет в шуме */}
      {next >= 0 && (
        <div className="island-next-ghost absolute inset-0" style={GHOST_TINT} aria-hidden="true">
          <svg viewBox={box} className="absolute inset-0 size-full">{landmarkParts[next].still}</svg>
          {landmarkParts[next].live.map((p) => piece(p))}
        </div>
      )}
      {finds.length > 0 && <canvas ref={ground} aria-hidden="true" className="absolute inset-0 size-full [border-radius:inherit]" />}
      {rare && !still && (
        <canvas ref={glow} aria-hidden="true" className="sv-pulse absolute inset-0 size-full [border-radius:inherit]" style={pulseVars(0, 1, HALO.seconds)} />
      )}
      {children}
    </div>
  )
}

/** Небо, дымка луны, вода и отражение: ночь вокруг острова на странице «Мир» */
function Night({ haze }: { haze: boolean }) {
  return (
    <>
      <defs>
        {/* Ночное небо: глубина сверху, тёплая дымка у горизонта */}
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-background)" />
          <stop offset="72%" stopColor="var(--color-background)" />
          <stop offset="100%" stopColor="var(--color-secondary)" />
        </linearGradient>
        <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-secondary)" />
          <stop offset="100%" stopColor="var(--color-background)" />
        </linearGradient>
        <radialGradient id="moonhaze" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={c.warm} stopOpacity="0.14" />
          <stop offset="100%" stopColor={c.warm} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="380" height="162" fill="url(#sky)" />
      {/* дымка вокруг луны-ориентира — появляется вместе с ней (10-й старт) */}
      {haze && <circle data-island-haze="" cx="320" cy="44" r="42" fill="url(#moonhaze)" />}
      <rect x="0" y="158" width="380" height="58" fill="url(#sea)" />
      {/* отражение острова */}
      <ellipse cx="190" cy="182" rx="130" ry="12" fill="var(--color-accent)" opacity="0.28" />
    </>
  )
}

/** Находка, которая прорастает прямо сейчас: поверх всех, маленьким отдельным рисунком. `index` — её номер по порядку */
export function FreshFind({ find, index, view, glow = false, className }: { find: IslandFindEntry; index: number; view: Box; glow?: boolean; className: string }) {
  const { x, y, s } = findPosition(find, index)
  const still = !!useReducedMotion()
  return (
    <svg aria-hidden="true" viewBox="-40 -52 80 72" className="absolute overflow-visible" style={placeOn([x - 40 * s, y - 52 * s, 80 * s, 72 * s], view)}>
      <g className={className}>
        {/* Редкая находка светится золотом — тёплый жёлтый закреплён за rare */}
        {glow && find.rarity === 'rare' && (
          <circle cx="0" cy="-10" r="20" fill="var(--color-reward)" opacity={HALO.rest} className={still ? undefined : 'sv-pulse'} style={still ? undefined : pulseVars(HALO.lo, HALO.hi, HALO.seconds)} />
        )}
        {findSprites[find.key]}
      </g>
    </svg>
  )
}
