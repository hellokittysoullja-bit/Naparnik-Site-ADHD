import type { Metadata } from 'next'
import { WorldTab } from '@/components/tab-world'
import { preloadFonts } from '@/lib/font-preload'
import { TAB_TITLES } from '@/lib/tab-list'

export const metadata: Metadata = {
  title: TAB_TITLES['/app/world'],
  description: 'Остров напарника — дневник твоих стартов. Ничего не сгорает.',
}

export default function WorldPage() {
  preloadFonts('manrope-700-cyr') // жирные подписи острова на первом экране
  return <WorldTab />
}
