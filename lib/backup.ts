import { anew, asDeals, dealDone, isOwn, isWhole, sameIdea, sameText, unsaved, type Deal, type DealStep } from './deals'
import { isForgotten, peekForgotten, type Tomb } from './forgotten'
import { addPlans, plansIn } from './memory'
import { dayKey } from './plan-when'
import { tgBridge } from './tg-webapp'
import { CORE, syncable } from './tg-cloud'

/**
 * Копия памяти файлом (29.12, №166). Дела и остров живут только на этом телефоне: сменил его, стёр данные сайта, Safari
 * сам почистил сайт, который неделю не открывали, — и всё пропадало. Копия на сервере готова, но ждёт хранилища
 * (lib/vault); файл работает уже сейчас — без сервера, без сети и без бота. В мини-аппе Telegram память и так
 * копируется в облако человека (lib/tg-cloud.ts).
 *
 * Возврат ничего не убавляет: чего на телефоне нет — берётся из файла, списки складываются, в споре за одно и то же
 * прав телефон. Записать целиком не вышло — телефон остаётся каким был.
 */

/** Живёт только здесь: связка с ботом и её пропуск, согласие на cookie, идущая сессия, незаконченный тест, служебные метки */
const HERE_ONLY = new Set(
  ['tg', 'vaultLinked', 'activeSession', 'cookies', 'homeAt', 'visit', 'pendingAttribution', 'autoStart', 'onb-break', 'sdvg'].map((k) => `naparnik:${k}`),
)
const inCopy = (key: string) => syncable(key) && !HERE_ONLY.has(key)
/** списки, где новое лежит сверху; остальные растут вниз */
const NEW_FIRST = new Set(['naparnik:deals', 'naparnik:thoughts', 'naparnik:cards', 'naparnik:my-ready'])
const HEAD = '{"app":"naparnik"'

type Memory = Record<string, string>
type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/** память этого телефона; null — хранилище закрыто (Safari без cookie) и в этом визите ничего не записано */
function memoryHere(): Memory | null {
  const out: Memory = {}
  let open = true
  try {
    for (const k of Object.keys(window.localStorage)) {
      const v = inCopy(k) ? window.localStorage.getItem(k) : null
      if (v !== null) out[k] = v
    }
  } catch {
    open = false
  }
  // телефон не дал записать дело — оно живёт до закрытия страницы, и файл для него единственное спасение
  for (const [k, v] of unsaved) out[k] = v
  return open || Object.keys(out).length > 0 ? out : null
}

const filled = (raw: string | undefined) => raw !== undefined && !['', 'null', '[]', '{}', '0'].includes(raw)

/** есть ли на телефоне что беречь: знакомство, старты, дела, разговор */
export function hasMemory(): boolean {
  const m = memoryHere()
  return m !== null && CORE.some((k) => filled(m[k]))
}

export function makeCopy(now = new Date()): { name: string; text: string } {
  const day = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  const world = `${window.location.origin}/app/world`
  return {
    name: `Напарник, копия ${day}.txt`,
    text: [
      `Это копия твоего острова, дел и разговора с Напарником. ${day} ${now.getFullYear()}.`,
      '',
      'Как вернуть всё на другом телефоне:',
      `1. Открой там ${world}`,
      '2. Внизу нажми «Вернуть из копии» и выбери этот файл.',
      '',
      'Внутри наш разговор, поэтому не отправляй файл чужим. Строка ниже для Напарника, менять её не надо.',
      '',
      `${HEAD},"v":1,"at":${JSON.stringify(now.toISOString())},"data":${JSON.stringify(memoryHere() ?? {})}}`,
      '',
    ].join('\n'),
  }
}

/** Что лежит в файле. foreign — это не копия Напарника, broken — копия пришла не целиком */
export function readCopy(text: string): Memory | 'foreign' | 'broken' {
  const from = text.indexOf(HEAD)
  if (from < 0) return 'foreign'
  const got = parse(text.slice(from, text.lastIndexOf('}') + 1))
  if (!isRow(got) || !isRow(got.data)) return 'broken'
  const data: Memory = {}
  for (const [k, v] of Object.entries(got.data)) if (inCopy(k) && typeof v === 'string') data[k] = v
  return data
}

