'use client'

import { DealsScreen } from '@/components/deals-screen'
import { Moving } from '@/components/moving'

/** Вкладка «Дела» целиком: одна и та же для страницы (app/app/deals) и для заготовки (components/tabs.tsx) */
export function DealsTab() {
  return (
    <Moving>
      <DealsScreen />
    </Moving>
  )
}
