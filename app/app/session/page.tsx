import type { Metadata } from 'next'
import { FocusTab } from '@/components/tab-focus'
import { preloadCatPoster } from '@/lib/font-preload'
import { TAB_TITLES } from '@/lib/tab-list'

export const metadata: Metadata = {
  title: TAB_TITLES['/app/session'],
  description: 'Фокус-сессия вдвоём с напарником.',
}

export default function SessionPage() {
  preloadCatPoster() // кот — самый крупный элемент экрана, а сам экран появляется только после загрузки кода
  return <FocusTab />
}
