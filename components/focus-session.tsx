'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useFirstFrameReady } from '@/lib/first-frame'
import { clearFocusPlan, readFocusPlan, saveFocusPlan, type FocusPlan } from '@/lib/focus-plan'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from '@/components/moving'
import { Button } from '@/components/ui/button'
import { MascotDoll as MascotSvg } from '@/components/mascot-doll'
import { EmphasisText } from '@/components/emphasis-text'
import { TabLink } from '@/components/tabs'
import { StepTitle } from '@/components/step-title'
import { RevealIsland, type RevealNewItem } from '@/components/reveal-island'
import { ChevronLeft, Eye, EyeOff, Image as ImageIcon, LayoutList, NotebookPen, Pause, Play, Sparkles, Timer } from 'lucide-react'
import { SoundChip, type SoundChoice } from '@/components/sound-chip'
import { CALM_CAT, FocusCalm } from '@/components/focus-calm'
import { FLIGHT_MS, FocusCat, FocusCatStage, useFocusCat } from '@/components/focus-cat'
import { RingArc } from '@/components/focus-ring'
import { CareHelp } from '@/components/care-help'
import { FocusDay, preloadScene, RingBackdrop, ScenePicker, SessionAnswers, OutlinedTime } from '@/components/focus-day'
import { dayScene, GARLAND, readFocusScene, saveFocusScene, sceneSrc, type FocusSceneKey } from '@/lib/focus-scenes'
import { currentRing, ringSrc, takeRing, upcomingRing } from '@/lib/ring-bg'
import type { Fineness } from '@/components/breakdown-prefs'
import type { Template } from '@/lib/templates'

// Листы, карточки итога и напоминание нужны не всем и не сразу: грузятся отдельно, когда до них дошло дело.
// Иначе первый пакет кода Фокуса вырастал на 16 КБ и выходил за предел (e2e/bundle-budget.spec.ts). Качаются заранее, в
// простое, и без сети экран не роняют (lib/lazy-part.ts)
const TemplatesSheet = lazyPart(() => import('@/components/templates-sheet').then((m) => m.TemplatesSheet))
const WinCards = lazyPart(() => import('@/components/win-cards').then((m) => m.WinCards))
const DealClosed = lazyPart(() => import('@/components/deal-closed/deal-closed').then((m) => m.DealClosed))
const TimeDialSheet = lazyPart(() => import('@/components/time-dial-sheet').then((m) => m.TimeDialSheet))
const TgRemind = lazyPart(() => import('@/components/tg-remind').then((m) => m.TgRemind))
const pauseNotes = lazyCode(() => import('@/lib/pause-note'))
const calendar = lazyCode(() => import('@/lib/calendar'))
const FINENESS_KEY = 'naparnik:fineness'
function readFineness(): Fineness {
  try {
    const v = window.localStorage.getItem(FINENESS_KEY)
    return v === 'coarse' || v === 'fine' ? v : 'normal'
  } catch {
    return 'normal'
  }
}
import {
  addFind,
  clearActiveSession,
  clearPlan,
  consumeQueueStep,
  peekActiveSession,
  sessionElapsed,
  getFinds,
  getStarts,
  markSkillsShown,
  peekCompanionName,
  memoryForRequest,
  peekPatterns,
  peekProfile,
  recordStart,
  removeStart,
  returnQueueStep,
  saveActiveSession,
  savePlan,
  saveStepQueue,
  peekStepQueue,
  todayKey,
  updateStartMinutes,
  type IslandFindEntry,
} from '@/lib/memory'
import { BREAK_TOO_SHORT, BREAK_UNCLEAR, breakable, startOf, TASK_MAX } from '@/lib/break-task'
import {
  drawFind,
  elementNameForStartNumber,
  LANDMARK_COUNT,
  RARITY_LABEL,
  type Rarity,
} from '@/lib/island-elements'
import { isAhead, reached, type Midway } from '@/lib/midway'
import { forgetOwnTime, ownTime, saveOwnTime } from '@/lib/own-time'
import { hushRing, playPauseCall, playStartSigh, playTimeUp, ringIn, wakeSound } from '@/lib/reward-sound'
import { startAmbient, stopAmbient, wakeAmbient } from '@/lib/ambient'
import type { Half } from '@/lib/half'
import { hapticDone, hapticReaction, hapticReward, hapticStart, hapticThreshold } from '@/lib/haptics'
import { celebrateCat, nextBreakCount, playLogReveal, preloadReveal, wordCount } from '@/components/break-reveal/log-reveal'
import { fitStep, NoteDeco, WaitLog, WoodWords } from '@/components/break-reveal/note-parts'
import { trimLabel } from '@/lib/utils'
import { trackEvent } from '@/lib/events'
import { withAttribution } from '@/lib/visitor'
import { keepAwake } from '@/lib/keep-awake'
import { lazyCode, lazyPart, warm } from '@/lib/lazy-part'
import { botCalls, peekTgState, warmTgState } from '@/lib/tg-link'
import {
  addCard,
  addThought,
  dealDone,
  dealIdOf,
  fixWords,
  getDeals,
  inField,
  inFull,
  insertStep,
  keepStep,
  keptLine,
  type LivePlan,
  markStepDone,
  nextAfter,
  nextWork,
  planById,
  planOf,
  replaceStep,
  sameIdea,
  sameText,
  stepWaits,
  stillOpen,
  updateCard,
  upsertDeal,
  upsertDeals,
  waitOver,
} from '@/lib/deals'
import { clampMin, timerFor } from '@/lib/how-long'
import { takeLine } from '@/lib/dump-lines'
import type { Care } from '@/lib/care-lines'
import { pasteInto, usePress, useWords, useWordsFor } from '@/lib/words'
import { askBreak } from '@/lib/break-client'
import { post } from '@/lib/post'
import { goBack, useBackClose } from '@/lib/back-stack'
import { clearDraft, readDraft, saveDraft } from '@/lib/draft'
import { plural } from '@/lib/plural'
import { BREAK_MS, readNextUp, saveNextUp } from '@/lib/next-up'
import { nextTimeDay, nextTimes } from '@/lib/plan-when'

// 5 минут — «просто начать» (этап 1, research/24 C: слепота ко времени, порог старта); оценка шага сама выбирает длительность
const durations = [5, 15, 25, 45]
const pickDuration = (m: number) => (m <= 5 ? 5 : m <= 15 ? 15 : m <= 25 ? 25 : 45)
type BStep = { text: string; minutes?: number; wait?: boolean }

/** дело из «Дел» — на экран разбивки: только шаги, которые ещё ждут (29.12, №21, 23). `at` — какой шаг на карточке */
function planView(p: LivePlan, was?: FocusPlan | null, at?: string) {
  const steps: BStep[] = p.steps.map((s) => ({ text: s.text, ...(s.minutes ? { minutes: s.minutes } : {}) }))
  const want = at ?? was?.task ?? nextWork(p.steps).step?.text
  const card = (want && steps.find((s) => sameText(s.text, want))) || steps[0]
  return { title: p.title, steps, card, receipt: was && !p.done ? (was.receipt ?? null) : keptLine(p.done) }
}

/** Шаг, который попросили, пока шла другая сессия (29.12, №6): ждёт её конца. `split` — дело целиком, сначала разломаем */
type Wanted = { step: string; deal?: string; minutes?: number; split?: boolean }
const wantedLine = (w: Wanted) => `Сначала закроем это. «${trimLabel(w.step, 26)}» *следом*.`

/** Главная кнопка после сессии: тот же шаг, следующий шаг дела или то, что попросили посреди сессии */
type NextUpView = {
  kind: 'same' | 'next' | 'wanted'
  step: string | null
  /** своё время шага: оценка или то, что выбрали до старта, но не время прошлого шага с «+5» (№4) */
  minutes: number
  /** перед шагом — только ждать. Шага после ожидания нет — `step` пуст, звать не на что */
  wait?: string
  deal?: string
  split?: boolean
  /** Задача, из которой раздроблен шаг (для однотапового плана) */
  queueTask: string | null
}
const NOTHING_NEXT: NextUpView = { kind: 'next', step: null, minutes: 25, queueTask: null }

/** чего просили в адресе (источник — from, t, s, метки ролика — не просьба, он остаётся) */
const REQUEST = ['step', 'deal', 'd', 'break', 'plan', 'auto', 'view']
/** убрать параметры из адреса без новой записи в истории */
function dropParams(...keys: string[]) {
  const q = new URLSearchParams(window.location.search)
  if (!keys.some((k) => q.has(k))) return
  for (const k of keys) q.delete(k)
  const rest = q.toString()
  window.history.replaceState(null, '', rest ? `/app/session?${rest}` : '/app/session')
}

/**
 * Нажатие, начатое на прошлом экране, здесь не считается: в знакомстве кнопку держат, экран сессии открывается под пальцем,
 * и отпущенный палец «нажимал» «Сделаю позже» — первая сессия отменяла сама себя (29.12, №1). Пока палец не опустился на
 * сам этот экран, касаний на нём ещё не было. Клавиатура и помощники (detail 0) работают как раньше
 */
function useOwnTaps() {
  useLayoutEffect(() => {
    let own = false
    const down = () => {
      own = true
    }
    const click = (e: MouseEvent) => {
      if (own || e.detail === 0) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('click', click, true)
    }
  }, [])
}
// Вопроса «Сколько сил сейчас?» перед дроблением больше нет (16.11, владелец): кнопка обещает шаг, а давала вопрос и
// лишнее нажатие на каждом заходе. Силы знаем из знакомства («Нет сил даже начать»), размер шагов — из настройки,
// мельче — одной кнопкой после результата (lib/break-task.ts)
type Energy = 'low'
const SOUND_KEY = 'naparnik:sound'
const HOW_WAS_KEY = 'naparnik:howWas'
/** в обработчиках нажатий: правило про чистый рендер принимает их за сам рендер */
const nowMs = () => Date.now()
const endClock = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })

/** «Две минуты есть. Как шаг?» — вопрос кота, когда время вышло (владелец 29.12) */
const MINUTES_IN_WORDS: Record<number, string> = { 1: 'Одна', 2: 'Две', 3: 'Три', 4: 'Четыре', 5: 'Пять', 10: 'Десять', 15: 'Пятнадцать' }
const timeUpLine = (m: number, next: Wanted | null) =>
  next
    ? `Сначала закроем это, «${trimLabel(next.step, 26)}» следом. *Как шаг?*`
    : `${MINUTES_IN_WORDS[m] ?? m} ${plural(m, 'минута', 'минуты', 'минут')} есть. *Как шаг?*`

/** Шаг до 5 минут включительно — время стоит, пока человек не нажмёт «Поехали» (владелец 29.12): в коротком шаге каждая
 *  секунда на счету, а пока устраиваешься, она утекала */
const WAIT_UP_TO = 5
const WAIT_LINE = 'Устройся. Я жду, *не тороплю*.'

/** сколько «Сделал» не отвечает после старта: оно встаёт туда, где только что были «Поехали» и «Начали» */
const SETTLE_MS = 1500

/** Дождаться, но не дольше срока: не успело — false */
const soon = (ready: Promise<boolean>, ms: number): Promise<boolean> => Promise.race([ready, new Promise<boolean>((r) => window.setTimeout(() => r(false), ms))])

/** Экран под пальцем сменился: второй тап по старой кнопке не должен нажать то, что встало на её место */
function muteTaps(ms = 500) {
  const stop = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  window.addEventListener('click', stop, true)
  window.setTimeout(() => window.removeEventListener('click', stop, true), ms)
}

const HIDE_DIGITS_KEY = 'naparnik:hideDigits'

/**
 * Реплика сетапа. На первой сессии объясняет правило («первый шаг — не
 * вся задача») — это ещё не прожито. На последующих — то же объяснение
 * читается как будто существо забыло, что уже говорило это вчера.
 */
function buildSetupLine(
  prefilledStep: string,
  priorSessions: number,
  companionName: string | null,
): string {
  if (prefilledStep) return 'Шаг уже выбран. Просто *жми*, я рядом.'
  if (priorSessions === 0) {
    return 'Что делаем? Назови *первый шаг*, а не всю задачу.'
  }
  return companionName
    ? `Погнали. Что *в фокусе*? ${companionName} рядом.`
    : 'Погнали. Что *в фокусе*? Я рядом.'
}
const AMBIENT_KEY = 'naparnik:ambient'

type Moment = 'start' | 'middle' | 'late' | 'done' | 'step-done' | 'early-exit'

const fallbackVoice: Record<Moment, string> = {
  start: 'Я рядом. *Одно действие* за раз.',
  middle: '*Половина* есть. Ты реально в игре.',
  late: 'Осталось чуть-чуть. *Финишная прямая*.',
  // без рода и без тире (правила владельца 12.11); без «всё равно»: оно звучит как утешение за неудачу
  done: 'Начато и отработано. Мой остров стал чуть больше. Без пафоса: это *сильно*.',
  'step-done': 'Шаг сделан. Остров стал *больше*.',
  'early-exit': 'Старт есть, это *главное*. Остров вырос. Ноль стыда.',
}

async function fetchVoice(moment: Moment, task: string): Promise<string> {
  const data = await post<{ text: string | null }>('/api/session-voice', { moment, task: startOf(task), memory: memoryForRequest() })
  return data?.text || fallbackVoice[moment]
}

type Phase = 'setup' | 'starting' | 'running' | 'done' | 'later' | 'break'

const AUTO_START_KEY = 'naparnik:autoStart'
/** метка на body, пока выбор шага гаснет перед стартом (globals.css) */
const markLeaving = (on: boolean) => {
  if (on) document.body.dataset.focusLeaving = ''
  else delete document.body.dataset.focusLeaving
}

/**
 * Очередь после дробления. Дробили следующий шаг уже раздробленного дела (Дом «Разломать на шаг», состояние
 * «СЛЕДУЮЩИЙ ШАГ») — его подшаги встают на его место, а остальные шаги дела остаются (проверка 13.11: очередь
 * перезаписывалась целиком, и шаги дела пропадали). Иначе — новая очередь, как раньше.
 */
async function spliceQueue(task: string, rest: string[]) {
  const q = peekStepQueue()
  if (q && q.steps[0]?.trim() === task.trim()) {
    await saveStepQueue(q.task, [...rest, ...q.steps.slice(1)])
    return
  }
  await saveStepQueue(task, rest)
}

/** экран не ниже px (по CSS-высоте окна); подписка на смену — поворот, строка Safari */
function useMinHeight(px: number) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(`(min-height: ${px}px)`)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(`(min-height: ${px}px)`).matches,
    () => true,
  )
}

/** Кот в «ожидании» (крупно над поленом) — и размер его тела в «деле», где оно уменьшено масштабом */
const CAT_STAGE = 'size-[clamp(170px,calc(var(--cat-vh)_-_470px),245px)]'

/** экран выбора шага гаснет за это время, потом кот трогается с места */
const LEAVE_MS = 130

// пауза (владелец 29.12): сколько угодно раз, время стоит, через 10 минут кот зовёт обратно
const PAUSE_LINE = 'Можешь отдохнуть, я *напомню*.'
// бот не позовёт — напомнит только открытый экран (он в паузу не гаснет, keepAwake): так и говорим (№165)
const PAUSE_STAY = 'Можешь отдохнуть. Не закрывай меня, и я *напомню*.'
const PAUSE_BACK = 'Я тут. *Продолжим* с того же места?'
const PAUSE_REMIND_MS = 10 * 60_000

/** Реплика в пузыре: первая стоит сразу (первый видимый кадр — готовый экран), проявляются только смены */
function BubbleLine({ text, still, inline = false }: { text: string; still: boolean; inline?: boolean }) {
  const [first] = useState(text)
  return (
    <motion.span
      key={text}
      className={`${inline ? 'inline' : 'block'} whitespace-pre-line`}
      initial={still || text === first ? false : { opacity: 0.35 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: [0.05, 0.7, 0.1, 1] }}
    >
      <EmphasisText text={text} />
    </motion.span>
  )
}

/** кегль реплики над запиской: обычный и ступени мельче — для фраз, которые в две строки не встают (последняя нужна только
 *  экрану 360×640) */
const ROOM_SIZES = ['0.95rem', '0.9rem', '0.85rem', '0.8rem', '0.75rem']

/**
 * Место реплики над запиской (30.12, CI и iPhone шириной 375). Записка не двигается, что бы кот ни сказал: сколько строк
 * займёт фраза, решают браузер и ширина экрана, и третья строка сдвигала записку прямо под пальцем — нажатие на «Ещё
 * мельче» пропадало. Поэтому фраза длиннее двух строк берёт шрифт мельче, а под ту, что придёт сама (`soon` — квитанция
 * после полена), место занято заранее её невидимой копией. Вверх, под часы и кнопки Telegram, пузырь не растёт (№58).
 */
function BubbleRoom({ deal, text, soon, box, className, children }: { deal: boolean; text: string; soon: string | null; box: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.fontSize = ''
    if (!deal) return
    const room = parseFloat(getComputedStyle(el).minHeight) + 1
    for (const size of ROOM_SIZES) {
      el.style.fontSize = size
      if (el.offsetHeight <= room) return
    }
  }, [deal, text, soon])
  return (
    <div ref={ref} className={className}>
      {soon && (
        <p aria-hidden="true" className={`${box} invisible [backdrop-filter:none]`}>
          <span className="block whitespace-pre-line">
            <EmphasisText text={soon} />
          </span>
        </p>
      )}
      {children}
    </div>
  )
}

export function FocusSession() {
  // чем открыться, решает и сам шаг из адреса (в нём может быть беда): правила ещё едут — рисовать рано
  if (!useWordsFor(useSearchParams().get('step') ?? '')) return null
  return (
    <FocusCatStage>
      <FocusScreens />
    </FocusCatStage>
  )
}

