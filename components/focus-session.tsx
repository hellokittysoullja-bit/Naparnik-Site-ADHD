'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { useFirstFrameReady } from '@/lib/first-frame'
import { clearFocusPlan, readFocusPlan, saveFocusPlan } from '@/lib/focus-plan'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { MascotDoll as MascotSvg } from '@/components/mascot-doll'
import { EmphasisText } from '@/components/emphasis-text'
import { RevealIsland, type RevealNewItem } from '@/components/reveal-island'
import { ChevronLeft, Eye, EyeOff, Image as ImageIcon, LayoutList, NotebookPen, Pause, Play, Sparkles, Timer } from 'lucide-react'
import dynamic from 'next/dynamic'
import { SoundChip, type SoundChoice } from '@/components/sound-chip'
import { CALM_CAT, FocusCalm } from '@/components/focus-calm'
import { FLIGHT_MS, FocusCat, FocusCatStage, useFocusCat } from '@/components/focus-cat'
import { FocusDay, preloadScene, RingBackdrop, ScenePicker, SessionAnswers, OutlinedTime } from '@/components/focus-day'
import { dayScene, GARLAND, readFocusScene, saveFocusScene, sceneSrc, type FocusSceneKey } from '@/lib/focus-scenes'
import { currentRing, ringSrc, takeRing, upcomingRing } from '@/lib/ring-bg'
import type { Fineness } from '@/components/breakdown-prefs'
import type { Template } from '@/lib/templates'

// Листы, карточки итога и напоминание нужны не всем и не сразу: грузятся отдельно, когда до них дошло дело.
// Иначе первый пакет кода Фокуса вырастал на 16 КБ и выходил за предел (e2e/bundle-budget.spec.ts)
const TemplatesSheet = dynamic(() => import('@/components/templates-sheet').then((m) => m.TemplatesSheet), { ssr: false })
const WinCards = dynamic(() => import('@/components/win-cards').then((m) => m.WinCards), { ssr: false })
const TimeDialSheet = dynamic(() => import('@/components/time-dial-sheet').then((m) => m.TimeDialSheet), { ssr: false })
const TgRemind = dynamic(() => import('@/components/tg-remind').then((m) => m.TgRemind), { ssr: false })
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
  getActiveSession,
  peekActiveSession,
  sessionElapsed,
  getFinds,
  getPlan,
  getStarts,
  getStepQueue,
  markSkillsShown,
  peekCompanionName,
  peekMemoryContext,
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
import { BREAK_TOO_SHORT, BREAK_UNCLEAR, breakable } from '@/lib/break-task'
import {
  drawFind,
  elementNameForStartNumber,
  ISLAND_POOL,
  LANDMARK_COUNT,
  RARITY_LABEL,
  type Rarity,
} from '@/lib/island-elements'
import { playPauseCall, playStartSigh } from '@/lib/reward-sound'
import { startAmbient, stopAmbient, wakeAmbient } from '@/lib/ambient'
import { hapticDone, hapticReaction, hapticReward, hapticStart, hapticThreshold } from '@/lib/haptics'
import { celebrateCat, nextBreakCount, playLogReveal, preloadReveal, wordCount } from '@/components/break-reveal/log-reveal'
import { NoteDeco, WaitLog, WoodWords } from '@/components/break-reveal/note-parts'
import { trimLabel } from '@/lib/utils'
import { FIRST_MINUTES } from '@/lib/onboarding'
import { trackEvent } from '@/lib/events'
import { withAttribution } from '@/lib/visitor'
import { keepAwake } from '@/lib/keep-awake'
import { addCard, addThought, dealIdOf, keepStep, markStepDone, nextAfter, updateCard, upsertDeal } from '@/lib/deals'

// 5 минут — «просто начать» (этап 1, research/24 C: слепота ко времени, порог старта); оценка шага сама выбирает длительность
const durations = [5, 15, 25, 45]
const pickDuration = (m: number) => (m <= 5 ? 5 : m <= 15 ? 15 : m <= 25 ? 25 : 45)
type BStep = { text: string; minutes?: number; wait?: boolean }
// Вопроса «Сколько сил сейчас?» перед дроблением больше нет (16.11, владелец): кнопка обещает шаг, а давала вопрос и
// лишнее нажатие на каждом заходе. Силы знаем из знакомства («Нет сил даже начать»), размер шагов — из настройки,
// мельче — одной кнопкой после результата (lib/break-task.ts)
type Energy = 'low'
const SOUND_KEY = 'naparnik:sound'
const HOW_WAS_KEY = 'naparnik:howWas'
const endClock = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })

// Русская плюрализация «N ненайденных находок»: без неё тизер на малых
// остатках («ещё 2 ненайденных находок») читается машинным — ровно в момент,
// когда коллекция почти собрана и каждый знак внимания на счету
function pluralFinds(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'ненайденная находка'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14))
    return 'ненайденные находки'
  return 'ненайденных находок'
}

// Готовые шаги: пустое поле для СДВГ — стена. Нажал чип — поехали.

/** «Две минуты есть. Как шаг?» — вопрос кота, когда время вышло (владелец 29.12) */
const MINUTES_IN_WORDS: Record<number, string> = { 1: 'Одна', 2: 'Две', 3: 'Три', 4: 'Четыре', 5: 'Пять', 10: 'Десять', 15: 'Пятнадцать' }
function timeUpLine(m: number): string {
  const [d, h] = [m % 10, m % 100]
  const word = d === 1 && h !== 11 ? 'минута' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'минуты' : 'минут'
  return `${MINUTES_IN_WORDS[m] ?? m} ${word} есть. *Как шаг?*`
}

/** Шаг до 5 минут включительно — время стоит, пока человек не нажмёт «Поехали» (владелец 29.12): в коротком шаге каждая
 *  секунда на счету, а пока устраиваешься, она утекала */
const WAIT_UP_TO = 5
const WAIT_LINE = 'Устройся. Я жду, *не тороплю*.'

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
  if (prefilledStep) return 'Шаг уже выбран. Просто *жми* — я рядом.'
  if (priorSessions === 0) {
    return 'Что делаем? Назови *первый шаг* — не всю задачу.'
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

/** Память для разовых задач Фокуса: тот же снимок, что уходит с чатом, без внутренних id устройства */
function memoryForTask() {
  return { ...peekMemoryContext(), factIds: undefined, skillIds: undefined }
}

async function fetchVoice(moment: Moment, task: string): Promise<string> {
  try {
    const res = await fetch('/api/session-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moment, task, memory: memoryForTask() }),
    })
    if (!res.ok) return fallbackVoice[moment]
    const data = (await res.json()) as { text: string | null }
    return data.text || fallbackVoice[moment]
  } catch {
    return fallbackVoice[moment]
  }
}

type Phase = 'setup' | 'starting' | 'running' | 'done' | 'later' | 'break'

const AUTO_START_KEY = 'naparnik:autoStart'
/** Первый шаг — «крошечный и конкретный»: 120 знаков хватает с запасом, а экран сессии не уезжает вбок */
const STEP_MAX = 120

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
const PAUSE_BACK = 'Я тут. *Продолжим* с того же места?'
const PAUSE_REMIND_MS = 10 * 60_000

