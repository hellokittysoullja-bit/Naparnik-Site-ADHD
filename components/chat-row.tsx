'use client'

import { lowerFirst } from '@/lib/utils'
import { Fragment, memo, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import type { UIMessage } from 'ai'
import type { MotionValue } from 'motion/react'
import { motion } from '@/components/moving'
import { CalendarCheck, Check, Play, Sparkles, Sprout } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CallButtons } from '@/components/call-buttons'
import { ChatBubble, type Reaction } from '@/components/chat-bubble'
import { TgRemind } from '@/components/tg-remind'
import { callsIn } from '@/lib/care-lines'
import { focusHref } from '@/lib/deals'
import { SPRING_SNAPPY } from '@/lib/motion'
import { TOOL_REFUSED, coerceToolInput, readTool } from '@/lib/ai/tools/device'

/**
 * Одна реплика переписки. Отдельно и с memo (31.12): ответ модели приходит по слову, и каждое слово перерисовывало ВСЮ
 * ленту — у того, кто с нами давно, это восемьдесят реплик, и на слабом телефоне ответ печатался рывками. Теперь рисуется
 * только та, что изменилась: остальные сообщения у чата — прежние объекты. Всё, что зависит от соседей и часов, приходит
 * готовым: первая ли в группе, подпись дня, время.
 */
