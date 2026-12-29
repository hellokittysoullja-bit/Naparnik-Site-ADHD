import type { Metadata } from 'next'
import { LegalLinks } from '@/components/legal-links'
import { World } from '@/components/memory-copy'
import { preloadFonts } from '@/lib/font-preload'

export const metadata: Metadata = {
  title: 'Мир — Напарник',
  description: 'Остров напарника — дневник твоих стартов. Ничего не сгорает.',
}

export default function WorldPage() {
  preloadFonts('manrope-700-cyr') // жирные подписи острова на первом экране
  return (
    <main className="app-page-enter relative flex min-h-dvh flex-col pb-20">
      <World />
      {/* документы в один клик и из приложения (чек-лист РКН 2026, раздел 2): внизу Мира, над меню */}
      <LegalLinks className="mt-auto pt-8" />
    </main>
  )
}