function FocusScreens() {
  const cat = useFocusCat()
  const reducedMotion = useReducedMotion()
  // экран рисуется только на устройстве: первый показанный кадр — уже он (lib/first-frame.ts)
  useFirstFrameReady(true)
  useOwnTaps()
  const { careOf, feelingOf, isFeeling, listOf } = useWords()
  const searchParams = useSearchParams()
  // шаг из адреса — с потолком: ссылка не должна приносить простыню на экран сессии и в память. Длинное дело едет своим
  // началом и номером, целиком оно лежит в «Делах»
  const linkDeal = searchParams.get('deal')
  const linkStep = startOf((searchParams.get('step') ?? '').trim()).trim()
  const prefilledStep = useMemo(() => inFull(linkStep, linkDeal), [linkStep, linkDeal])
  // Беда вместо дела (29.12, №50, 51): слова в шаге — помощь с первого же кадра, а не «Шаг уже выбран. Просто жми». Ни
  // автостарт, ни дробление такого шага не запускаются. Экраны, где пишут, показывают помощь сами (components/care-help.tsx),
  // а здесь — последний рубеж: старое дело из «Дел», ссылка из бота
  const [opened] = useState<Care | null>(() => careOf(prefilledStep))
  const [help, setHelp] = useState<Care | null>(opened)
  // пришли из теста /sdvg-test: после первой победы — экран «если — то» и сохранения (research/14), а не сразу домой
  // Запоминаем при открытии: после автостарта адрес чистится от шага, а финал должен знать, откуда пришли
  const [fromTest] = useState(() => searchParams.get('from') === 'sdvg')
  // пришли из знакомства (/app/start): финал первой сессии ведёт на «Как было?», а не сразу домой
  const [fromOnb] = useState(() => searchParams.get('from') === 'onb')
  const [onbNext] = useState(
    () => `/app/start/after?${new URLSearchParams(['m', 'b', 's'].flatMap((k) => (searchParams.get(k) ? [[k, searchParams.get(k) as string]] : []))).toString()}`,
  )
  const [testNext] = useState(
    () => `/sdvg-test/dalshe?${new URLSearchParams({ t: searchParams.get('t') ?? '', s: searchParams.get('s') ?? '' }).toString()}`,
  )
  const prefilledDuration = Number(searchParams.get('d'))
  // auto=1 приходит из знакомства (/app/start): человек уже выбрал шаг и
  // удержал кнопку — повторный сетап был бы вторым «точно?» подряд.
  // Только там разрешена короткая первая сессия (FIRST_MINUTES).
  // Пропуск ставит само знакомство (first-run.tsx) прямо перед переходом: чужая ссылка с auto=1 только
  // подставит шаг в поле, а «старт» человек нажмёт сам. Пропуск одноразовый.
  const [autoPass] = useState(() => {
    try {
      return window.sessionStorage.getItem(AUTO_START_KEY)
    } catch {
      return null
    }
  })
  // гасим в эффекте, не в инициализаторе: StrictMode в dev вызывает инициализатор дважды
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(AUTO_START_KEY)
    } catch {
      /* недоступно — пропуск и так не сработает повторно: параметры из адреса убираются при старте */
    }
  }, [])
  const autoStart =
    !opened && searchParams.get('auto') === '1' && Boolean(prefilledStep) && autoPass === prefilledStep
  // Дом («Разломать на шаг») открывает Фокус с делом и пометкой break=1: дробление запускается само. Старт — только
  // руками человека, поэтому чужая ссылка с break=1 ничего не начинает, а лишь показывает шаги
  // короче 8 знаков не дробим (тот же порог, что у кнопки дробления; сервер не принимает < 3): только подставляем
  const breakAsked = !opened && !autoStart && searchParams.get('break') === '1'
  /** есть что разламывать; на чувство («не могу») кот отвечает сам, вместо плана */
  const canBreak = (text: string) => breakable(text) || isFeeling(text)
  const breakOnOpen = breakAsked && canBreak(prefilledStep)
  const initialMinutes =
    durations.includes(prefilledDuration) ||
    // пропуск на старт ставит только наша кнопка: её время — любое (две минуты знакомства, одна — у «Нет сил»)
    (autoStart && prefilledDuration === clampMin(prefilledDuration))
      ? prefilledDuration
      : 25

  // Автостарт из знакомства сразу открывается хореографией старта: раньше до ответа памяти (getActiveSession) на
  // ~0,15 с мелькал экран выбора шага с «Шаг уже выбран» — второй «точно?», которого быть не должно (02.11)
  // Идущая сессия — тоже до первого кадра: при обновлении страницы на ~0,1 с мелькал экран выбора шага («Погнали.
  // Что в фокусе?», шаги, «25 мин»), и только потом — таймер (16.11, покадровая проверка). Фокус рисуется только на
  // устройстве (см. ниже про useSearchParams), поэтому память доступна уже здесь; эффект восстановления ниже доделывает
  // остальное (адрес, «Дела», голос) так же, как раньше
  //
  // Всё, что решает, каким открыть экран, решается здесь один раз и до первого кадра
  const [open] = useState(() => {
    const none = { restored: null, unstarted: null, wanted: null, plan: null, again: null, kept: false, link: null, next: null, typed: '' }
    if (typeof window === 'undefined') return none
    const active = peekActiveSession()
    // шаг из плана или переписки приходит без номера дела — узнаём дело по самому шагу
    const linkId = prefilledStep ? (linkDeal ?? dealIdOf(prefilledStep)) : null
    const linked = planById(linkId)?.steps.find((s) => sameText(s.text, prefilledStep)) ?? null
    // просят другой шаг: ▶ у другого дела, «Разломать» на Доме, план (№6)
    const other = Boolean(
      active && prefilledStep && !opened && (!sameText(prefilledStep, active.task) || (linkDeal && active.deal && linkDeal !== active.deal)),
    )
    if (active && !(other && active.waiting)) {
      const d = durations.includes(prefilledDuration) ? prefilledDuration : undefined
      const wanted: Wanted | null = other
        ? { step: prefilledStep, deal: linkId ?? undefined, minutes: d ?? (linked?.minutes ? timerFor(linked.minutes, linked.text) : undefined), split: breakOnOpen }
        : null
      return { ...none, restored: active, wanted }
    }
    // кот только сел и ждал «Поехали», время не шло: новое дело открываем сразу, прежний шаг ждёт в «Делах»
    const unstarted = active
    if (opened || autoStart) return { ...none, unstarted }
    // дело уже разломано, и в плане есть работа человека: его и показываем, новую разбивку не просим (№21, 23)
    const mine = breakOnOpen ? planOf(prefilledStep) : null
    if (mine?.own) return { ...none, unstarted, kept: true, plan: planView(mine), again: mine.again ? mine.title : null }
    if (prefilledStep || breakAsked) {
      // время в адресе выбрали нарочно («15 минут» в переписке) — оно главнее оценки шага
      const link = linked ? { step: linked.text, deal: linkId as string, minutes: prefilledDuration || !linked.minutes ? null : timerFor(linked.minutes, linked.text) } : null
      return { ...none, unstarted, link }
    }
    // открытая разбивка после обновления страницы (`?view=plan`): тот же экран, без полена и конфетти (владелец 21.11).
    // Сверяем с «Делами»: там могли отметить шаг, поправить его или убрать дело
    if (searchParams.get('view') === 'plan') {
      const was = readFocusPlan()
      const live = was && planOf(was.title)
      if (live && !live.again) return { ...none, unstarted, plan: planView(live, was) }
    }
    // следующий шаг и перерыв с прошлого финала: обновил страницу или заглянул в «Мир» — они на месте (№11); шаг за это
    // время могли отметить или убрать в «Делах». Недописанное дело — тоже на месте, оно новее (№34)
    const was = readNextUp()
    const next = !was || !was.step || stepWaits(was.step, was.deal) ? was : was.breakEnd ? { ...was, step: null } : null
    return { ...none, unstarted, next, typed: readDraft('focus') }
  })
  const restored = open.restored
  const [phase, setPhase] = useState<Phase>(restored ? 'running' : autoStart ? 'starting' : open.next?.breakEnd ? 'break' : 'setup')
  const [task, setTask] = useState(restored?.task ?? open.plan?.card.text ?? (open.typed || open.next?.step || prefilledStep))
  /** попросили другой шаг, пока шла эта сессия: он будет следующим */
  const [wanted, setWanted] = useState(open.wanted)
  // шаг с прошлого финала стоит в поле, если человек с тех пор не написал туда своё
  const [carried] = useState(() => {
    const step = open.next?.step
    return step && (!open.typed || sameText(open.typed, step)) ? { step, minutes: open.next!.minutes, deal: open.next!.deal } : null
  })
  /** шаг в поле — из «Дел» или с прошлого финала: у него своё дело и своё время (№5) */
  const [preset, setPreset] = useState<{ step: string; minutes: number } | null>(() =>
    open.link?.minutes ? { step: open.link.step, minutes: open.link.minutes } : carried && { step: carried.step, minutes: carried.minutes },
  )
  /** чей это шаг: поправили слова прямо в поле — поправится и сам шаг дела, иначе он остался бы несделанным (№22) */
  const originRef = useRef<{ step: string; deal: string } | null>(
    open.link ? { step: open.link.step, deal: open.link.deal } : carried?.deal ? { step: carried.step, deal: carried.deal } : null,
  )

  // Имя и число прошлых сессий — тот же экран не должен объяснять
  // механику вечно: на 20-й сессии человек уже знает, что «первый шаг —
  // не вся задача». Раз узнаём на маунте — реплика сетапа тратится
  // мгновенно, к моменту, когда человек читает текст, состояние уже есть.
  // Читаем ДО первого кадра (peek*): раньше имя и число сессий приходили после показа, и кот сначала говорил реплику
  // новичка «Что делаем? Назови первый шаг…», а через миг менял её на «Погнали… Хуисос рядом» — пузырь из двух строк
  // становился одной и весь экран дёргался (запись экрана владельца 16.11). Фокус рисуется только на устройстве
  // (useSearchParams под Suspense), поэтому память здесь уже доступна; проверка window — на всякий случай
  const [companionName] = useState<string | null>(() => (typeof window === 'undefined' ? null : peekCompanionName()))
  const [priorSessions] = useState(() => (typeof window === 'undefined' ? 0 : peekPatterns().totalStarts))

  // «Раздроби мне задачу»: человек пишет большое пугающее дело —
  // AI возвращает 3 крошечных шага. Task initiation — главный
  // bottleneck СДВГ; выбор готового микрошага снимает стену.
  const [brokenSteps, setBrokenSteps] = useState<BStep[] | null>(open.plan?.steps ?? null)
  // «Полено» (владелец 16.11): дело, которое только что разломано, раскалывается на шаги поверх экрана; null — сцены нет.
  // nth — которая по счёту разбивка: первые три 1,3 с, до десятой 0,9 с, дальше 0,6 с (components/break-reveal/log-reveal.ts)
  // fromWait — полено уже ждало удара в разметке (дробление шло с сервера): сцена встаёт на его место
  const [reveal, setReveal] = useState<{ task: string; nth: number; fromWait: boolean } | null>(null)
  // раскол случился: экран уже в раскладке «дело» (до него — кот крупно над поленом)
  const [split, setSplit] = useState(false)
  const slotRef = useRef<HTMLDivElement>(null)
  const sourceRef = useRef<HTMLParagraphElement>(null)
  // высокий экран: под первым шагом видно ещё два, низкий — один (кнопка старта всегда над меню, владелец 17.11)
  const tall = useMinHeight(760)
  // квитанция после разбивки — только правда: сколько шагов вышло
  const [receipt, setReceipt] = useState<string | null>(open.plan?.receipt ?? null)
  const [cheer, setCheer] = useState(false)
  const setupRef = useRef<HTMLDivElement>(null)
  const catRef = useRef<HTMLDivElement>(null)
  // шаги дела не влезают под карточкой — блок длительности прячется и отдаёт им место (владелец 17.11: шаги без прокрутки)
  const [compact, setCompact] = useState(false)
  // и даже так не влезают (большое дело, 9+ шагов на низком экране): показываем столько строк, сколько помещается целиком —
  // полстроки у края выглядели бы поломкой; все шаги и так лежат в «Делах»
  const [fitRows, setFitRows] = useState<number | null>(null)
  const rowHeights = useRef(new Map<string, number>())
  const durRef = useRef<HTMLDivElement>(null)
  const durSpace = useRef(0)
  // тело кота: в «деле» всегда рисуется крупным и уменьшается масштабом — переезд с крупного места на маленькое без мыла
  const catBodyRef = useRef<HTMLDivElement>(null)
  // дело целиком («Курсовая по логистике»): шаги дробления лежат в «Делах» под этим названием
  const [dealTitle, setDealTitle] = useState<string | null>(open.plan?.title ?? null)
  // «Своими словами»: набранное живёт отдельно и ложится в дело, когда правка закончена (commitEdit)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  // «Не то» без потери: убранный шаг можно вернуть одной кнопкой (research/24 C)
  const [dropped, setDropped] = useState<{ step: BStep; index: number } | null>(null)
  const [finerError, setFinerError] = useState(false)
  // «Разломать на шаг» с Дома: экран сразу в состоянии дробления — раньше на миг показывался выбор шага с «Шаг уже выбран»
  // и кнопкой «Раздробить», и только потом начиналось дробление (16.11, покадровый аудит)
  const [breaking, setBreaking] = useState(false)
  const [breakPending, setBreakPending] = useState(() => breakOnOpen && !restored && !open.kept)
  // на экране: дробление идёт или вот-вот начнётся (запрос уходит из эффекта открытия)
  const busy = breaking || breakPending
  // «Нет сил даже начать» из знакомства — шаги самые лёгкие и 5 минут, без вопроса перед каждым дроблением
  const [energy] = useState<Energy | null>(() => (typeof window !== 'undefined' && peekProfile()?.blocker === 'tired' ? 'low' : null))
  // кот не понял дело (набор букв) или разламывать нечего: просьба написать словами вместо общих шагов
  const [breakNote, setBreakNote] = useState<string | null>(() => (breakAsked && !canBreak(prefilledStep) ? BREAK_TOO_SHORT : null))
  // размер шагов читаем до первого кадра: дробление с Дома стартует сразу при открытии и должно уже знать настройку
  // (раньше её читал эффект после открытия, и первое дробление шло без неё — ловил e2e «размер шагов уходят в дробление»)
  // настройку меняют в «Делах» (значок «Как дробить» в Фокусе снят владельцем 21.11) — здесь только читаем
  const [fineness] = useState<Fineness>(() => (typeof window === 'undefined' ? 'normal' : readFineness()))
  const [templatesOpen, setTemplatesOpenRaw] = useState(false)
  const [sheetsUsed, setSheetsUsed] = useState({ templates: false })
  // круг времени для первого шага (лист) — грузится при первом открытии
  const [dialOpen, setDialOpenRaw] = useState(false)
  const [dialUsed, setDialUsed] = useState(false)
  const setDialOpen = (v: boolean) => {
    if (v) setDialUsed(true)
    setDialOpenRaw(v)
  }
  const setTemplatesOpen = (v: boolean) => {
    if (v) setSheetsUsed((u) => ({ ...u, templates: true }))
    setTemplatesOpenRaw(v)
  }
  // Раньше сетевая ошибка просто отпускала кнопку без следа — человек не
  // понимал, сработало дробление или нет, и был вынужден жать вслепую ещё
  // раз. Теперь ошибка видима и даёт явный повтор (WCAG Status Messages).
  const [breakError, setBreakError] = useState(false)
  // разбивка, восстановленная после обновления страницы: время — оценка выбранного шага, как сразу после разбивки
  // Идущая сессия: `minutes` — сколько выбрали до старта; «+5» прибавляет только к ней самой (totalRef), не к следующему шагу
  const planMin = open.plan?.card.minutes
  // своё время, поставленное этому шагу раньше (lib/own-time.ts): обновил страницу — оно на месте. Время из адреса главнее
  const [chosen] = useState(() => {
    if (restored || prefilledDuration || typeof window === 'undefined') return undefined
    const step = open.plan?.card.text ?? preset?.step ?? (open.typed ? '' : null)
    return step === null ? undefined : ownTime(step)
  })
  const [minutes, setMinutes] = useState(
    restored ? (restored.planned ?? restored.minutes) : (chosen ?? (planMin ? timerFor(planMin, open.plan?.card.text ?? '') : (preset?.minutes ?? initialMinutes))),
  )
  // #7 · Default Effect: пока человек сам не тронул длительность, чип 25
  // мин помечен как рекомендованный, а не просто «уже выбранный системой».
  // Как только выбор стал осознанным — метка больше не нужна.
  const [durationTouched, setDurationTouched] = useState(Boolean(prefilledDuration || chosen))
  /** время, которое человек выбрал сам: оно — у шага без своей оценки, а не время прошлого шага (№4) */
  const ownMinutes = useRef(
    typeof restored?.own === 'number' ? clampMin(restored.own) : chosen && !open.plan ? chosen : durations.includes(initialMinutes) ? initialMinutes : 25,
  )
  /** чувство вместо дела, на которое кот уже ответил: то же самое ещё раз — значит, так и нужно */
  const moodSaid = useRef('')

  /** Беда, а не дело: помощь поверх любого экрана Фокуса. Слова остаются в поле, в «Дела» и к модели они не идут */
  function trouble(text: string): boolean {
    const c = careOf(text)
    if (c) setHelp(c)
    return Boolean(c)
  }
  function closeHelp() {
    // помощь открыли с Дома, из «Дел», из знакомства: «Назад» — туда, где человек писал, набранное там на месте
    if (help !== opened) return setHelp(null)
    goBack(() => {
      setHelp(null)
      dropParams(...REQUEST)
    })
  }
  // пришли сюда уже с бедой — «назад» и так ведёт туда, откуда пришли
  useBackClose(help !== null && help !== opened, closeHelp)

  /** шаг на карточку — вместе с его временем */
  function pick(st: BStep) {
    setTask(st.text)
    // в разбивке время — любое от 1 до 60 (круг, владелец 21.11): берём оценку шага как есть, без округления до 5/15/25/45.
    // Своё время, поставленное этому шагу, главнее оценки: заглянул в соседний шаг и вернулся — оно на месте
    setMinutes(ownTime(st.text) ?? (st.minutes ? timerFor(st.minutes, st.text) : ownMinutes.current))
    if (st.minutes) setDurationTouched(true)
  }
  /** Дело уже разломано, и в плане есть работа человека: показываем его — без новой разбивки и без полена (№21, 23) */
  /** часть шагов этого дела уже сделана: шаг на карточке — следующий, а не первый */
  const going = useMemo(() => Boolean(brokenSteps && dealTitle && planOf(dealTitle)?.done), [brokenSteps, dealTitle])
  function showPlan(p: LivePlan, at?: string) {
    if (p.again) upsertDeal(p.title)
    const v = planView(p, null, at)
    setBreakNote(null)
    setBreakError(false)
    setFinerError(false)
    setDropped(null)
    setEditing(false)
    setReveal(null)
    setDealTitle(v.title)
    setReceipt(v.receipt)
    setBrokenSteps(v.steps)
    pick(v.card)
  }
  function startReveal(source: string, list: BStep[], fromWait = false, simple = false) {
    const n = list.length
    // квитанция в две строки при любой ширине: «остальное — в Делах» и так видно строкой «ещё N — ждут в Делах»
    // простой план (нейросеть или сеть молчит) — честно: его легко поправить кнопкой «Своими словами» (№164)
    setReceipt(simple ? 'Разломал *по-простому*.\nПоправь, что не так.' : `Разломал на ${n} ${plural(n, 'шаг', 'шага', 'шагов')}. Начнём *с первого шага*!`)
    if (!reducedMotion) {
      setSplit(false)
      setReveal({ task: source, nth: nextBreakCount(), fromWait })
    }
  }
  function applyTemplate(t: Template) {
    setTemplatesOpen(false)
    // это дело уже разломано по-своему: показываем свои шаги, готовые на них не ложатся (№21)
    const mine = planOf(t.title)
    if (mine?.own) return showPlan(mine)
    const list: BStep[] = t.steps.map((x) => ({ text: x.text, minutes: x.minutes, wait: x.wait }))
    setBreakNote(null)
    setBreakError(false)
    setDropped(null)
    setEditing(false)
    setDealTitle(t.title)
    startReveal(t.title, list)
    setBrokenSteps(list)
    pick(list[0])
    upsertDeal(t.title, list)
  }
  /** половина дела, которую человек уже назвал, пока кот ждёт вторую; from — его слова: под ними дело могло лежать в «Делах» */
  const half = useRef<{ is: Half; from: string }>(undefined)
  function typeTask(v: string) {
    setTask(v)
    saveDraft('focus', v)
    setBreakNote(null)
    setBreakError(false)
    // пишут другое дело — время шага к нему не относится; вернулись к тому же шагу — вернулось и время
    if (preset && !durationTouched) setMinutes(sameIdea(preset.step, v) ? preset.minutes : ownMinutes.current)
  }
  /** Что в поле: список или одно дело. Шаг, который положил сюда сам Напарник (из «Дел», плана, бота), — один, даже с «;» */
  const inParts = (text: string) => (sameText(text, prefilledStep) || (preset && sameText(text, preset.step)) ? [text] : inField(text, listOf))
  /** В поле список: берём первое, остальные ложатся в «Дела» — кот сказал об этом ещё до нажатия */
  function takeFirst(text: string): string {
    const [first, ...rest] = inParts(text)
    if (first === text.trim()) return text
    upsertDeals(rest)
    clearDraft('focus')
    setTask(first)
    return first
  }
  /** Первое дробление дела: готовое дело — шаги сразу, иначе модель. Одно и то же с Дома, из «Дел», «Не могу начать» и кнопкой здесь */
  function requestBreak(from: string = task) {
    if (trouble(from)) return
    if (!canBreak(inParts(from)[0])) return setBreakNote(BREAK_TOO_SHORT)
    const text = takeFirst(from)
    const mine = planOf(text)
    if (mine?.own) return showPlan(mine)
    // готовые разбивки (goblin.tools, затем наши шаблоны) сервер отдаёт сразу, без модели: база готовых дел живёт на
    // сервере и в телефон не качается, сколько бы дел в ней ни было (владелец 16.11: «в будущем хоть 1000 дел»)
    void breakDown(false, energy, { target: text })
  }
  /** Дробление: первый раз — всего дела; «Ещё мельче» — выбранного шага, его подшаги встают на его место */
  async function breakDown(finer = false, e: Energy | null = energy, from: { target?: string; title?: string; steps?: BStep[] } = {}) {
    const target = (from.target ?? task).trim()
    if (!target || breaking) return
    const whole = from.title ?? dealTitle
    const around = from.steps ?? brokenSteps ?? []
    const inside = finer && whole && !sameText(whole, target)
    // «Помыть что?» — «окна»: ответ на вопрос кота — вторая половина дела; складывает их база (lib/half.ts)
    const named = half.current
    half.current = undefined
    // экран сразу в «ожидании» (кот над поленом), без промежуточных кадров (17.11, владелец)
    setBreaking(true)
    setBreakPending(false)
    setBreakError(false)
    setFinerError(false)
    setBreakNote(null)
    setDropped(null)
    // план есть всегда: база или модель, а без сети и без нейросети — простой план в телефоне (lib/break-client.ts)
    const got = await askBreak({
      task: target,
      ...(finer ? { finer: { minutes: around.find((b) => sameText(b.text, target))?.minutes } } : {}),
      extra: {
        memory: memoryForRequest(),
        energy: e ?? undefined,
        fineness: finer ? 'fine' : fineness === 'normal' ? undefined : fineness,
        ...(finer ? { more: true } : named ? { half: named.is } : {}),
        // шаг дробится внутри своего дела: модель видит дело целиком и не повторяет соседние шаги
        ...(inside
          ? { parent: startOf(whole), siblings: around.filter((b) => !sameText(b.text, target)).slice(0, 12).map((b) => startOf(b.text)) }
          : {}),
      },
    })
    setBreaking(false)
    if (got.kind === 'care') return setHelp(got.care)
    // настоящего плана нет, а дело уже разломано и лежит в «Делах» — показываем его, каким оно лежит
    const lying = !finer && (got.kind !== 'steps' || got.source === 'simple') ? planOf(target) : null
    if (lying) return showPlan(lying)
    if (got.kind === 'mood') return setBreakNote(got.reply)
    if (got.kind === 'unclear') {
      if (finer) return setFinerError(true)
      half.current = got.half && { is: got.half, from: target }
      return setBreakNote(got.question ?? BREAK_UNCLEAR)
    }
    if (got.kind === 'lost') return finer ? setFinerError(true) : setBreakError(true)
    const fresh: BStep[] = got.steps
    if (finer && whole) {
      // подшаг, который повторяет соседний шаг дела, — не новый шаг
      const others = around.filter((b) => !sameText(b.text, target))
      const parts = fresh.filter((f) => !others.some((b) => sameText(b.text, f.text)))
      if (!parts.length) return setFinerError(true)
      const i = around.findIndex((b) => sameText(b.text, target))
      const list = i < 0 ? [...parts, ...others] : [...around.slice(0, i), ...parts, ...around.slice(i + 1)]
      setDealTitle(whole)
      setReceipt(null)
      setBrokenSteps(list)
      pick(parts[0])
      putStep(whole, target, parts, list)
    } else {
      // сил почти нет, а оценки шага модель не дала — ставим 5 минут сами: «просто начать»
      if (e === 'low' && !durationTouched) ownMinutes.current = 5
      // дело из базы готовых, написанное с опечаткой («сдклать презентацию»), записывается правильно
      // очень длинное дело уезжает на разбивку своим началом, а называется целиком
      const title = target.length > TASK_MAX ? target : (got.title ?? target)
      if (sameText(readDraft('focus'), target)) clearDraft('focus')
      fixWords(target, title)
      // «Дверь» уже лежала в «Делах», а теперь это «Починить дверь»: то же дело, а не второе рядом
      if (named && ('verb' in named.is ? [`${named.is.verb} ${target}`] : [...named.is.like, `${target} ${named.is.noun}`]).some((w) => sameText(w, title))) fixWords(named.from, title)
      // под правильным названием в «Делах» уже лежит свой план — он, а не готовый (№21, 23)
      const mine = planOf(title)
      if (mine?.own) return showPlan(mine)
      setDealTitle(title)
      // на полене — правильное название из базы (владелец 19.11: «Поемть» → «Поесть»), как и в «Делах»
      startReveal(title, fresh, true, got.source === 'simple')
      setBrokenSteps(fresh)
      pick(fresh[0])
      // все шаги дела — в «Дела»: следующий будет ждать там и на финале
      upsertDeal(title, fresh)
    }
    // шаги сделаны с навыками, подходящими к делу: отмечаем их «применён», старт в ближайшие полчаса зачтётся им
    // (тот же учёт, что в чате; lib/memory.ts markSkillsShown)
    if (got.source === 'model') markSkillsShown(target)
  }
  /** Поправить один шаг в деле, не трогая остальные; дела в «Делах» уже нет — кладём то, что на экране */
  function putStep(title: string, step: string, parts: BStep[], list: BStep[]) {
    if (!replaceStep(dealIdOf(step, { title }), step, parts)) upsertDeal(title, list)
  }
  function dropStep() {
    if (!brokenSteps || !dealTitle) return
    setEditing(false)
    const i = Math.max(0, brokenSteps.findIndex((b) => sameText(b.text, task)))
    const list = brokenSteps.filter((_, k) => k !== i)
    if (!list.length) return
    setDropped({ step: brokenSteps[i], index: i })
    setBrokenSteps(list)
    putStep(dealTitle, brokenSteps[i].text, [], list)
    pick(list[Math.min(i, list.length - 1)])
  }
  function undoDrop() {
    if (!dropped || !brokenSteps || !dealTitle) return
    const list = [...brokenSteps.slice(0, dropped.index), dropped.step, ...brokenSteps.slice(dropped.index)]
    setBrokenSteps(list)
    if (!insertStep(planOf(dealTitle)?.id, dropped.step, brokenSteps[dropped.index]?.text)) upsertDeal(dealTitle, list)
    pick(dropped.step)
    setDropped(null)
  }
  /**
   * «Своими словами» закончено — нажали мимо, Enter, «Начали» или «Ещё мельче»: слова ложатся в сам шаг дела, на его место
   * (№22; раньше правка жила только на экране, и сделанный шаг в «Делах» оставался несделанным). Пусто — остаются прежние
   * слова. Как у соседнего шага — это он и есть. Возвращает шаг на карточке и весь список; в шаге беда — помощь и null
   */
  function commitEdit(): { text: string; steps: BStep[]; minutes: number } | null {
    const now = { text: task, steps: brokenSteps ?? [], minutes }
    if (!editing || !brokenSteps || !dealTitle) return now
    const text = draft.trim().replace(/\s+/g, ' ')
    setEditing(false)
    if (!text || text === task) return now
    if (trouble(text)) return null
    const i = brokenSteps.findIndex((b) => b.text === task)
    const twin = brokenSteps.find((b, k) => k !== i && sameText(b.text, text))
    // минуты считали для прежних слов: другие слова — без них
    const step: BStep = twin ?? (sameText(text, task) ? { ...brokenSteps[i], text } : { text })
    const list = twin ? brokenSteps.filter((_, k) => k !== i) : brokenSteps.map((b, k) => (k === i ? step : b))
    putStep(dealTitle, task, twin ? [] : [step], list)
    setBrokenSteps(list)
    setTask(step.text)
    if (twin?.minutes) setMinutes(timerFor(twin.minutes, twin.text))
    return { text: step.text, steps: list, minutes: twin?.minutes ? timerFor(twin.minutes, twin.text) : minutes }
  }
  function selectStep(st: BStep) {
    const cur = commitEdit()
    if (!cur) return
    if (st.text !== cur.text) hapticThreshold()
    pick(st)
  }
  useEffect(() => {
    preloadReveal()
  }, [])

  // ── У разбивки свой адрес (владелец 21.11) ──────────────────────────────────────────────────────────────────────────
  // Разбивка — шаг «вглубь» внутри вкладки Фокус, как чат в Telegram или пост в Instagram: у неё своя запись в истории
  // (`?view=plan`), поэтому «назад» браузера и свайп iPhone возвращают на первый экран Фокуса, а не уводят с вкладки.
  // Шаги в адрес не идут — только метка; содержимое на устройстве (lib/focus-plan.ts)
  // своя запись в истории — только если её добавил этот экран; после обновления страницы «назад» на ней увёл бы с сайта
  const planInHistory = useRef(false)
  const viewParam = searchParams.get('view')
  const prevView = useRef(viewParam)
  /** назад на первый экран Фокуса: дело остаётся в поле — можно поправить и разбить заново */
  function backToStart() {
    commitEdit()
    setTask(dealTitle ?? task)
    // на первом экране Фокуса выбор из 5/15/25/45 — время с круга (любое) сводим к ближайшему из них
    setMinutes((m) => pickDuration(m))
    setPreset(null)
    originRef.current = null
    setBrokenSteps(null)
    setDealTitle(null)
    setReceipt(null)
    setReveal(null)
    setDropped(null)
    setEditing(false)
    setBreakNote(null)
    setCompact(false)
    setFitRows(null)
    clearFocusPlan()
  }
  // разбивка готова (не во время дробления) → запись в истории и сохранение; каждое изменение шагов тоже сохраняется
  useEffect(() => {
    if (phase !== 'setup' || help || busy || !brokenSteps || !dealTitle) return
    saveFocusPlan({ title: dealTitle, steps: brokenSteps, task, receipt })
    // запись в историю — после сцены полена: смена адреса перерисовывает страницу, посреди сцены это стоило бы кадров
    if (reveal || new URLSearchParams(window.location.search).get('view') === 'plan') return
    dropParams('break')
    const keep = new URLSearchParams(window.location.search)
    keep.delete('step')
    keep.set('view', 'plan')
    window.history.pushState(null, '', `/app/session?${keep.toString()}`)
    planInHistory.current = true
  }, [phase, help, busy, brokenSteps, dealTitle, task, receipt, reveal])
  // метка ушла из адреса — «назад» браузера, свайп или нажатие на «Фокус» в меню: первый экран Фокуса
  useEffect(() => {
    const was = prevView.current
    prevView.current = viewParam
    if (was === 'plan' && viewParam !== 'plan' && brokenSteps && !busy && phase === 'setup') {
      planInHistory.current = false
      backToStart()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- реагируем только на смену метки в адресе
  }, [viewParam])
  // «назад» браузера и свайп ловим и напрямую: если нажать сразу после разбивки, метка могла ещё не дойти до
  // useSearchParams, и смены 'plan' → нет экран бы не увидел (разбивка оставалась на месте; ловил e2e под нагрузкой)
  const backRef = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    backRef.current = () => {
      if (!planInHistory.current || new URLSearchParams(window.location.search).get('view') === 'plan') return
      if (!brokenSteps || busy || phase !== 'setup') return
      planInHistory.current = false
      prevView.current = null
      backToStart()
    }
  })
  useEffect(() => {
    const onPop = () => backRef.current()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // открыли `?view=plan`, а разбивки на устройстве уже нет (прошли сутки, другой браузер) — обычный Фокус без метки
  useEffect(() => {
    if (viewParam !== 'plan' || brokenSteps || busy) return
    dropParams('view')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при открытии
  }, [])
  /** стрелка ‹: тот же путь, что «назад» браузера — запись разбивки в истории не остаётся висеть впереди */
  function goBackFromPlan() {
    if (planInHistory.current) window.history.back()
    else {
      dropParams('view')
      backToStart()
    }
  }
  useLayoutEffect(() => {
    const root = setupRef.current
    const cat = catRef.current
    const catBody = catBodyRef.current
    if (!reveal || !root || !cat || !catBody) return
    const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)
    const slot = slotRef.current
    const source = sourceRef.current
    const bubble = q<HTMLElement>('[data-rv-bubble]')
    const list = brokenSteps
    if (!slot || !source || !bubble || !list?.length) {
      setReveal(null)
      return
    }
    // куски полена — по словам шагов, которые будут видны: выбранный шаг на карточке и строки под ним
    const sel = Math.max(0, list.findIndex((b) => b.text === task))
    const shown = [list[sel].text, ...list.filter((_, i) => i !== sel).map((b) => b.text)]
    let alive = true
    let cheerTimer = 0
    let r: ReturnType<typeof playLogReveal> | null = null
    const onDown = () => r?.skip()
    const play = () => {
      if (!alive) return
      const scene = playLogReveal(
        { cat, catBody, bubble, slot, source, fromWait: reveal.fromWait },
        reveal.nth,
        {
          pieces: wordCount(shown),
          onImpact: hapticReaction,
          // раскол: экран за один синхронный кадр встаёт в раскладку «дело»; сцена сразу меряет её и ведёт куски по местам
          split: () => {
            flushSync(() => setSplit(true))
            return {
              card: q<HTMLElement>('[data-rv-card]'),
              texts: [...root.querySelectorAll<HTMLElement>('[data-rv-step]')],
              bullets: [...root.querySelectorAll<HTMLElement>('[data-rv-bullet]')],
              list: q<HTMLElement>('[data-rv-list]'),
              stamp0: q<HTMLElement>('[data-rv-stamp]'),
              labelRow: q<HTMLElement>('[data-rv-labelrow]'),
            }
          },
        },
      )
      r = scene
      // тап в любом месте — сразу итог; кнопка под пальцем при этом срабатывает как обычно
      document.addEventListener('pointerdown', onDown, true)
      void scene.finished.then(() => {
        document.removeEventListener('pointerdown', onDown, true)
        if (!alive) return
        // экран выходит из сцены в том же кадре, в котором убирается её слой: ни одного кадра со скрытой карточкой
        flushSync(() => {
          setReveal(null)
          setSplit(false)
        })
        scene.stop()
        // праздник как у Duolingo: кот прыгает, конфетти на весь экран, двойная мягкая вибрация
        hapticReward()
        setCheer(true)
        celebrateCat(cat, [root.querySelector('[data-rv-bubble]')])
        cheerTimer = window.setTimeout(() => setCheer(false), 1400)
      })
    }
    // Сначала — шрифты табличек: заголовок шага (жирный) и строки (полужирный). Если они ещё грузятся, при расколе слова
    // меряются в запасном шрифте, а потом приходит настоящий, текст шире — заголовок переносится на вторую строку, и куски
    // садятся мимо (CI 17.11: «хочется поесть» ушли на вторую строку). Ждём не дольше 1,5 с — полено и кот всё это время
    // на экране, как в ожидании
    const fam = getComputedStyle(source).fontFamily
    const text = shown.join(' ')
    const fonts = document.fonts?.load
      ? Promise.all([
          document.fonts.load(getComputedStyle(source).font, text),
          // заголовок карточки — жирный 700 (первая версия ждала только вес подписи и строк, CI 17.11 упал снова)
          document.fonts.load(`700 18px ${fam}`, text),
          document.fonts.load(`600 13.5px ${fam}`, text),
        ])
      : Promise.resolve()
    void Promise.race([fonts, new Promise((res) => window.setTimeout(res, 1500))]).then(play, play)
    return () => {
      alive = false
      window.clearTimeout(cheerTimer)
      document.removeEventListener('pointerdown', onDown, true)
      r?.stop()
    }
    // сцена — одна на разбивку: шаги и раскладка внутри неё меняются ею самой
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal])
  // влезают ли шаги: список занимает свободную высоту; если строкам её мало — длительность прячется. Считаем после каждой
  // отрисовки (до показа кадра): шагов стало меньше («Не то») — длительность возвращается. Зависит от вёрстки, а не от
  // одного значения, поэтому без списка зависимостей; цикла нет — состояние меняется, только когда меняется ответ
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const list = setupRef.current?.querySelector<HTMLElement>('[data-rv-list]')
    if (!list) {
      if (compact) setCompact(false)
      return
    }
    durSpace.current = durRef.current ? durRef.current.offsetHeight + 16 : 0
    // строки разной высоты (длинный шаг — в две-три строки табличек): высоту каждой запоминаем по тексту — строки,
    // спрятанные из-за нехватки места, тоже учитываются
    for (const el of list.querySelectorAll<HTMLElement>(':scope > button')) rowHeights.current.set(el.dataset.step ?? '', el.offsetHeight)
    const selIdx = brokenSteps ? Math.max(0, brokenSteps.findIndex((b) => b.text === task)) : -1
    const heights = (brokenSteps ?? []).filter((_, i) => i !== selIdx).map((b) => rowHeights.current.get(b.text) ?? 32)
    const need = heights.reduce((a, h) => a + h, 0)
    const have = list.clientHeight - (compact ? durSpace.current : 0)
    const next = need > have + 1
    if (next !== compact) return setCompact(next)
    let fit: number | null = null
    if (next && need > list.clientHeight + 1) {
      let used = 0
      fit = 0
      for (const h of heights) { if (used + h > list.clientHeight + 1) break; used += h; fit++ }
      fit = Math.max(1, fit)
    }
    if (fit !== fitRows) setFitRows(fit)
  })
  // тело кота в «деле» нарисовано крупным (размер «ожидания») и уменьшено масштабом до места кота: переезд из
  // «ожидания» в «дело» — только уменьшение, кот не мылится
  useLayoutEffect(() => {
    const box = catRef.current
    const body = catBodyRef.current
    if (!box || !body) return
    const fit = () => {
      const scaled = body.classList.contains('cat-fit')
      body.style.transform = scaled && body.offsetWidth ? `scale(${box.offsetWidth / body.offsetWidth})` : ''
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    ro.observe(body)
    return () => ro.disconnect()
  }, [phase, brokenSteps, breaking, breakPending, reveal, split])
  const [secondsLeft, setSecondsLeft] = useState(() =>
    restored ? Math.max(0, Math.ceil(restored.minutes * 60 - sessionElapsed(restored))) : 0,
  )
  const [voice, setVoice] = useState(fallbackVoice.start)
  const [doneVoice, setDoneVoice] = useState<string | null>(null)
  // «Начал, но не закончил»: дерево выросло, а шаг не отмечен и предлагается снова
  const [unfinished, setUnfinished] = useState(false)
  // Самый первый старт в жизни продукта — пик называем по имени шага,
  // а не общей фразой: это момент, который человек запомнит (Peak-End)
  const [firstEver, setFirstEver] = useState(false)
  /** этим шагом закрыто всё дело: вместо обычного финала — листок с печатью (владелец 31.12) */
  const [closed, setClosed] = useState<{ title: string; steps: string[] } | null>(null)

  // Награда: что выросло на острове после этого старта.
  // Ориентир (старты 1-10) или находка из пула с редкостью (старты 11+).
  // landmarksUnlocked/finds/newItem — снимок острова ДО этой находки, нужен
  // RevealIsland, чтобы прорастить новый элемент на настоящем острове, а не
  // на отдельной карточке (см. components/reveal-island.tsx).
  const [grownElement, setGrownElement] = useState<{
    name: string
    rarity: Rarity | 'landmark'
    landmarksUnlocked: number
    finds: IslandFindEntry[]
    newItem: RevealNewItem
  } | null>(null)

  // Ритуал завершения: план на завтра на пике дофамина.
  // Форма свёрнута: пик отдан находке, план — по желанию (не обязанность).

  // «Ещё разок» на пике (one-more-time hook): следующая цель острова и
  // следующий микрошаг из очереди дробления видны прямо на финальном экране —
  // сессия заканчивается не точкой, а приглашением.
  const [nextUp, setNextUp] = useState<NextUpView>(() =>
    open.next?.step
      ? { kind: 'next', step: open.next.step, minutes: open.next.minutes, wait: open.next.wait, deal: open.next.deal, queueTask: null }
      : NOTHING_NEXT,
  )
  // Защита состояния потока: пока идёт сессия, нижний таб-бар (Дом/Мир)
  // — это всегда видимая рампа выхода ровно в тот момент, когда мы держим
  // человека в фокусе. Flow требует убрать конкурирующие affordance'ы
  // действия (так же гаснет HUD в играх на катсцене, прячется хром в
  // видеоплеере). Не ловушка: «Закончить раньше» на экране остаётся, и
  // это его собственный таймер. На фазе 'done' (награда + план) навигация
  // возвращается — уйти на выросший остров как раз желанно.
  // Нав живёт в layout, фаза — здесь, поэтому связь через data-атрибут body.
  // useLayoutEffect: атрибут должен стоять до первой отрисовки — иначе при входе прямо в старт меню мелькает
  // Последовательное раскрытие: сначала находка одна на экране
  // (пик без конкурентов), потом появляются план и кнопки
  const [restRevealed, setRestRevealed] = useState(false)
  useLayoutEffect(() => {
    // Меню возвращается не в момент финала, а когда находка отыграла: главная кнопка «Сделал» стоит внизу экрана,
    // и второй тап по ней попадал бы во вкладку меню, выросшую на её месте, мимо пика награды (e2e «двойной тап»)
    const immersive = !help && (phase === 'starting' || phase === 'running' || (phase === 'done' && !restRevealed))
    if (immersive) document.body.dataset.focusImmersive = 'true'
    else delete document.body.dataset.focusImmersive
  }, [phase, restRevealed, help])
  // уборка — только при уходе с экрана: снятый на миг между фазами флаг менял высоту экрана ровно тогда, когда кот
  // замеряет своё новое место, и переезд начинался со скачка (26.12, «Без фона», 36 px)
  useLayoutEffect(
    () => () => {
      delete document.body.dataset.focusImmersive
      markLeaving(false)
    },
    [],
  )


  // Обратный отсчёт для СДВГ — давление дедлайна. Цифры можно спрятать:
  // остаются существо и полоска. Выбор запоминается.
  // тоже до первого кадра: иначе у того, кто прятал цифры, при открытии сессии сначала мелькали цифры
  const [hideDigits, setHideDigits] = useState(() => {
    try {
      return typeof window !== 'undefined' && localStorage.getItem(HIDE_DIGITS_KEY) === '1'
    } catch {
      return false
    }
  })
  // Эмбиент костра: опт-ин, паттерн Calm — тихий фон снижает
  // perceived effort. Играет только пока идёт сессия.
  // Звук на выбор: костёр, дождь, ровный шум или тишина (components/sound-chip.tsx). Прежний переключатель
  // «зажечь костёр» переезжает как есть: у кого костёр был включён, тот его и услышит
  // выбор звука — до первого кадра: иначе плашка сначала показывала «Тишина», а потом переключалась
  const [sound, setSound] = useState<SoundChoice>(() => {
    try {
      if (typeof window === 'undefined') return 'off'
      const v = localStorage.getItem(SOUND_KEY)
      if (v === 'fire' || v === 'rain' || v === 'noise') return v
      return v !== 'off' && localStorage.getItem(AMBIENT_KEY) === '1' ? 'fire' : 'off'
    } catch {
      return 'off'
    }
  })
  // Время вышло (владелец 29.12): экран больше не пишет «Сделано» сам, а ждёт честного ответа человека
  // кот сел, время ещё не пошло: ждём «Поехали»; старт в этот момент ещё не записан
  const [waiting, setWaiting] = useState(() => !!restored?.waiting)
  const [settled, setSettled] = useState(true)
  const settledRef = useRef(true)
  const settleTimer = useRef(0)
  const settle = () => {
    const to = (on: boolean) => {
      settledRef.current = on
      setSettled(on)
    }
    to(false)
    window.clearTimeout(settleTimer.current)
    settleTimer.current = window.setTimeout(() => to(true), SETTLE_MS)
  }
  useEffect(() => () => window.clearTimeout(settleTimer.current), [])
  const waitingRef = useRef(waiting)
  const timeUp = phase === 'running' && !waiting && secondsLeft === 0
  const timeUpRef = useRef(false)
  useEffect(() => {
    if (phase === 'running' && !timeUp && !waiting && !help && sound !== 'off') startAmbient(sound)
    else stopAmbient()
    return () => stopAmbient()
  }, [phase, timeUp, waiting, help, sound])
  // Сцена сессии: шесть дневных рисунков или прежняя ночь (lib/focus-scenes.ts); выбор — до первого кадра, как звук
  const [sceneKey, setSceneKey] = useState<FocusSceneKey>(readFocusScene)
  const [scenePicker, setScenePicker] = useState(false)
  const day = dayScene(sceneKey)
  // фон кольца — свой у каждой сессии; после обновления страницы — тот же
  const [ring, setRing] = useState(() => (autoStart && !restored ? upcomingRing() : currentRing()))
  const dayKey = day?.key
  // листы, итог и напоминание — заранее: сеть может пропасть посреди сессии (lib/lazy-part.ts)
  useEffect(() => {
    warmTgState()
    return warm()
  }, [])
  useEffect(() => {
    if (phase !== 'setup') return
    if (dayKey === 'snow') preloadScene(() => GARLAND)
    if (dayKey) preloadScene((size) => sceneSrc(dayKey, size))
    else if (sceneKey === 'night') {
      const next = upcomingRing().key
      preloadScene((size) => ringSrc(next, size))
    } else preloadScene(() => CALM_CAT)
  }, [phase, dayKey, sceneKey])
  function chooseScene(k: FocusSceneKey) {
    setSceneKey(k)
    saveFocusScene(k)
    // ночь — другой экран: открытый лист выбора переезжает на него и остаётся открытым
    setScenePicker(k === 'night')
  }
  function chooseSound(v: SoundChoice) {
    stopAmbient()
    if (v !== 'off') wakeAmbient()
    setSound(v)
    try {
      localStorage.setItem(SOUND_KEY, v)
      localStorage.setItem(AMBIENT_KEY, v === 'off' ? '0' : '1')
    } catch {
      /* приватный режим */
    }
  }

  function toggleDigits() {
    setHideDigits((v) => {
      try {
        localStorage.setItem(HIDE_DIGITS_KEY, v ? '0' : '1')
      } catch {
        /* приватный режим */
      }
      return !v
    })
  }

  // Раскрытие «остального» (план/кнопки) теперь ведёт RevealIsland через
  // onRevealed — хореография предвкушение→прорастание сама решает, когда
  // пик отыграл своё. Этот эффект — только защита на случай null-находки.
  useEffect(() => {
    if (phase !== 'done') return
    if (!grownElement) setRestRevealed(true)
  }, [phase, grownElement])

  /** длина идущей сессии в секундах: рисует экран, а часы читают ту же самую через totalRef */
  const [total, setTotalSec] = useState(restored ? restored.minutes * 60 : 0)
  const totalRef = useRef(total)
  function setTotal(sec: number) {
    totalRef.current = sec
    setTotalSec(sec)
  }
  const startIdRef = useRef<string | null>(restored ? restored.startId : null)
  const startedAtRef = useRef<number>(restored ? restored.startedAt : 0)
  /** последняя реплика, которую попросили у сервера: ответ на прежнюю, пришедший позже, её не затирает */
  const askedLine = useRef<Moment | null>(null)
  const speak = useCallback(async (moment: Moment, taskLabel: string) => {
    askedLine.current = moment
    const text = await fetchVoice(moment, taskLabel)
    if (askedLine.current !== moment) return false
    setVoice(text)
    return true
  }, [])

  // Мягкий возврат из отвлечения: СДВГ-мозг уходит в другую вкладку —
  // это норма, а не провал. Вернулся — встречаем без упрёка.
  const hiddenAtRef = useRef<number | null>(null)
  const [backFromDrift, setBackFromDrift] = useState(false)
  // Пауза без вопросов и сколько угодно раз (владелец 29.12; раньше — одна за сессию); время на ней не идёт и не считается.
  // Момент паузы лежит в памяти: закрыл приложение — время всё равно стоит
  const pausedAtRef = useRef<number | null>(restored?.pausedAt ?? null)
  const [paused, setPaused] = useState(!!restored?.pausedAt)
  const [rest, setRest] = useState(() => (restored?.pauseNote ? PAUSE_LINE : PAUSE_STAY))
  const pauseNoteRef = useRef<Promise<string | null>>(Promise.resolve(restored?.pauseNote ?? null))
  // пауза дольше 10 минут — кот зовёт обратно; вернулся к такой паузе — зовёт сразу
  const [calling, setCalling] = useState(() => !!restored?.pausedAt && Date.now() - restored.pausedAt >= PAUSE_REMIND_MS)
  const callingRef = useRef(calling)
  // «Отвлёкся»: мысль уходит в записку («Дела → Мысли на потом»), таймер идёт дальше
  // Недописанная мысль переживает «назад», другой экран и обновление страницы (№57)
  const [thought, setThoughtText] = useState(() => (restored ? readDraft('thought') : ''))
  const [thoughtOpen, setThoughtOpen] = useState(() => thought.trim() !== '')
  const setThought = (v: string) => {
    setThoughtText(v)
    saveDraft('thought', v)
  }
  // «назад» закрывает поле, а не уводит с сессии; набранное ждёт в нём же
  useBackClose(phase === 'running' && thoughtOpen, () => setThoughtOpen(false))
  const [thoughtSaved, setThoughtSaved] = useState(false)
  const thoughtRef = useRef('')
  useEffect(() => {
    thoughtRef.current = thought
  }, [thought])
  // финал: «Как было?» по желанию и три пути
  const [howWas, setHowWas] = useState<string | null>(null)
  const [worked, setWorked] = useState(0)
  /** отложенный шаг лежит в «Делах»; вместо дела стояло пустое слово — класть нечего (№64) */
  const [waits, setWaits] = useState(true)
  const cardIdRef = useRef<string | null>(null)
  const [dayDone, setDayDone] = useState(false)
  const [nextTime, setNextTime] = useState<string | null>(null)
  const [times, setTimes] = useState<string[]>([])
  const [breakEnd, setBreakEnd] = useState(open.next?.breakEnd ?? 0)
  const [breakLeft, setBreakLeft] = useState(() => Math.max(0, Math.ceil((breakEnd - Date.now()) / 1000)))

  // Честный таймер: остаток вычисляется от абсолютного времени старта,
  // а не тиками — фоновая вкладка и троттлинг браузера не искажают часы.
  useEffect(() => {
    if (phase !== 'running') return
    const update = () => {
      if (waitingRef.current) return
      if (pausedAtRef.current) {
        if (callingRef.current || Date.now() - pausedAtRef.current < PAUSE_REMIND_MS) return
        callingRef.current = true
        setCalling(true)
        hapticReward()
        playPauseCall()
        return
      }
      const elapsed = (Date.now() - startedAtRef.current) / 1000
      setSecondsLeft(Math.max(0, Math.ceil(totalRef.current - elapsed)))
    }
    update()
    const id = setInterval(update, 1000)
    // Возврат во вкладку — мгновенная синхронизация, без ожидания тика
    const onVisible = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now()
        const left = totalRef.current - (Date.now() - startedAtRef.current) / 1000
        if (left > 0 && !pausedAtRef.current && !waitingRef.current) ringIn(left)
        return
      }
      hushRing()
      update()
      // Отходил дольше 2 минут — встречаем тепло, а не молчанием
      if (hiddenAtRef.current && Date.now() - hiddenAtRef.current > 120_000) {
        setBackFromDrift(true)
        window.setTimeout(() => setBackFromDrift(false), 6000)
      }
      hiddenAtRef.current = null
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [phase])

  // Пока время идёт (или кот ждёт с паузы, чтобы позвать), экран телефона не гаснет: иначе конец сессии проходит молча
  const awake = (phase === 'running' && !waiting && secondsLeft > 0 && !calling) || (phase === 'break' && breakLeft > 0)
  useEffect(() => {
    if (awake) return keepAwake()
  }, [awake])

  // Время вышло: звонок и лёгкий толчок. «Сделал» и «Сделаю позже» стоят где стояли (SessionAnswers), поэтому нажатие в эту
  // секунду засчитывается, а не глохнет. Пустое поле «мысль» закрываем: закрыть его больше нечем
  useLayoutEffect(() => {
    timeUpRef.current = timeUp
    if (!timeUp) return
    hapticDone()
    playTimeUp()
    setThoughtOpen((open) => open && thoughtRef.current.trim() !== '')
  }, [timeUp])

  // Старт (владелец 26.12): нажал — всё лишнее гаснет, кот с места едет прямо туда, где сидит во время сессии, и как
  // только доехал (arrive), проявляется остальное. Из знакомства кот приезжает переходом между экранами — ехать неоткуда,
  // там ждём срок; он же — страховка, если анимация не доиграла (вкладка ушла в фон)
  const [leaving, setLeaving] = useState(false)
  const leaveTimer = useRef(0)
  const flying = useRef(false)
  const arrive = useCallback(() => setPhase((p) => (p === 'starting' ? 'running' : p)), [])
  useEffect(() => {
    if (phase !== 'starting') return
    const t = window.setTimeout(arrive, FLIGHT_MS + (flying.current ? 700 : 50))
    return () => window.clearTimeout(t)
  }, [phase, arrive])
  useEffect(() => () => window.clearTimeout(leaveTimer.current), [])
  function goToSession() {
    if (sceneKey === 'night') setRing(takeRing())
    if (reducedMotion || phase !== 'setup') {
      setPhase(reducedMotion ? 'running' : 'starting')
      return
    }
    setLeaving(true)
    markLeaving(true)
    leaveTimer.current = window.setTimeout(() => {
      flying.current = true
      cat.depart()
      // раскладка экрана сессии — до его замеров: место кота считается сразу по ней
      document.body.dataset.focusImmersive = 'true'
      flushSync(() => {
        setLeaving(false)
        setPhase('starting')
      })
      markLeaving(false)
    }, LEAVE_MS)
  }

  // Поддержка по ходу (lib/midway.ts): кот коротко радуется и говорит, сколько пройдено, — правду и не чаще, чем нужно.
  // Четверть — его слова, половина и финишная прямая — фраза с сервера, радость приходит вместе с ней
  const saidRef = useRef(restored ? reached(restored.minutes, sessionElapsed(restored) / (restored.minutes * 60)) : null)
  const [cheering, setCheering] = useState<Midway | null>(null)
  useEffect(() => {
    if (!cheering) return
    const t = window.setTimeout(() => setCheering(null), 2600)
    return () => window.clearTimeout(t)
  }, [cheering])
  useEffect(() => {
    if (phase !== 'running' || secondsLeft === 0 || totalRef.current === 0 || pausedAtRef.current || waitingRef.current) return
    // От настоящих часов, а не от остатка на экране: «+5» меняет общую длину сразу, а остаток — следующим кадром, и между
    // ними выходило «прошла четверть» на десятой секунде (гонка, поймана на съёмке 15.11)
    const m = reached(totalRef.current / 60, (Date.now() - startedAtRef.current) / 1000 / totalRef.current)
    if (!m || !isAhead(m, saidRef.current)) return
    saidRef.current = m
    if (m === 'quarter') setCheering(m)
    else void speak(m, task).then((said) => said && setCheering(m))
  }, [secondsLeft, phase, speak, task])

  // №6: нажали ▶ у другого дела, а сессия уже идёт — раньше молча открывался старый таймер
  const [tellWanted, setTellWanted] = useState(!!wanted)
  useEffect(() => {
    if (!tellWanted) return
    const t = window.setTimeout(() => setTellWanted(false), 6000)
    return () => window.clearTimeout(t)
  }, [tellWanted])
  // Реплика кота: событие (старт, четверть пути, возврат, мысль, пауза) показывает её на 4 секунды, потом она тает (владелец
  // 26.12). Конец события — не событие: раньше «Я тут. Продолжаем?» истекало через 6 секунд, и посреди таяния снова
  // всплывала прежняя фраза. Поэтому текст запоминается, а не вычисляется из флагов каждый раз
  const event = thoughtSaved
    ? 'Положил в Дела. *Возвращаемся*.'
    : tellWanted && wanted
      ? wantedLine(wanted)
      : paused
      ? rest
      : backFromDrift
        ? 'Я тут. *Продолжаем?*'
        : cheering === 'quarter'
          ? '*Четверть пути* позади. Идём.'
          : null
  const [bubble, setBubble] = useState<{ text: string; on: boolean } | null>(null)
  useEffect(() => {
    if (phase !== 'running') return
    if (event) setBubble({ text: event, on: true })
    // сняли с паузы раньше 4 секунд — «Можешь отдохнуть» уже неправда
    else setBubble((b) => (b?.on && b.text === rest ? { ...b, on: false } : b))
  }, [phase, event, rest])
  // событие важнее реплики по ходу: пришедшая с сервера «Я рядом» не затирает «Сначала закроем это»
  const eventRef = useRef(event)
  useLayoutEffect(() => {
    eventRef.current = event
  }, [event])
  useEffect(() => {
    if (phase === 'running') setBubble({ text: eventRef.current ?? voice, on: true })
    else if (phase !== 'starting') setBubble(null)
  }, [phase, voice])
  useEffect(() => {
    if (phase !== 'running' || !bubble?.on) return
    const t = window.setTimeout(() => setBubble((b) => b && { ...b, on: false }), 4000)
    return () => window.clearTimeout(t)
  }, [phase, bubble])
  // вопрос, «я жду» и зов с паузы не тают: они ждут ответа
  const line = waiting ? WAIT_LINE : timeUp ? timeUpLine(Math.round(total / 60), wanted) : calling ? PAUSE_BACK : (bubble?.text ?? voice)
  const lineShown = waiting || timeUp || calling || (bubble?.on ?? true)

  // Сессия на компьютере идёт за другими вкладками: сколько осталось и что время вышло, говорит и название вкладки (30.12).
  // Целыми минутами — бегущие секунды тянули бы взгляд; спрятал цифры — их нет и здесь
  const tabTitle =
    phase === 'running'
      ? timeUp
        ? 'Время вышло · Напарник'
        : calling
          ? 'Продолжим? · Напарник'
          : waiting
            ? null
            : `${paused ? 'Пауза' : hideDigits ? 'Время идёт' : `${Math.ceil(secondsLeft / 60)} мин`} · Фокус`
      : phase === 'break'
        ? `${breakLeft > 0 ? 'Перерыв' : 'Отдохнули'} · Напарник`
        : null
  useEffect(() => {
    if (!tabTitle) return
    const page = document.title
    const put = () => {
      if (window.location.pathname === '/app/session' && document.title !== tabTitle) document.title = tabTitle
    }
    put()
    // страницу обновили посреди сессии: Next ставит своё название уже после нашего — возвращаем наше
    const seen = new MutationObserver(put)
    seen.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => {
      seen.disconnect()
      // ушли на другой экран — у вкладки уже его название
      if (document.title === tabTitle) document.title = page
    }
  }, [tabTitle])

  // «закончишь к 19:40»: считается от часов в эффекте (чтение времени при рендере — нечистая функция)
  const [endLabel, setEndLabel] = useState('')
  useEffect(() => {
    if (phase === 'running') setEndLabel(endClock(Date.now() + secondsLeft * 1000))
  }, [phase, secondsLeft])

  /** Пауза кончилась (продолжил, закончил или отложил): кот больше не зовёт, и бот тоже */
  function endPause() {
    if (pausedAtRef.current) void pauseNoteRef.current.then((note) => (note ? pauseNotes().then((m) => m.dropPauseNote(note)).catch(() => {}) : undefined))
    pauseNoteRef.current = Promise.resolve(null)
    pausedAtRef.current = null
    callingRef.current = false
    setPaused(false)
    setCalling(false)
  }

  // двойной тап по «Закончить раньше»: второй вызов писал бы минуты и награду повторно
  const finishingRef = useRef(false)
  /** сессию начали здесь — просьбу из адреса пора убрать (эффект ниже) */
  const askedRef = useRef(false)
  /** дело, чей шаг сейчас идёт: отмечаем и предлагаем следующий только в нём */
  const dealIdRef = useRef(restored?.deal)
  /** старт пришёл из плана: план закроется, когда время пойдёт (у короткого шага — после «Поехали») */
  const planRef = useRef(restored?.plan)
  // договорённость, с шагом которой пришли: разбивка убирает шаг из адреса, а закрыть надо именно её (30.12)
  const [planStep] = useState(() => (searchParams.get('plan') === '1' ? prefilledStep : ''))
  async function begin(task_: string, mins: number) {
    // Старт записывается в момент старта: инициация — и есть валюта
    const fromPlan = !!planRef.current
    const entry = await recordStart({ label: task_, fromPlan, planned: mins })
    trackEvent('session_started')
    startIdRef.current = entry.id

    // Если шаг взят из очереди дробления — он исполнен, очередь короче
    await consumeQueueStep(task_)

    // Сессия переживает закрытие вкладки
    await saveActiveSession({
      startedAt: startedAtRef.current,
      minutes: mins,
      planned: mins,
      task: task_,
      startId: entry.id,
      deal: dealIdRef.current,
      own: ownMinutes.current,
    })

    // План исполнен — убираем: и когда старт пришёл из плана, и когда
    // человек сам начал шаг, лежащий в плане (иначе утром продукт
    // предложит уже сделанное — стейл-план подрывает доверие к памяти)
    // старт с Дома по плану (plan=1) закрывает этот план, какой бы ни была его дата: вчерашний («ПРОДОЛЖИМ») и завтрашний,
    // начатый раньше срока; иначе Дом показывал бы его снова (проверка 13.11). Шаг мог быть и раздроблен — тогда он уже не
    // равен первому шагу плана, поэтому помним, с чем пришли. Остальные договорённости в силе (30.12)
    await clearPlan(planRef.current || task_, getDeals().find((d) => d.id === dealIdRef.current)?.title)

    void speak('start', task_)
  }

  /** `mins` и `fromDeal` — свои у каждого шага: следующий шаг не наследует время прошлого и не ищет себя в чужом деле (№4) */
  async function start(label: string = task, mins: number = minutes, fromDeal?: string) {
    if (!label.trim() || leaving || trouble(label)) return
    const setup = phase === 'setup'
    const task_ = (setup && !brokenSteps && !fromDeal ? takeFirst(label) : label).trim()
    // чувство вместо дела («мне одиноко», «я устал»): сначала кот отвечает, а не включает таймер. Ещё раз — значит, так и нужно
    const mood = setup && !brokenSteps && !preset ? feelingOf(task_) : null
    if (mood && moodSaid.current !== task_) {
      moodSaid.current = task_
      return setBreakNote(mood)
    }
    // звук начнётся, когда кот доедет, а разрешение браузер даёт только в самом касании
    if (sound !== 'off') wakeAmbient()
    // сессия по разбивке началась — после неё Фокус ведёт к следующему шагу сам, открытая разбивка больше не нужна
    clearFocusPlan()
    saveNextUp(null)
    if (sameText(readDraft('focus'), task_)) {
      clearDraft('focus')
      forgetOwnTime('')
    }
    if (task_ !== task) setTask(task_)
    // шаг из «Дел» поправили прямо в поле — поправился и сам шаг, а не появился второй рядом (№22)
    const origin = setup && !brokenSteps && !fromDeal ? originRef.current : null
    if (origin && !sameText(origin.step, task_) && sameIdea(origin.step, task_)) replaceStep(origin.deal, origin.step, [{ text: task_ }])
    // дело, из которого взят шаг: следующий шаг после сессии — того же дела, кнопка в «Делах» — её номер в адресе,
    // разбивка — по названию
    // Написали другое, хотя открыли шаг дела: прежний шаг ждёт на месте, и после сессии кот ведёт обратно к нему
    dealIdRef.current = dealIdOf(task_, { id: fromDeal ?? origin?.deal ?? linkDeal, title: setup ? dealTitle : null }) ?? origin?.deal
    planRef.current = setup && searchParams.get('plan') === '1' ? planStep || undefined : undefined
    askedRef.current = true
    hapticStart()
    wakeSound()
    playStartSigh()
    setMinutes(mins)
    setTotal(mins * 60)
    setSecondsLeft(mins * 60)
    saidRef.current = null
    finishingRef.current = false
    endPause()
    setThoughtOpen(false)
    setThoughtSaved(false)
    setHowWas(null)
    setDayDone(false)
    setNextTime(null)
    setUnfinished(false)
    // остальные шаги дела — в старую очередь тоже (финал и Дом прошлых версий читают её)
    // ключ — то, что дробили (дело или шаг очереди), а не выбранный подшаг: иначе подшаги не вставали на место
    // раздробленного шага и остальные шаги дела пропадали (e2e «дробление следующего шага не стирает очередь»).
    // Только с экрана разбивки: после сессии на нём остаются и сделанные шаги, и они возвращались в очередь (№3)
    if (setup && brokenSteps) void spliceQueue(dealTitle ?? task_, brokenSteps.map((b) => b.text).filter((t) => !sameText(t, task_)))
    setVoice(fallbackVoice.start)
    startedAtRef.current = nowMs()
    settle()
    startIdRef.current = null
    const wait = mins <= WAIT_UP_TO
    waitingRef.current = wait
    setWaiting(wait)
    goToSession()
    // Ждём «Поехали»: старт ещё не состоялся — его запишет begin. Обновит страницу — кот так и ждёт
    if (wait)
      await saveActiveSession({
        startedAt: startedAtRef.current,
        minutes: mins,
        planned: mins,
        task: task_,
        startId: '',
        waiting: true,
        deal: dealIdRef.current,
        own: ownMinutes.current,
        ...(planRef.current ? { plan: planRef.current } : {}),
      })
    else await begin(task_, mins)
  }

  /** «Начали»: правка шага заканчивается сама, разрешение на звук браузер даёт только в самом касании */
  const pressStart = usePress(
    () => {
      const cur = commitEdit()
      if (cur) void start(cur.text, cur.minutes)
    },
    () => {
      if (sound !== 'off') wakeAmbient()
      wakeSound()
    },
  )
  const pressBreak = usePress(() => requestBreak())

  /** «Поехали»: время пошло с полного числа минут */
  function go() {
    if (!waitingRef.current || finishingRef.current) return
    // на месте «Поехали» встаёт «Сделал»
    muteTaps()
    if (sound !== 'off') wakeAmbient()
    wakeSound()
    hapticStart()
    waitingRef.current = false
    setWaiting(false)
    startedAtRef.current = nowMs()
    settle()
    setBubble({ text: voice, on: true })
    void begin(task, minutes)
  }

  // Сессия переживает закрытие вкладки: если при открытии страницы есть
  // незавершённая сессия — продолжаем с правильного места (или сразу финиш)
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    // кот сел и ждал «Поехали», а человек пришёл за другим делом: тот шаг ждёт в «Делах», старта у него ещё не было
    if (open.unstarted) {
      keepStep(open.unstarted.task, open.unstarted.deal)
      void clearActiveSession()
    }
    if (!restored) {
      if (autoStart) {
        // Параметры убираем сразу: перезагрузка после финиша не должна
        // запустить вторую сессию (активная восстановится и без них)
        // источник (from, t, s, метки ролика) оставляем — перезагрузка после финиша ведёт туда же
        dropParams('step', 'auto', 'd', 'plan')
        void start()
      } else if (open.kept) {
        if (open.again) upsertDeal(open.again)
        dropParams('break')
      } else if (breakOnOpen) {
        // «Разломать на шаг» с Дома: дело уже в поле — дробим сразу, человек выбирает шаг и жмёт старт сам.
        // Пометку убираем из адреса: перезагрузка не должна дробить второй раз
        dropParams('break')
        requestBreak()
      }
      return
    }
    // сессия уже идёт — новое дело с Дома не теряем: оно ждёт в «Делах», разломаем после этой сессии. Адрес пока тот же:
    // обновили страницу — кот помнит, что было попрошено
    if (wanted?.split) upsertDeal(wanted.step)
    waitingRef.current = !!restored.waiting
    // Только при открытии: восстановить идущую сессию или автостарт — один раз (restoredRef бережёт от повтора).
    // start создаётся заново на каждом рендере: в зависимостях эффект срабатывал бы каждый раз.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Сессия началась — просьба из адреса исполнена: обновил страницу после финала, и она не звала бы снова на сделанный шаг
  // (№11). Не в момент нажатия: смена адреса перерисовывает экран, посреди переезда кота это стоило бы кадров
  useEffect(() => {
    if (phase !== 'running' || !askedRef.current) return
    askedRef.current = false
    planInHistory.current = false
    dropParams(...REQUEST)
  }, [phase])

  /** беда в мысли: помощь на одни и те же слова — один раз */
  const thoughtHeard = useRef('')
  /**
   * Недописанная мысль на финале не пропадает: ложится в «Мысли на потом» (№57). Закончить сессию она не мешает: беда в ней —
   * помощь поверх итога. Раньше закрытое поле с такой мыслью не давало ни закончить, ни отложить (29.12)
   */
  function keepThought() {
    const text = thought.trim()
    if (text && thoughtHeard.current !== text) trouble(text)
    if (text) addThought(text)
    thoughtHeard.current = ''
    setThought('')
    setThoughtOpen(false)
  }
  /** сколько минут правда отработано: ожидание «Поехали» и пауза не считаются, больше длины сессии не бывает */
  const workedNow = (at = pausedAtRef.current ?? Date.now()) =>
    waitingRef.current ? 0 : Math.min((at - startedAtRef.current) / 60000, totalRef.current / 60)
  /** Главная кнопка после сессии — и память о ней: обновил страницу или заглянул в «Мир», шаг ждёт на месте (№11) */
  function aim(next: NextUpView) {
    setNextUp(next)
    saveNextUp(next.step ? { step: next.step, minutes: next.minutes, wait: next.wait, deal: next.deal } : null)
    setWanted(null)
    dropParams(...REQUEST)
  }
  const wantedNext = (w: Wanted): NextUpView => ({ kind: 'wanted', step: w.step, minutes: w.minutes ?? ownMinutes.current, deal: w.deal, split: w.split, queueTask: null })

  // «Сделаю позже»: дерево не растёт, старт не засчитан, шаг ждёт в «Делах». Без упрёка (владелец 29.12). Отработанные минуты
  // при этом не пропадают: карточка «Начато» лежит в «Делах», кот их называет (№54)
  const later = () => close('later', postpone)
  /**
   * Конец сессии наступает всегда: сломалась запись в памяти — человек всё равно выходит, а не остаётся на экране, где кнопка
   * уже нажата и больше не отвечает
   */
  async function close(to: 'done' | 'later', wrapUp: () => Promise<void>) {
    if (finishingRef.current) return
    finishingRef.current = true
    try {
      keepThought()
      await wrapUp()
    } catch {
      setGrownElement(null)
      await clearActiveSession()
      setPhase(to)
    }
  }
  async function postpone() {
    muteTaps()
    const did = Math.round(workedNow())
    endPause()
    const deal = keepStep(task, dealIdRef.current)
    setWaits(deal !== null)
    if (deal) void returnQueueStep(deal, task)
    if (startIdRef.current) removeStart(startIdRef.current)
    await clearActiveSession()
    setWorked(did)
    if (did) addCard({ win: `Начато: ${task}`, next: task, minutes: did })
    aim(wanted ? wantedNext(wanted) : NOTHING_NEXT)
    setPhase('later')
    trackEvent('session_postponed')
  }

  /** `answer`: 'done' — шаг сделан; 'part' — время вышло, шаг начат, но не закончен */
  const finish = (answer: 'done' | 'part') => close('done', () => sumUp(answer))
  /** «Сделал» встаёт туда, где только что были «Поехали» и «Начали»: второе нажатие подряд — ещё не ответ */
  const pressDone = () => {
    if (settledRef.current) void finish('done')
  }
  async function sumUp(answer: 'done' | 'part') {
    const full = timeUpRef.current
    // шанс редкой находки честно зависит от отработанного времени
    const early = progress < 0.6
    const part = answer === 'part'
    // закончил прямо с паузы — отдых в отработанные минуты не идёт; вкладка могла быть закрыта надолго
    const workedMin = workedNow()
    endPause()
    // несделанное не отмечаем: шаг остаётся в «Делах» и предлагается первым
    const kept = part ? keepStep(task, dealIdRef.current) : null
    const own = part ? null : markStepDone(task, dealIdRef.current)
    if (kept) await returnQueueStep(kept, task)
    // старая очередь не знает про отметки в «Делах»: сделанное дело звало к своему первому шагу (№3)
    const lying = peekStepQueue()
    if (lying) await saveStepQueue(lying.task, stillOpen(lying.task, lying.steps))
    await clearActiveSession()
    if (startIdRef.current) {
      await updateStartMinutes(startIdRef.current, workedMin)
    }
    // Награда должна быть видна в момент, когда она заработана
    const starts = await getStarts()
    const n = starts.length
    if (n <= LANDMARK_COUNT) {
      // Первые 10 стартов — предсказуемые ориентиры: новичку нужна ясная история.
      // Находок пула тут структурно быть не может: пул стартует только при n > LANDMARK_COUNT.
      const name = elementNameForStartNumber(n)
      setGrownElement(
        name
          ? {
              name,
              rarity: 'landmark',
              landmarksUnlocked: n - 1,
              finds: [],
              newItem: { kind: 'landmark', index: n - 1 },
            }
          : null,
      )
    } else {
      // Дальше — вероятностный пул. Полная сессия повышает шанс редкого.
      const finds = await getFinds()
      let pity = 0
      for (let i = finds.length - 1; i >= 0 && finds[i].rarity === 'common'; i--) pity++
      const find = drawFind(!early, pity)
      const findEntry = { ...find, date: todayKey(), startId: startIdRef.current ?? '' }
      if (startIdRef.current) {
        await addFind(findEntry)
      }
      setGrownElement({
        name: find.name,
        rarity: find.rarity,
        landmarksUnlocked: LANDMARK_COUNT,
        finds,
        newItem: { kind: 'find', find: findEntry, findIndex: finds.length },
      })
    }
    hapticDone()
    setUnfinished(part)
    setFirstEver(n === 1)
    setDoneVoice(null)
    setRestRevealed(false)

    // что попросили посреди сессии — главнее; потом тот же шаг, если не закончен; потом следующий шаг того же дела — из
    // «Дел» (там вся цепочка). Старая очередь — только когда дела в «Делах» нет: у законченного дела следующего шага не бывает
    const after = part ? null : nextAfter(task, own?.id ?? dealIdRef.current)
    // у шага без своей оценки — время, которое выбрал человек, а не время прошлого шага (№4)
    const timeOf = (m?: number, step = '') => (m ? timerFor(m, step) : ownMinutes.current)
    const queue = own ? null : peekStepQueue()
    const next: NextUpView = wanted
      ? wantedNext(wanted)
      : part
        ? { kind: 'same', step: task, minutes, deal: dealIdOf(task, { id: dealIdRef.current }), queueTask: kept }
        : after
          ? {
              kind: 'next',
              step: after.step?.text ?? null,
              minutes: timeOf(after.step?.minutes, after.step?.text),
              wait: after.wait?.text,
              deal: after.deal.id,
              queueTask: after.step && after.deal.title,
            }
          : queue
            ? { kind: 'next', step: queue.steps[0], minutes: timeOf(), queueTask: queue.task }
            : NOTHING_NEXT
    aim(next)
    // Последний шаг дела — праздник. У самой первой сессии свой финал, а дело в один шаг — это просто сделанный шаг. Экран
    // праздника не доехал (сети не было с самого начала) — финал обычный, ждать его незачем
    const whole = own && n > 1 && own.steps.length > 1 && dealDone(own) ? own : null
    setClosed(whole && (await soon(DealClosed.load(), 400)) ? { title: whole.title, steps: whole.steps.map((s) => s.text) } : null)
    // карточка итога ложится в копилку «Дел» (три строки: получилось, дальше, понял — последнюю человек выберет сам)
    setWorked(Math.round(workedMin))
    cardIdRef.current = addCard({ win: part ? `Начато: ${task}` : task, next: next.wait ?? next.step ?? undefined, minutes: Math.round(workedMin) }).id

    setPhase('done')
    trackEvent('session_completed')
    // «целиком» и «полная сессия» — только когда время правда вышло (раньше кот говорил так и через 5 секунд)
    if (!whole) fetchVoice(part ? 'early-exit' : full ? 'done' : 'step-done', task).then(setDoneVoice)
  }

  /** Первый экран Фокуса с чистого листа (раньше «Ещё одна сессия» возвращала на прошлую разбивку) */
  function freshSetup(text = '') {
    backToStart()
    setTask(text)
    setMinutes(pickDuration(ownMinutes.current))
    setGrownElement(null)
    setClosed(null)
    setDoneVoice(null)
    setUnfinished(false)
    setPhase('setup')
  }
  /** Главная кнопка финала, перерыва и «Отложили»; `finer` — сначала разломать мельче: шаг был тяжёлым (№63) */
  function goNext(finer = false) {
    const n = nextUp
    if (!n.step) return freshSetup()
    if (n.wait) waitOver(n.step, n.deal)
    if (!n.split && !finer) return void start(n.step, n.minutes, n.deal)
    freshSetup(n.step)
    if (n.split) return requestBreak(n.step)
    const whole = planById(n.deal)
    if (!whole) return void breakDown(false, energy, { target: n.step })
    // шаг дробится внутри своего дела: подшаги встают на его место, остальные шаги — на месте
    const v = planView(whole, null, n.step)
    setDealTitle(v.title)
    setBrokenSteps(v.steps)
    setReceipt(null)
    pick(v.card)
    void breakDown(true, energy, { target: v.card.text, title: v.title, steps: v.steps })
  }
  /** «На сегодня всё»: звать на шаг больше не надо — он ждёт в «Делах» */
  function endDay() {
    saveNextUp(null)
    setTimes(nextTimes())
    setDayDone(true)
  }
  function takeBreak() {
    const end = Date.now() + BREAK_MS
    setBreakEnd(end)
    setBreakLeft(BREAK_MS / 1000)
    saveNextUp({ step: nextUp.step, minutes: nextUp.minutes, wait: nextUp.wait, deal: nextUp.deal, breakEnd: end })
    setPhase('break')
  }

  const keepSession = (pauseNote?: string) =>
    saveActiveSession({
      startedAt: startedAtRef.current,
      minutes: totalRef.current / 60,
      planned: minutes,
      task,
      startId: startIdRef.current ?? '',
      deal: dealIdRef.current,
      own: ownMinutes.current,
      ...(pausedAtRef.current ? { pausedAt: pausedAtRef.current } : {}),
      ...(pauseNote ? { pauseNote } : {}),
    })
  function togglePause() {
    wakeSound()
    if (pausedAtRef.current) {
      // время идёт дальше с того места, где остановилось
      startedAtRef.current += Date.now() - pausedAtRef.current
      endPause()
      void keepSession()
      return
    }
    const at = Date.now()
    pausedAtRef.current = at
    setPaused(true)
    // цифры — ровно на миг паузы: после закрытия приложения будут те же самые
    setSecondsLeft(Math.max(0, Math.ceil(totalRef.current - (at - startedAtRef.current) / 1000)))
    void keepSession()
    setRest(botCalls() && peekTgState().active ? PAUSE_LINE : PAUSE_STAY)
    pauseNoteRef.current = pauseNotes().then((m) => m.askPauseNote()).catch(() => null)
    void pauseNoteRef.current.then((note) => {
      if (pausedAtRef.current !== at) return
      // номер напоминания — в память: закрыл приложение, вернулся и продолжил — отменить его всё ещё можно
      if (note) void keepSession(note)
      // обещание — по ответу бота: чат отвязали, «стоп», сети нет — напомнит только открытый экран
      setRest(note ? PAUSE_LINE : PAUSE_STAY)
    })
  }
  function plusFive() {
    // только эта сессия длиннее: выбранное до старта время (`minutes`) не трогаем — следующий шаг взял бы лишние пять (№4)
    setTotal(totalRef.current + 5 * 60)
    setSecondsLeft((v) => v + 5 * 60)
    if (pausedAtRef.current) void pauseNoteRef.current.then((note) => keepSession(note ?? undefined))
    else void keepSession()
  }
  const saveThought = usePress(() => {
    // беда — не мысль на потом: сначала помощь, слова на месте, время сессии идёт. Ещё раз то же самое — значит, записать
    const text = thought.trim()
    if (thoughtHeard.current !== text && trouble(text)) {
      thoughtHeard.current = text
      return
    }
    keepThought()
    setThoughtSaved(true)
    window.setTimeout(() => setThoughtSaved(false), 5000)
  })
  function answerHowWas(v: string) {
    setHowWas(v)
    if (cardIdRef.current) updateCard(cardIdRef.current, { insight: v })
    try {
      const prev = JSON.parse(localStorage.getItem(HOW_WAS_KEY) ?? '[]') as unknown[]
      localStorage.setItem(HOW_WAS_KEY, JSON.stringify([...prev.slice(-49), { v, at: Date.now(), task }]))
    } catch {
      /* приватный режим */
    }
  }
  // Перерыв 5 минут: кот спит, время идёт, потом «Продолжим?» — вслух, как и конец сессии (№10): раньше перерыв кончался молча,
  // и человек с телефоном в руке уходил насовсем. Вернулся из другого приложения — зовёт сразу
  const breakOn = useRef(false)
  useEffect(() => {
    if (phase !== 'break') return
    const tick = () => {
      const left = Math.max(0, Math.ceil((breakEnd - Date.now()) / 1000))
      setBreakLeft(left)
      if (left) breakOn.current = true
      else if (breakOn.current) {
        breakOn.current = false
        hapticReward()
        playPauseCall()
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    const onVisible = () => {
      if (!document.hidden) tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      breakOn.current = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [phase, breakEnd])

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0')
  const ss = String(secondsLeft % 60).padStart(2, '0')
  const progress = total > 0 ? 1 - secondsLeft / total : 0

  if (phase === 'setup' || help) {
    const sel = brokenSteps ? Math.max(0, brokenSteps.findIndex((b) => b.text === task)) : -1
    const others = brokenSteps ? brokenSteps.filter((_, i) => i !== sel) : []
    // «дело»: идёт первое дробление или шаги уже есть — экран один и тот же от полена до итога, ничего не перестраивается
    // (17.11, запись владельца: на время дробления показывался экран выбора шага, потом всё перескакивало под полено)
    const deal = !help && (!!brokenSteps || busy)
    // полено ждёт удара: шагов ещё нет
    const waiting = deal && !brokenSteps
    // «ожидание»: реплика, кот крупно сидит на полене (владелец 17.11) — пока кот
    // разламывает дело и пока бьёт лапой; с расколом экран встаёт в «дело»
    const stage = waiting || (deal && !!reveal && !split)
    // пока полено ждёт и колется, длительность и старт невидимы, но их место занято — в конце они проявляются на своих местах
    const staging = waiting || !!reveal
    // шаг пришёл со своим временем (из «Дел», с прошлого финала): вместо ряда 5/15/25/45 — его минуты на кнопке у старта (№5)
    const dial = !!preset && !deal
    const list = deal || preset ? 1 : inParts(task).length
    const line = help
      ? help.line
      : breakNote
      ? breakNote
      : list > 1
      ? takeLine(list)
      : finerError
      ? 'Сейчас не вышло разломать мельче. *Попробуем ещё раз?*'
      : dropped
      ? `Убрал «${trimLabel(dropped.step.text, 28)}».`
      : reveal
      ? 'Сейчас *расколю*!'
      : brokenSteps
      ? (receipt ?? 'Начнём *с этого*. Остальное я положил в Дела.')
      : busy
        ? 'Секунду, *разламываю*…'
        : buildSetupLine(preset ? preset.step : prefilledStep, priorSessions, companionName)
    const inDeal = Boolean(deal && !stage)
    // в деле кегль задаёт BubbleRoom: реплика длиннее двух строк берёт шрифт мельче
    const bubbleBox = `glass text-balance rounded-2xl px-4 py-2 text-center font-sans leading-relaxed ${
      stage
        ? 'absolute inset-x-0 bottom-1 mx-auto w-fit max-w-[min(20rem,calc(100%-2rem))] text-[0.95rem]'
        : deal
          ? 'w-fit max-w-[max(calc(100%-9rem),min(15rem,calc(100%-7.5rem)))] [grid-area:1/1] [@media(max-width:380px)]:px-3 [@media(max-height:699px)]:mr-[3.25rem] [@media(max-height:699px)]:max-w-none [@media(max-height:699px)]:px-2.5 [@media(max-height:699px)]:text-left'
          : 'max-w-80 text-[0.95rem]'
    }`
    return (
      <div ref={setupRef} data-rv={reveal ? 'playing' : undefined} data-stage={stage ? '' : undefined} data-leaving={leaving ? '' : undefined} data-vt-arrived="focus" className={`relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-5 ${deal ? 'pt-[max(0.5rem,var(--sat))]' : 'pt-[max(1.25rem,var(--sat))]'} ${deal && !stage ? 'max-h-[calc(100dvh-4.5rem-var(--sab))] min-h-0' : ''}`}>
        <h1 className="sr-only">{help ? 'Помощь рядом' : 'Фокус-сессия: выбери первый шаг'}</h1>
        {/* Сцена: реплика сверху, кот под ней — крупный и внизу, прямо над полем (владелец 16.11). Размер от высоты экрана:
            на 360×640 кнопка старта не уходит под меню */}
        {/* В «деле» на низком экране (ниже 700 px — iPhone с панелями Safari) кот маленький и сбоку от пузыря, иначе — под ним:
            так весь экран дела с кнопкой старта помещается над меню (владелец 17.11). Место пузыря — на две строки всегда:
            смена реплики («Сейчас расколю!» → квитанция) ничего не сдвигает. Справа сверху луна — пузырь её не закрывает */}
        <div data-cat-block className={stage ? 'flex flex-1 flex-col items-center justify-center pb-[117px]' : deal ? 'flex flex-none flex-col items-center justify-end gap-1 [@media(max-height:699px)]:flex-row-reverse [@media(max-height:699px)]:items-end [@media(max-height:699px)]:gap-2' : 'flex flex-1 flex-col items-center justify-end gap-1'}>
          {/* Пузырь стоит на месте, меняется только реплика в нём (16.11, покадровая съёмка): раньше он целиком уходил и
              приходил заново (AnimatePresence mode="wait"), и между репликами ~0,25 с кот был без пузыря */}
          <BubbleRoom
            deal={inDeal}
            text={line}
            soon={inDeal && receipt && line !== receipt ? receipt : null}
            box={bubbleBox}
            className={stage ? 'relative h-[4.25rem] w-full shrink-0' : deal ? 'relative grid min-h-[4.25rem] w-full content-end items-end justify-items-center [@media(max-height:699px)]:min-w-0 [@media(max-height:699px)]:flex-1 [@media(max-height:699px)]:justify-items-start' : 'contents'}
          >
          <p data-rv-bubble className={bubbleBox}>
            {/* реплика сменяется на месте: новая сразу вместо старой и коротко проявляется. Раньше старая уходила через
                AnimatePresence и на миг стояла вместе с новой — в пузыре было две реплики сразу (скриншот владельца 17.11) */}
            {/* «Вернуть» — той же строкой, что и слова: отдельной она была бы третьей */}
            <BubbleLine text={line} still={!!reducedMotion} inline={!!dropped && !help} />
            {dropped && !help && (
              <button type="button" onClick={undoDrop} className="press -my-2.5 ml-2 inline-flex min-h-11 items-center px-1 font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Вернуть
              </button>
            )}
          </p>
          </BubbleRoom>
          {/* обёртка — для прыжка-праздника после разбивки (сам кот — общий компонент, его не трогаем). Между Домом и Фокусом
              кот перелетает (vt-cat) */}
          <div
            ref={catRef}
            className={`vt-cat relative shrink-0 ${
              stage
                ? `${CAT_STAGE} z-10 -mb-[14px] -mt-10`
                : deal
                  ? `${tall ? 'size-[clamp(80px,calc((var(--cat-vh)_-_670px)*1.05),176px)]' : 'size-[clamp(67px,calc((var(--cat-vh)_-_628px)*1.05),176px)] [@media(max-height:699px)]:size-[67px]'} -mt-3 [@media(max-height:699px)]:mt-0`
                  : // выбор шага: кот +10 % и ещё +5 % (владелец 22.11); пузырь — на 16 px выше ушей при любом размере кота (уши — на 0,32
                    // высоты холста; отступ от высоты экрана в мини-аппе клал пузырь на уши — скриншот владельца 22.11)
                    '[--fcat:clamp(162px,calc((var(--cat-vh)_-_536px)*1.155),305px)] mb-4 mt-[calc(12px_-_var(--fcat)*0.32)]'
            }`}
          >
            {/* тень кота на выборе шага (владелец 17.11: «как у кота на полене», без земли): своя тень куклы чёрная и на ночном
                небе не видна — под лапами слабый лунный отсвет, на нём тень читается. Только на выборе шага: в «деле» кот мал */}
            {!deal && !stage && <span aria-hidden="true" className="focus-cat-glow" />}
            {/* в «деле» тело кота — крупное (размер «ожидания») и уменьшено масштабом до места кота (cat-fit) */}
            <div ref={catBodyRef} className={deal && !stage ? 'cat-fit absolute left-0 top-0 origin-top-left' : deal ? 'absolute left-0 top-0 origin-top-left' : ''}>
              <FocusCat
                expression={leaving ? 'happy' : cheer ? 'excited' : 'calm'}
                action={leaving ? 'wave' : cheer ? 'celebrate' : busy || reveal ? 'think' : 'idle'}
                // на удар кот смотрит, не моргая: моргание на кульминации выглядело как «кот потемнел» (17.11)
                awake={!!reveal}
                label={companionName ?? 'Напарник'}
                // размер — от высоты экрана, чтобы старт всегда был над меню
                className={deal ? CAT_STAGE : 'size-[var(--fcat)]'}
              />
            </div>
          </div>
          {/* «ожидание»: кот сидит на полене — лапы на коре, тень кота на коре (владелец 17.11). Полено — под котом и во время
              сцены (сцена кладёт своё полено в это же место, а не поверх страницы). Пока кот разламывает, полено покачивается */}
          {stage && (
            <>
              <div ref={slotRef} data-rv-slot className="relative h-[4.25rem] w-full shrink-0">
                {/* дело словами человека: шрифт резьбы и текст полена; на экране не видно */}
                <p ref={sourceRef} data-rv-source aria-hidden="true" className="pointer-events-none invisible absolute inset-x-4 top-3.5 text-pretty text-[1.15rem] font-bold leading-snug">
                  {reveal ? reveal.task : task}
                </p>
                {/* полено ждёт и пока дробление идёт, и пока сцена ждёт шрифтов табличек; сцена кладёт своё полено поверх и
                    прячет это */}
                {(waiting || (!!reveal && !split)) && <WaitLog text={reveal ? reveal.task : task} />}
              </div>
            </>
          )}
        </div>
        {/* листы появляются в разметке (и в сети) только после первого открытия */}
        {sheetsUsed.templates && <TemplatesSheet open={templatesOpen} onClose={() => setTemplatesOpen(false)} onPick={applyTemplate} />}
        {dialUsed && (
          <TimeDialSheet
            open={dialOpen}
            minutes={minutes}
            onClose={() => setDialOpen(false)}
            onPick={(m) => {
              setMinutes(m)
              saveOwnTime(task, m)
              if (dial) ownMinutes.current = m
              setDurationTouched(true)
              setDialOpen(false)
            }}
          />
        )}
        {/* блок дела прижат к низу: кнопка старта стоит пиксель в пиксель там же, где на обычном экране Фокуса */}
        {help ? (
          <div className="mt-auto">
            <CareHelp calls={help.calls} onBack={closeHelp} />
          </div>
        ) : (
        <div className={stage || !deal ? 'mt-auto flex flex-col gap-4' : 'flex min-h-0 flex-1 flex-col gap-4 pt-3'}>
          {stage ? null : deal ? (
            // Этап 1 (research/24 C): один шаг крупно и уже выбран, ещё два — мельче, остальные свёрнуты. Полный список
            // с суммой минут делает дело «длиннее» (Kruger & Evans 2004); близкая подцель сильнее далёкой (Bandura & Schunk).
            // Пока шагов нет, на месте карточки ждёт полено, а места шагов заняты пустыми — ничего не сдвинется (17.11)
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              {/* подписи «первый шаг · дело» нет (владелец 17.11), значка настройки тоже (владелец 21.11: настройка в «Делах»);
                  в строке только карта штампов. Высота прежняя (28 px, как была со значком) — карточка и шаги не сдвигаются */}
              <div data-rv-labelrow className="flex min-h-7 items-center justify-between gap-2">
                {/* назад на первый экран Фокуса (владелец 21.11): разбивка — шаг вглубь вкладки, круглая кнопка со стрелкой слева сверху (вариант Б
                    владельца, как в Airbnb и Instagram): заметна на тёмном небе, ровная цель касания. Пока дело дробится, стрелки нет — уходить некуда, первый экран и так под ним */}
                {brokenSteps && !busy ? (
                  <button
                    type="button"
                    onClick={goBackFromPlan}
                    aria-label="Назад к выбору шага"
                    className="press -my-1.5 grid size-10 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronLeft className="size-[22px]" strokeWidth={2.4} aria-hidden="true" />
                  </button>
                ) : (
                  <span aria-hidden="true" />
                )}
                {/* карта штампов (подаренный прогресс, Nunes & Drèze): первый штамп — отпечаток лапы за разломанное дело (это
                    правда), второй — первый шаг, закрашен наполовину. Ширина постоянная — подпись слева не прыгает */}
                <span
                  role={brokenSteps ? 'img' : undefined}
                  aria-label={brokenSteps ? `1 из ${brokenSteps.length + 1} уже есть: дело разломано, первый шаг начат` : undefined}
                  className="flex w-[7.25rem] shrink-0 items-center justify-end gap-1"
                >
                  {brokenSteps &&
                    Array.from({ length: Math.min(brokenSteps.length + 1, 6) }, (_, i) => (
                      <span key={i} className={`relative grid size-4 place-items-center rounded-full ${i === 0 ? 'border border-[#0b0a0c] bg-[#4c4d52]' : 'border border-dashed border-white/25'}`}>
                        {i === 0 && <span data-rv-stamp className="rv-print block size-[11px]" />}
                        {i === 1 && <span className="absolute inset-0 rounded-full opacity-55" style={{ background: 'conic-gradient(var(--primary) 0 50%, transparent 50%)' }} />}
                      </span>
                    ))}
                </span>
              </div>
              {/* место карточки первого шага. Высота постоянная (заголовок до двух строк) — ничего не сдвигается */}
              <div className="relative h-[11.25rem]">
                {brokenSteps && (
              // карточка-записка (вариант 4, выбран владельцем 17.11): кремовая бумага с двойной строчкой, привязана к фону
              // петельками на углах, печать-звезда «×N» (сколько шагов вышло) держит правый верхний угол, лапки кота
              <div data-rv-card className="note-card relative flex h-[11.25rem] flex-col px-4 pb-3 pt-3.5 [@media(max-width:380px)]:px-3">
                {/* лапки и звёздочки слева — та же группа, опущена под шаг целиком (владелец 20.11, как в знакомстве) */}
                <NoteDeco steps={brokenSteps.length} follow room={40} />
                {/* подпись над шагом — как в знакомстве (владелец 20.11): чёрным жирным */}
                <p className="shrink-0 text-[18px] font-extrabold leading-6 text-[#1d140d]">{going ? 'Следующий шаг:' : 'Твой первый шаг:'}</p>
                {editing ? (
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commitEdit}
                    onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && commitEdit()}
                    aria-label="Шаг своими словами"
                    className="field field-compact"
                  />
                ) : (
                  // смена шага — причина и следствие видны: старый уходит вверх за 140 мс, новый приходит за 220 мс; одновременно
                  // (popLayout), а не по очереди — по очереди 140 мс карточка стояла без шага (16.11)
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.p
                      key={busy ? '…' : task}
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? { opacity: 0, transition: { duration: 0.1 } } : { opacity: 0, y: -6, transition: { duration: 0.14 } }}
                      transition={{ duration: reducedMotion ? 0.1 : 0.22, ease: [0.05, 0.7, 0.1, 1] }}
                      data-rv-step={busy ? undefined : ''}
                      ref={fitStep}
                      className="note-step shrink-0 text-pretty font-bold"
                    >
                      {busy ? 'Разламываю…' : <WoodWords text={task} />}
                    </motion.p>
                  </AnimatePresence>
                )}
                {/* ни оценки времени (20.11), ни метки «пока ждёшь» (21.11) у шагов в Фокусе нет — решения владельца */}
                {/* кнопки карточки — всегда в один ряд, прижаты к низу без верхнего отступа: при шаге в две строки отступ выталкивал
                    их за строчку записки (iPhone владельца, 17.11) */}
                <div className="mt-auto flex flex-nowrap gap-1.5 [@media(max-width:380px)]:gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const cur = commitEdit()
                      if (cur) void breakDown(true, energy, { target: cur.text, steps: cur.steps })
                    }}
                    className="note-btn note-btn-go gap-1.5"
                  >
                    <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{busy ? 'Дроблю…' : 'Ещё мельче'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(task)
                      setEditing(true)
                    }}
                    className="note-btn"
                  >
                    <span className="truncate">Своими словами</span>
                  </button>
                  {others.length > 0 && (
                    <button
                      type="button"
                      onClick={dropStep}
                      className="note-btn shrink-0"
                    >
                      <span className="truncate">Не то</span>
                    </button>
                  )}
                </div>
              </div>
                )}
              </div>
              {/* остальные шаги — все, списком под карточкой, без прокрутки (владелец 17.11: вместо «ещё N — ждут в Делах») */}
              {/* relative z-[1]: тень записки (16 px вниз) ложится ПОД таблички — иначе верхняя строка темнела после сцены (19.11) */}
              <div data-rv-list className="relative z-[1] -mx-1 min-h-0 flex-1 overflow-hidden px-1">
              {(fitRows ? others.slice(0, fitRows) : others).map((st, i) => (
                <motion.button
                  // одинаковые шаги в одном плане («Пауза» дважды) — разные строки: с одним ключом React терял одну и оставлял лишнюю
                  key={`${st.text}·${others.slice(0, i).filter((o) => o.text === st.text).length}`}
                  type="button"
                  data-step={st.text}
                  onClick={() => selectStep(st)}
                  // во время сцены строки стоят на месте без въезда: по ним сцена считает, куда сажать слова
                  initial={reducedMotion || reveal ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: reducedMotion ? 0 : 0.04 * Math.min(i, 5), ease: [0.05, 0.7, 0.1, 1] }}
                  className="press flex min-h-8 w-full shrink-0 items-center gap-2 rounded-xl px-3 py-[5px] text-left text-[13.5px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {/* номер шага в плане вместо точки (владелец 21.11): порядок и «сколько ещё» видны сразу, записка — шаг 1.
                      Цвет — кремовый, как записка (.step-num в globals.css, выбор владельца) */}
                  <span data-rv-bullet aria-hidden="true" className="step-num w-[1.15rem] shrink-0 text-right text-[13px] font-bold tabular-nums leading-none">
                    {(i < sel ? i : i + 1) + 1}
                  </span>
                  {/* без line-clamp: Safari режет им многоточием каждую табличку внутри строки («Сдела…», скриншот владельца 17.11).
                      Длинный шаг переносится на следующие строки табличек (до пяти): слово видно целиком или не видно совсем */}
                  <span data-rv-step className="block max-h-[110px] overflow-hidden font-semibold leading-[22px]">
                    <WoodWords text={st.text} />
                  </span>
                </motion.button>
              ))}
              </div>
            </div>
          ) : (
          <label className="flex flex-col gap-2">
            <input
              value={task}
              onChange={(e) => typeTask(e.target.value)}
              // вставленный список: поле в одну строку склеило бы его строки в одно дело
              onPaste={(e) => pasteInto(e, typeTask)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && task.trim()) pressStart()
              }}
              aria-label="Первый шаг"
              enterKeyHint="go"
              placeholder="Открыть файл презентации"
              className="field"
              autoCapitalize="sentences"
            />
          </label>
          )}

          {!deal && (
            <div className="flex flex-wrap gap-2">
              {/* «Раздробить» на экране всегда (владелец 16.11); дело, которое нечем разламывать, — просьба кота в пузыре */}
              {/* «Раздробить» и «Готовые шаги» — те же нажимные кнопки, что «Ещё мельче» и «Своими словами» в записке: цвет,
                  обводка, бортик, нажатие (владелец 17.11); размер прежний */}
              <button
                type="button"
                onClick={pressBreak}
                disabled={busy}
                className="note-btn note-btn-go focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring !px-4 !text-sm"
              >
                <span className="inline-flex items-center gap-2 py-2">
                  <Sparkles className="size-4 shrink-0" aria-hidden="true" />
                  {busy ? 'Дроблю…' : 'Раздробить'}
                </span>
              </button>
              {/* готовые разбивки бытовых дел: шаги без ожидания ИИ (lib/templates.ts) */}
              <button
                type="button"
                onClick={() => setTemplatesOpen(true)}
                className="note-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring !px-4 !text-sm"
              >
                <span className="inline-flex items-center gap-2 py-2">
                  <LayoutList className="size-4 shrink-0" aria-hidden="true" />
                  Готовые шаги
                </span>
              </button>
            </div>
          )}
          {breakError && !brokenSteps && !busy && (
            <div
              role="status"
              className="flex items-center gap-2 self-start rounded-full border border-white/10 bg-background/70 px-4 py-2 text-xs leading-relaxed text-muted-foreground"
            >
              Сейчас не вышло раздробить.
              <button
                type="button"
                onClick={pressBreak}
                className="press inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline"
              >
                Ещё раз
              </button>
            </div>
          )}
          {/* длительность: пока полено ждёт и колется — её нет на экране, но место занято; в конце проявляется на своём месте.
              Кнопка старта ниже видна всё время — неактивная, пиксель в пиксель там же (владелец 17.11) */}
          {/* в разбивке ряда длительности нет: время — кнопка рядом со стартом и круг в листе (владелец 21.11) */}
          {!deal && !dial && (
          <div ref={durRef} inert={staging} aria-hidden={staging || undefined} className={`flex flex-col gap-2 transition-opacity duration-300 ${staging ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
            <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              Длительность
            </span>
            <div className="flex gap-2">
              {durations.map((d) => (
                <div key={d} className="flex flex-1 flex-col items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (minutes !== d) hapticThreshold()
                      ownMinutes.current = d
                      setMinutes(d)
                      saveOwnTime('', d)
                      setDurationTouched(true)
                    }}
                    aria-pressed={minutes === d}
                    className={`w-full rounded-xl border px-2 py-3 text-sm font-semibold transition-colors ${
                      minutes === d
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'glass glass-solid text-muted-foreground transition-[filter] duration-150 hover:text-foreground hover:brightness-125'
                    }`}
                  >
                    {d} мин
                  </button>
                </div>
              ))}
            </div>
            {/* в деле подписи нет: длительность уже объяснена оценкой шага в карточке, а место нужно кнопке старта */}
            {!deal && <p className="text-center text-xs leading-relaxed text-muted-foreground">
              {minutes === 5
                ? '5 минут, чтобы просто начать. Часто этого хватает'
                : minutes === 15
                  ? '15 минут: короткий разгон, чтобы сдвинуться с места'
                  : minutes === 25
                    ? '25 минут: классический фокус-блок, не выматывает'
                    : '45 минут: для дела, в которое стоит погрузиться'}
            </p>}
          </div>
          )}
          <div className="flex gap-2">
            <motion.div className="min-w-0 flex-1" whileTap={reducedMotion ? undefined : { scale: 0.96 }}>
              <Button
                size="lg"
                onClick={pressStart}
                disabled={!task.trim() || busy || staging}
                className="h-14 w-full text-[17px]"
              >
                Начали. Я рядом
              </Button>
            </motion.div>
            {/* время первого шага: по умолчанию оценка шага из базы, тап — круг в листе (владелец 21.11). Пока полено
                колется, кнопка на месте, но неактивна — как старт: ничего не сдвигается */}
            {(deal || dial) && (
              <button
                type="button"
                onClick={() => setDialOpen(true)}
                disabled={busy || staging}
                aria-label={`Время на первый шаг: ${minutes} мин. Изменить`}
                className="press flex h-14 w-[6.25rem] shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/8 text-[17px] font-extrabold tabular-nums text-foreground shadow-[0_4px_0_rgba(0,0,0,0.35)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Timer className="size-4" strokeWidth={2.6} aria-hidden="true" />
                {minutes} мин
              </button>
            )}
          </div>
        </div>
        )}
      </div>
    )
  }

  if (sceneKey !== 'night' && (phase === 'starting' || phase === 'running')) {
    const view = {
      starting: phase === 'starting',
      onArrive: arrive,
      task,
      mm,
      ss,
      progress,
      endLabel,
      hideDigits,
      onToggleDigits: toggleDigits,
      sound,
      onSound: chooseSound,
      onScene: chooseScene,
      paused,
      onPause: togglePause,
      onPlusFive: plusFive,
      happy: !!cheering || backFromDrift || calling,
      calling,
      line,
      lineShown,
      thoughtOpen,
      onThoughtToggle: () => setThoughtOpen((v) => !v),
      thought,
      onThought: setThought,
      onThoughtSave: saveThought,
      timeUp,
      waiting,
      onGo: go,
      onDone: pressDone,
      settled,
      onPart: () => finish('part'),
      onLater: () => void later(),
    }
    return (
      <div data-vt-arrived="session" className="contents">
        {day ? <FocusDay scene={day} {...view} /> : <FocusCalm {...view} secondsLeft={secondsLeft} />}
      </div>
    )
  }

  if (phase === 'starting' || phase === 'running') {
    const starting = phase === 'starting'
    return (
      <>
        <RingBackdrop bg={ring} starting={starting} />
        {/* старт и сессия — один экран: пока кот едет (data-arriving), всё, кроме него (.sui), стоит на местах невидимым */}
        <div
          data-vt-arrived="session"
          data-arriving={starting ? '' : undefined}
          className="focus-ring-ui relative z-10 mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col items-center px-4 pt-[max(0.75rem,var(--sat))] pb-[max(0.375rem,var(--sab))]"
        >
          <h1 className="sr-only">{starting ? 'Напарник садится рядом' : 'Идёт фокус-сессия'}</h1>
          {/* Верхний ряд — как у таймера Tiimo: слева плашка звука, справа круглая кнопка вида (у нас — спрятать цифры) */}
          <div className="sui ring-top flex w-full items-center justify-between">
            <SoundChip value={sound} onChange={chooseSound} />
            <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setScenePicker(true)}
              aria-haspopup="dialog"
              aria-label={`Фон: ${ring.name}`}
              className="ring-chip press grid size-11 place-items-center rounded-full border border-white/10 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ImageIcon className="size-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleDigits}
              aria-pressed={hideDigits}
              aria-label={hideDigits ? 'Показать цифры' : 'Спрятать цифры'}
              className="ring-chip press grid size-11 place-items-center rounded-full border border-white/10 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {hideDigits ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
            </button>
            </div>
            <ScenePicker open={scenePicker} value={sceneKey} onClose={() => setScenePicker(false)} onPick={chooseScene} />
          </div>
          {/* Название дела — над кругом (Tiimo: «Laundry» над таймером; Focus Friend: строка над персонажем). Не больше
              двух строк, перенос по любому месту: вставленная ссылка иначе растягивала страницу */}
          <StepTitle text={task} className="ring-task mt-[clamp(0.25rem,2.5dvh,1.5rem)]">
            {`«${task}»`}
          </StepTitle>
          {/* Круг с котом. Дуга показывает ОСТАВШЕЕСЯ время и тает по часовой стрелке от 12 часов (Tiimo: сиреневая дуга
              убывает, на её конце искра). Видимое, убывающее количество времени — приём Time Timer при слепоте ко времени.
              Трек и дуга — два отдельных <svg>: свечение — фильтр на целом <svg> дуги, его применяет видеокарта (14.11);
              искра — HTML-обёртка, которая поворачивается вместе со временем (transform, без перерисовки). */}
          {/* зазоры вокруг кольца сжимаются первыми: название в две строки иначе выталкивало «Сделаю позже» за экран (29.12) */}
          <div aria-hidden="true" className="min-h-4 shrink basis-[clamp(1.25rem,5dvh,4.5rem)] [@media(max-height:600px)]:basis-5" />
          <div className="focus-ring-wrap relative flex shrink-0 items-center justify-center">
            <svg className="sui pointer-events-none absolute -left-4 -top-4 size-[calc(100%+2rem)]" viewBox="0 0 156 156" aria-hidden="true">
              <circle cx="78" cy="78" r="72" fill="none" stroke="color-mix(in oklab, var(--foreground) 14%, transparent)" strokeWidth="6.5" />
            </svg>
            {!timeUp && <RingArc progress={progress} total={total} still={!!reducedMotion} />}
            {!timeUp && !waiting && progress < 0.995 && (
              <div
                className="sui focus-ring-head"
                aria-hidden="true"
                style={{ transform: `rotate(${progress * 360}deg)`, transition: reducedMotion ? 'none' : 'transform 1s linear' }}
              >
                <span />
              </div>
            )}
            {/* Кот в своём квадрате стоит низко — подъём уравнивает зазоры до кольца (замер ringgap.mjs, 11.11) */}
            <div className="-translate-y-[12%]">
              {/* кот сидит на месте и только дышит (дыхание — в самой кукле): обёртка не качается (владелец 22.11) */}
              <FocusCat
                expression={paused && !calling ? 'sleepy' : calling || starting || cheering || backFromDrift ? 'happy' : 'focused'}
                action={starting ? 'wave' : 'idle'}
                // «работаем вместе» (владелец 22.11): кот всегда за ноутбуком и печатает; на паузе дремлет
                activity={starting || paused || cheering || backFromDrift ? 'none' : 'laptop'}
                label={starting ? 'Напарник садится рядом' : 'Напарник работает рядом'}
                onArrive={arrive}
                className="size-[var(--focus-cat)]"
              />
            </div>
          </div>
          <div aria-hidden="true" className="min-h-4 shrink basis-[clamp(1rem,3dvh,2rem)]" />
          {hideDigits ? (
            <p className="ring-time sui flex items-center font-sans text-lg text-muted-foreground">
              <EmphasisText text={waiting ? 'Время пока стоит' : timeUp ? 'Время вышло' : paused ? 'пауза' : 'время идёт, я *слежу*'} />
            </p>
          ) : (
            // без aria-live: role="timer" по умолчанию молчит, иначе скринридер объявлял бы каждую секунду
            <div className="ring-time sui flex flex-col items-center">
              <div role="timer" className="ring-digits">
                <OutlinedTime text={`${mm}:${ss}`} />
              </div>
              {/* время окончания словами: при слепоте ко времени «к 19:40» понятнее, чем «осталось 12:31» */}
              {/* шрифт и цвет — как подпись «Какое дело сейчас висит?» на Доме (владелец 19.11) */}
              <p className="mt-1.5 h-[18px] text-[16px] font-extrabold leading-[18px] text-[oklch(0.93_0.04_90)]">
                {waiting ? 'Время пока стоит' : timeUp ? 'Время вышло' : paused ? 'На паузе' : endLabel ? `Закончишь к ${endLabel}` : ''}
              </p>
            </div>
          )}
          {/* Под цифрами — как у Tiimo: «+5» и пауза рядом с временем, всегда на месте (в прототипе «+5» появлялась только
              в последние 5 минут — у источника она есть всю сессию: продлить хочется в любой момент, когда пошло).
              Третья — «мысль»: отвлёкся — записал, таймер идёт. Подписи под значками: значок без слова пришлось бы угадывать */}
          {!timeUp && !waiting && <div className="sui mt-2 flex items-start justify-center gap-5">
            <RoundControl label="+5 мин" onClick={plusFive} ariaLabel="Добавить пять минут">
              <span className="font-mono text-[15px] font-bold">+5</span>
            </RoundControl>
            <RoundControl
              label={paused ? 'Продолжить' : 'Сделать паузу'}
              onClick={togglePause}
              active={paused}
              big
              ariaLabel={paused ? 'Продолжить' : 'Сделать паузу'}
            >
              {paused ? <Play className="size-6 fill-current" aria-hidden="true" /> : <Pause className="size-6 fill-current" aria-hidden="true" />}
            </RoundControl>
            <RoundControl label="мысль" onClick={() => setThoughtOpen((v) => !v)} active={thoughtOpen} ariaLabel="Отвлёкся: записать мысль на потом">
              <NotebookPen className="size-[19px]" aria-hidden="true" />
            </RoundControl>
          </div>}
          <div className={`sui mt-2 flex w-full shrink basis-[52px] items-center justify-center ${thoughtOpen || timeUp || waiting || paused ? '' : '[@media(max-height:600px)]:hidden'}`}>
            {thoughtOpen ? (
              // «Отвлёкся»: мысль не держим в голове и не бросаем дело — кладём в записку, таймер идёт
              <form
                className="glass flex w-full max-w-80 items-center gap-2 rounded-2xl p-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  saveThought()
                }}
              >
                <label className="sr-only" htmlFor="thought">
                  Что пришло в голову? Положу в Дела, вернёшься потом
                </label>
                <input
                  id="thought"
                  autoFocus
                  value={thought}
                  onChange={(e) => setThought(e.target.value)}
                  placeholder="Что пришло в голову?"
                  className="field field-compact flex-1"
                  enterKeyHint="done"
                  autoCapitalize="sentences"
                />
                <button type="submit" disabled={!thought.trim()} className="btn-press h-12 shrink-0 rounded-[14px] bg-primary px-4 text-[15px] font-bold text-primary-foreground disabled:opacity-50">
                  В Дела
                </button>
              </form>
            ) : (
              // Реплика кота — ответ на событие (старт, четверть пути, возврат, пауза), а не постоянная табличка: через
              // 4 секунды она тает (владелец 26.12), место под неё остаётся — ничего не прыгает (контингентность, CLAUDE.md §3)
              <p className="day-paper day-line ring-line" data-on={lineShown ? '' : undefined} aria-hidden={!lineShown}>
                <EmphasisText text={line} />
              </p>
            )}
          </div>
          {/* Одна главная кнопка (Focus Friend: на экране фокуса одна «STOP FOCUSING»). У нас она не «бросить», а «сделал»:
              выйти раньше — тоже победа, наказаний нет. Раньше здесь были две кнопки рядом, «Сделал» и «Закончить раньше» */}
          <div className="sui mt-auto w-full">
            <SessionAnswers timeUp={timeUp} onPart={() => void finish('part')} onLater={() => void later()}>
              <button
                type="button"
                onClick={waiting ? go : pressDone}
                aria-disabled={(!waiting && !settled) || undefined}
                onTouchStart={() => {}}
                className="btn-chunky block w-full select-none rounded-[16px] outline-none"
              >
                <span className="btn-face flex h-[56px] items-center justify-center rounded-[16px] bg-primary px-6 text-[18px] font-bold tracking-[-0.01em] text-primary-foreground">
                  {waiting ? 'Поехали' : 'Сделал'}
                </span>
              </button>
            </SessionAnswers>
          </div>
        </div>
      </>
    )
  }

  if (phase === 'break') {
    const bm = String(Math.floor(breakLeft / 60)).padStart(2, '0')
    const bs = String(breakLeft % 60).padStart(2, '0')
    return (
      // кот и время — по центру свободного места, кнопки прижаты к низу над меню: в зоне большого пальца (Hoober)
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center gap-5 px-4 pb-[calc(5.5rem+var(--sab))] pt-[max(2rem,var(--sat))]">
        <h1 className="sr-only">Перерыв</h1>
        <div className="flex flex-1 flex-col items-center justify-center gap-5">
        <MascotSvg expression={breakLeft > 0 ? 'sleepy' : 'happy'} label={breakLeft > 0 ? 'Напарник отдыхает' : 'Напарник зовёт дальше'} size={160} />
        <div className="text-center">
          <p className="text-4xl font-bold tabular-nums">{breakLeft > 0 ? `${bm}:${bs}` : 'Отдохнули'}</p>
          <p className="mt-1 text-[0.95rem] text-muted-foreground">
            {breakLeft > 0 ? 'Встань, попей воды, посмотри в окно. Я подремлю.' : 'Продолжим? Можно и не продолжать.'}
          </p>
        </div>
        </div>
        <div className="flex w-full flex-col gap-2">
          <Button
            size="lg"
            className="h-auto min-h-14 py-3 text-[17px] text-balance whitespace-normal"
            onClick={() => goNext()}
          >
            {nextUp.step ? `${nextUp.wait ? 'Когда дождёшься' : 'Продолжим'}: «${trimLabel(nextUp.step, 40)}»${nextUp.split ? '' : `\u00a0·\u00a0${nextUp.minutes}\u00a0мин`}` : 'Продолжим'}
          </Button>
          {closed ? (
            // перерыв после закрытого дела: договариваться о следующем разе не о чем, и праздник второй раз не играет
            <Button render={<TabLink href="/app" onClick={() => saveNextUp(null)} />} nativeButton={false} variant="ghost" className="h-11 text-muted-foreground">
              На сегодня всё
            </Button>
          ) : (
            <Button
              variant="ghost"
              className="h-11 text-muted-foreground"
              onClick={() => {
                setGrownElement(null)
                setRestRevealed(true)
                setPhase('done')
                endDay()
              }}
            >
              На сегодня всё
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (phase === 'later')
    return (
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 pb-6 pt-[max(1rem,var(--sat))]">
        <MascotSvg expression="happy" label="Напарник рядом" size={96} />
        <div className="flex flex-col gap-2 text-center">
          <h1 className="text-2xl font-bold">Отложили.</h1>
          <p className="text-balance font-sans text-[0.95rem] leading-relaxed text-muted-foreground">
            <EmphasisText
              text={`${worked ? `${worked} ${plural(worked, 'минута', 'минуты', 'минут')} работы уже есть, я это *помню*. ` : ''}${waits ? 'Шаг ждёт тебя в *Делах*. ' : ''}Вернёшься, когда захочешь.`}
            />
          </p>
        </div>
        {waits && (
          <TabLink href="/app/deals" className="deal-card press flex w-full items-center gap-3 rounded-[20px] p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="line-clamp-3 min-w-0 flex-1 text-[16px] font-bold leading-snug [overflow-wrap:anywhere]">{task}</span>
            <span className="shrink-0 font-mono text-[11px] uppercase tracking-widest text-muted-foreground">ждёт</span>
          </TabLink>
        )}
        <div className="mt-1 flex w-full flex-col gap-2.5">
          <button
            type="button"
            onClick={() => goNext()}
            onTouchStart={() => {}}
            className="btn-chunky block w-full select-none rounded-[16px] text-left outline-none"
          >
            {nextUp.step ? (
              <NextFace title={nextTitle(nextUp)} step={nextUp.step} />
            ) : (
              <span className="btn-face flex h-[56px] items-center justify-center rounded-[16px] bg-primary px-6 text-[17px] font-bold text-primary-foreground">Взять другой шаг</span>
            )}
          </button>
          <TabLink href="/app" className="glass glass-interactive press flex h-12 items-center justify-center rounded-2xl text-sm font-semibold">
            На сегодня всё
          </TabLink>
        </div>
      </div>
    )

  // ответили «Тяжело» — кот и правда предлагает разломать, а не тот же шаг (№63); что попросили посреди сессии — не трогаем
  const canSplit = !!nextUp.step && !nextUp.wait && nextUp.kind !== 'wanted'
  const finer = canSplit && howWas === 'Тяжело'
  const nextPlan = { task: nextUp.queueTask ?? task, firstStep: nextUp.step ?? task }
  if (closed)
    return (
      <DealClosed title={closed.title} steps={closed.steps} onReady={() => setRestRevealed(true)}>
        <button type="button" onClick={() => goNext()} onTouchStart={() => {}} className="btn-chunky block w-full select-none rounded-[16px] text-left outline-none">
          {nextUp.step ? (
            <NextFace title={nextTitle(nextUp)} step={nextUp.step} later={!!nextUp.wait} />
          ) : (
            <span className="btn-face flex h-[56px] items-center justify-center rounded-[16px] bg-primary px-6 text-[17px] font-bold text-primary-foreground">Взять новое дело</span>
          )}
        </button>
        <div className="flex gap-2">
          <button type="button" onClick={takeBreak} className="glass glass-interactive press h-12 flex-1 rounded-2xl text-sm font-semibold">
            Перерыв 5 минут
          </button>
          {/* договариваться о следующем разе не о чем: дело закрыто */}
          <TabLink href="/app" onClick={() => saveNextUp(null)} className="glass glass-interactive press flex h-12 flex-1 items-center justify-center rounded-2xl text-sm font-semibold">
            На сегодня всё
          </TabLink>
        </div>
      </DealClosed>
    )
  return (
    <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-2 px-4 pb-3 pt-[max(0.75rem,var(--sat))]">
      <MascotSvg expression="excited" action="celebrate" label="Напарник радуется" size={72} className="size-[clamp(52px,calc((100dvh-var(--sat))*0.2-78px),72px)]" />
      <div className="flex flex-col gap-2 text-center">
        <h1 className="text-2xl font-bold">
          {firstEver ? 'Первое дело сдвинуто.' : unfinished ? 'Начало положено.' : 'Сделано.'}
        </h1>
        <p className="font-sans text-[0.95rem] leading-relaxed text-muted-foreground">
          <EmphasisText
            text={
              firstEver
                ? `Начало положено: «${trimLabel(task, 40)}». А начать и есть самое трудное. Смотри, что выросло.`
                : (doneVoice ?? fallbackVoice[unfinished ? 'early-exit' : 'done'])
            }
          />
        </p>
      </div>

      {/* Пик дофамина — находка прорастает НА настоящем острове, не на карточке поверх него.
          RevealIsland сам ведёт хореографию предвкушение → прорастание → (для rare) золотое
          цветение и зовёт onRevealed, когда пора показывать план/кнопки ниже. */}
      {grownElement && (
        <motion.div
          className="w-full"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            reducedMotion ? { duration: 0.3 } : { duration: 0.5, ease: 'easeOut' }
          }
        >
          {/* Пока находка прорастает, карточка не кликается: второй тап по «Закончить раньше» приходился ровно на
              неё (она встаёт на место кнопки) и уводил в Мир мимо самого пика награды */}
          <TabLink
            href="/app/world"
            aria-disabled={!restRevealed}
            tabIndex={restRevealed ? undefined : -1}
            style={{ pointerEvents: restRevealed ? undefined : 'none' }}
            className="group glass glass-interactive press flex w-full flex-col items-center overflow-hidden rounded-2xl px-3 pb-3.5 pt-1 text-center"
          >
            <RevealIsland
              landmarksUnlocked={grownElement.landmarksUnlocked}
              finds={grownElement.finds}
              newItem={grownElement.newItem}
              rarity={grownElement.rarity}
              onRevealed={() => setRestRevealed(true)}
            />
            <span
              className={`font-mono text-[10px] uppercase tracking-widest ${
                grownElement.rarity === 'rare' ? 'text-reward' : 'text-primary'
              }`}
            >
              {grownElement.rarity === 'landmark'
                ? 'на острове появилось'
                : RARITY_LABEL[grownElement.rarity]}
            </span>
            <span className="text-balance text-xl font-bold">{grownElement.name}</span>
            <span className="sr-only">Смотреть остров целиком</span>
          </TabLink>
        </motion.div>
      )}

      {/* План и кнопки появляются после того, как находка отыграла свой момент */}
      <motion.div
        className="flex w-full flex-col items-center gap-2.5"
        initial={false}
        animate={{ opacity: restRevealed ? 1 : 0, y: restRevealed ? 0 : 12 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        style={{ pointerEvents: restRevealed ? 'auto' : 'none' }}
        aria-hidden={!restRevealed}
      >
      {firstEver ? (
        // Первая победа: один ясный следующий шаг вместо меню из четырёх.
        // План на завтра и остальное — уже с Дома, после пика, не вместо него
        <div className="flex w-full flex-col gap-2">
          <Link
            href={
              fromTest
                ? withAttribution(testNext, typeof window === 'undefined' ? '' : window.location.search)
                : fromOnb
                  ? withAttribution(onbNext, typeof window === 'undefined' ? '' : window.location.search)
                  : '/app'
            }
            onTouchStart={() => {}}
            className="btn-chunky block w-full select-none rounded-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span className="btn-face flex h-[52px] items-center justify-center rounded-[16px] bg-primary px-6 text-[17px] font-bold tracking-[-0.01em] text-primary-foreground">
              {fromTest || fromOnb ? 'Дальше' : 'Дальше, ко мне домой'}
            </span>
          </Link>
          <Button
            variant="ghost"
            className="h-11 text-muted-foreground"
            onClick={() => {
              freshSetup(nextUp.step ?? task)
              // первая сессия была двухминутной (FIRST_MINUTES) — «подольше» значит обычные 25, не те же 2
              setMinutes(25)
              setFirstEver(false)
            }}
          >
            Хочу ещё, посидим подольше
          </Button>
        </div>
      ) : (
      <>
      {/* Три карточки итога (Shimmer: Win / Action / Insight) — сразу после находки, до кнопок: сначала «что вышло»,
          потом «что дальше». Третью человек заполняет одним тапом, можно не отвечать */}
      {restRevealed && !dayDone && <WinCards win={task} unfinished={unfinished} minutes={worked} next={nextUp.wait ?? nextUp.step} howWas={howWas} onHowWas={answerHowWas} finer={canSplit} />}
      {/* Этап 1 (research/24 C/A): «Как было?» по желанию, потом три пути — следующий шаг сразу с тем же котом /
          перерыв 5 минут / «на сегодня всё» + «когда следующий раз?». Раньше здесь были «план на завтра» и «ещё одна» */}
      {!dayDone ? (
        <div className="flex w-full flex-col gap-2">
          <button
            type="button"
            onClick={() => goNext(finer)}
            onTouchStart={() => {}}
            className="btn-chunky block w-full select-none rounded-[16px] text-left outline-none"
          >
            {/* время шага — на самой кнопке: следующий начинается сразу, и раньше человек узнавал минуты уже внутри (№4) */}
            <NextFace title={finer ? 'Разломать мельче' : nextTitle(nextUp)} step={nextUp.step} later={!!nextUp.wait} />
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={takeBreak}
              className="glass glass-interactive press h-12 flex-1 rounded-2xl text-sm font-semibold"
            >
              Перерыв 5 минут
            </button>
            <button
              type="button"
              onClick={endDay}
              className="glass glass-interactive press h-12 flex-1 rounded-2xl text-sm font-semibold"
            >
              На сегодня всё
            </button>
          </div>
        </div>
      ) : !nextTime ? (
        <div className="glass flex w-full flex-col gap-3 rounded-2xl p-4">
          <p className="text-center text-sm font-semibold">Когда следующий раз?</p>
          <div className="flex flex-wrap justify-center gap-2">
            {times.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setNextTime(t)
                  if (t !== 'Пока не знаю')
                    void savePlan({ ...nextPlan, startTime: t, forDate: nextTimeDay(t) })
                }}
                className="press h-11 rounded-full border border-white/10 px-3.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex w-full flex-col gap-3">
          <div className="glass flex w-full flex-col gap-1 rounded-2xl p-4 text-center">
            <p className="text-sm font-semibold">
              {nextTime === 'Пока не знаю' ? 'Хорошо. Шаг подождёт в Делах.' : `Договорились: ${nextTime.toLowerCase()}.`}
            </p>
            {nextUp.step && <p className="text-sm text-muted-foreground">«{trimLabel(nextUp.step, 60)}» ждёт в Делах. Ничего не сгорит.</p>}
            {/* Уйти с назначенным временем (Shimmer: человек уходит с первой встречи с уже записанной следующей).
                Настоящее напоминание у нас двух видов: Telegram, если связан, и файл календаря на завтра */}
            {nextTime.startsWith('Завтра') && (
              <button
                type="button"
                onClick={() => void calendar().then((m) => m.downloadIcs(nextTime.toLowerCase(), nextTime === 'Завтра утром' ? '09:00' : '19:00', nextUp.step ?? task))}
                className="press mx-auto mt-2 inline-flex h-11 items-center rounded-full border border-white/10 px-4 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Добавить в календарь
              </button>
            )}
            {nextTime !== 'Пока не знаю' && (
              <div className="flex justify-center">
                <TgRemind plan={{ ...nextPlan, startTime: nextTime, forDate: nextTimeDay(nextTime) }} current />
              </div>
            )}
          </div>
          <Button render={<TabLink href="/app" />} nativeButton={false} variant="ghost" className="h-11 text-muted-foreground">
            На Дом
          </Button>
        </div>
      )}
      </>
      )}
      </motion.div>
    </div>
  )
}


/** слова на главной кнопке после сессии: что будет и сколько это займёт */
function nextTitle(n: NextUpView): string {
  if (!n.step) return 'Ещё одна сессия'
  if (n.split) return 'Разломать другое дело'
  return `${n.kind === 'same' ? 'Продолжить' : n.kind === 'wanted' ? 'Теперь другое дело' : n.wait ? 'Когда дождёшься' : 'Следующий шаг'} · ${n.minutes} мин`
}
function NextFace({ title, step, later = false }: { title: string; step: string | null; later?: boolean }) {
  return (
    <span className="btn-face flex min-h-[56px] flex-col justify-center rounded-[16px] bg-primary px-5 py-2 text-primary-foreground">
      <span className="text-[16px] font-bold">{title}</span>
      {step && <span className="line-clamp-1 text-[13px] opacity-80">«{trimLabel(step, 60)}»{later ? '' : ' · кот остаётся рядом'}</span>}
    </span>
  )
}

/** Круглая кнопка под цифрами таймера с подписью (у Tiimo — «+5» и пауза под временем) */
function RoundControl({
  label,
  ariaLabel,
  onClick,
  children,
  big = false,
  active = false,
}: {
  label: string
  ariaLabel: string
  onClick: () => void
  children: React.ReactNode
  big?: boolean
  active?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="press group flex w-16 flex-col items-center gap-1 focus-visible:outline-none"
    >
      <span
        className={`grid place-items-center rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-ring ${
          big ? 'size-14' : 'round-coin mb-1 mt-1 size-12'
        } ${
          active
            ? 'bg-primary text-primary-foreground'
            : big
              ? 'bg-[oklch(0.97_0.005_100)] text-[oklch(0.2_0.02_130)] shadow-[0_3px_0_oklch(0.7_0.01_100)]'
              : 'text-foreground/90'
        }`}
      >
        {children}
      </span>
      <span className="ring-label font-mono text-[10px] whitespace-nowrap uppercase tracking-widest text-muted-foreground">{label}</span>
    </button>
  )
}
