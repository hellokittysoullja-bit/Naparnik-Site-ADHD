import type { CSSProperties } from 'react'
import type { Box, LivePart } from '@/lib/island-sprites'

const pct = (v: number) => `${+(v * 100).toFixed(4)}%`

/** Где прямоугольник рисунка стоит на картинке `view` (всё в единицах рисунка) — в долях её ширины и высоты */
export function placeOn([x, y, w, h]: Box, [vx, vy, vw, vh]: Box): CSSProperties {
  return { left: pct((x - vx) / vw), top: pct((y - vy) / vh), width: pct(w / vw), height: pct(h / vh) }
}

type Props = {
  part: LivePart
  view: Box
  at?: Box
  dim?: number
  snap?: (box: Box) => { box: Box; style: CSSProperties }
  still?: boolean
  className?: string
  [data: `data-${string}`]: string | number | undefined
}

/** Место качающейся детали внутри своей рамки: рамка шире на 6 px с каждой стороны, наклон в неё помещается с запасом */
const IN_FRAME: CSSProperties = { left: 6, top: 6, width: 'calc(100% - 12px)', height: 'calc(100% - 12px)' }

/**
 * Живая деталь рисунка отдельным <svg> поверх неподвижной картинки (lib/island-sprites.tsx, LivePart): двигается и
 * мерцает он целиком, и это работа видеокарты — сам рисунок заново не рисуется.
 * `at` — место детали, если рисунок уменьшен и сдвинут (гряда); `dim` — общая прозрачность ещё не построенного;
 * `snap` — подгонка места под пиксели экрана; `still` — без движения.
 * Дерево качается в своей рамке с обрезкой: докуда дотянется поворот, Safari сам не считает и без неё делает отдельным
 * слоем видеокарты всё, что стоит на экране после дерева.
 */
export function LivePiece({ part, view, at = part.box, dim = 1, snap, still = false, className = '', ...data }: Props) {
  const fit = snap?.(part.box)
  const [x, y, w, h] = fit?.box ?? part.box
  const vars = part.vars as Record<string, string | number>
  const pulses = dim !== 1 && '--lo' in vars ? { '--lo': +vars['--lo'] * dim, '--hi': +vars['--hi'] * dim } : null
  const place = fit?.style ?? placeOn(at, view), sways = !still && part.className === 'sv-sway'
  const piece = (
    <svg
      {...(sways ? null : data)}
      aria-hidden="true"
      viewBox={`${x} ${y} ${w} ${h}`}
      className={`absolute overflow-visible ${still ? '' : part.className} ${sways ? '' : className}`}
      style={{
        ...(sways ? IN_FRAME : place),
        opacity: (part.rest ?? 1) * dim,
        ...vars,
        ...pulses,
        ...(part.origin ? { transformOrigin: `${pct((part.origin[0] - x) / w)} ${pct((part.origin[1] - y) / h)}` } : null),
      }}
    >
      {part.node}
    </svg>
  )
  if (!sways) return piece
  const move = (v: string | number | undefined, by: string) => `calc(${typeof v === 'number' ? `${v}px` : v} ${by})`
  return (
    <span {...data} className={`absolute overflow-hidden ${className}`} style={{ left: move(place.left, '- 6px'), top: move(place.top, '- 6px'), width: move(place.width, '+ 12px'), height: move(place.height, '+ 12px') }}>
      {piece}
    </span>
  )
}
