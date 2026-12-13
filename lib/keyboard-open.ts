/**
 * Клавиатура, которая СЖИМАЕТ окно (13.12, запись экрана владельца из мини-аппа на iPhone). Safari на iPhone клавиатуру
 * кладёт поверх страницы, высота окна не меняется. А Telegram на iPhone (и Chrome на Android) уменьшает само окно:
 * экраны высотой «весь экран» (100dvh) перестраивались — мир уезжал вверх, кот обрезался, меню «Дом / Фокус / Мир»
 * всплывало над клавиатурой. Владелец: «дизайн не меняется, мир не двигается, пока пишу».
 *
 * Поэтому экран «замораживается» в высоте окна до клавиатуры: `--vh` (её читают экраны вместо 100dvh), атрибуты
 * `data-kb-N` (варианты short-N в globals.css) и `data-kb` (меню прячется — иначе оно всплыло бы над клавиатурой).
 *  - Замораживается в момент фокуса в поле, ДО того как окно начнёт сжиматься: Telegram может сжимать окно за
 *    несколько шагов, и ни один промежуточный кадр не перестраивается. Пока окно не сжато, заморозка ничего не меняет:
 *    `--vh` равна настоящей высоте.
 *  - Отпускается, когда поле без фокуса И окно вернулось к полной высоте. Фокус уходит раньше, чем уезжает клавиатура:
 *    отпусти мы сразу, экран на время её ухода перестроился бы под маленькое окно — тот самый прыжок. Страховка — 1 с.
 *  - Касание мимо полей и кнопок (небо, кот) убирает клавиатуру сразу, как в нативных приложениях: WebView на iPhone
 *    сам этого не делает.
 * Обычная высота — наибольшая без заморозки (Telegram раскрывает окно на весь экран уже после загрузки) и заново при
 * смене ширины (поворот). Там, где клавиатура окно не сжимает, кадр не меняется ни на пиксель.
 */
const TEXT = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=reset]), textarea, select, [contenteditable]:not([contenteditable=false])'
const ACTIVE = 'a, button, input, textarea, select, label, summary, [role=button], [role=link], [role=slider], [role=switch], [contenteditable]:not([contenteditable=false]), [tabindex]:not([tabindex="-1"])'

export const KB_EVENT = 'naparnik:kb'
/** сколько ждём, пока окно вернётся к полной высоте после ухода фокуса */
export const RELEASE_MS = 1000
/** пороги «низкого экрана» (варианты short-N в globals.css): под клавиатурой их решает высота окна до неё */
export const SHORT = [600, 620, 699] as const

export function typing(el: Element | null): boolean {
  return el instanceof HTMLElement && el.matches(TEXT)
}

export type KbState = { width: number; base: number; frozen: boolean; releaseBy: number }
export type KbInput = { width: number; height: number; focused: boolean; now: number }

export function initialKb(width: number, height: number): KbState {
  return { width, base: height, frozen: false, releaseBy: 0 }
}

/** Чистый шаг решения (тесты — tests/unit/keyboard-open.test.ts) */
export function stepKb(s: KbState, i: KbInput): KbState {
  let { base, frozen, releaseBy } = s
  if (i.width !== s.width) base = i.height
  // окно выросло — это не клавиатура: новая обычная высота (раскрытие на весь экран, ушла клавиатура)
  if (i.height > base) base = i.height
  if (i.focused) {
    frozen = true
    releaseBy = 0
  } else if (frozen) {
    if (!releaseBy) releaseBy = i.now + RELEASE_MS
    // держим, пока окно ещё сжато клавиатурой, которая уезжает
    if (i.height >= base || i.now >= releaseBy) {
      frozen = false
      releaseBy = 0
    }
  }
  return { width: i.width, base, frozen, releaseBy }
}

/** Окно сжато, пока экран заморожен: меню прячется, «низкий экран» решает высота до клавиатуры */
export function shrunk(s: KbState, height: number): boolean {
  return s.frozen && height < s.base
}

export function watchKeyboard(): () => void {
  const root = document.documentElement
  let s = initialKb(window.innerWidth, window.innerHeight)
  let timer = 0
  const apply = () => {
    const h = window.innerHeight
    s = stepKb(s, { width: window.innerWidth, height: h, focused: typing(document.activeElement), now: Date.now() })
    const kb = shrunk(s, h)
    if (s.frozen) root.style.setProperty('--vh', `${s.base}px`)
    else root.style.removeProperty('--vh')
    for (const n of SHORT) {
      const on = kb && s.base <= n
      if (on !== root.hasAttribute(`data-kb-${n}`)) root.toggleAttribute(`data-kb-${n}`, on)
    }
    if (kb !== root.hasAttribute('data-kb')) {
      root.toggleAttribute('data-kb', kb)
      window.dispatchEvent(new Event(KB_EVENT))
    }
    window.clearTimeout(timer)
    // фокус ушёл, а окно ещё сжато: проверим ещё раз к сроку страховки (resize придёт раньше, если окно вырастет)
    if (s.frozen && s.releaseBy) timer = window.setTimeout(apply, Math.max(0, s.releaseBy - Date.now()) + 10)
  }
  // фокус переходит с поля на соседнее поле через «ничей» миг — решаем после него
  const later = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(apply, 0)
  }
  // касание мимо полей и кнопок убирает клавиатуру
  const tapAway = (e: PointerEvent) => {
    const el = document.activeElement
    if (!typing(el)) return
    const t = e.target
    if (t instanceof Element && t.closest(ACTIVE)) return
    ;(el as HTMLElement).blur()
  }
  window.addEventListener('resize', apply)
  window.visualViewport?.addEventListener('resize', apply)
  document.addEventListener('focusin', apply)
  document.addEventListener('focusout', later)
  document.addEventListener('pointerdown', tapAway, true)
  apply()
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('resize', apply)
    window.visualViewport?.removeEventListener('resize', apply)
    document.removeEventListener('focusin', apply)
    document.removeEventListener('focusout', later)
    document.removeEventListener('pointerdown', tapAway, true)
    root.removeAttribute('data-kb')
    root.style.removeProperty('--vh')
    for (const n of SHORT) root.removeAttribute(`data-kb-${n}`)
  }
}

/** Высота окна для раскладки: под клавиатурой — высота до неё (--vh), иначе — настоящая */
export function layoutHeight(): number {
  const v = parseFloat(document.documentElement.style.getPropertyValue('--vh'))
  return Number.isFinite(v) && v > 0 ? v : window.innerHeight
}
