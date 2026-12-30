'use client'

import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Image as ImageIcon, NotebookPen, Pause, Play } from 'lucide-react'
import { DayControl, ScenePicker, SessionAnswers, ThoughtForm, useNightCovered, type FocusDayProps } from '@/components/focus-day'
import { FocusCat } from '@/components/focus-cat'
import { EmphasisText } from '@/components/emphasis-text'
import { StepTitle } from '@/components/step-title'
import { SoundChip } from '@/components/sound-chip'
import { asset } from '@/lib/asset-versions'

/**
 * «Без фона» (владелец 26.12: «минималистичный в таком же стиле, вообще никак не отвлекающий, даже при рассеянном внимании»).
 * Убрано всё, что само тянет взгляд: движение (кот — неподвижная картинка эталона, частиц нет), лицо с открытыми
 * глазами (эталон с закрытыми), яркие цвета и бегущие секунды — время целыми минутами. Реплики кота молчат.
 * Мелкие кнопки гаснут через 5 секунд; касание экрана, мышь, Tab или пауза возвращают их. «Сделал» видна всегда.
 */
const HIDE_AFTER = 5000
export const CALM_CAT = '/scene/day/cat-still.webp'

export function FocusCalm(p: Omit<FocusDayProps, 'scene'> & { secondsLeft: number }) {
  const { starting, paused } = p
  const [picker, setPicker] = useState(false)
  useNightCovered()
  const [awake, setAwake] = useState(true)
  const timer = useRef(0)
  const hold = paused || p.thoughtOpen || picker || starting
  useEffect(() => {
    const wake = () => {
      setAwake(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setAwake(false), HIDE_AFTER)
    }
    wake()
    // click, а не pointerdown: кнопки оживают уже после касания, и первое касание по пустому месту ничего не нажимает
    const events = ['click', 'keydown', 'mousemove'] as const
    for (const e of events) window.addEventListener(e, wake)
    return () => {
      window.clearTimeout(timer.current)
      for (const e of events) window.removeEventListener(e, wake)
    }
  }, [])
  const shown = awake || hold
  const [fade] = useState(starting ? 'day-in' : '')
  const minutes = Math.ceil(p.secondsLeft / 60)

  return (
    <div className="focus-day focus-calm contents" data-arriving={starting ? '' : undefined}>
      <div className={`pointer-events-none fixed inset-0 z-0 calm-paper ${fade}`} data-day-scene="calm" data-top="#e4dac8" data-bottom="#e4dac8" />
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center px-4 pt-[max(0.75rem,var(--sat))] pb-[max(0.375rem,var(--sab))]">
        <h1 className="sr-only">{starting ? 'Напарник садится рядом' : 'Идёт фокус-сессия'}</h1>
        <div className="calm-fade day-top flex min-h-11 w-full items-center justify-between" data-on={shown && !starting ? '' : undefined}>
          <SoundChip value={p.sound} onChange={p.onSound} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setPicker(true)} aria-haspopup="dialog" aria-label="Фон: Без фона" className="day-chip">
              <ImageIcon className="size-[18px]" aria-hidden="true" />
            </button>
            <button type="button" onClick={p.onToggleDigits} aria-pressed={p.hideDigits} aria-label={p.hideDigits ? 'Показать цифры' : 'Спрятать цифры'} className="day-chip">
              {p.hideDigits ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className="flex w-full flex-1 flex-col items-center justify-center">
          <StepTitle text={p.task} className="calm-task" />
          {!p.hideDigits && (
            <div role="timer" aria-label={`Осталось ${minutes} мин`} className="calm-digits sui">
              {minutes}
              <span>мин</span>
            </div>
          )}
          <div className={`calm-left sui ${p.hideDigits ? 'mt-5' : ''}`} aria-hidden="true">
            <span style={{ transform: `scaleX(${1 - p.progress})` }} />
          </div>
          <div className="flex h-[60px] w-full items-center justify-center">
            {p.thoughtOpen ? <ThoughtForm value={p.thought} onChange={p.onThought} onSave={p.onThoughtSave} /> : <p className="calm-note">{p.timeUp || p.waiting || (paused && p.lineShown) ? <EmphasisText text={p.line} /> : paused ? 'На паузе' : ''}</p>}
          </div>
          <div role="img" aria-label="Напарник тихо сидит рядом" className="calm-cat">
            {/* приезжает живой кот и садится в свою неподвижную картинку: закрыл глаза — и тишина */}
            {starting && <FocusCat expression="happy" action="wave" onArrive={p.onArrive} className="calm-arrival" />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={asset(CALM_CAT)} alt="" width={480} height={383} />
          </div>
        </div>

        <div className="w-full">
          {!p.timeUp && !p.waiting && <div className="calm-fade mb-3 flex items-start justify-center gap-6" data-on={shown && !starting ? '' : undefined}>
            <DayControl label="+5 мин" ariaLabel="Добавить пять минут" onClick={p.onPlusFive}>
              <span className="text-[15px] font-extrabold">+5</span>
            </DayControl>
            <DayControl label={paused ? 'Продолжить' : 'Сделать паузу'} ariaLabel={paused ? 'Продолжить' : 'Сделать паузу'} onClick={p.onPause} active={paused}>
              {paused ? <Play className="size-6 fill-current" aria-hidden="true" /> : <Pause className="size-6 fill-current" aria-hidden="true" />}
            </DayControl>
            <DayControl label="мысль" ariaLabel="Отвлёкся: записать мысль на потом" onClick={p.onThoughtToggle} active={p.thoughtOpen}>
              <NotebookPen className="size-[20px]" aria-hidden="true" />
            </DayControl>
          </div>}
          <div className="sui">
            <SessionAnswers timeUp={p.timeUp} onPart={p.onPart} onLater={p.onLater}>
              <button type="button" onClick={p.waiting ? p.onGo : p.onDone} disabled={starting} aria-disabled={(!p.waiting && !p.settled) || undefined} onTouchStart={() => {}} className="day-done">
                {p.waiting ? 'Поехали' : 'Сделал'}
              </button>
            </SessionAnswers>
          </div>
        </div>
      </div>
      <ScenePicker open={picker} value="calm" onClose={() => setPicker(false)} onPick={p.onScene} />
    </div>
  )
}