export const ChatRow = memo(function ChatRow({
  message,
  isFirstOfGroup,
  day,
  clock,
  delivered,
  stored,
  currentPlan,
  reactions,
  depth,
  reduceMotion,
  rowRef,
  onReact,
  onReply,
}: {
  message: UIMessage
  isFirstOfGroup: boolean
  /** разделитель дня над репликой: «Вчера», «12 ноября» */
  day: string | null
  /** время под группой реплик */
  clock: string | null
  /** галочка у своей реплики: ушла */
  delivered: boolean
  /** была в памяти до открытия: стоит сразу, без въезда */
  stored: boolean
  /** последний положенный план: только под ним кнопка напоминания */
  currentPlan: boolean
  reactions: Record<string, Reaction>
  depth: MotionValue<number>
  reduceMotion: boolean
  rowRef: (id: string, node: HTMLDivElement | null) => void
  onReact: (key: string, reaction: Reaction | null) => void
  onReply: (to: { text: string; isUser: boolean }) => void
}) {
  const router = useRouter()
  const isUser = message.role === 'user'
  return (
    <div
      // Узел нужен для замера глубины (#13): реф-колбэк, а не querySelector
      ref={(node) => rowRef(message.id, node)}
      className="flex flex-col gap-2"
    >
      {day && (
        <div className="my-1 flex items-center justify-center">
          {/* Был плоский bg-white/5 — единственный элемент во всей
              переписке без .glass-материала, который несёт
              буквально всё остальное здесь (реплики, чипы, цитата
              ответа). Разделитель дня выглядел вклеенным из другого
              компонента. */}
          <span className="glass rounded-full px-3 py-1 font-mono text-xs uppercase tracking-widest text-muted-foreground">
            {day}
          </span>
        </div>
      )}
      <div
        className={`flex flex-col gap-2 ${isFirstOfGroup ? '' : '-mt-2'} ${
          isUser ? 'items-end' : 'items-start'
        }`}
      >
      {message.parts.map((part, i) => {
        if (part.type === 'text') {
          // под проверенным ответом о беде — кнопки звонка: и у модели, и без неё, и у старых сообщений
          const calls = isUser ? [] : callsIn(part.text)
          return (
            <Fragment key={i}>
            <motion.div
              className="flex w-full items-start gap-2"
              // Нюанс «своей стороны» (iMessage/Telegram): реплика
              // едва подъезжает СО СТОРОНЫ своего отправителя (8px —
              // в пределах 4-8px нормы для входа элемента, не рывок),
              // а не одинаково всплывает снизу вне зависимости от
              // того, чья это реплика.
              // сохранённые реплики стоят сразу, въезжает только новая (storedIds в companion-chat.tsx)
              initial={
                stored
                  ? false
                  : reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 10, scale: isUser ? 0.97 : 0.9, x: isUser ? 8 : -8 }
              }
              animate={{ opacity: 1, y: 0, scale: 1, x: 0 }}
              // Пришедшая реплика бота стартует ниже по scale и оседает
              // мягче (ниже stiffness/damping) — читается как «слегка
              // расширяется», в отличие от короткого щелчка своей же
              // отправленной реплики (SPRING_SNAPPY без изменений).
              transition={
                reduceMotion
                  ? { duration: 0.15 }
                  : {
                      ...SPRING_SNAPPY,
                      scale: isUser
                        ? SPRING_SNAPPY
                        : { type: 'spring', stiffness: 220, damping: 16 },
                    }
              }
            >
              {/* аватарки кота у реплик нет (владелец 19.11, как в Telegram): кто говорит, видно по стороне и цвету */}
              {/* Материал реплики вынесен в ChatBubble: там живут
                  SVG-хвостик (#10), глубина по скроллу (#13), реакции
                  долгим нажатием (#11) и swipe-to-reply (#12). */}
              <ChatBubble
                text={part.text}
                isUser={isUser}
                isFirstOfGroup={isFirstOfGroup}
                depth={depth}
                reaction={reactions[`${message.id}-${i}`] ?? null}
                onReact={(r) => onReact(`${message.id}-${i}`, r)}
                onReply={() => onReply({ text: part.text, isUser })}
                reduceMotion={reduceMotion}
              />
            </motion.div>
            <CallButtons calls={calls} small className="mt-1 max-w-[85%]" />
            </Fragment>
          )
        }

        if (part.type === 'tool-savePlan' && part.state === 'output-available') {
          const plan = part.input as {
            task: string
            firstStep: string
            startTime?: string
          }
          return (
            <div
              key={i}
              className="chat-bubble-cat flex max-w-[85%] flex-col gap-1 rounded-2xl px-4 py-3"
            >
              <span className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-primary">
                <CalendarCheck className="size-3.5" aria-hidden="true" />
                план положен
              </span>
              <span className="text-sm font-semibold">{plan.task}</span>
              <span className="text-sm leading-relaxed text-muted-foreground">
                Первый шаг: {plan.firstStep}
                {plan.startTime ? `, ${lowerFirst(plan.startTime)}` : ''}
              </span>
              <TgRemind plan={plan} current={currentPlan} />
            </div>
          )
        }

        if (part.type === 'tool-startFocus' && part.state === 'output-available') {
          const { firstStep, minutes } = part.input as {
            firstStep: string
            minutes?: number
          }
          const d = minutes && [15, 25, 45].includes(minutes) ? minutes : 15
          return (
            <div
              key={i}
              className="glass start-card-breathe flex max-w-[85%] flex-col gap-2 rounded-2xl px-4 py-3"
              style={{ '--glass-border': 'color-mix(in oklab, var(--primary) 45%, transparent)' } as CSSProperties}
            >
              <span className="font-mono text-xs uppercase tracking-widest text-primary">
                готов к старту · {d} мин
              </span>
              <span className="text-sm font-semibold">{firstStep}</span>
              <Button
                size="sm"
                className="cta-sheen h-11 gap-1.5 font-semibold"
                onClick={() =>
                  router.push(focusHref(firstStep, { d }))
                }
              >
                <Play className="size-3.5" aria-hidden="true" />
                Начинаю
              </Button>
              {/* Связка «нажал → выросло» видна и внутри самого
                  диалога, не только в карточке вехи наверху экрана —
                  та же механика упомянута там, где реально жмут. */}
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Sprout className="size-3.5 shrink-0 text-primary/70" aria-hidden="true" />
                этот старт вырастит что-то на острове
              </span>
            </div>
          )
        }

        if (part.type === 'tool-memory' && part.state === 'output-available' && part.output !== TOOL_REFUSED) {
          const m = readTool.memory(coerceToolInput(part.input))
          if (!m) return null
          const label = m.op === 'forgetAll' ? 'забыл всё' : m.op === 'forget' ? 'забыл' : `запомнил: ${m.text}`
          return (
            <span
              key={i}
              className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground"
            >
              <Sparkles className="size-3" aria-hidden="true" />
              {label}
            </span>
          )
        }

        // прежний инструмент (до 12.11): старые разговоры на устройстве показывают свои чипы как раньше
        if (part.type === 'tool-rememberFact' && part.state === 'output-available') {
          const fact = readTool.rememberFact(part.input)?.fact
          if (!fact) return null
          return (
            <span
              key={i}
              className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground"
            >
              <Sparkles className="size-3" aria-hidden="true" />
              запомнил: {fact}
            </span>
          )
        }

        return null
      })}
      {/* Таймстемп — раз на группу (у последней реплики), а не на
          каждую: как в реальных мессенджерах, не как лог событий.
          Галочка — только у своих и только когда реплика ушла
          (не во время стриминга: секунду назад это было бы ложью). */}
      {clock && (
        // text-muted-foreground БЕЗ доп. /70: сам токен уже даёт
        // 6.63:1 на фоне сцены (замерено попиксельно через canvas),
        // а «/70» поверх него утапливал 12px-текст до 3.81:1 — ниже
        // порога 4.5:1 для обычного текста (WCAG 1.4.3; исключение
        // 3:1 тут не действует, это не крупный текст). Приглушение
        // уже заложено в самом токене, второй слой альфы его просто
        // проваливал.
        <span
          className={`flex items-center gap-1 px-1 font-mono text-xs text-muted-foreground ${
            isUser ? 'justify-end' : 'justify-start'
          }`}
        >
          {clock}
          {/* text-primary: галочка «доставлено» — акцентный сигнал
              подтверждения (тот же приём, что синие галочки в
              мессенджерах), не просто ещё один серый символ рядом
              с временем */}
          {delivered && (
            <Check className="size-3 text-primary" aria-hidden="true" />
          )}
        </span>
      )}
      </div>
    </div>
    )
})
