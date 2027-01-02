'use client'

import { Suspense } from 'react'
import { FocusScene } from '@/components/focus-scene'
import { FocusSession } from '@/components/focus-session'
import { Moving } from '@/components/moving'

/** Вкладка «Фокус» целиком: одна и та же для страницы (app/app/session) и для заготовки (components/tabs.tsx) */
export function FocusTab() {
  return (
    <main className="session-main app-page-enter flex min-h-dvh flex-col pb-[calc(4.5rem+var(--sab))]">
      <FocusScene />
      <Suspense fallback={null}>
        <Moving>
          <FocusSession />
        </Moving>
      </Suspense>
    </main>
  )
}
