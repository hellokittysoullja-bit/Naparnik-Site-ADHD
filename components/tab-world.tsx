'use client'

import { LegalLinks } from '@/components/legal-links'
import { World } from '@/components/memory-copy'

/** Вкладка «Мир» целиком: одна и та же для страницы (app/app/world) и для заготовки (components/tabs.tsx) */
export function WorldTab() {
  return (
    <main className="app-page-enter relative flex min-h-dvh flex-col pb-20">
      <World />
      {/* документы в один клик и из приложения (чек-лист РКН 2026, раздел 2): внизу Мира, над меню */}
      <LegalLinks className="mt-auto pt-8" />
    </main>
  )
}
