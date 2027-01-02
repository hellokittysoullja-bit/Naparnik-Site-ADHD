'use client'

import { useState } from 'react'
import { Sheet } from '@/components/ui/sheet'
import { X } from 'lucide-react'
import { dropMyReady, getMyReady, keepMyReady, stepsCount, type MyReady } from '@/lib/deals'
import { shortLine } from '@/lib/how-long'
import { DealIcon } from '@/components/deal-icon'
import { TEMPLATE_GROUPS, type Template } from '@/lib/templates'

/**
 * «Готовые дела» — как «Шаблоны» у goblin.tools: окно со списком по группам, слева значок, справа число шагов; тап —
 * шаги сразу на экране (research/25-deep-teardowns/img/goblin-todo-templates-m.png). Оформление своё: лист снизу,
 * плитки-значки вместо эмодзи, под названием — сколько минут займёт всё дело.
 */
export function TemplatesSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (t: Template) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Готовые шаги" caption="Уже разломаны на шаги. Выбери дело, и первый шаг встанет на экран.">
      <ReadyList onPick={onPick} />
    </Sheet>
  )
}

/** Сам список — отдельно: минуты сотни дел считаются, только когда лист открыт, а не при каждом показе «Дел» и Фокуса */
function ReadyList({ onPick }: { onPick: (t: Template) => void }) {
  // свои готовые дела («Сохранить как готовое дело» в «Делах») — первой группой; читаются при открытии листа
  const [mine] = useState<MyReady[]>(getMyReady)
  // убранное крестиком стоит на месте строкой «Вернуть», пока лист открыт: крестик — одно касание
  const [gone, setGone] = useState<string[]>([])
  const groups = mine.length ? [{ key: 'mine', title: 'Мои готовые дела', items: mine }, ...TEMPLATE_GROUPS] : TEMPLATE_GROUPS
  return (
    <div className="flex flex-col gap-4 pt-1">
      {groups.map((g) => (
        <section key={g.key}>
          <h3 className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.22em] text-primary/90">{g.title}</h3>
          <ul className="flex flex-col gap-1.5">
            {g.items.map((t) => (
              <li key={t.key} className="relative">
                {g.key === 'mine' && gone.includes(t.key) ? (
                  <div role="status" className="option-card flex min-h-[60px] items-center gap-2 rounded-2xl py-1.5 pl-4 pr-2">
                    <span className="min-w-0 flex-1 truncate text-[14.5px] text-muted-foreground">Убрал «{t.title}»</span>
                    <button
                      type="button"
                      onClick={() => {
                        keepMyReady(t as MyReady)
                        setGone((x) => x.filter((k) => k !== t.key))
                      }}
                      className="press inline-flex h-11 shrink-0 items-center rounded-full px-3 text-[14.5px] font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Вернуть
                    </button>
                  </div>
                ) : (
                <>
                <button
                  type="button"
                  onClick={() => onPick(t)}
                  className={`option-card flex min-h-[60px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${g.key === 'mine' ? 'pr-14' : ''}`}
                >
                  <DealIcon name={t.icon} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15.5px] font-semibold">{t.title}</span>
                    <span className="block font-mono text-[10.5px] uppercase tracking-widest text-muted-foreground">
                      {t.steps.some((s) => s.minutes) ? shortLine(t.title, t.steps.map((s) => s.text), t.steps.map((s) => s.minutes), g.key !== 'mine') : stepsCount(t.steps.length)}
                    </span>
                  </span>
                  <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-white/8 px-2 font-mono text-[12px] font-semibold tabular-nums text-foreground/80">
                    {t.steps.length}
                  </span>
                </button>
                {g.key === 'mine' && (
                  <button
                    type="button"
                    aria-label={`Убрать из готовых: ${t.title}`}
                    onClick={() => {
                      dropMyReady(t.title)
                      setGone((x) => [...x, t.key])
                    }}
                    className="press absolute right-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
                </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
