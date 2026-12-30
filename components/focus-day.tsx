'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Eye, EyeOff, Image as ImageIcon, NotebookPen, Pause, Play } from 'lucide-react'
import { EmphasisText } from '@/components/emphasis-text'
import { StepTitle } from '@/components/step-title'
import { FocusCat } from '@/components/focus-cat'
import { SoundChip, type SoundChoice } from '@/components/sound-chip'
import { Sheet } from '@/components/ui/sheet'
import { asset } from '@/lib/asset-versions'
import { DAY_SCENES, GARLAND, sceneSrc, type AirKind, type DayScene, type FocusSceneKey } from '@/lib/focus-scenes'
import { ringSrc, type RingBg } from '@/lib/ring-bg'
import { hapticThreshold } from '@/lib/haptics'

/** та же граница, что у .day-stage в globals.css */
const WIDE = '(min-width: 700px) and (min-aspect-ratio: 1/1)'

/**
 * Дневной экран сессии (владелец 26.12). Рисунок во весь экран, кот садится на своё место НА рисунке: и рисунок, и кот
 * лежат в одной коробке с пропорциями рисунка (.day-stage), место задано долями — на любом телефоне лапы на подушке.
 * Старт и сама сессия — один экран: кот приезжает на место с экрана выбора шага (components/focus-cat.tsx), и всё остальное
 * (.sui) проявляется, когда он сел.
 *
 * Всё, что читают, стоит на своей бумаге с тёмным контуром или само обведено — под ним может быть любой цвет сцены.
 * Движется только transform/opacity (пух, снег, дождь за стеклом), медленно; при «уменьшить движение» — ничего.
 */
export type FocusDayProps = {
  scene: DayScene
  starting: boolean
  onArrive: () => void
  task: string
  mm: string
  ss: string
  /** доля прошедшего времени 0–1 */
  progress: number
  endLabel: string
  hideDigits: boolean
  onToggleDigits: () => void
  sound: SoundChoice
  onSound: (v: SoundChoice) => void
  onScene: (k: FocusSceneKey) => void
  paused: boolean
  /** пауза дольше 10 минут: кот проснулся и зовёт обратно */
  calling: boolean
  onPause: () => void
  onPlusFive: () => void
  happy: boolean
  line: string
  lineShown: boolean
  thoughtOpen: boolean
  onThoughtToggle: () => void
  thought: string
  onThought: (v: string) => void
  onThoughtSave: () => void
  /** время вышло: вместо кнопок таймера — честный ответ про шаг */
  timeUp: boolean
  /** короткий шаг: кот сел, время стоит до «Поехали» */
  waiting: boolean
  onGo: () => void
  onDone: () => void
  /** false — первые полторы секунды после старта: «Сделал» ещё не отвечает */
  settled: boolean
  onPart: () => void
  onLater: () => void
}

/** Ночь под дневным экраном не видна, но её видео и луна шли бы всю сессию — выключаем, когда день проявился целиком */
export function useNightCovered() {
  useEffect(() => {
    const t = window.setTimeout(() => (document.body.dataset.nightCovered = ''), 600)
    return () => {
      window.clearTimeout(t)
      delete document.body.dataset.nightCovered
    }
  }, [])
}

