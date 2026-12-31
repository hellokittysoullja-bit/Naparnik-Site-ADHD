'use client'

import { AnimatePresence, motion, useReducedMotion } from '@/components/moving'
import { Check, type LucideIcon } from 'lucide-react'
import { MascotDoll as MascotSvg, type MascotAction, type MascotExpression } from '@/components/mascot-doll'
import { EmphasisText } from '@/components/emphasis-text'

// Вопрос кота и карточка ответа — общие для знакомства и экрана после первой сессии. Отдельным файлом: иначе второй экран
// вёз с собой весь код знакомства с разбором слов (29.12, +40 КБ)

/**
 * Кот слева, вопрос в пузыре справа (раскладка Duolingo). layoutId общий с
 * приветствием — кот не исчезает, а переезжает: одно существо, один разговор.
 */
export function CatAsks({
  line,
  face,
  nudge,
  hop,
  think = false,
  action,
  step,
  commit,
  hideBubble = false,
  awake = false,
}: {
  hideBubble?: boolean
  /** на удар по полену кот смотрит, не моргая (как в Фокусе) */
  awake?: boolean
  line: string
  face: MascotExpression
  nudge: boolean
  hop: boolean
  think?: boolean
  action?: MascotAction
  step: number
  commit: boolean
}) {
  const reduce = useReducedMotion()
  const move = { layout: { duration: reduce ? 0 : 0.6, ease: [0.65, 0, 0.35, 1] as const } }
  return (
    <div className={commit ? 'flex flex-col items-center pb-4' : 'flex items-end gap-3 pt-2 [@media(max-height:700px)]:pt-0'}>
      <motion.div
        layout
        data-onb-cat
        className="vt-cat relative z-10 shrink-0"
        animate={nudge ? { rotate: [0, -6, 5, -3, 0] } : { rotate: 0 }}
        transition={{ duration: 0.5, ...move }}
      >
        <MascotSvg
          expression={face}
          action={think ? 'think' : action ?? (hop ? 'wave' : 'idle')}
          size={148}
          awake={awake}
          className={commit ? 'size-[148px]' : 'size-[104px]'}
          label={commit ? 'Напарник готов' : 'Напарник'}
        />
      </motion.div>
      <AnimatePresence initial={false} mode="popLayout">
      {!commit && (
      <motion.div
        key="bubble"
        exit={{ opacity: 0, transition: { duration: 0.14 } }}
        className={`relative mb-3 min-h-[3.5rem] flex-1 [@media(max-height:700px)]:mb-1 ${hideBubble ? 'invisible' : ''}`}
      >
        {/* новый вопрос — новый пузырь: старый гаснет, новый «выпрыгивает» от кота, как у Duolingo */}
        <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={step}
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.82 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={reduce ? { duration: 0.15 } : { type: 'spring', stiffness: 520, damping: 30, delay: 0.12 }}
          style={{ transformOrigin: '0% 100%' }}
          data-onb-bubble
          className="glass-hearthside min-h-[3.5rem] rounded-2xl rounded-bl-sm px-4 py-3 [@media(max-height:700px)]:py-2"
        >
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={line}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            aria-live="polite"
            className="text-[16px] font-medium leading-snug text-secondary-foreground"
          >
            <EmphasisText text={line} />
          </motion.p>
        </AnimatePresence>
        </motion.div>
        </AnimatePresence>
      </motion.div>
      )}
      </AnimatePresence>
    </div>
  )
}

/**
 * Карточка-вариант: крупная (56px), иконка слева, галочка справа у
 * выбранной — выбор читается не только цветом. Нажатие проседает на 2px,
 * как у главной кнопки: один физический язык на весь продукт.
 */
// Свой оттенок у каждого варианта (Duolingo, Brilliant: цветные иконки, а не серые контурные «как в настройках»).
// Тёплые и холодные вперемешку, лайм не берём — он за выбором и главной кнопкой
export const OPTION_HUES = [65, 205, 330, 150, 265, 25]

export function Option({
  icon: Icon,
  label,
  selected,
  onSelect,
  hue,
  firstTab = false,
}: {
  icon: LucideIcon
  label: string
  selected: boolean
  onSelect: () => void
  /** оттенок плитки иконки (oklch hue); без него — нейтральная плитка */
  hue?: number
  /** Точка входа Tab, пока ничего не выбрано (roving tabindex) */
  firstTab?: boolean
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected || firstTab ? 0 : -1}
      onClick={onSelect}
      onTouchStart={() => {}}
      data-selected={selected ? '' : undefined}
      className="option-card flex min-h-14 w-full shrink-0 items-center gap-2.5 rounded-2xl px-3.5 py-3 text-left"
    >
      {/* плитка 32×32 своего оттенка; у выбранного цвет ярче и плотнее */}
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-200"
        style={
          hue === undefined
            ? { background: 'oklch(1 0 0 / 0.07)', color: 'oklch(0.75 0.01 250)' }
            : {
                background: `oklch(${selected ? 0.8 : 0.72} 0.12 ${hue} / ${selected ? 0.3 : 0.16})`,
                color: `oklch(${selected ? 0.93 : 0.85} ${selected ? 0.14 : 0.12} ${hue})`,
              }
        }
      >
        <Icon className="size-[18px]" strokeWidth={2.2} />
      </span>
      <span className={`flex-1 text-base font-semibold ${selected ? 'text-primary' : 'text-foreground'}`}>
        {label}
      </span>
      <span
        aria-hidden="true"
        className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-150 ${
          selected ? 'scale-100 border-primary bg-primary' : 'scale-90 border-foreground/20'
        } motion-reduce:transition-none motion-reduce:transform-none`}
      >
        {selected && <Check className="size-3.5 text-primary-foreground" strokeWidth={3.5} />}
      </span>
    </button>
  )
}
