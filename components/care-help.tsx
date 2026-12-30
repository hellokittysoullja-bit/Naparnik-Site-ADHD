import { CallButtons } from '@/components/call-buttons'

/**
 * Вместо полей и кнопок экрана, когда человек написал о беде, а не о деле (29.12, №50, 51): Фокус, «Не могу начать»,
 * знакомство, Дом. Слова говорит кот на своём месте, здесь только звонок в одно касание и тихий выход. Помощь встаёт на том
 * же экране, а не на другом адресе: без сети переход мог не открыться вовсе. Номера и тексты — в lib/care.ts
 */
export function CareHelp({ calls, onBack }: { calls: readonly string[]; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-3 pt-2" data-care-help="">
      <CallButtons calls={calls} />
      <button
        type="button"
        onClick={onBack}
        className="press min-h-11 self-center rounded-xl px-6 text-[15px] font-semibold text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Назад
      </button>
    </div>
  )
}