export function FocusDay(p: FocusDayProps) {
  const { scene, starting, paused } = p
  const [picker, setPicker] = useState(false)
  useNightCovered()
  const src = asset(sceneSrc(scene.key))
  const wide = asset(sceneSrc(scene.key, 'wide'))
  // фон проявляется только на старте: после обновления страницы он стоит с первого кадра
  const [fade] = useState(starting ? 'day-in' : '')

  return (
    <div className="focus-day contents" data-ink={scene.ink} data-arriving={starting ? '' : undefined}>
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        // по этим цветам мини-апп красит шапку и низ Telegram (lib/tg-webapp-runtime.ts)
        data-day-scene={scene.key}
        data-top={scene.top}
        data-bottom={scene.bottom}
      >
        {/* проявляется только фон: кот лежит рядом с ним, а не внутри, — он едет через весь старт непрозрачным */}
        <div className={`absolute inset-0 ${fade}`} style={{ background: `linear-gradient(${scene.top}, ${scene.bottom})` }} />
        <div className="day-stage">
          {/* компьютер и планшет лёжа — свой широкий рисунок той же сцены */}
          <picture key={scene.key} className={`absolute inset-0 ${fade}`}>
            <source media={WIDE} srcSet={wide} />
            { }
            <img src={src} alt="" decoding="async" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
          </picture>
          <Air kind={scene.air} />
          <div className="day-seat" style={{ '--x': scene.seat.x, '--y': scene.seat.y, '--wx': scene.wideSeat.x, '--wy': scene.wideSeat.y } as CSSProperties}>
            <FocusCat
              expression={paused && !p.calling ? 'sleepy' : starting || p.happy ? 'happy' : 'focused'}
              action={starting ? 'wave' : 'idle'}
              activity={starting || paused || p.happy ? 'none' : 'laptop'}
              label={starting ? 'Напарник садится рядом' : 'Напарник работает рядом'}
              onArrive={p.onArrive}
              className="day-cat"
            />
          </div>
        </div>
        {/* гирлянда держится за верх экрана, а не за рисунок: на любом размере она под кнопками, за табличкой шага */}
        {scene.key === 'snow' && <div className={`day-garland ${fade}`} style={{ backgroundImage: `url(${asset(GARLAND)})` }} />}
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center px-4 pt-[max(0.75rem,var(--sat))] pb-[max(0.375rem,var(--sab))]">
        <h1 className="sr-only">{starting ? 'Напарник садится рядом' : 'Идёт фокус-сессия'}</h1>
        <div className="sui day-top flex w-full items-center justify-between">
          <SoundChip value={p.sound} onChange={p.onSound} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setPicker(true)} aria-haspopup="dialog" aria-label={`Фон: ${scene.name}`} className="day-chip">
              <ImageIcon className="size-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={p.onToggleDigits}
              aria-pressed={p.hideDigits}
              aria-label={p.hideDigits ? 'Показать цифры' : 'Спрятать цифры'}
              className="day-chip"
            >
              {p.hideDigits ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <StepTitle text={p.task} className="day-task mt-[clamp(0.4rem,1.8dvh,1.1rem)]" />
        {!p.hideDigits && (
          <div role="timer" className="day-digits sui">
            <OutlinedTime text={`${p.mm}:${p.ss}`} />
          </div>
        )}
        {/* сколько осталось — полоска тает справа налево: количество времени видно и без цифр (SS01, SS22) */}
        <div className={`day-left sui ${p.hideDigits ? 'mt-4' : ''}`} aria-hidden="true">
          <span style={{ transform: `translateX(${-p.progress * 100}%)` }} />
        </div>
        <p className="day-end sui">{p.waiting ? 'Время пока стоит' : p.timeUp ? 'Время вышло' : paused ? 'На паузе' : p.hideDigits ? 'Время идёт, я слежу' : p.endLabel ? `Закончишь к ${p.endLabel}` : ''}</p>

        {/* реплика кота или поле «мысль» — над котом; место своё, сцену не двигает */}
        <div className="sui mt-1.5 flex min-h-[52px] w-full items-center justify-center">
          {p.thoughtOpen ? (
            <ThoughtForm value={p.thought} onChange={p.onThought} onSave={p.onThoughtSave} />
          ) : (
            <p className="day-paper day-line" data-on={p.lineShown ? '' : undefined} aria-hidden={!p.lineShown}>
              <EmphasisText text={p.line} />
            </p>
          )}
        </div>

        <div className="sui mt-auto w-full">
          {!p.timeUp && !p.waiting && <div className="day-controls flex items-start justify-center gap-6">
            <DayControl label="+5 мин" ariaLabel="Добавить пять минут" onClick={p.onPlusFive}>
              <span className="text-[15px] font-extrabold">+5</span>
            </DayControl>
            <DayControl
              label={paused ? 'Продолжить' : 'Сделать паузу'}
              ariaLabel={paused ? 'Продолжить' : 'Сделать паузу'}
              onClick={p.onPause}
              active={paused}
            >
              {paused ? <Play className="size-6 fill-current" aria-hidden="true" /> : <Pause className="size-6 fill-current" aria-hidden="true" />}
            </DayControl>
            <DayControl label="мысль" ariaLabel="Отвлёкся: записать мысль на потом" onClick={p.onThoughtToggle} active={p.thoughtOpen}>
              <NotebookPen className="size-[20px]" aria-hidden="true" />
            </DayControl>
          </div>}
          <SessionAnswers timeUp={p.timeUp} onPart={p.onPart} onLater={p.onLater}>
            <button type="button" onClick={p.waiting ? p.onGo : p.onDone} aria-disabled={(!p.waiting && !p.settled) || undefined} onTouchStart={() => {}} className="day-done">
              {p.waiting ? 'Поехали' : 'Сделал'}
            </button>
          </SessionAnswers>
        </div>
      </div>

      <ScenePicker open={picker} value={scene.key} onClose={() => setPicker(false)} onPick={p.onScene} />
    </div>
  )
}