export function FocusSession() {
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
  const searchParams = useSearchParams()
  // шаг из адреса — с потолком: ссылка не должна приносить простыню на экран сессии и в память
  const prefilledStep = (searchParams.get('step') ?? '').trim().slice(0, STEP_MAX)
  const fromPlan = searchParams.get('plan') === '1'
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
    searchParams.get('auto') === '1' && Boolean(prefilledStep) && autoPass === prefilledStep
  // Дом («Разломать на шаг») открывает Фокус с делом и пометкой break=1: дробление запускается само. Старт — только
  // руками человека, поэтому чужая ссылка с break=1 ничего не начинает, а лишь показывает шаги
  // короче 8 знаков не дробим (тот же порог, что у кнопки дробления; сервер не принимает < 3): только подставляем
  const breakAsked = !autoStart && searchParams.get('break') === '1'
  const breakOnOpen = breakAsked && breakable(prefilledStep)
  const initialMinutes =
    durations.includes(prefilledDuration) ||
    (autoStart && prefilledDuration === FIRST_MINUTES)
      ? prefilledDuration
      : 25

  // Автостарт из знакомства сразу открывается хореографией старта: раньше до ответа памяти (getActiveSession) на
  // ~0,15 с мелькал экран выбора шага с «Шаг уже выбран» — второй «точно?», которого быть не должно (02.11)
  // Идущая сессия — тоже до первого кадра: при обновлении страницы на ~0,1 с мелькал экран выбора шага («Погнали.
  // Что в фокусе?», шаги, «25 мин»), и только потом — таймер (16.11, покадровая проверка). Фокус рисуется только на
  // устройстве (см. ниже про useSearchParams), поэтому память доступна уже здесь; эффект восстановления ниже доделывает
  // остальное (адрес, «Дела», голос) так же, как раньше
  const [restored] = useState(() => (typeof window === 'undefined' ? null : peekActiveSession()))
  const [phase, setPhase] = useState<Phase>(restored ? 'running' : autoStart ? 'starting' : 'setup')
  // открытая разбивка после обновления страницы (`?view=plan`): тот же экран, без полена и конфетти (владелец 21.11).
  // Читаем до первого кадра, как идущую сессию: иначе на миг был бы виден выбор шага
  const [savedPlan] = useState(() =>
    typeof window === 'undefined' || restored || autoStart || breakOnOpen || searchParams.get('view') !== 'plan' ? null : readFocusPlan(),
  )
  const [task, setTask] = useState(restored ? restored.task : savedPlan ? savedPlan.task : prefilledStep)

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
  const [brokenSteps, setBrokenSteps] = useState<BStep[] | null>(savedPlan?.steps ?? null)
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
  const [receipt, setReceipt] = useState<string | null>(savedPlan?.receipt ?? null)
  const [cheer, setCheer] = useState(false)
  const setupRef = useRef<HTMLDivElement>(null)
  const catRef = useRef<HTMLDivElement>(null)
  // шаги дела не влезают под карточкой — блок длительности прячется и отдаёт им место (владелец 17.11: шаги без прокрутки)
  const [compact, setCompact] = useState(false)
  // реплика кота уже показывалась на этом экране: следующие смены проявляются, первая — стоит сразу
  const lineSeen = useRef(false)
  useEffect(() => {
    lineSeen.current = true
  }, [])
  // и даже так не влезают (большое дело, 9+ шагов на низком экране): показываем столько строк, сколько помещается целиком —
  // полстроки у края выглядели бы поломкой; все шаги и так лежат в «Делах»
  const [fitRows, setFitRows] = useState<number | null>(null)
  const rowHeights = useRef(new Map<string, number>())
  const durRef = useRef<HTMLDivElement>(null)
  const durSpace = useRef(0)
  // тело кота: в «деле» всегда рисуется крупным и уменьшается масштабом — переезд с крупного места на маленькое без мыла
  const catBodyRef = useRef<HTMLDivElement>(null)
  // дело целиком («Курсовая по логистике»): шаги дробления лежат в «Делах» под этим названием
  const [dealTitle, setDealTitle] = useState<string | null>(savedPlan?.title ?? null)
  const [editing, setEditing] = useState(false)
  // «Не то» без потери: убранный шаг можно вернуть одной кнопкой (research/24 C)
  const [dropped, setDropped] = useState<{ step: BStep; index: number } | null>(null)
  const [finerError, setFinerError] = useState(false)
  // оценка выбранного шага в минутах (если модель её дала) — сама ставит длительность
  const [, setEstimate] = useState<number | null>(null)
  // «Разломать на шаг» с Дома: экран сразу в состоянии дробления — раньше на миг показывался выбор шага с «Шаг уже выбран»
  // и кнопкой «Раздробить», и только потом начиналось дробление (16.11, покадровый аудит)
  const [breaking, setBreaking] = useState(false)
  const [breakPending, setBreakPending] = useState(() => breakOnOpen && !restored)
  // на экране: дробление идёт или вот-вот начнётся (запрос уходит из эффекта открытия)
  const busy = breaking || breakPending
  // «Нет сил даже начать» из знакомства — шаги самые лёгкие и 5 минут, без вопроса перед каждым дроблением
  const [energy] = useState<Energy | null>(() => (typeof window !== 'undefined' && peekProfile()?.blocker === 'tired' ? 'low' : null))
  // кот не понял дело (набор букв) или разламывать нечего: просьба написать словами вместо общих шагов
  const [breakNote, setBreakNote] = useState<string | null>(() => (breakAsked && !breakable(prefilledStep) ? BREAK_TOO_SHORT : null))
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
  // кризисный текст в поле дела: обвязка вернула проверенный бережный ответ с телефонами помощи вместо шагов
  const [careReply, setCareReply] = useState<string | null>(null)
  function applyEstimate(m?: number) {
    setEstimate(m ?? null)
    // в разбивке время — любое от 1 до 60 (круг, владелец 21.11): берём оценку шага как есть, без округления до 5/15/25/45
    if (m) {
      setMinutes(Math.max(1, Math.min(60, Math.round(m))))
      setDurationTouched(true)
    }
  }
  function selectStep(st: BStep) {
    if (st.text !== task) hapticThreshold()
    setTask(st.text)
    applyEstimate(st.minutes)
    setEditing(false)
  }
  function startReveal(source: string, list: BStep[], fromWait = false) {
    const n = list.length
    const word = n % 10 === 1 && n % 100 !== 11 ? 'шаг' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'шага' : 'шагов'
    // квитанция в две строки при любой ширине: «остальное — в Делах» и так видно строкой «ещё N — ждут в Делах»
    setReceipt(`Разломал на ${n} ${word}. Начнём *с первого шага*!`)
    if (!reducedMotion) {
      setSplit(false)
      setReveal({ task: source, nth: nextBreakCount(), fromWait })
    }
  }
  /** Дробление: первый раз — всего дела; «Ещё мельче» — выбранного шага, его подшаги встают на его место */
  function applyTemplate(t: Template) {
    const list: BStep[] = t.steps.map((x) => ({ text: x.text, minutes: x.minutes, wait: x.wait }))
    setTemplatesOpen(false)
    setBreakNote(null)
    setBreakError(false)
    setCareReply(null)
    setDropped(null)
    setDealTitle(t.title)
    startReveal(t.title, list)
    setBrokenSteps(list)
    selectStep(list[0])
    upsertDeal(t.title, list)
  }
  /** Первое дробление дела: готовое дело — шаги сразу, иначе модель. Одно и то же с Дома, из «Дел», «Не могу начать» и кнопкой здесь */
  async function requestBreak() {
    if (!breakable(task)) return setBreakNote(BREAK_TOO_SHORT)
    // готовые разбивки (goblin.tools, затем наши шаблоны) сервер отдаёт сразу, без модели: база готовых дел живёт на
    // сервере и в телефон не качается, сколько бы дел в ней ни было (владелец 16.11: «в будущем хоть 1000 дел»)
    void breakDown()
  }
  async function breakDown(finer = false, e: Energy | null = energy) {
    const target = task.trim()
    if (!target || breaking) return
    // экран сразу в «ожидании» (кот над поленом), без промежуточных кадров (17.11, владелец)
    setBreaking(true)
    setBreakPending(false)
    setBreakError(false)
    setFinerError(false)
    setBreakNote(null)
    setDropped(null)
    // не вышло разломать — снова поле, кот объясняет в пузыре
    let failed = false
    const fail = (f: () => void) => {
      failed = true
      f()
      if (!finer) setBreaking(false)
    }
    try {
      const res = await fetch('/api/breakdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: target,
          memory: memoryForTask(),
          energy: e ?? undefined,
          fineness: finer ? 'fine' : fineness === 'normal' ? undefined : fineness,
          ...(finer ? { more: true } : {}),
          // шаг дробится внутри своего дела: модель видит дело целиком и не повторяет соседние шаги
          ...(finer && dealTitle && dealTitle !== target
            ? { parent: dealTitle, siblings: (brokenSteps ?? []).map((b) => b.text).filter((t) => t !== target).slice(0, 12) }
            : {}),
        }),
      })
      if (res.ok) {
        const data = (await res.json()) as { steps: string[] | null; minutes?: (number | null)[]; wait?: boolean[]; reply?: string; source?: string; unclear?: boolean; title?: string }
        if (data.reply) fail(() => setCareReply(data.reply!))
        else if (data.unclear) fail(() => setBreakNote(BREAK_UNCLEAR))
        // модели не ответили, пришла заготовка «для любого дела» — это не план: честно «не вышло, ещё раз»
        else if (data.source === 'fallback') fail(() => (finer ? setFinerError(true) : setBreakError(true)))
        else if (data.steps && data.steps.length) {
          const fresh: BStep[] = data.steps.map((t, i) => ({ text: t, minutes: data.minutes?.[i] ?? undefined, ...(data.wait?.[i] ? { wait: true } : {}) }))
          // дело из базы готовых, написанное с опечаткой («сдклать презентацию»), записывается правильно
          const title = finer && dealTitle ? dealTitle : (data.title ?? target)
          let list = fresh
          if (finer && brokenSteps) {
            const i = brokenSteps.findIndex((b) => b.text === target)
            list = [...brokenSteps.slice(0, Math.max(0, i)), ...fresh, ...brokenSteps.slice(i + 1)]
          }
          setDealTitle(title)
          // на полене — правильное название из базы (владелец 19.11: «Поемть» → «Поесть»), как и в «Делах»
          if (!finer) startReveal(title, list, true)
          else setReceipt(null)
          setBrokenSteps(list)
          selectStep(fresh[0])
          // сил почти нет, а оценки шага модель не дала — ставим 5 минут сами: «просто начать»
          if (e === 'low' && !fresh[0].minutes && !durationTouched) setMinutes(5)
          // все шаги дела — в «Дела»: следующий будет ждать там и на финале
          upsertDeal(title, list)
          // шаги сделаны с навыками, подходящими к делу: отмечаем их «применён», старт в ближайшие полчаса зачтётся им
          // (тот же учёт, что в чате; lib/memory.ts markSkillsShown)
          if (data.source === 'model') markSkillsShown(target)
        }
        else fail(() => setBreakError(true))
      } else fail(() => (finer ? setFinerError(true) : setBreakError(true)))
    } catch {
      fail(() => (finer ? setFinerError(true) : setBreakError(true)))
    } finally {
      if (!failed || finer) setBreaking(false)
    }
  }
  function dropStep() {
    if (!brokenSteps || !dealTitle) return
    const i = Math.max(0, brokenSteps.findIndex((b) => b.text === task))
    const list = brokenSteps.filter((_, k) => k !== i)
    if (!list.length) return
    setDropped({ step: brokenSteps[i], index: i })
    setBrokenSteps(list)
    upsertDeal(dealTitle, list)
    selectStep(list[Math.min(i, list.length - 1)])
  }
  function undoDrop() {
    if (!dropped || !brokenSteps || !dealTitle) return
    const list = [...brokenSteps.slice(0, dropped.index), dropped.step, ...brokenSteps.slice(dropped.index)]
    setBrokenSteps(list)
    upsertDeal(dealTitle, list)
    selectStep(dropped.step)
    setDropped(null)
  }
  function renameStep(text: string) {
    if (!brokenSteps || !dealTitle) return
    const i = Math.max(0, brokenSteps.findIndex((b) => b.text === task))
    const list = brokenSteps.map((b, k) => (k === i ? { text } : b))
    setBrokenSteps(list)
    setTask(text)
    setEstimate(null)
  }
  useEffect(() => preloadReveal(), [])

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
    setTask(dealTitle ?? task)
    // на первом экране Фокуса выбор из 5/15/25/45 — время с круга (любое) сводим к ближайшему из них
    setMinutes((m) => pickDuration(m))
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
    if (phase !== 'setup' || busy || !brokenSteps || !dealTitle) return
    saveFocusPlan({ title: dealTitle, steps: brokenSteps, task, receipt })
    // запись в историю — после сцены полена: смена адреса перерисовывает страницу, посреди сцены это стоило бы кадров
    if (reveal || new URLSearchParams(window.location.search).get('view') === 'plan') return
    const keep = new URLSearchParams(window.location.search)
    keep.delete('step')
    keep.set('view', 'plan')
    window.history.pushState(null, '', `/app/session?${keep.toString()}`)
    planInHistory.current = true
  }, [phase, busy, brokenSteps, dealTitle, task, receipt, reveal])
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
  backRef.current = () => {
    if (!planInHistory.current || new URLSearchParams(window.location.search).get('view') === 'plan') return
    if (!brokenSteps || busy || phase !== 'setup') return
    planInHistory.current = false
    prevView.current = null
    backToStart()
  }
  useEffect(() => {
    const onPop = () => backRef.current()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // открыли `?view=plan`, а разбивки на устройстве уже нет (прошли сутки, другой браузер) — обычный Фокус без метки
  useEffect(() => {
    if (viewParam !== 'plan' || savedPlan || brokenSteps || busy) return
    const keep = new URLSearchParams(window.location.search)
    keep.delete('view')
    const q = keep.toString()
    window.history.replaceState(null, '', q ? `/app/session?${q}` : '/app/session')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при открытии
  }, [])
  /** стрелка ‹: тот же путь, что «назад» браузера — запись разбивки в истории не остаётся висеть впереди */
  function goBackFromPlan() {
    if (planInHistory.current) window.history.back()
    else {
      const keep = new URLSearchParams(window.location.search)
      keep.delete('view')
      const q = keep.toString()
      window.history.replaceState(null, '', q ? `/app/session?${q}` : '/app/session')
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
  // разбивка, восстановленная после обновления страницы: время — оценка выбранного шага, как сразу после разбивки
  const restoredStepMin = savedPlan?.steps.find((st) => st.text === savedPlan.task)?.minutes
  const [minutes, setMinutes] = useState(
    restored ? restored.minutes : restoredStepMin ? Math.max(1, Math.min(60, Math.round(restoredStepMin))) : initialMinutes,
  )
  // #7 · Default Effect: пока человек сам не тронул длительность, чип 25
  // мин помечен как рекомендованный, а не просто «уже выбранный системой».
  // Как только выбор стал осознанным — метка больше не нужна.
  const [durationTouched, setDurationTouched] = useState(Boolean(prefilledDuration))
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
  const [nextUp, setNextUp] = useState<{
    /** Следующий микрошаг из очереди дробления, если остался */
    step: string | null
    /** Задача, из которой раздроблен шаг (для однотапового плана) */
    queueTask: string | null
    /** Честный тизер следующего роста острова */
    tease: string | null
  }>({ step: null, queueTask: null, tease: null })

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
    const immersive = phase === 'starting' || phase === 'running' || (phase === 'done' && !restRevealed)
    if (immersive) document.body.dataset.focusImmersive = 'true'
    else delete document.body.dataset.focusImmersive
  }, [phase, restRevealed])
  // уборка — только при уходе с экрана: снятый на миг между фазами флаг менял высоту экрана ровно тогда, когда кот
  // замеряет своё новое место, и переезд начинался со скачка (26.12, «Без фона», 36 px)
  useLayoutEffect(
    () => () => {
      delete document.body.dataset.focusImmersive
      delete document.body.dataset.focusLeaving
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
  const waitingRef = useRef(waiting)
  const timeUp = phase === 'running' && !waiting && secondsLeft === 0
  const timeUpRef = useRef(false)
  useEffect(() => {
    if (phase === 'running' && !timeUp && !waiting && sound !== 'off') startAmbient(sound)
    else stopAmbient()
    return () => stopAmbient()
  }, [phase, timeUp, waiting, sound])
  // Сцена сессии: шесть дневных рисунков или прежняя ночь (lib/focus-scenes.ts); выбор — до первого кадра, как звук
  const [sceneKey, setSceneKey] = useState<FocusSceneKey>(readFocusScene)
  const [scenePicker, setScenePicker] = useState(false)
  const day = dayScene(sceneKey)
  // фон кольца — свой у каждой сессии; после обновления страницы — тот же
  const [ring, setRing] = useState(() => (autoStart && !restored ? upcomingRing() : currentRing()))
  const dayKey = day?.key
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

  const totalRef = useRef(restored ? restored.minutes * 60 : 0)
  const startIdRef = useRef<string | null>(restored ? restored.startId : null)
  const startedAtRef = useRef<number>(restored ? restored.startedAt : 0)
  const firedMomentsRef = useRef<Set<Moment>>(new Set())

  const speak = useCallback((moment: Moment, taskLabel: string) => {
    if (firedMomentsRef.current.has(moment)) return
    firedMomentsRef.current.add(moment)
    fetchVoice(moment, taskLabel).then(setVoice)
  }, [])

  // Мягкий возврат из отвлечения: СДВГ-мозг уходит в другую вкладку —
  // это норма, а не провал. Вернулся — встречаем без упрёка.
  const hiddenAtRef = useRef<number | null>(null)
  const [backFromDrift, setBackFromDrift] = useState(false)
  // Пауза без вопросов и сколько угодно раз (владелец 29.12; раньше — одна за сессию); время на ней не идёт и не считается.
  // Момент паузы лежит в памяти: закрыл приложение — время всё равно стоит
  const pausedAtRef = useRef<number | null>(restored?.pausedAt ?? null)
  const [paused, setPaused] = useState(!!restored?.pausedAt)
  const pauseNoteRef = useRef<Promise<string | null>>(Promise.resolve(restored?.pauseNote ?? null))
  // пауза дольше 10 минут — кот зовёт обратно; вернулся к такой паузе — зовёт сразу
  const [calling, setCalling] = useState(() => !!restored?.pausedAt && Date.now() - restored.pausedAt >= PAUSE_REMIND_MS)
  const callingRef = useRef(calling)
  // «Отвлёкся»: мысль уходит в записку («Дела → Мысли на потом»), таймер идёт дальше
  const [thoughtOpen, setThoughtOpen] = useState(false)
  const [thought, setThought] = useState('')
  const [thoughtSaved, setThoughtSaved] = useState(false)
  const thoughtRef = useRef('')
  useEffect(() => {
    thoughtRef.current = thought
  }, [thought])
  // финал: «Как было?» по желанию и три пути
  const [howWas, setHowWas] = useState<string | null>(null)
  const [worked, setWorked] = useState(0)
  const cardIdRef = useRef<string | null>(null)
  const [dayDone, setDayDone] = useState(false)
  const [nextTime, setNextTime] = useState<string | null>(null)
  const [breakEnd, setBreakEnd] = useState(0)
  const [breakLeft, setBreakLeft] = useState(0)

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
        return
      }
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
  const awake = phase === 'running' && !waiting && secondsLeft > 0 && !calling
  useEffect(() => {
    if (awake) return keepAwake()
  }, [awake])

  // Сессия переживает закрытие вкладки: если при открытии страницы есть
  // незавершённая сессия — продолжаем с правильного места (или сразу финиш)
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    getActiveSession().then((s) => {
      if (!s) {
        if (autoStart) {
          // Параметры убираем сразу: перезагрузка после финиша не должна
          // запустить вторую сессию (активная восстановится и без них)
          // источник (from, t, s, метки ролика) оставляем — перезагрузка после финиша ведёт туда же
          const keep = new URLSearchParams(window.location.search)
          for (const k of ['step', 'auto', 'd', 'plan']) keep.delete(k)
          const q = keep.toString()
          window.history.replaceState(null, '', q ? `/app/session?${q}` : '/app/session')
          void start()
        } else if (breakOnOpen) {
          // «Разломать на шаг» с Дома: дело уже в поле — дробим сразу, человек выбирает шаг и жмёт старт сам.
          // Пометку убираем из адреса: перезагрузка не должна дробить второй раз
          const keep = new URLSearchParams(window.location.search)
          keep.delete('break')
          const q = keep.toString()
          window.history.replaceState(null, '', q ? `/app/session?${q}` : '/app/session')
          void requestBreak()
        }
        return
      }
      if (searchParams.get('break') === '1') {
        // сессия уже идёт — новое дело с Дома не теряем: оно ждёт в «Делах», разломаем после этой сессии
        if (breakable(prefilledStep) && prefilledStep !== s.task) upsertDeal(prefilledStep)
        const keep = new URLSearchParams(window.location.search)
        keep.delete('break')
        const q = keep.toString()
        window.history.replaceState(null, '', q ? `/app/session?${q}` : '/app/session')
      }
      totalRef.current = s.minutes * 60
      startedAtRef.current = s.startedAt
      startIdRef.current = s.startId
      dealIdRef.current = s.deal
      firedMomentsRef.current = new Set()
      setTask(s.task)
      setMinutes(s.minutes)
      waitingRef.current = !!s.waiting
      setWaiting(!!s.waiting)
      setSecondsLeft(Math.max(0, Math.ceil(s.minutes * 60 - sessionElapsed(s))))
      setVoice(fallbackVoice.start)
      setPhase('running')
    })
    // Только при открытии: восстановить идущую сессию или автостарт — один раз (restoredRef бережёт от повтора).
    // start создаётся заново на каждом рендере: в зависимостях эффект срабатывал бы каждый раз.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Время вышло: тихий выдох и лёгкий толчок. Кнопки в этот миг меняются местами — палец, который тянулся к «Сделал»,
  // не должен попасть в соседнюю. Пустое поле «мысль» закрываем: закрыть его больше нечем
  useLayoutEffect(() => {
    timeUpRef.current = timeUp
    if (!timeUp) return
    muteTaps()
    hapticDone()
    playStartSigh()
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
    document.body.dataset.focusLeaving = ''
    leaveTimer.current = window.setTimeout(() => {
      flying.current = true
      cat.depart()
      // раскладка экрана сессии — до его замеров: место кота считается сразу по ней
      document.body.dataset.focusImmersive = 'true'
      flushSync(() => {
        setLeaving(false)
        setPhase('starting')
      })
      delete document.body.dataset.focusLeaving
    }, LEAVE_MS)
  }

  // Живое присутствие: на каждой четверти пути котик коротко радуется
  const lastQuarterRef = useRef(0)
  const [cheering, setCheering] = useState(false)
  const cheerTimerRef = useRef<number | null>(null)
  useEffect(() => {
    if (phase !== 'running' || totalRef.current === 0 || pausedAtRef.current || waitingRef.current) return
    // Четверть считается от настоящих часов, а не от остатка на экране: «+5» меняет общую длину сразу, а остаток —
    // следующим кадром, и между ними выходило «прошла четверть» на десятой секунде (гонка, поймана на съёмке 15.11)
    const q = Math.floor(((Date.now() - startedAtRef.current) / 1000 / totalRef.current) * 4)
    if (q > lastQuarterRef.current && q < 4) {
      lastQuarterRef.current = q
      setCheering(true)
      // таймер живёт в ref: раньше его снимала уборка эффекта на следующем же тике секунды, и радость с репликой
      // «Четверть пути позади» оставались до конца сессии (было и в main)
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current)
      cheerTimerRef.current = window.setTimeout(() => setCheering(false), 2600)
    }
  }, [secondsLeft, phase])
  useEffect(
    () => () => {
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current)
    },
    [],
  )

  // Реплика кота: событие (старт, четверть пути, возврат, мысль, пауза) показывает её на 4 секунды, потом она тает (владелец
  // 26.12). Конец события — не событие: раньше «Я тут. Продолжаем?» истекало через 6 секунд, и посреди таяния снова
  // всплывала прежняя фраза. Поэтому текст запоминается, а не вычисляется из флагов каждый раз
  const event = thoughtSaved
    ? 'Положил в Дела. *Возвращаемся*.'
    : paused
      ? PAUSE_LINE
      : backFromDrift
        ? 'Я тут. *Продолжаем?*'
        : cheering
          ? '*Четверть пути* позади. Идём.'
          : null
  const [bubble, setBubble] = useState<{ text: string; on: boolean } | null>(null)
  useEffect(() => {
    if (phase !== 'running') return
    if (event) setBubble({ text: event, on: true })
    // сняли с паузы раньше 4 секунд — «Можешь отдохнуть» уже неправда
    else setBubble((b) => (b?.on && b.text === PAUSE_LINE ? { ...b, on: false } : b))
  }, [phase, event])
  useEffect(() => {
    if (phase === 'running') setBubble({ text: voice, on: true })
    else if (phase !== 'starting') setBubble(null)
  }, [phase, voice])
  useEffect(() => {
    if (phase !== 'running' || !bubble?.on) return
    const t = window.setTimeout(() => setBubble((b) => b && { ...b, on: false }), 4000)
    return () => window.clearTimeout(t)
  }, [phase, bubble])
  // вопрос, «я жду» и зов с паузы не тают: они ждут ответа
  const line = waiting ? WAIT_LINE : timeUp ? timeUpLine(minutes) : calling ? PAUSE_BACK : (bubble?.text ?? voice)
  const lineShown = waiting || timeUp || calling || (bubble?.on ?? true)

  // «закончишь к 19:40»: считается от часов в эффекте (чтение времени при рендере — нечистая функция)
  const [endLabel, setEndLabel] = useState('')
  useEffect(() => {
    if (phase === 'running') setEndLabel(endClock(Date.now() + secondsLeft * 1000))
  }, [phase, secondsLeft])

  // Реплики по ходу сессии
  useEffect(() => {
    if (phase !== 'running' || totalRef.current === 0 || secondsLeft === 0) return
    const progress = 1 - secondsLeft / totalRef.current
    if (progress >= 0.85) speak('late', task)
    else if (progress >= 0.5) speak('middle', task)
  }, [secondsLeft, phase, speak, task, minutes])

  /** Пауза кончилась (продолжил, закончил или отложил): кот больше не зовёт, и бот тоже */
  function endPause() {
    if (pausedAtRef.current) void pauseNoteRef.current.then((note) => (note ? import('@/lib/pause-note').then((m) => m.dropPauseNote(note)).catch(() => {}) : undefined))
    pauseNoteRef.current = Promise.resolve(null)
    pausedAtRef.current = null
    callingRef.current = false
    setPaused(false)
    setCalling(false)
  }

  // двойной тап по «Закончить раньше»: второй вызов писал бы минуты и награду повторно
  const finishingRef = useRef(false)
  /** дело, чей шаг сейчас идёт: отмечаем и предлагаем следующий только в нём */
  const dealIdRef = useRef(restored?.deal)
  async function start(label: string = task) {
    if (!label.trim() || leaving) return
    // звук начнётся, когда кот доедет, а разрешение браузер даёт только в самом касании
    if (sound !== 'off') wakeAmbient()
    // сессия по разбивке началась — после неё Фокус ведёт к следующему шагу сам, открытая разбивка больше не нужна
    clearFocusPlan()
    if (label !== task) setTask(label)
    const task_ = label
    // дело, из которого взят шаг: следующий шаг после сессии — того же дела, кнопка в «Делах» — её номер в адресе,
    // разбивка — по названию
    dealIdRef.current = dealIdOf(task_, { id: label === nextUp.step ? dealIdRef.current : searchParams.get('deal'), title: dealTitle })
    hapticStart()
    playStartSigh()
    totalRef.current = minutes * 60
    setSecondsLeft(minutes * 60)
    firedMomentsRef.current = new Set()
    lastQuarterRef.current = 0
    finishingRef.current = false
    endPause()
    setThoughtOpen(false)
    setThoughtSaved(false)
    setHowWas(null)
    setDayDone(false)
    setNextTime(null)
    // остальные шаги дела — в старую очередь тоже (финал и Дом прошлых версий читают её)
    // ключ — то, что дробили (дело или шаг очереди), а не выбранный подшаг: иначе подшаги не вставали на место
    // раздробленного шага и остальные шаги дела пропадали (e2e «дробление следующего шага не стирает очередь»)
    if (brokenSteps) void spliceQueue(dealTitle ?? task_, brokenSteps.map((b) => b.text).filter((t) => t !== task_))
    setVoice(fallbackVoice.start)
    startedAtRef.current = Date.now()
    startIdRef.current = null
    const wait = minutes <= WAIT_UP_TO
    waitingRef.current = wait
    setWaiting(wait)
    goToSession()
    // Ждём «Поехали»: старт ещё не состоялся — его запишет begin. Обновит страницу — кот так и ждёт
    if (wait) await saveActiveSession({ startedAt: startedAtRef.current, minutes, task: task_, startId: '', waiting: true, deal: dealIdRef.current })
    else await begin(task_)
  }

  /** «Поехали»: время пошло с полного числа минут */
  function go() {
    if (!waitingRef.current || finishingRef.current) return
    // на месте «Поехали» встаёт «Сделал»
    muteTaps()
    if (sound !== 'off') wakeAmbient()
    hapticStart()
    waitingRef.current = false
    setWaiting(false)
    startedAtRef.current = Date.now()
    setBubble({ text: voice, on: true })
    void begin(task)
  }

  async function begin(task_: string) {
    // Старт записывается в момент старта: инициация — и есть валюта
    const entry = await recordStart({ label: task_, fromPlan, planned: minutes })
    trackEvent('session_started')
    startIdRef.current = entry.id

    // Если шаг взят из очереди дробления — он исполнен, очередь короче
    await consumeQueueStep(task_)

    // Сессия переживает закрытие вкладки
    await saveActiveSession({
      startedAt: startedAtRef.current,
      minutes,
      task: task_,
      startId: entry.id,
      deal: dealIdRef.current,
    })

    // План исполнен — убираем: и когда старт пришёл из плана, и когда
    // человек сам начал шаг, лежащий в плане (иначе утром продукт
    // предложит уже сделанное — стейл-план подрывает доверие к памяти)
    const plan = await getPlan()
    // шаг из адреса обрезан до STEP_MAX и без пробелов по краям — сравниваем в том же виде, иначе длинный шаг плана
    // от ИИ, начатый из чата, не закрывал план
    // старт с Дома по плану (plan=1) закрывает план любой даты: вчерашний («ПРОДОЛЖИМ») и завтрашний, начатый раньше —
    // иначе Дом показывал бы его снова (проверка 13.11); шаг мог быть и раздроблен — тогда он уже не равен firstStep
    if (plan && (fromPlan || plan.firstStep.trim().slice(0, STEP_MAX) === task_.trim())) {
      await clearPlan()
    }

    speak('start', task_)
  }

  // «Сделаю позже»: дерево не растёт, старт не засчитан, шаг ждёт в «Делах». Без упрёка (владелец 29.12)
  async function later() {
    if (finishingRef.current) return
    finishingRef.current = true
    muteTaps()
    endPause()
    setThoughtOpen(false)
    const deal = keepStep(task, dealIdRef.current)
    void returnQueueStep(deal, task)
    if (startIdRef.current) removeStart(startIdRef.current)
    await clearActiveSession()
    setPhase('later')
    trackEvent('session_postponed')
  }

  /** `answer`: 'done' — шаг сделан; 'part' — время вышло, шаг начат, но не закончен */
  async function finish(answer: 'done' | 'part') {
    if (finishingRef.current) return
    finishingRef.current = true
    const full = timeUpRef.current
    // шанс редкой находки честно зависит от отработанного времени
    const early = progress < 0.6
    const part = answer === 'part'
    // закончил прямо с паузы — отдых в отработанные минуты не идёт
    const endedAt = pausedAtRef.current ?? Date.now()
    endPause()
    // несделанное не отмечаем: шаг остаётся в «Делах» и предлагается первым
    const kept = part ? keepStep(task, dealIdRef.current) : null
    if (kept) void returnQueueStep(kept, task)
    else markStepDone(task, dealIdRef.current)
    await clearActiveSession()
    // Не больше длительности сессии: вкладка могла быть закрыта надолго
    const workedMin = Math.min(
      (endedAt - startedAtRef.current) / 60000,
      totalRef.current / 60,
    )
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

    // «Ещё разок»: следующая цель видна в момент пика, не после него.
    // Тизер честный: ориентиры детерминированы — называем; пул случаен —
    // называем только реальное число ненайденного.
    const queue = await getStepQueue()
    let tease: string | null = null
    if (n < LANDMARK_COUNT) {
      const nextName = elementNameForStartNumber(n + 1)
      if (nextName) tease = `следующий старт вырастит «${nextName}»`
    } else {
      const allFinds = await getFinds()
      const foundKeys = new Set(allFinds.map((f) => f.key))
      const unfound = ISLAND_POOL.filter((e) => !foundKeys.has(e.key)).length
      // Pity дозрел (5+ обычных подряд) — drawFind ГАРАНТИРУЕТ необычную+,
      // и это честно сказать вслух: далёкая цель «ещё N находок» превращается
      // в близкую «следующая будет особенной» (variable ratio + goal gradient)
      let pityNow = 0
      for (let i = allFinds.length - 1; i >= 0 && allFinds[i].rarity === 'common'; i--)
        pityNow++
      tease =
        pityNow >= 5
          ? 'следующая находка будет необычной — или лучше'
          : unfound === 1
            ? 'на острове осталась последняя ненайденная находка'
            : unfound > 0
              ? `на острове ещё ${unfound} ${pluralFinds(unfound)}`
              : 'остров собран полностью — теперь он густеет'
    }
    // следующий шаг того же дела — из «Дел» (там вся цепочка), иначе из старой очереди
    const fromDeal = part ? null : nextAfter(task, dealIdRef.current)
    const nextStep = part ? task : (fromDeal?.step.text ?? queue?.steps[0] ?? null)
    setNextUp({
      step: nextStep,
      queueTask: kept ?? fromDeal?.deal.title ?? queue?.task ?? null,
      tease,
    })
    // карточка итога ложится в копилку «Дел» (три строки: получилось, дальше, понял — последнюю человек выберет сам)
    setWorked(Math.round(workedMin))
    cardIdRef.current = addCard({ win: part ? `Начато: ${task}` : task, next: nextStep ?? undefined, minutes: Math.round(workedMin) }).id

    setPhase('done')
    trackEvent('session_completed')
    // «целиком» и «полная сессия» — только когда время правда вышло (раньше кот говорил так и через 5 секунд)
    fetchVoice(part ? 'early-exit' : full ? 'done' : 'step-done', task).then(setDoneVoice)
  }

  const keepSession = (pauseNote?: string) =>
    saveActiveSession({
      startedAt: startedAtRef.current,
      minutes: totalRef.current / 60,
      task,
      startId: startIdRef.current ?? '',
      deal: dealIdRef.current,
      ...(pausedAtRef.current ? { pausedAt: pausedAtRef.current } : {}),
      ...(pauseNote ? { pauseNote } : {}),
    })
  function togglePause() {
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
    pauseNoteRef.current = import('@/lib/pause-note').then((m) => m.askPauseNote()).catch(() => null)
    // номер напоминания — в память: закрыл приложение, вернулся и продолжил — отменить его всё ещё можно
    void pauseNoteRef.current.then((note) => {
      if (note && pausedAtRef.current === at) void keepSession(note)
    })
  }
  function plusFive() {
    totalRef.current += 5 * 60
    setMinutes((m) => m + 5)
    setSecondsLeft((v) => v + 5 * 60)
    if (pausedAtRef.current) void pauseNoteRef.current.then((note) => keepSession(note ?? undefined))
    else void keepSession()
  }
  function saveThought() {
    addThought(thought)
    setThought('')
    setThoughtOpen(false)
    setThoughtSaved(true)
    window.setTimeout(() => setThoughtSaved(false), 5000)
  }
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
  // перерыв 5 минут: кот спит, время идёт, потом «Продолжим?»
  useEffect(() => {
    if (phase !== 'break') return
    const tick = () => setBreakLeft(Math.max(0, Math.ceil((breakEnd - Date.now()) / 1000)))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [phase, breakEnd])

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0')
  const ss = String(secondsLeft % 60).padStart(2, '0')
  const progress = totalRef.current > 0 ? 1 - secondsLeft / totalRef.current : 0

  if (phase === 'setup') {
    const sel = brokenSteps ? Math.max(0, brokenSteps.findIndex((b) => b.text === task)) : -1
    const others = brokenSteps ? brokenSteps.filter((_, i) => i !== sel) : []
    // «дело»: идёт первое дробление или шаги уже есть — экран один и тот же от полена до итога, ничего не перестраивается
    // (17.11, запись владельца: на время дробления показывался экран выбора шага, потом всё перескакивало под полено)
    const deal = !!brokenSteps || busy
    // полено ждёт удара: шагов ещё нет
    const waiting = busy && !brokenSteps
    // «ожидание»: реплика, кот крупно сидит на полене (владелец 17.11) — пока кот
    // разламывает дело и пока бьёт лапой; с расколом экран встаёт в «дело»
    const stage = waiting || (!!reveal && !split)
    // пока полено ждёт и колется, длительность и старт невидимы, но их место занято — в конце они проявляются на своих местах
    const staging = waiting || !!reveal
    const line = breakNote
      ? breakNote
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
        : buildSetupLine(prefilledStep, priorSessions, companionName)
    return (
      <div ref={setupRef} data-rv={reveal ? 'playing' : undefined} data-stage={stage ? '' : undefined} data-leaving={leaving ? '' : undefined} data-vt-arrived="focus" className={`relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-5 ${deal ? 'pt-2' : 'pt-5'} ${deal && !stage ? 'max-h-[calc(100dvh-4.5rem-var(--sab))] min-h-0' : ''}`}>
        <h1 className="sr-only">Фокус-сессия: выбери первый шаг</h1>
        {/* Сцена: реплика сверху, кот под ней — крупный и внизу, прямо над полем (владелец 16.11). Размер от высоты экрана:
            на 360×640 кнопка старта не уходит под меню */}
        {/* В «деле» на низком экране (ниже 700 px — iPhone с панелями Safari) кот маленький и сбоку от пузыря, иначе — под ним:
            так весь экран дела с кнопкой старта помещается над меню (владелец 17.11). Место пузыря — на две строки всегда:
            смена реплики («Сейчас расколю!» → квитанция) ничего не сдвигает. Справа сверху луна — пузырь её не закрывает */}
        <div data-cat-block className={stage ? 'flex flex-1 flex-col items-center justify-center pb-[117px]' : deal ? 'flex flex-none flex-col items-center justify-end gap-1 [@media(max-height:699px)]:flex-row-reverse [@media(max-height:699px)]:items-end [@media(max-height:699px)]:gap-2' : 'flex flex-1 flex-col items-center justify-end gap-1'}>
          {/* Пузырь стоит на месте, меняется только реплика в нём (16.11, покадровая съёмка): раньше он целиком уходил и
              приходил заново (AnimatePresence mode="wait"), и между репликами ~0,25 с кот был без пузыря */}
          {/* в деле пузырь стоит над своим местом (absolute): его высота не влияет на раскладку вообще — ни смена реплики,
              ни лишняя строка (на медленном CI старая и новая реплика на миг стояли вместе и сдвигали экран) */}
          <div className={stage ? 'relative h-[4.25rem] w-full shrink-0' : deal ? 'relative h-[4.25rem] w-full [@media(max-height:699px)]:min-w-0 [@media(max-height:699px)]:flex-1' : 'contents'}>
          <p data-rv-bubble className={`glass text-balance rounded-2xl px-4 py-2 text-center font-sans text-[0.95rem] leading-relaxed ${stage ? 'absolute inset-x-0 bottom-1 mx-auto w-fit max-w-[min(20rem,calc(100%-2rem))]' : deal ? 'absolute inset-x-0 bottom-0 mx-auto w-fit max-w-[min(20rem,calc(100%-9rem))] [@media(max-height:699px)]:right-[3.75rem] [@media(max-height:699px)]:mx-0 [@media(max-height:699px)]:max-w-none [@media(max-height:699px)]:px-3 [@media(max-height:699px)]:text-left' : 'max-w-80'}`}>
            {/* реплика сменяется на месте: новая сразу вместо старой и коротко проявляется. Раньше старая уходила через
                AnimatePresence и на миг стояла вместе с новой — в пузыре было две реплики сразу (скриншот владельца 17.11) */}
            <motion.span
              key={line}
              className="block"
              // первая реплика экрана — сразу, без проявления (первый видимый кадр — готовый экран); проявляются только смены
              initial={reducedMotion || !lineSeen.current ? false : { opacity: 0.35 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, ease: [0.05, 0.7, 0.1, 1] }}
            >
              <EmphasisText text={line} />
            </motion.span>
            {dropped && (
              <button type="button" onClick={undoDrop} className="press ml-2 inline-flex min-h-11 items-center px-1 font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Вернуть
              </button>
            )}
          </p>
          </div>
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
              setDurationTouched(true)
              setDialOpen(false)
            }}
          />
        )}
        {/* блок дела прижат к низу: кнопка старта стоит пиксель в пиксель там же, где на обычном экране Фокуса */}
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
                <p className="shrink-0 text-[18px] font-extrabold leading-6 text-[#1d140d]">Твой первый шаг:</p>
                {editing ? (
                  <input
                    autoFocus
                    value={task}
                    maxLength={STEP_MAX}
                    onChange={(e) => renameStep(e.target.value)}
                    onBlur={() => setEditing(false)}
                    onKeyDown={(e) => e.key === 'Enter' && setEditing(false)}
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
                      className="mt-1.5 max-h-[3.6rem] shrink-0 overflow-hidden text-pretty text-[1.15rem] font-bold leading-[1.8rem]"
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
                    onClick={() => void breakDown(true)}
                    className="note-btn note-btn-go gap-1.5"
                  >
                    <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{busy ? 'Дроблю…' : 'Ещё мельче'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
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
                  key={st.text}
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
                      Длинный шаг переносится на вторую-третью строку табличек; слово видно целиком или не видно совсем */}
                  <span data-rv-step className="block max-h-[66px] overflow-hidden font-semibold leading-[22px]">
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
              maxLength={STEP_MAX}
              onChange={(e) => {
                setTask(e.target.value)
                setBrokenSteps(null)
                setBreakNote(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && task.trim()) {
                  void start()
                }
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
                onClick={() => void requestBreak()}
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
          {careReply && (
            <p role="status" className="glass rounded-2xl px-4 py-3 text-[0.95rem] leading-relaxed text-foreground">
              {careReply}
            </p>
          )}
          {breakError && !brokenSteps && !busy && (
            <div
              role="status"
              className="flex items-center gap-2 self-start rounded-full border border-white/10 bg-background/70 px-4 py-2 text-xs leading-relaxed text-muted-foreground"
            >
              Сейчас не вышло раздробить.
              <button
                type="button"
                onClick={() => void requestBreak()}
                className="press inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline"
              >
                Ещё раз
              </button>
            </div>
          )}
          {/* длительность: пока полено ждёт и колется — её нет на экране, но место занято; в конце проявляется на своём месте.
              Кнопка старта ниже видна всё время — неактивная, пиксель в пиксель там же (владелец 17.11) */}
          {/* в разбивке ряда длительности нет: время — кнопка рядом со стартом и круг в листе (владелец 21.11) */}
          {!deal && (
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
                      setMinutes(d)
                      setDurationTouched(true)
                    }}
                    aria-pressed={minutes === d}
                    className={`w-full rounded-xl border px-2 py-3 text-sm font-semibold transition-colors ${
                      minutes === d
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'glass text-muted-foreground transition-[filter] duration-150 hover:text-foreground hover:brightness-125'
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
                ? '5 — просто начать. Часто этого хватает, чтобы поехало'
                : minutes === 15
                  ? '15 — короткий разгон, если просто нужно сдвинуться с места'
                  : minutes === 25
                    ? '25 — классический фокус-блок, не выматывает'
                    : '45 — для дела, в которое стоит погрузиться'}
            </p>}
          </div>
          )}
          <div className="flex gap-2">
            <motion.div className="min-w-0 flex-1" whileTap={reducedMotion ? undefined : { scale: 0.96 }}>
              <Button
                size="lg"
                onClick={() => void start()}
                disabled={!task.trim() || busy || staging}
                className="h-14 w-full text-[17px]"
              >
                Начали. Я рядом
              </Button>
            </motion.div>
            {/* время первого шага: по умолчанию оценка шага из базы, тап — круг в листе (владелец 21.11). Пока полено
                колется, кнопка на месте, но неактивна — как старт: ничего не сдвигается */}
            {deal && (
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
      happy: cheering || backFromDrift || calling,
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
      onDone: () => finish('done'),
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
    const C = 2 * Math.PI * 72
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
          <p className="sui mt-[clamp(0.25rem,2.5dvh,1.5rem)] line-clamp-2 max-w-full shrink-0 [@media(max-height:600px)]:line-clamp-1 text-balance text-center text-[16px] font-extrabold leading-5 text-foreground/85 [overflow-wrap:anywhere]">
            «{task}»
          </p>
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
            {!timeUp && <svg className="sui focus-ring-arc pointer-events-none absolute -left-4 -top-4 size-[calc(100%+2rem)]" viewBox="0 0 156 156" aria-hidden="true">
              <circle
                cx="78"
                cy="78"
                r="72"
                fill="none"
                stroke="var(--primary)"
                strokeWidth="6.5"
                strokeLinecap="round"
                style={{
                  strokeDasharray: `${C * (1 - progress)} ${C}`,
                  strokeDashoffset: -C * progress,
                  transform: 'rotate(-90deg)',
                  transformOrigin: '78px 78px',
                  transition: reducedMotion ? 'none' : 'stroke-dashoffset 1s linear, stroke-dasharray 1s linear',
                }}
              />
            </svg>}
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
                  maxLength={200}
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
          <button
            type="button"
            onClick={waiting ? go : () => void finish('done')}
            onTouchStart={() => {}}
            className="sui btn-chunky mt-auto block w-full select-none rounded-[16px] outline-none"
          >
            <span className="btn-face flex h-[56px] items-center justify-center rounded-[16px] bg-primary px-6 text-[18px] font-bold tracking-[-0.01em] text-primary-foreground">
              {waiting ? 'Поехали' : 'Сделал'}
            </span>
          </button>
          <SessionAnswers timeUp={timeUp} onPart={() => void finish('part')} onLater={() => void later()} />
        </div>
      </>
    )
  }

  if (phase === 'break') {
    const bm = String(Math.floor(breakLeft / 60)).padStart(2, '0')
    const bs = String(breakLeft % 60).padStart(2, '0')
    return (
      // кот и время — по центру свободного места, кнопки прижаты к низу над меню: в зоне большого пальца (Hoober)
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center gap-5 px-4 pb-[calc(5.5rem+var(--sab))] pt-8">
        <h1 className="sr-only">Перерыв</h1>
        <div className="flex flex-1 flex-col items-center justify-center gap-5">
        <MascotSvg expression="sleepy" label="Напарник отдыхает" size={160} />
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
            className="h-auto min-h-14 py-3 text-[17px] whitespace-normal"
            onClick={() => {
              setGrownElement(null)
              if (nextUp.step) void start(nextUp.step)
              else {
                setTask('')
                setPhase('setup')
              }
            }}
          >
            {nextUp.step ? `Продолжим: «${trimLabel(nextUp.step, 40)}»` : 'Продолжим'}
          </Button>
          <Button variant="ghost" className="h-11 text-muted-foreground" onClick={() => { setGrownElement(null); setRestRevealed(true); setPhase('done'); setDayDone(true) }}>
            На сегодня всё
          </Button>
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
            <EmphasisText text="Шаг ждёт тебя в *Делах*. Вернёшься, когда захочешь." />
          </p>
        </div>
        <Link href="/app/deals" className="deal-card press flex w-full items-center gap-3 rounded-[20px] p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="line-clamp-3 min-w-0 flex-1 text-[16px] font-bold leading-snug [overflow-wrap:anywhere]">{task}</span>
          <span className="shrink-0 font-mono text-[11px] uppercase tracking-widest text-muted-foreground">ждёт</span>
        </Link>
        <div className="mt-1 flex w-full flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              backToStart()
              setTask('')
              setPhase('setup')
            }}
            onTouchStart={() => {}}
            className="btn-chunky block w-full select-none rounded-[16px] outline-none"
          >
            <span className="btn-face flex h-[56px] items-center justify-center rounded-[16px] bg-primary px-6 text-[17px] font-bold text-primary-foreground">Взять другой шаг</span>
          </button>
          <Link href="/app" className="glass glass-interactive press flex h-12 items-center justify-center rounded-2xl text-sm font-semibold">
            На сегодня всё
          </Link>
        </div>
      </div>
    )

  return (
    <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-2 px-4 pb-3 pt-[max(0.75rem,var(--sat))]">
      <MascotSvg expression="excited" action="celebrate" label="Напарник радуется" size={72} className="size-[clamp(52px,calc((100dvh-var(--sat))*0.2-78px),72px)]" />
      <div className="flex flex-col gap-2 text-center">
        <h1 className="text-2xl font-bold">
          {firstEver ? 'Первое дело сдвинуто.' : unfinished ? 'Ты начал.' : 'Сделано.'}
        </h1>
        <p className="font-sans text-[0.95rem] leading-relaxed text-muted-foreground">
          <EmphasisText
            text={
              firstEver
                ? `«${trimLabel(task, 40)}» — начато. А начать и есть самое трудное. Смотри, что выросло.`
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
          <Link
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
          </Link>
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
              {fromTest || fromOnb ? 'Дальше' : 'Дальше — в мой дом'}
            </span>
          </Link>
          <Button
            variant="ghost"
            className="h-11 text-muted-foreground"
            onClick={() => {
              setTask(nextUp.step ?? task)
              // первая сессия была двухминутной (FIRST_MINUTES) — «подольше» значит обычные 25, не те же 2
              setMinutes(25)
              setFirstEver(false)
              setGrownElement(null)
              setPhase('setup')
            }}
          >
            Хочу ещё — посидим подольше
          </Button>
        </div>
      ) : (
      <>
      {/* Три карточки итога (Shimmer: Win / Action / Insight) — сразу после находки, до кнопок: сначала «что вышло»,
          потом «что дальше». Третью человек заполняет одним тапом, можно не отвечать */}
      {restRevealed && !dayDone && <WinCards win={task} unfinished={unfinished} minutes={worked} next={nextUp.step} howWas={howWas} onHowWas={answerHowWas} />}
      {/* Этап 1 (research/24 C/A): «Как было?» по желанию, потом три пути — следующий шаг сразу с тем же котом /
          перерыв 5 минут / «на сегодня всё» + «когда следующий раз?». Раньше здесь были «план на завтра» и «ещё одна» */}
      {!dayDone ? (
        <div className="flex w-full flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              setGrownElement(null)
              setDoneVoice(null)
              setUnfinished(false)
              if (nextUp.step) void start(nextUp.step)
              else {
                setTask('')
                setPhase('setup')
              }
            }}
            onTouchStart={() => {}}
            className="btn-chunky block w-full select-none rounded-[16px] text-left outline-none"
          >
            <span className="btn-face flex min-h-[56px] flex-col justify-center rounded-[16px] bg-primary px-5 py-2 text-primary-foreground">
              <span className="text-[16px] font-bold">{unfinished ? 'Продолжить' : nextUp.step ? 'Следующий шаг' : 'Ещё одна сессия'}</span>
              {nextUp.step && <span className="line-clamp-1 text-[13px] opacity-80">«{trimLabel(nextUp.step, 60)}» · кот остаётся рядом</span>}
            </span>
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setBreakEnd(Date.now() + 5 * 60 * 1000)
                setPhase('break')
              }}
              className="glass glass-interactive press h-12 flex-1 rounded-2xl text-sm font-semibold"
            >
              Перерыв 5 минут
            </button>
            <button
              type="button"
              onClick={() => setDayDone(true)}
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
            {['Сегодня вечером', 'Завтра утром', 'Завтра вечером', 'Пока не знаю'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setNextTime(t)
                  if (t !== 'Пока не знаю')
                    void savePlan({ task: nextUp.queueTask ?? task, firstStep: nextUp.step ?? task, startTime: t })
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
                onClick={() => void import('@/lib/calendar').then((m) => m.downloadIcs(nextTime.toLowerCase(), nextTime === 'Завтра утром' ? '09:00' : '19:00', nextUp.step ?? task))}
                className="press mx-auto mt-2 inline-flex h-11 items-center rounded-full border border-white/10 px-4 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Добавить в календарь
              </button>
            )}
            {nextTime !== 'Пока не знаю' && (
              <div className="flex justify-center">
                <TgRemind plan={{ task: nextUp.queueTask ?? task, firstStep: nextUp.step ?? task, startTime: nextTime }} current />
              </div>
            )}
          </div>
          <Button render={<Link href="/app" />} nativeButton={false} variant="ghost" className="h-11 text-muted-foreground">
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
