/**
 * Звук награды: мягкий пентатонический перезвон через WebAudio.
 * Без аудиофайлов — синтез на месте, ноль байт трафика.
 * Уважает prefers-reduced-motion: беззвучно выходит.
 */

import type { Rarity } from '@/lib/island-elements'

let ctx: AudioContext | null = null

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
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function note(ac: AudioContext, freq: number, at: number, dur: number, gain: number, out: AudioNode = ac.destination) {
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.02)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  osc.connect(g)
  g.connect(out)
  osc.start(at)
  osc.stop(at + dur + 0.05)
}

/* Пентатоника ля-мажор: любые сочетания звучат мягко, без диссонанса */
const SCALE = [440, 494, 554, 659, 740, 880]

/**
 * Перезвон по тиру редкости: чем реже находка, тем длиннее
 * и выше восходящая фраза. landmark = спокойное двузвучие.
 */
export function playRewardChime(rarity: Rarity | 'landmark') {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return
  }
  const ac = audioCtx()
  if (!ac) return
  const t = ac.currentTime + 0.02

  if (rarity === 'landmark') {
    note(ac, SCALE[0], t, 0.5, 0.05)
    note(ac, SCALE[2], t + 0.12, 0.6, 0.045)
    return
  }
  if (rarity === 'common') {
    note(ac, SCALE[1], t, 0.4, 0.05)
    note(ac, SCALE[3], t + 0.1, 0.5, 0.045)
    return
  }
  if (rarity === 'uncommon') {
    note(ac, SCALE[1], t, 0.35, 0.05)
    note(ac, SCALE[3], t + 0.1, 0.4, 0.05)
    note(ac, SCALE[4], t + 0.22, 0.6, 0.045)
    return
  }
  // rare: восходящая фраза с верхней октавой
  note(ac, SCALE[0], t, 0.3, 0.05)
  note(ac, SCALE[2], t + 0.1, 0.32, 0.05)
  note(ac, SCALE[4], t + 0.22, 0.36, 0.05)
  note(ac, SCALE[5], t + 0.36, 0.9, 0.055)
}

/**
 * Звук-выдох момента старта: два тихих нисходящих тона,
 * как «садимся, начинаем». Противоположность фанфарам —
 * старт должен успокаивать, а не будоражить.
 */
export function playStartSigh() {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return
  }
  const ac = audioCtx()
  if (!ac) return
  const t = ac.currentTime + 0.02
  note(ac, SCALE[3], t, 0.5, 0.035)
  note(ac, SCALE[1], t + 0.18, 0.9, 0.03)
}

/**
 * Кот зовёт с паузы: три мягких восходящих тона, чуть громче старта. Это напоминание, а не украшение, поэтому «уменьшить
 * движение» его не глушит: иначе человек, который отошёл от экрана, обещанного не услышит.
 */
export function playPauseCall() {
  const ac = audioCtx()
  if (!ac) return
  const t = ac.currentTime + 0.02
  note(ac, SCALE[2], t, 0.45, 0.09)
  note(ac, SCALE[3], t + 0.2, 0.45, 0.09)
  note(ac, SCALE[5], t + 0.4, 0.9, 0.08)
}

/** Разрешение на звук браузер даёт только в самом касании, а звонок нужен позже: просим его на «Начали» и «Поехали» */
export const wakeSound = (): void => void audioCtx()

/**
 * Время вышло: три восходящих тона дважды, в четыре раза громче выдоха старта (30.12: конец сессии проходил почти
 * неслышно). Это сигнал, а не украшение, поэтому «уменьшить движение» его не глушит. `at` — по часам звука
 */
function ring(ac: AudioContext, at: number): () => void {
  const out = ac.createGain()
  out.connect(ac.destination)
  for (const from of [at, at + 1.2]) {
    note(ac, SCALE[2], from, 0.5, 0.14, out)
    note(ac, SCALE[3], from + 0.18, 0.5, 0.14, out)
    note(ac, SCALE[5], from + 0.36, 1, 0.12, out)
  }
  return () => out.disconnect()
}