/**
 * Цифры с толстой обводкой. SVG, а не -webkit-text-stroke: у того нельзя ограничить острые углы — над «5» торчал шип.
 * Размер и цвета — от родителя (font-size, --paper, --ink)
 */
export function OutlinedTime({ text }: { text: string }) {
  return (
    <svg className="outlined-time">
      <text x="50%" y="0.86em" textAnchor="middle">
        {text}
      </text>
    </svg>
  )
}

/**
 * Ответы внизу сессии (владелец 29.12). Пока время идёт — «Сделал» и тихая «Сделаю позже»: отвлёкся — уходишь без вранья, шаг
 * ждёт в «Делах». Время вышло — ещё и «Начал, но не закончил»: дерево растёт, а шаг не отмечен. Она встаёт НАД «Сделал»
 * (30.12): прежние кнопки стоят на месте. Раньше она вставала под ним и поднимала его, и «Сделал», нажатое в последнюю
 * секунду, попадало в неё. `children` — сама кнопка «Сделал»: у каждого экрана она своя
 */
export function SessionAnswers({ timeUp, onPart, onLater, children }: { timeUp: boolean; onPart: () => void; onLater: () => void; children: ReactNode }) {
  return (
    <>
      {timeUp && <PartAnswer onPress={onPart} />}
      {children}
      <button type="button" onClick={onLater} onTouchStart={() => {}} className="session-later">
        Сделаю позже
      </button>
    </>
  )
}

/** Появляется там, где только что были пауза и «+5»: палец, который тянулся к ним, в первые 0,8 с её не нажмёт */
function PartAnswer({ onPress }: { onPress: () => void }) {
  const since = useRef(Infinity)
  useEffect(() => {
    since.current = performance.now()
  }, [])
  return (
    <button type="button" onClick={(e) => (e.detail === 0 || performance.now() - since.current > 800) && onPress()} onTouchStart={() => {}} className="note-btn session-part">
      Начал, но не закончил
    </button>
  )
}

/** «Мысль» на потом: записал — и обратно к делу */
export function ThoughtForm({ value, onChange, onSave }: { value: string; onChange: (v: string) => void; onSave: () => void }) {
  return (
    <form
      className="day-paper flex w-full max-w-80 items-center gap-2 p-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        onSave()
      }}
    >
      <label className="sr-only" htmlFor="thought">
        Что пришло в голову? Положу в Дела, вернёшься потом
      </label>
      <input
        id="thought"
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Что пришло в голову?"
        className="h-11 min-w-0 flex-1 bg-transparent px-3 text-[16px] font-semibold text-[#2a1f17] outline-none placeholder:text-[#2a1f17]/60"
        enterKeyHint="done"
        autoCapitalize="sentences"
      />
      <button type="submit" disabled={!value.trim()} className="note-btn note-btn-go shrink-0">
        В Дела
      </button>
    </form>
  )
}