/**
 * Шаги одного дела с двух телефонов. Ни один не пропадает: раньше побеждало дело, где сделано больше, и шаги, дописанные
 * здесь, исчезали. Отметка «сделано» не снимается; тот же шаг остаётся в здешних словах. Сделанное из копии встаёт на своё
 * место, а ждущее — за тем шагом, после которого стояло; не после чего — в конец: следующим останется здешний шаг
 */
function joinSteps(mine: DealStep[], old: DealStep[]): DealStep[] {
  const out = mine.map((s) => ({ ...s }))
  const free = new Set(out)
  const twins = new Map<DealStep, DealStep>()
  // одинаковых шагов в деле бывает два: сначала сделанный к сделанному, а ждущий к ждущему (с конца: делают сверху вниз) —
  // иначе с каждым возвратом отметок становилось бы больше
  for (const like of [sameText, sameIdea])
    for (const level of [true, false])
      for (const o of level ? [...old].reverse() : old) {
        const left = [...free].filter((s) => like(s.text, o.text) && (!level || !s.done === !o.done))
        const m = twins.has(o) ? undefined : left.at(level ? -1 : 0)
        if (!m) continue
        twins.set(o, m)
        free.delete(m)
      }
  const last: DealStep[] = []
  let after = -1
  let met = false
  for (const o of old) {
    const m = twins.get(o)
    if (m) {
      if (o.done) m.done = true
      if (o.minutes && !m.minutes) m.minutes = o.minutes
      after = out.indexOf(m)
      met = true
    } else if (o.done || met) out.splice(++after, 0, { ...o })
    else last.push({ ...o })
  }
  return [...out, ...last]
}

/** план и время, посчитанное для него, — из копии; номер (на него смотрит идущая сессия) и название — здешние */
const withPlan = (m: Deal, { steps, auto, estimated, minutes, wait }: Deal): Deal => ({ ...m, steps, auto, estimated, minutes, wait })

/** Одно дело на двух телефонах — одно дело */
function joinDeal(m: Deal, o: Deal): Deal {
  // одно закончено, а другое взяли уже потом (посуда, отчёт) — ждёт новый раз, и отметки прошлого к нему не относятся
  const [past, now] = dealDone(m) ? [m, o] : [o, m]
  if (dealDone(past) && !dealDone(now) && now.createdAt > past.createdAt) {
    const plan = isWhole(now) ? { ...past, steps: anew(past) } : now
    return { ...withPlan(m, plan), createdAt: now.createdAt }
  }
  // закончено здесь — старая копия не начинает его заново
  if (dealDone(m)) return m
  // план есть только с одной стороны, или на другой его предложил кот, а человек в нём ничего не трогал
  if (isWhole(o)) return isWhole(m) && dealDone(o) ? { ...m, steps: o.steps } : m
  if (isWhole(m) || !isOwn(m)) return isOwn(o) || isWhole(m) ? withPlan(m, o) : m
  if (!isOwn(o)) return m
  const steps = joinSteps(m.steps, o.steps)
  // шагов прибавилось — время, посчитанное для прежних, не показываем
  return steps.length > m.steps.length ? { ...m, steps, estimated: undefined, wait: undefined } : { ...m, steps }
}

function joinDeals(mine: Deal[], old: Deal[]): Deal[] {
  const out = [...mine]
  for (const o of old) {
    const byId = out.findIndex((m) => m.id === o.id)
    const at = byId >= 0 ? byId : out.findIndex((m) => sameText(m.title, o.title))
    if (at >= 0) out[at] = joinDeal(out[at], o)
    else out.push(o)
  }
  return out
}

const idOf = (x: unknown) => String((isRow(x) && (x.id ?? x.startId ?? x.key)) || JSON.stringify(x))

function joinLists(key: string, mine: unknown[], old: unknown[]): unknown[] {
  if (key === 'naparnik:deals') return joinDeals(asDeals(mine), asDeals(old))
  const have = new Set(mine.map(idOf))
  const extra = old.filter((x) => !have.has(idOf(x)))
  if (NEW_FIRST.has(key)) return [...mine, ...extra]
  const all = [...extra, ...mine]
  // место на острове даёт порядок стартов: он всегда по времени, на каком бы телефоне ни начинали
  const at = (x: unknown) => (isRow(x) && typeof x.startedAt === 'string' ? x.startedAt : '')
  return key === 'naparnik:starts' ? all.sort((a, b) => at(a).localeCompare(at(b))) : all
}

