'use client'

import { LazyMotion } from 'motion/react'
import { inIdle, lazyCode } from '@/lib/lazy-part'

const pull = lazyCode(() => import('@/lib/drag-motion').then((m) => m.domMax))
const features = () => new Promise<Awaited<ReturnType<typeof pull>>>((go) => void inIdle(() => pull().then((f) => (go(f), true))))

/**
 * Свайп «ответить» приезжает следом за перепиской (31.12): он нужен, только когда реплику уже потянули, а при открытии мерил
 * и слушал каждую реплику ленты. Включает его у реплики первое касание — components/chat-bubble.tsx.
 */
export function DragLater() {
  return <LazyMotion features={features}>{null}</LazyMotion>
}
