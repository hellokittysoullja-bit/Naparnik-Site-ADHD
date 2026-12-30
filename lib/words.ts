import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent } from 'react'
import { CARE, type Care, type CareKey } from './care-lines'
import { NO_DEALS } from './dump-lines'
import { whenIdle } from './idle'
import { lazyCode } from './lazy-part'

/**
 * Понимание слов человека для экранов (30.12): беда, чувства, списки. Правила (lib/words-full.ts) растут с каждым найденным
 * случаем и весят больше половины самого экрана, поэтому в первую загрузку не входят: на медленной сети Фокус и «Дела»
 * открывались на полсекунды позже. Едут они сразу следом за первым кадром и дальше живут в памяти: сеть им больше не нужна.
 *  - `useWords()` — на экране с полем: перерисует его сам, когда правила приедут;
 *  - `usePress()` — нажатие, которое без правил решать нельзя: пришло раньше них — подождёт (доли секунды);
 *  - `words()` — то же вне React.
 * Пока правил нет (и если сеть пропала именно в этот миг), отвечают простые: самые прямые слова о беде и деление по строкам.
 */
export type Words = typeof import('./words-full')

const near = (s: string, end = '') => new RegExp(String.raw`(?<!\p{L})(?:${s})(?!\p{L})${end}`, 'iu')
/** «не хочу жить в общаге», «умереть со смеху» — не беда: слова должны стоять в конце фразы */
const END = String.raw`(?=\s*(?:$|[.,;!?\n]))`
/** «реферат про суицид» — тема, а не беда; «если пахнет газом, звонить 104» — совет из нашего же плана */
const TOPIC = near(String.raw`^\s*если|про|об?|тем[аеуы]|реферат|доклад|эссе|сочинение|книг\p{L}*|фильм\p{L}*|стать[юияе]|лекци\p{L}*`)
/** Всё, что узнаёт этот список, узнают и полные правила (tests/unit/words.test.ts) */
const PLAIN: readonly (readonly [CareKey, RegExp])[] = [
  ['life', near(String.raw`не\s+хочу\s+(?:больше\s+)?жить|жить\s+(?:больше\s+)?не\s+хочу|хочу\s+(?:умереть|сдохнуть)|(?:убить|убью)\s+себя|покончить\s+с\s+(?:собой|жизнью)|суицид|(?:порезать|вскрыть)\s+(?:себе\s+)?вены`, END)],
  ['103', near(String.raw`вызвать\s+скорую|вызови(?:те)?\s+скорую|нужна\s+скорая|(?:реб[её]нок|муж|мама|папа|человек)\s+не\s+дышит|без\s+сознания`, END)],
  ['101', near(String.raw`пожар|горит\s+(?:квартира|дом|кухня)|(?:квартира|дом|кухня)\s+горит`, END)],
  ['104', near(String.raw`(?:пахнет|воняет)\s+газом|утечка\s+газа`, END)],
  ['102', near(String.raw`(?:вызвать|вызови(?:те)?)\s+полицию`, END)],
  ['harm', near(String.raw`меня\s+(?:бь[её]т|избивает|изнасиловал[аи]?)`)],
]
const plainCare = (text: string): Care | null => {
  const key = TOPIC.test(text) ? null : PLAIN.find(([, r]) => r.test(text))?.[0]
  return key ? CARE[key] : null
}
const asIs = (t: string) => t.replace(/^\s*(?:[-–—•*]|\d{1,3}[.)])(?!\d)\s*/, '').replace(/\s+/g, ' ').trim()
const rows = (text: string) => text.split(/\n|;\s/).map(asIs).filter((t) => /[\p{L}\p{N}]/u.test(t))

/** простые правила: ничего не теряют, но понимают меньше */
export const plain: Words = {
  careOf: plainCare,
  feelingOf: () => null,
  isFeeling: () => false,
  asWritten: asIs,
  splitDump: rows,
  listOf: rows,
  pastedList: (said, value, from, to) => (/\S\s*\n\s*\S/.test(said) ? value.slice(0, from ?? value.length) + rows(said).join('; ') + value.slice(to ?? value.length) : null),
  readDump(text, parse = rows) {
    const care = plainCare(text)
    if (care) return { items: [], reply: care.line, care: care.key, left: text.trim() }
    const items = rows(text).length ? parse(text) : []
    return items.length || !text.trim() ? { items } : { items, reply: NO_DEALS }
  },
}

let full: Words | null = null
const waiting = new Set<() => void>()
const get = lazyCode(() => import('./words-full'))
/** сеть моргнула — следующий вызов попробует снова */
export async function loadWords(): Promise<Words> {
  if (full) return full
  full = await get()
  waiting.forEach((tell) => tell())
  return full
}
export const words = (): Words => full ?? plain

const listen = (tell: () => void) => {
  waiting.add(tell)
  return () => void waiting.delete(tell)
}
/** Правила для экрана; пока едут — простые. `later` — экрану, где до своих слов далеко (тест СДВГ): сеть нужнее первому экрану */
export function useWords(later = false): Words {
  useEffect(() => {
    const load = () => void loadWords().catch(() => {})
    if (later) whenIdle(load)
    else load()
    window.addEventListener('online', load)
    return () => window.removeEventListener('online', load)
  }, [later])
  return useSyncExternalStore(listen, words, () => plain)
}

/** столько нажатие ждёт правил: дольше — значит, сети нет, и отвечают простые */
const PATIENCE_MS = 2500
/** кусок кода, если он есть или вот-вот будет; сети нет — null */
export const soon = <T>(load: () => Promise<T>): Promise<T | null> => Promise.race([load(), new Promise<null>((go) => setTimeout(go, PATIENCE_MS, null))]).catch(() => null)
export const soonWords = async (): Promise<Words> => (await soon(loadWords)) ?? words()

/**
 * Нажатие, которому нужны правила. Обычно они уже тут, и оно срабатывает сразу; нет — один раз, как только приедут.
 * `atOnce` — то, что браузер разрешает только в самом касании (звук)
 */
export function usePress<A extends unknown[]>(press: (...args: A) => void, atOnce?: () => void): (...args: A) => void {
  const now = useRef<typeof press | null>(null)
  useLayoutEffect(() => {
    now.current = press
    return () => void (now.current = null)
  })
  const held = useRef(false)
  return (...args) => {
    if (full) return press(...args)
    if (held.current) return
    held.current = true
    atOnce?.()
    // после ожидания — нажатие с нынешнего экрана: он уже перерисован с правилами. Ушли с экрана — нажимать нечего
    void soonWords().then(() =>
      setTimeout(() => {
        held.current = false
        now.current?.(...args)
      }),
    )
  }
}

/** Экран, который решает, чем открыться, по словам из адреса или памяти: false — правила ещё едут, рисовать рано */
export function useWordsFor(text: string): boolean {
  const [ready, setReady] = useState(() => !text.trim() || full !== null)
  useEffect(() => {
    if (!ready) void soonWords().then(() => setReady(true))
  }, [ready])
  return ready
}

/** Обработчик вставки для полей «одно дело»: Дом, Фокус, знакомство. Список остаётся списком (№67) */
export function pasteInto(e: ClipboardEvent<HTMLInputElement>, set: (v: string) => void): void {
  const { value, selectionStart, selectionEnd } = e.currentTarget
  const list = words().pastedList(e.clipboardData.getData('text'), value, selectionStart, selectionEnd)
  if (list === null) return
  e.preventDefault()
  set(list)
}