/** «Забудь …», сказанное здесь, сильнее копии: забытое из файла не возвращается (lib/forgotten.ts) */
function withoutForgotten(key: string, list: unknown[], tombs: readonly Tomb[]): unknown[] {
  if (!['naparnik:facts', 'naparnik:skills', 'naparnik:chatArchive'].includes(key)) return list
  return list.filter((x) => {
    if (!isRow(x)) return false
    const said = [x.text, x.name, x.when, x.steps].filter((t) => typeof t === 'string').join(' ')
    const at = x.updatedAt ?? x.at
    return !isForgotten(said, typeof at === 'string' ? at : undefined, tombs)
  })
}

/** Что запишется на телефон: только то, чего на нём нет или что стало полнее */
export function mergeCopy(here: Memory, copy: Memory, tombs: readonly Tomb[] = []): Memory {
  const out: Memory = {}
  const wiped = tombs.some((t) => t.words === null)
  for (const [k, raw] of Object.entries(copy)) {
    // ответы знакомства здесь свои — прежнее «забудь всё» с другого телефона к ним не относится
    if (k === 'naparnik:profileForgotten' && filled(here['naparnik:onboarding'])) continue
    if (k === 'naparnik:plan') {
      // договорённости складываются, у каждого дела своя; чей день уже прошёл — только на пустой телефон
      const mine = plansIn(parse(here[k] ?? 'null'))
      const all = addPlans(mine, wiped ? [] : plansIn(parse(raw)).filter((p) => !mine.length || p.forDate >= dayKey()))
      if (all.length > mine.length) out[k] = JSON.stringify(all)
      continue
    }
    const old = parse(raw)
    const mine = k in here ? parse(here[k]) : undefined
    let next: unknown
    if (Array.isArray(old)) {
      const list = withoutForgotten(k, old, tombs)
      next = Array.isArray(mine) ? joinLists(k, mine, list) : list
    } else if (typeof old === 'number' && typeof mine === 'number') next = Math.max(old, mine)
    else if (k === 'naparnik:chatTimes' && isRow(old) && isRow(mine)) next = { ...old, ...mine }
    else if (filled(here[k])) continue
    const value = next === undefined ? raw : JSON.stringify(next)
    if (filled(value) && value !== here[k]) out[k] = value
  }
  return out
}

export type Returned = { ok: true; added: boolean; starts: number; deals: number } | { ok: false; why: 'foreign' | 'broken' | 'room' | 'closed' }

export function returnCopy(text: string): Returned {
  const copy = readCopy(text)
  if (typeof copy === 'string') return { ok: false, why: copy }
  const here = memoryHere()
  if (!here) return { ok: false, why: 'closed' }
  const next = mergeCopy(here, copy, peekForgotten())
  const before = new Map<string, string | null>()
  try {
    for (const [k, v] of Object.entries(next)) {
      before.set(k, window.localStorage.getItem(k))
      window.localStorage.setItem(k, v)
    }
  } catch {
    // места не хватило посередине: возвращаем как было — половина памяти хуже, чем прежняя целая
    for (const k of before.keys()) window.localStorage.removeItem(k)
    for (const [k, v] of before) if (v !== null) window.localStorage.setItem(k, v)
    return { ok: false, why: 'room' }
  }
  for (const k of before.keys()) unsaved.delete(k)
  window.dispatchEvent(new CustomEvent('naparnik:memory'))
  const count = (k: string) => {
    const list = parse(next[k] ?? here[k] ?? '[]')
    return Array.isArray(list) ? list.length : 0
  }
  return { ok: true, added: before.size > 0, starts: count('naparnik:starts'), deals: count('naparnik:deals') }
}

/**
 * Отдать копию человеку. На телефоне — «Поделиться» (в «Файлы» или себе в переписку), на компьютере и там, где
 * «Поделиться» файлом нет, — скачивание. null — окно закрыли, ничего не сохранив.
 */
export async function saveCopy(): Promise<'shared' | 'file' | null> {
  const { name, text } = makeCopy()
  const file = new File([text], name, { type: 'text/plain' })
  if (window.matchMedia('(pointer: coarse)').matches && !tgBridge() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return null
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'file'
}
