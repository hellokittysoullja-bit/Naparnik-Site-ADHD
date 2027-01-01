import { lazy } from '@/lib/quick'

/**
 * Запись правил о словах и сборка их в регулярные выражения (said.ts, life.ts, lib/care-rules.ts, lib/care.ts):
 *  - `~` — любое окончание: «авари~» — авария, аварии, аварийный;
 *  - `\p{L}` — одна буква;
 *  - скобки не запоминают: `(а|б)` — это `(?:а|б)`.
 *
 * Текст к этому моменту в нижнем регистре и без «ё» (normalize.ts), поэтому буква — короткий класс. Настоящий `\p{L}` с
 * флагом u браузер разворачивает в сотни диапазонов на КАЖДОЕ вхождение: первая проверка фразы стоила четверть секунды на
 * компьютере и около секунды на слабом телефоне — ровно в тот момент, когда человек нажал «Разломать на шаг» (замер 29.12).
 */
const LETTER = 'а-яёa-zіїєґў'

export const pattern = (s: string): string =>
  s.replace(/\((?!\?)/g, '(?:').replace(/~/g, `[${LETTER}]*`).replace(/\\p\{L\}/g, `[${LETTER}]`)

export const rule = (s: string, flags = ''): RegExp => lazy(pattern(s), flags)
/** слово или выражение целиком: `\b` русских букв не знает */
export const word = (s: string, flags = ''): RegExp => rule(String.raw`(?<!\p{L})(${s})(?!\p{L})`, flags)

/** собрать при первом вопросе, а не при загрузке экрана */
export function once<T>(make: () => T): () => T {
  let made: { v: T } | null = null
  return () => (made ??= { v: make() }).v
}
