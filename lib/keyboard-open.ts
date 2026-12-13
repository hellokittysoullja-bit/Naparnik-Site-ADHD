/**
 * Открыта ли экранная клавиатура, которая СЖИМАЕТ окно (13.12, запись экрана владельца из мини-аппа на iPhone).
 * Safari на iPhone клавиатуру кладёт поверх страницы, высота окна не меняется. А Telegram на iPhone (и Chrome на
 * Android) уменьшает само окно: экраны высотой «весь экран» (100dvh) сжимались, кот на Доме обрезался сверху, а меню
 * «Дом / Фокус / Мир» всплывало над клавиатурой и ложилось на кнопки Фокуса. Теперь, пока клавиатура открыта, экраны
 * держат прежнюю высоту (`--vh` вместо 100dvh — владелец: «дизайн не меняется, мир не двигается»), клавиатура ложится
 * поверх, как в Safari, а меню прячется (правила `html[data-kb]` в globals.css).
 *
 * Признак: фокус в поле ввода И окно ниже своей обычной высоты больше чем на 120 px. Обычная высота — наибольшая,
 * пока поле не в фокусе (Telegram раскрывает окно на весь экран уже после загрузки), и заново при смене ширины
 * (поворот экрана). Там, где клавиатура окно не сжимает, признак не ставится никогда — ничего не меняется.
 */
const TEXT = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=reset]), textarea, select, [contenteditable]:not([contenteditable=false])'

export const KB_GAP = 120
export const KB_EVENT = 'naparnik:kb'
/** пороги «низкого экрана» (варианты short-N в globals.css): под клавиатурой их решает высота окна до неё */
const SHORT = [600, 620, 699]

export function typing(el: Element | null): boolean {
  return el instanceof HTMLElement && el.matches(TEXT)
}

/** Чистое решение для тестов: открыта ли клавиатура при такой высоте окна, обычной высоте и фокусе */
export function keyboardOpen(height: number, base: number, focused: boolean): boolean {
  return focused && base - height > KB_GAP
}

export function watchKeyboard(): () => void {
  const root = document.documentElement
  let width = window.innerWidth
  let base = window.innerHeight
  let timer = 0
  const check = () => {
    const h = window.innerHeight
    if (window.innerWidth !== width) {
      width = window.innerWidth
      base = h
    }
    const focused = typing(document.activeElement)
    if (!focused && h > base) base = h
    const open = keyboardOpen(h, base, focused)
    if (open) root.style.setProperty('--vh', `${base}px`)
    else root.style.removeProperty('--vh')
    for (const n of SHORT) root.toggleAttribute(`data-kb-${n}`, open && base <= n)
    if (open !== root.hasAttribute('data-kb')) {
      root.toggleAttribute('data-kb', open)
      window.dispatchEvent(new Event(KB_EVENT))
    }
  }
  // фокус уходит с поля раньше, чем закрывается клавиатура, и переходит на соседнее поле — смотрим после этого
  const later = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(check, 50)
  }
  window.addEventListener('resize', check)
  window.visualViewport?.addEventListener('resize', check)
  document.addEventListener('focusin', check)
  document.addEventListener('focusout', later)
  check()
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('resize', check)
    window.visualViewport?.removeEventListener('resize', check)
    document.removeEventListener('focusin', check)
    document.removeEventListener('focusout', later)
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
