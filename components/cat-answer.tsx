import { CallButtons } from '@/components/call-buttons'
import { EmphasisText } from '@/components/emphasis-text'
import { CARE, type CareKey } from '@/lib/care'
import { cn } from '@/lib/utils'

/**
 * Слова кота под полем, когда написанное — не дело: чувство, приветствие, беда (29.12, №53, 66). В беде рядом звонок.
 * `paper` — на кремовой записке: тёмные чернила, акцент как у реплики на дневном фоне
 */
export function CatAnswer({ reply, care, paper = false, className }: { reply: string; care?: CareKey; paper?: boolean; className?: string }) {
  return (
    <div role="status" data-cat-answer={care ?? 'mood'} className={cn('flex flex-col gap-3', className)}>
      <p className={cn('text-pretty text-[15px] font-semibold leading-[1.35]', paper && '[&_.text-primary]:text-[#b8400c]')}>
        <EmphasisText text={reply} />
      </p>
      {care && <CallButtons calls={CARE[care].calls} small paper={paper} />}
    </div>
  )
}
