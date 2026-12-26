'use client'

import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MascotDoll } from '@/components/mascot-doll'

/**
 * Один кот на весь Фокус (владелец 26.12: «кот должен с первой картинки плавно переехать на место, где фокус», без
 * исчезновения и второго появления). Кукла живёт в своём узле (host), а экраны дают ей место (`FocusCat`): при смене экрана
 * узел переставляется, а не создаётся заново — тот же холст, тот же кадр мимики, без загрузки и вспышки постера.
 *
 * Переезд — одна анимация transform на узле с котом: её ведёт видеокарта, главный поток в ней не участвует, поэтому она
 * не дёргается и на слабом телефоне, пока React собирает экран сессии.
 */
export const FLIGHT_MS = 760
const EASE = 'cubic-bezier(0.42, 0, 0.3, 1)'

type DollProps = Omit<ComponentProps<typeof MascotDoll>, 'className' | 'size'>
type Stage = { host: HTMLElement | null; setDoll: (p: DollProps | null) => void; depart: () => void; takeOff: () => DOMRect | null }
const Ctx = createContext<Stage | null>(null)

export function FocusCatStage({ children }: { children: ReactNode }) {
  const [host] = useState(() => {
    if (typeof document === 'undefined') return null
    const el = document.createElement('div')
    el.className = 'focus-cat-host'
    return el
  })
  const [doll, setDoll] = useState<DollProps | null>(null)
  const from = useRef<DOMRect | null>(null)
  const stage = useMemo<Stage>(
    () => ({
      host,
      setDoll,
      // запомнить, откуда кот уезжает: следующее место, куда он встанет, проведёт его сюда плавно
      depart: () => {
        from.current = host?.isConnected ? host.getBoundingClientRect() : null
      },
      takeOff: () => {
        const r = from.current
        from.current = null
        return r && r.width > 0 ? r : null
      },
    }),
    [host],
  )
  return (
    <Ctx.Provider value={stage}>
      {children}
      {/* detail: слои сразу полной детальности — размер кота на экранах разный, и при смене ступени контекст WebGL
          пересоздавался бы посреди переезда */}
      {host && doll && createPortal(<MascotDoll {...doll} detail={1024} className="size-full" />, host)}
    </Ctx.Provider>
  )
}

/** `depart()` — позвать прямо перед сменой экрана */
export function useFocusCat() {
  return useContext(Ctx)!
}

/** Место кота на экране. Размер задаёт className; onArrive — кот доехал (только если он ехал) */
export function FocusCat({ className, onArrive, expression, action, activity, awake, label }: DollProps & { className?: string; onArrive?: () => void }) {
  const { host, setDoll, takeOff } = useFocusCat()
  const slot = useRef<HTMLDivElement>(null)
  const arrived = useRef(onArrive)
  useLayoutEffect(() => {
    arrived.current = onArrive
  })
  useLayoutEffect(() => setDoll({ expression, action, activity, awake, label }), [setDoll, expression, action, activity, awake, label])
  // при смене экрана уборка старого места и постановка нового идут в одном обновлении — кукла не размонтируется
  useLayoutEffect(() => () => setDoll(null), [setDoll])
  useLayoutEffect(() => {
    const box = slot.current
    if (!box || !host) return
    box.appendChild(host)
    const from = takeOff()
    const to = box.getBoundingClientRect()
    if (!from || !to.width || typeof host.animate !== 'function') return
    // Едет в большем из двух размеров и уменьшается масштабом — кот всю дорогу чёткий. +1: в конце размер узла обязан
    // измениться, тогда кукла сама подгонит холст под место
    const size = Math.max(from.width, to.width + 1)
    Object.assign(host.style, { width: `${size}px`, height: `${size}px`, willChange: 'transform' })
    const fly = host.animate(
      [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / size})` },
        { transform: `translate(0, 0) scale(${to.width / size})` },
      ],
      { duration: FLIGHT_MS, easing: EASE, fill: 'forwards' },
    )
    const land = () => {
      host.style.cssText = ''
      fly.onfinish = null
      fly.cancel()
    }
    fly.onfinish = () => {
      land()
      arrived.current?.()
    }
    return land
  }, [host, takeOff])
  return <div ref={slot} className={`relative inline-block align-bottom ${className ?? ''}`} />
}
