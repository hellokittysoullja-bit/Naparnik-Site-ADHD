import { clsx, type ClassValue } from 'clsx'
import { mergeClasses } from './merge-classes'
import { startOf } from './start-of'

export function cn(...inputs: ClassValue[]) {
  return mergeClasses(clsx(inputs))
}

/**
 * Обрезка по границе слова: рваное «созда…» на кнопке-герое читается как брак.
 * Если первое слово длиннее лимита — режем жёстко, чтобы не вернуть пустоту.
 */
export function trimLabel(label: string, max: number): string {
  const clean = label.trim()
  if (clean.length <= max) return clean
  const cut = startOf(clean, max)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…'
}

/** «Открыть файл» внутри фразы: меньше становится только первая буква, «МФЦ» и «Маша» остаются как есть */
export const lowerFirst = (t: string): string => (/^\p{Lu}(?!\p{Lu})/u.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t)
