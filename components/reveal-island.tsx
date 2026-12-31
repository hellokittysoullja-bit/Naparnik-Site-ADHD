'use client'

import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from '@/components/moving'
import type { Rarity } from '@/lib/island-elements'
import { FreshFind, IslandScene } from '@/components/island-scene'
import { findPosition, landmarkAnchors, landmarkNodes } from '@/lib/island-sprites'
import { playRewardChime } from '@/lib/reward-sound'
import { hapticReward } from '@/lib/haptics'
import type { IslandFindEntry } from '@/lib/memory'

/**
 * Момент награды — не карточка поверх острова, а прорастание НА острове.
 *
 * Раньше (components/focus-session.tsx) финал сессии показывал абстрактную
 * карточку с названием находки: пик дофамина (RPE) выдавался мгновенно и в
 * отрыве от места, к которому человек привязан. Здесь пик и выплата — один
 * кадр, на настоящем острове:
 *
 *   такт предвкушения (дыхание света на месте роста)
 *     → прорастание элемента пружиной (island-grow, уже в globals.css)
 *     → для редких находок — остров отвечает целиком, золотым цветением.
 *
 * Осознанно НЕ прячем сам факт исхода (какая находка) — это уже решено на
 * сервере/клиенте до монтирования компонента. Мы усиливаем только ожидание
 * самого события «что-то происходит», не крутим азартную рулетку: редкость
 * не эксплуатируется как саспенс, она просто честно отыгрывается ярче.
 */

export type RevealNewItem =
  | { kind: 'landmark'; index: number }
  | { kind: 'find'; find: IslandFindEntry; findIndex: number }

type RevealIslandProps = {
  /** Сколько ориентиров уже открыто ДО этой находки (не считая новый, если это ориентир) */
  landmarksUnlocked: number
  /** Все находки пула ДО этой (не включая новую, если это находка) */
  finds: IslandFindEntry[]
  newItem: RevealNewItem
  rarity: Rarity | 'landmark'
  /** Вызывается один раз, когда хореография отыграла — можно показывать остальное */
  onRevealed?: () => void
}

type Phase = 'anticipation' | 'growth' | 'settled'

/** какая часть рисунка острова видна: с небом, если в нём есть находки, и без */
const SKY_VIEW = [20, 8, 340, 176] as const
const LAND_VIEW = [20, 70, 340, 114] as const

const ANTICIPATION_MS = 850
const RARE_TAIL_MS = 2500
const NORMAL_TAIL_MS = 1750

export function RevealIsland({
  landmarksUnlocked,
  finds,
  newItem,
  rarity,
  onRevealed,
}: RevealIslandProps) {
  const reduceMotion = useReducedMotion()
  const [phase, setPhase] = useState<Phase>(reduceMotion ? 'settled' : 'anticipation')
  const firedRef = useRef(false)

  useEffect(() => {
    if (reduceMotion) {
      if (!firedRef.current) {
        firedRef.current = true
        onRevealed?.()
      }
      return
    }
    const toGrowth = window.setTimeout(() => {
      setPhase('growth')
      playRewardChime(rarity)
      hapticReward()
    }, ANTICIPATION_MS)
    const toSettled = window.setTimeout(
      () => {
        setPhase('settled')
        if (!firedRef.current) {
          firedRef.current = true
          onRevealed?.()
        }
      },
      ANTICIPATION_MS + (rarity === 'rare' ? RARE_TAIL_MS : NORMAL_TAIL_MS),
    )
    return () => {
      window.clearTimeout(toGrowth)
      window.clearTimeout(toSettled)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion])

  const isRare = rarity === 'rare'
  const grown = phase !== 'anticipation'

  const newFindPos =
    newItem.kind === 'find' ? findPosition(newItem.find, newItem.findIndex) : null
  const sky = [...finds, ...(newItem.kind === 'find' ? [newItem.find] : [])].some((f, i) => findPosition(f, i).y < 90)
  const anchor =
    newItem.kind === 'landmark'
      ? landmarkAnchors[newItem.index]
      : { x: newFindPos!.x, y: newFindPos!.y }

  // Только сам остров, без пустого неба и моря (29.12): чёрный прямоугольник занимал треть экрана и сталкивал кнопки
  // под меню. Небо — только когда в нём что-то есть
  const view = sky ? SKY_VIEW : LAND_VIEW
  const box = view.join(' ')

  return (
    <IslandScene
      view={view}
      count={landmarksUnlocked}
      finds={finds}
      without={{ landmark: newItem.kind === 'landmark' ? newItem.index : undefined }}
      label="Остров: новое прорастание"
      className="mx-auto"
      // высота — от свободного места экрана: на низком телефоне остров меньше, а кнопки под ним видны целиком
      style={{ width: `min(100%, calc(clamp(76px, calc((100dvh - var(--sat)) * 0.5 - 255px), 132px) * ${view[2] / view[3]}))` }}
    >
      {/* Такт предвкушения: тёплое дыхание на месте будущего роста */}
      {phase === 'anticipation' && (
        <svg viewBox={box} className="absolute inset-0 size-full" aria-hidden="true">
          <motion.circle
            cx={anchor.x}
            cy={anchor.y - 6}
            r={13}
            fill="var(--color-primary)"
            initial={{ opacity: 0.14, scale: 0.9 }}
            animate={{ opacity: [0.14, 0.34, 0.14], scale: [0.9, 1.15, 0.9] }}
            transition={{ duration: 1.05, repeat: Infinity, ease: 'easeInOut' }}
            style={{ transformOrigin: `${anchor.x}px ${anchor.y}px` }}
          />
        </svg>
      )}

      {/* Новый элемент: прорастает на месте пружиной (island-grow из globals.css) поверх всего острова */}
      {grown &&
        (newItem.kind === 'landmark' ? (
          <svg viewBox={box} className="absolute inset-0 size-full" aria-hidden="true">
            <g className={`island-grow${isRare ? '' : ' island-new-element'}`}>{landmarkNodes[newItem.index]}</g>
          </svg>
        ) : (
          <FreshFind find={newItem.find} index={newItem.findIndex} view={view} className={`island-grow${isRare ? '' : ' island-new-element'}`} />
        ))}

      {/* Редкая находка: остров отвечает целиком — золотое цветение, не бейдж на карточке */}
      {grown && isRare && (
        <svg viewBox={box} className="absolute inset-0 size-full" style={{ mixBlendMode: 'screen' }} aria-hidden="true">
          <motion.ellipse
            cx="190"
            cy="150"
            fill="var(--color-reward)"
            initial={{ opacity: 0, rx: 8, ry: 5 }}
            animate={{ opacity: [0, 0.24, 0.09], rx: [8, 220, 195], ry: [5, 96, 82] }}
            transition={{ duration: 1.5, ease: 'easeOut' }}
          />
        </svg>
      )}
    </IslandScene>
  )
}