export function DayControl({ label, ariaLabel, onClick, children, active }: { label: string; ariaLabel: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} onTouchStart={() => {}} aria-label={ariaLabel} className="day-control">
      <span data-active={active ? '' : undefined}>{children}</span>
      <em>{label}</em>
    </button>
  )
}

/** Выбор сцены: семь карточек, сцена за листом меняется сразу по касанию (как в магазине Cat on Chair, но без монет) */
export function ScenePicker({ open, value, onClose, onPick }: { open: boolean; value: FocusSceneKey; onClose: () => void; onPick: (k: FocusSceneKey) => void }) {
  const items: { key: FocusSceneKey; name: string; img: string | null }[] = [
    { key: 'night', name: 'С кольцом', img: asset(ringSrc('blue', 'mini')) },
    ...DAY_SCENES.map((s) => ({ key: s.key, name: s.name, img: asset(sceneSrc(s.key, 'mini')) })),
    { key: 'calm', name: 'Без фона', img: null },
  ]
  return (
    <Sheet open={open} onClose={onClose} title="Где сидим?" light>
      <div role="radiogroup" aria-label="Фон сессии" className="-mx-1 flex snap-x items-start gap-3 overflow-x-auto px-1 pb-2 pt-1 [scrollbar-width:none]">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            role="radio"
            aria-checked={value === it.key}
            onClick={() => {
              if (value !== it.key) hapticThreshold()
              onPick(it.key)
            }}
            className="press w-[92px] shrink-0 snap-start text-center focus-visible:outline-none"
          >
            <span className={`block h-[150px] w-full overflow-hidden rounded-2xl border-[3px] ${value === it.key ? 'border-primary' : 'border-white/15'}`}>
              {it.img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.img} alt="" className="size-full object-cover" />
              ) : (
                <span className="calm-paper flex size-full items-end justify-center pb-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={asset('/scene/day/cat-still.webp')} alt="" className="w-11" />
                </span>
              )}
            </span>
            <span className={`mt-1.5 block text-[13px] font-semibold leading-tight ${value === it.key ? 'text-primary' : 'text-foreground/90'}`}>{it.name}</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

/** Воздух сцены. Места и сроки посчитаны заранее (без случайности — одинаково на каждом кадре и устройстве) */
const COUNT: Record<AirKind, number> = { fluff: 7, dust: 9, snow: 32, rain: 26 }
function Air({ kind }: { kind: AirKind }) {
  return (
    <div className="day-air" data-kind={kind} aria-hidden="true">
      {Array.from({ length: COUNT[kind] }, (_, i) => {
        const a = (i * 0.618034) % 1
        const b = (i * 0.414214 + 0.13) % 1
        return <i key={i} style={{ left: `${a * 100}%`, '--b': b, '--d': `${-b * 24}s`, '--s': 0.6 + b * 0.8 } as CSSProperties} />
      })}
    </div>
  )
}

/** Рисунок следующей сессии — в кэш и сразу раскодировать, пока человек ещё выбирает шаг: на старте он готов в первом же кадре */
export function preloadScene(src: (size: '' | 'wide') => string) {
  const img = new Image()
  img.src = asset(src(window.matchMedia(WIDE).matches ? 'wide' : ''))
  img.decode?.().catch(() => {})
}

/** Фон экрана с кольцом: один из рисунков (lib/ring-bg.ts) вместо прежнего чёрного */
export function RingBackdrop({ bg, starting }: { bg: RingBg; starting: boolean }) {
  useNightCovered()
  const [fade] = useState(starting ? 'day-in' : '')
  return (
    <div
      aria-hidden="true"
      className={`ring-bg pointer-events-none fixed inset-0 z-0 overflow-hidden ${fade}`}
      style={{ background: `linear-gradient(${bg.top}, ${bg.bottom})` }}
      data-day-scene="night"
      data-ring={bg.key}
      data-top={bg.top}
      data-bottom={bg.bottom}
    >
      <picture>
        <source media={WIDE} srcSet={asset(ringSrc(bg.key, 'wide'))} />
        <img src={asset(ringSrc(bg.key))} alt="" decoding="async" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
      </picture>
      {bg.key === 'newyear' && <Air kind="snow" />}
    </div>
  )
}
