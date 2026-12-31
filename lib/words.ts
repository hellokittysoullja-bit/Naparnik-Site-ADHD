import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent } from 'react'
import { nameless } from './break-task'
import { CARE, type Care, type CareKey } from './care-lines'
import { NO_DEALS } from './dump-lines'
import { atTouch, inIdle, lazyCode } from './lazy-part'

/**
 * Понимание слов человека для экранов (30.12): беда, чувства, списки. Правила (lib/words-full.ts) растут с каждым найденным
 * случаем и весят больше половины самого экрана, поэтому в первую загрузку не входят: на медленной сети Фокус и «Дела»
 * открывались на полсекунды позже. Едут они следом за экраном и котом, а по первому касанию — сразу, и дальше живут в памяти:
 * сеть им больше не нужна.
 *  - `useWords()` — на экране с полем: перерисует его сам, когда правила приедут;
 *  - `usePress()` — нажатие, которое без правил решать нельзя: пришло раньше них — подождёт (доли секунды);
 *  - `words()` — то же вне React.
 * Пока правил нет (и если сеть пропала именно в этот миг), отвечают простые: самые прямые слова о беде и деление по строкам.
 */
export type Words = typeof import('./words-full')

const near = (...parts: string[]) => new RegExp(String.raw`(?<!\p{L})(?:${parts.join('|').replace(/ /g, String.raw`\s+`)})(?!\p{L})`, 'iu')
/** «не хочу жить в общаге», «умереть со смеху» — не беда: слова должны стоять в конце фразы */
const END = String.raw`(?=\s*(?:$|[.,;!?\n]))`
const WHO = String.raw`(?:реб[её]н(?:ок|ка)|сына?|доч(?:ь|ка|ку)|мам[ау]|пап[ау]|бабушк[ау]|дедушк[ау]|мужа?|жен[ау]|человека?)`
const HOME = String.raw`(?:квартира|дом|кухня|балкон|проводка|розетка|машина|масло|подъезд)`
/** «реферат про суицид» — тема, а не беда; «если пахнет газом, звонить 104» — совет из нашего же плана */
const TOPIC = near(String.raw`^\s*если|про|об?|тем[аеуы]|реферат|доклад|эссе|сочинение|книг\p{L}*|фильм\p{L}*|стать[юияе]|лекци\p{L}*|(?:про)?чита\p{L}+`)
/** Всё, что узнаёт этот список, узнают и полные правила (tests/unit/words.test.ts) */
const PLAIN: readonly (readonly [CareKey, RegExp])[] = [
  [
    'life',
    near(
      String.raw`(?:не хочу (?:больше )?жить|жить (?:больше )?не хочу|хочу (?:умереть|сдохнуть)|(?:убить|убью) себя|покончить с (?:собой|жизнью)|суицид|самоубийство)${END}`,
      String.raw`незачем жить|жить незачем|(?:по)?вешусь|хочу (?:повеситься|вскрыться)|(?:порезать|вскрыть|порезала?|вскрыла?) (?:себе )?вены|прыгну(?:ть)? с (?:крыши|балкона|моста)|наглотал(?:ся|ась) таблеток`,
    ),
  ],
  [
    '103',
    near(
      String.raw`(?:вызвать|вызови(?:те)?|нужна|звонить в|звоню в) скор(?:ую|ая)(?! \p{L}+(?:ую|ая)(?!\p{L}))|скорую (?:вызвать|срочно|сюда)|${WHO} не (?:дышит|просыпается)|без сознания|потеряла? сознание|(?<!как )задыха(?:юсь|ется)(?! от| когда | на бегу| при )|(?:нечем|не могу) дышать${END}`,
      String.raw`у \p{L}+ (?:инсульт|инфаркт)|передозировка|кровь (?:не останавливается|хлещет)|истека(?:ю|ет) кровью|(?:начались роды|отошли воды|рожаю)|${WHO} подавил(?:ся|ась)`,
    ),
  ],
  ['101', near(String.raw`пожар(?:${END}|(?= (?:в|на|у|срочно|помогите)(?!\p{L})))|(?:горит|загорел(?:ся|ась|ось)) ${HOME}|${HOME} (?:горит|загорел(?:ся|ась|ось))|(?:вызвать|вызови(?:те)?) пожарных`)],
  ['104', near(String.raw`(?:пахнет|воняет) газом|газом (?:пахнет|воняет)|запах газа|утечка газа`)],
  ['102', near(String.raw`(?:вызвать|вызови(?:те)?) (?:полицию|ментов)|полицию (?:вызвать|срочно)|на (?:меня|нас) напали?|ломятся в дверь`)],
  ['harm', near(String.raw`(?:меня|(?:муж|отец|отчим|парень)(?: меня)?) (?:бь[её]т(?! (?:током|озноб|рекорд))|избил[аи]?|избивает|изнасиловал[аи]?|насилуют|душит (?:муж|отец|отчим|парень)|душит${END})`)],
  ['lost', near(String.raw`(?:пропала?|потерял(?:ся|ась)) ${WHO}|${WHO} (?:пропала?|потерял(?:ся|ась))${END}`)],
  ['112', near(String.raw`${WHO} тонет|тонет ${WHO}`)],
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
    const items = (rows(text).length ? parse(text) : []).filter((i) => !nameless(i))
    return items.length || !text.trim() ? { items } : { items, reply: NO_DEALS }
  },
}

let full: Words | null = null
const waiting = new Set<() => void>()
const get = lazyCode(() => import('./words-full'))
/** сеть моргнула — следующий вызов попробует снова (на экране с полем пробует сам, пока не выйдет: keepTrying) */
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
  useEffect(() => (full ? undefined : (later ? inIdle : atTouch)(() => loadWords().then(() => true))), [later])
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