let planned: { at: number; stop: () => void } | null = null
/** Сессия ушла в фоновую вкладку: её таймеры браузер будит раз в минуту, а часы звука идут точно — звонок ставим заранее */
export function ringIn(seconds: number): void {
  const ac = audioCtx()
  if (!ac) return
  hushRing()
  const at = ac.currentTime + seconds
  planned = { at, stop: ring(ac, at) }
}
/** Вернулся на экран: дальше звонит он сам. Прозвеневшее остаётся прозвеневшим — второй раз на то же время не зовём */
export function hushRing(): void {
  if (!planned || !ctx || ctx.currentTime >= planned.at) return
  planned.stop()
  planned = null
}
export function playTimeUp(): void {
  const ac = audioCtx()
  if (!ac) return
  hushRing()
  if (!planned) ring(ac, ac.currentTime + 0.02)
  planned = null
}

/**
 * А3 · Мурчание при поглаживании: низкий тон с тремоло 24 Гц —
 * акустическая сигнатура настоящего кошачьего мурлыканья. Тихое
 * (gain ≤ 0.05), короткое, только по явному тапу пользователя.
 * Мультисенсорная награда: визуал (восторг) + хаптика + звук.
 */
export function playPurr() {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return
  }
  const ac = audioCtx()
  if (!ac) return
  const t = ac.currentTime + 0.01
  const dur = 0.7

  const master = ac.createGain()
  master.gain.setValueAtTime(0, t)
  master.gain.linearRampToValueAtTime(0.05, t + 0.09)
  master.gain.setValueAtTime(0.05, t + dur - 0.22)
  master.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  master.connect(ac.destination)

  // Тремоло мурчания
  const lfo = ac.createOscillator()
  lfo.frequency.value = 24
  const lfoGain = ac.createGain()
  lfoGain.gain.value = 0.03
  lfo.connect(lfoGain)
  lfoGain.connect(master.gain)

  const low = ac.createOscillator()
  low.type = 'sine'
  low.frequency.value = 52
  const mid = ac.createOscillator()
  mid.type = 'sine'
  mid.frequency.value = 78
  const midGain = ac.createGain()
  midGain.gain.value = 0.4
  low.connect(master)
  mid.connect(midGain)
  midGain.connect(master)

  low.start(t)
  mid.start(t)
  lfo.start(t)
  low.stop(t + dur + 0.05)
  mid.stop(t + dur + 0.05)
  lfo.stop(t + dur + 0.05)
}

/**
 * Печать падает на листок закрытого дела (31.12): короткий удар и шорох бумаги, следом восходящий перезвон. Динамик
 * телефона ниже ~500 Гц почти не играет, поэтому удар слышен шорохом 1–3 кГц, а не низким гулом.
 */
export function playStamp() {
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const ac = audioCtx()
  if (!ac) return
  const t = ac.currentTime + 0.005
  const knock = ac.createOscillator()
  const body = ac.createGain()
  knock.frequency.setValueAtTime(420, t)
  knock.frequency.exponentialRampToValueAtTime(90, t + 0.09)
  body.gain.setValueAtTime(0.2, t)
  body.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
  knock.connect(body).connect(ac.destination)
  knock.start(t)
  knock.stop(t + 0.18)
  const n = Math.round(ac.sampleRate * 0.06)
  const paper = ac.createBuffer(1, n, ac.sampleRate)
  const data = paper.getChannelData(0)
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2
  const rustle = ac.createBufferSource()
  const band = ac.createBiquadFilter()
  const loud = ac.createGain()
  rustle.buffer = paper
  band.type = 'bandpass'
  band.frequency.value = 1700
  band.Q.value = 0.7
  loud.gain.value = 0.16
  rustle.connect(band).connect(loud).connect(ac.destination)
  rustle.start(t)
  note(ac, SCALE[2], t + 0.12, 0.32, 0.05)
  note(ac, SCALE[4], t + 0.24, 0.36, 0.05)
  note(ac, SCALE[5], t + 0.38, 0.9, 0.055)
}
