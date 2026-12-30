'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBackClose } from '@/lib/back-stack'

/**
 * Шаг над таймером. Длинный не помещается в две строки, и дочитать его было негде (30.12). Обрезанный открывается касанием
 * целиком — бумажкой поверх сцены: таймер и кот стоят на месте. Второе касание, Esc или «Назад» убирают её. Помещается —
 * это просто текст. `children` — как шаг стоит на самом экране (в кавычках, на табличке)
 */
export function StepTitle({ text, className = '', children = text }: { text: string; className?: string; children?: string }) {
  const line = useRef<HTMLSpanElement>(null)
  const [cut, setCut] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = line.current
    if (!el) return
    const check = () => {
      const cut = el.scrollHeight > el.clientHeight + 1
      setCut(cut)
      if (!cut) setOpen(false)
    }
    check()
    const seen = new ResizeObserver(check)
    seen.observe(el)
    return () => seen.disconnect()
  }, [text])
  const close = () => setOpen(false)
  useBackClose(open, close)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className={`step-title sui ${className}`}>
      <p>
        <span ref={line}>{children}</span>
      </p>
      {cut && <button type="button" aria-expanded={open} aria-label="Шаг целиком" onClick={() => setOpen((v) => !v)} />}
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={close} />
          <div className="step-full day-paper" onClick={close}>
            {text}
          </div>
        </>
      )}
    </div>
  )
}
