import { Phone } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Кнопки звонка в беде (29.12, №50–51): обычная ссылка tel:, поэтому работает без ИИ, без сети и без JS. Номер написан
 * на самой кнопке: там, где ссылка tel: не открывается (компьютер, встроенный браузер), его видно и можно набрать.
 * Главный номер первый и зелёный, второй тише.
 */
export function CallButtons({ calls, small = false, className }: { calls: readonly string[]; small?: boolean; className?: string }) {
  if (calls.length === 0) return null
  return (
    <div className={cn('flex w-full flex-wrap gap-2', className)} data-care-calls="">
      {calls.map((n, i) => (
        <a
          key={n}
          href={`tel:${n}`}
          className={cn(
            buttonVariants({ variant: i === 0 ? 'default' : 'outline', size: 'lg' }),
            'flex-1 tabular-nums',
            small ? 'h-11 min-w-32 px-4 text-[0.95rem]' : 'h-14 min-w-36 text-[1.05rem]',
          )}
        >
          <Phone aria-hidden="true" />
          Позвонить {n}
        </a>
      ))}
    </div>
  )
}
