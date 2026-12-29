import { CallButtons } from '@/components/call-buttons'

/**
 * Вместо поля, времени и «Начали», когда дело — беда, а не задача (29.12, №50, 51). Слова говорит кот в своём пузыре,
 * здесь только звонок в одно касание и тихий выход. Работает без ИИ и без сети: номера и тексты — в lib/care.ts
 */
export function FocusHelp({ calls, onBack }: { calls: readonly string[]; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-3 pt-2" data-focus-help="">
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
