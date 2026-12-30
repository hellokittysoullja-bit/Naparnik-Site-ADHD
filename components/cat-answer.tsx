'use client'

import { useEffect, useRef } from 'react'
import { CallButtons } from '@/components/call-buttons'
import { EmphasisText } from '@/components/emphasis-text'
import type { Care } from '@/lib/care-lines'
import { useReducedMotion } from '@/lib/reduced-motion'
import { cn } from '@/lib/utils'

/** столько тишины в поле — человек дописал */
const PAUSE_MS = 1200
/** экранная клавиатура открыта: видимая часть страницы заметно ниже самого телефона. У настоящей клавиатуры фокус не трогаем —
 *  буквы, набранные после паузы, ушли бы в никуда */
const keyboardUp = () => window.matchMedia('(pointer: coarse)').matches && (window.visualViewport?.height ?? window.innerHeight) < window.screen.height * 0.72

/**
 * Слова кота под полем, когда написанное — не дело: чувство, приветствие, беда (29.12, №53, 66). В беде рядом звонок, и он
 * обязан быть виден: под полем его закрывали клавиатура и нижняя панель. Поэтому помощь сама подъезжает в кадр, а клавиатура
 * уходит. `typing` — ответ приходит посреди набора: ждём, пока человек допишет. Один раз: тронул поле снова — пишет дальше.
 * `paper` — на кремовой записке: тёмные чернила, акцент как у реплики на дневном фоне
 */
export function CatAnswer({ reply, care, typing = false, paper = false, className }: { reply: string; care?: Pick<Care, 'key' | 'calls'> | null; typing?: boolean; paper?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null)
  const shown = useRef(false)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (!care || shown.current) return
    const id = window.setTimeout(
      () => {
        shown.current = true
        const field = document.activeElement
        if (field instanceof HTMLElement && keyboardUp()) field.blur()
        root.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
      },
      typing ? PAUSE_MS : 0,
    )
    return () => window.clearTimeout(id)
  })
  return (
    // отступ снизу при подводке в кадр — нижняя панель приложения
    <div ref={root} role="status" data-cat-answer={care?.key ?? 'mood'} className={cn('flex scroll-mb-[calc(6rem+var(--sab))] scroll-mt-4 flex-col gap-3', className)}>
      <p className={cn('text-pretty text-[15px] font-semibold leading-[1.35]', paper && '[&_.text-primary]:text-[#b8400c]')}>
        <EmphasisText text={reply} />
      </p>
      {care && <CallButtons calls={care.calls} small paper={paper} />}
    </div>
  )
}
