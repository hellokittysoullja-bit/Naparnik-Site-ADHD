/**
 * Звуки сессии: костёр, дождь, ровный шум. Синтез через WebAudio, ноль аудиофайлов.
 * Приём: звуковой фон на экране фокуса с выбором (Tiimo — плашка «Lo-fi beats» в углу таймера, Focus Friend — музыка
 * от музыкантов, Numo — белый шум; research/25-deep-teardowns). Музыку с правами нам брать неоткуда. Строго опт-ин.
 * Заявлений «улучшает концентрацию» не делаем.
 *
 * Звук обязан быть слышен из динамика телефона (владелец 26.12: «слышно только через наушники»). Динамик почти не играет
 * ниже ~500 Гц, а костёр был одним гулом до 320 Гц, и всё вместе — около −50 дБ. Поэтому у каждого звука есть слой в полосе
 * 500–5000 Гц; уровни замерены (e2e/ambient.spec.ts), тише их не делать.
 */
export type AmbientKind = 'fire' | 'rain' | 'noise'
export const AMBIENT_KINDS: { key: AmbientKind; label: string }[] = [
  { key: 'fire', label: 'Костёр' },
  { key: 'rain', label: 'Дождь' },
  { key: 'noise', label: 'Ровный шум' },
]

/** Слой: шум (белый или «коричневый») в полосе от–до, Гц, с громкостью; breath — медленное дыхание, доля громкости */
export type Layer = { brown: boolean; from: number; to: number; gain: number; breath?: number }
export const LAYERS: Record<AmbientKind, Layer[]> = {
  fire: [
    // гул пламени — для наушников и колонок
    { brown: true, from: 20, to: 320, gain: 0.07, breath: 0.3 },
    // шелест пламени — его и слышно из телефона
    { brown: true, from: 400, to: 3500, gain: 0.32, breath: 0.35 },
  ],
  rain: [{ brown: false, from: 600, to: 6000, gain: 0.12 }],
  noise: [
    { brown: true, from: 20, to: 900, gain: 0.08 },
    { brown: true, from: 500, to: 5000, gain: 0.32 },
  ],
}

let ctx: AudioContext | null = null
let running: { stop: () => void } | null = null

/**
 * iPhone: без этого звук страницы считается «фоновым» и молчит, когда телефон в беззвучном режиме, — а в наушниках играет.
 * 'playback' ставим только пока играет выбранный человеком звук: он глушит чужую музыку, поэтому просто так его не держим.
 * Есть в Safari 16.4+; в остальных браузерах свойства нет и ничего не происходит.
 */
function audioSession(type: 'playback' | 'auto') {
  try {
    const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession
    if (s) s.type = type
  } catch {
    /* старый Safari */
  }
}

function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
    }
    // не только 'suspended': после звонка у Safari состояние 'interrupted'
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    return ctx
  } catch {
    return null
  }
}

/** Разрешить звук прямо в касании: сам он начнётся позже (кот ещё едет на место), а браузеру нужен жест */
export function wakeAmbient() {
  audioCtx()
}

function noiseBuffer(ac: BaseAudioContext, brown: boolean) {
  const len = ac.sampleRate * 3
  const buffer = ac.createBuffer(1, len, ac.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.5
    } else data[i] = white
  }
  return buffer
}

/** Ровная основа звука. Отдельно от запуска — её же рисует замер громкости */
export function buildBed(ac: BaseAudioContext, kind: AmbientKind, out: AudioNode): AudioScheduledSourceNode[] {
  const sources: AudioScheduledSourceNode[] = []
  for (const l of LAYERS[kind]) {
    const src = ac.createBufferSource()
    src.buffer = noiseBuffer(ac, l.brown)
    src.loop = true
    const hp = ac.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = l.from
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = l.to
    const g = ac.createGain()
    g.gain.value = l.gain
    src.connect(hp).connect(lp).connect(g).connect(out)
    if (l.breath) {
      const lfo = ac.createOscillator()
      lfo.frequency.value = 0.13
      const depth = ac.createGain()
      depth.gain.value = l.gain * l.breath
      lfo.connect(depth).connect(g.gain)
      lfo.start()
      sources.push(lfo)
    }
    src.start()
    sources.push(src)
  }
  return sources
}

/** Короткий звук поверх основы: щелчок ветки или капля */
function pop(ac: AudioContext, out: AudioNode, kind: 'fire' | 'rain') {
  const t = ac.currentTime
  const o = ac.createOscillator()
  const g = ac.createGain()
  if (kind === 'fire') {
    const dur = 0.04 + Math.random() * 0.05
    o.type = 'triangle'
    o.frequency.value = 900 + Math.random() * 2200
    g.gain.setValueAtTime(0.03 + Math.random() * 0.05, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  } else {
    o.type = 'sine'
    o.frequency.setValueAtTime(1400 + Math.random() * 1600, t)
    o.frequency.exponentialRampToValueAtTime(500, t + 0.06)
    g.gain.setValueAtTime(0.012 + Math.random() * 0.02, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
  }
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + 0.12)
}

export function startAmbient(kind: AmbientKind) {
  if (running) return
  audioSession('playback')
  const ac = audioCtx()
  if (!ac) return

  const master = ac.createGain()
  master.connect(ac.destination)
  // Плавный вход за 1.5 с — звук «разгорается», а не включается
  master.gain.setValueAtTime(0, ac.currentTime)
  master.gain.linearRampToValueAtTime(1, ac.currentTime + 1.5)
  const sources = buildBed(ac, kind, master)

  let popTimer: number | null = null
  const next = () => {
    const wait = kind === 'fire' ? 180 + Math.random() * 900 : 120 + Math.random() * 500
    popTimer = window.setTimeout(() => {
      if (kind !== 'noise' && ac.state === 'running') pop(ac, master, kind)
      next()
    }, wait)
  }
  if (kind !== 'noise') next()

  // Страницу обновили посреди сессии или звук прервал звонок: без касания браузер молчит — оживаем по первому
  const wake = () => {
    if (ac.state !== 'running') ac.resume().catch(() => {})
  }
  const visible = () => document.visibilityState === 'visible' && wake()
  document.addEventListener('pointerup', wake)
  document.addEventListener('visibilitychange', visible)

  running = {
    stop() {
      if (popTimer) window.clearTimeout(popTimer)
      document.removeEventListener('pointerup', wake)
      document.removeEventListener('visibilitychange', visible)
      // Плавное затухание — костёр гаснет, а не обрывается
      const t = ac.currentTime
      master.gain.cancelScheduledValues(t)
      master.gain.setValueAtTime(master.gain.value, t)
      master.gain.linearRampToValueAtTime(0, t + 0.8)
      window.setTimeout(() => {
        for (const s of sources) s.stop()
        master.disconnect()
        if (!running) audioSession('auto')
      }, 900)
    },
  }
}

export function stopAmbient() {
  if (!running) return
  const r = running
  running = null
  r.stop()
}
