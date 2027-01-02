import { HISTORY_MAX, type Call, type TgUser } from './store'

/**
 * Запись о человеке одновременно поменяли в двух местах: он пишет боту, а сайт в ту же секунду прислал план, или как раз звонит
 * будильник. Своя память (lib/tg/notebook.ts) не запирает запись на все серверы сразу, поэтому правки складываются: base — что
 * читали, mine — что получилось у нас, theirs — что за это время записали другие.
 *
 * Правила: обещанное напоминание, о котором бот сказал человеку, не пропадает; убранное не возвращается; где правки спорят, верна
 * та, что сделана позже, — в каком бы порядке они ни дошли.
 */
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export type Rules = {
  /** наша правка сделана раньше, чем чужая: в споре права чужая */
  older?: boolean
  /** это обещание убрали уже после нашей правки: заново не добавляем */
  removed?: (c: Call) => boolean
  /** мы его убрали, но после этого его вернули (сообщение не ушло): не трогаем */
  returned?: (c: Call) => boolean
}

/** добавленное любой стороной остаётся, убранное любой стороной уходит, изменённое берём у того, кто менял */
function mergeList<T>(key: (x: T) => string, base: T[] = [], mine: T[] = [], theirs: T[] = [], older = false, removed?: (x: T) => boolean, returned?: (x: T) => boolean): T[] {
  const [b, m, t] = [base, mine, theirs].map((l) => new Map(l.map((x) => [key(x), x])))
  return [...theirs, ...mine.filter((x) => !t.has(key(x)))].flatMap((x) => {
    const k = key(x)
    const [was, my, their] = [b.get(k), m.get(k), t.get(k)]
    if (my !== undefined && their !== undefined) return [was === undefined || equal(my, was) || (older && !equal(their, was)) ? their : my]
    if (was !== undefined) return their !== undefined && returned?.(x) ? [x] : []
    return their === undefined && removed?.(x) ? [] : [x]
  })
}

/** одно и то же обещание, какой бы номер у него ни был: номер мог смениться (renumber) */
export const callKey = (c: Call) => {
  let h = 0x811c9dc5
  for (const ch of `${c.hour}:${c.minute} ${c.step}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193)
  return `${c.made.toString(36)}.${(h >>> 0).toString(36)}`
}

/** кнопки «✕» и «перенести» в уже присланных сообщениях помнят номер: он остаётся за тем, о чём бот написал человеку сам */
const keepsNumber = (a: Call, b: Call) => Number(a.from === 'site') - Number(b.from === 'site') || a.made - b.made

/** Двое сразу пообещали и дали своим обещаниям один номер: второе получает следующий */
function renumber(calls: Call[], last: number): { calls: Call[]; last: number } {
  const taken = new Set<number>()
  const moved = new Map<Call, number>()
  for (const c of [...calls].sort(keepsNumber)) {
    if (taken.has(c.id)) moved.set(c, ++last)
    taken.add(moved.get(c) ?? c.id)
  }
  return { calls: calls.map((c) => ({ ...c, id: moved.get(c) ?? c.id })), last }
}

type Field = keyof TgUser
/**
 * Поля, которые имеют смысл только вместе: новое дело важнее отметки шага в старом, а «когда звать» считается от нового часа,
 * а не от прежнего
 */
const TOGETHER: { lead: Field[]; rest: Field[] }[] = [
  { lead: ['task', 'steps'], rest: ['stepIdx', 'sphere'] },
  { lead: ['awaiting', 'asking', 'half'], rest: [] },
  { lead: ['hour', 'minute', 'picked'], rest: ['next'] },
]
const SPECIAL = new Set<Field>(['promised', 'history', 'lastCall', 'lastActive', 'lastSent', 'createdAt', ...TOGETHER.flatMap((g) => [...g.lead, ...g.rest])])

/** номера в «о чём сейчас речь» и «что переносим» — вслед за самими обещаниями */
function follow(u: TgUser, final: Call[]): TgUser {
  const now = new Map(final.map((c) => [callKey(c), c.id]))
  const ids = new Map((u.promised ?? []).map((c) => [c.id, now.get(callKey(c)) ?? c.id]))
  const fix = (list?: number[]) => list?.map((id) => ids.get(id) ?? id)
  return { ...u, ...(u.topic?.calls ? { topic: { ...u.topic, calls: fix(u.topic.calls) } } : {}), ...(u.asking?.was ? { asking: { ...u.asking, was: fix(u.asking.was) } } : {}) }
}

export function merge3(base: TgUser | null, my: TgUser, their: TgUser, { older = false, removed, returned }: Rules = {}): TgUser {
  const was = (base ?? {}) as TgUser
  const { calls, last } = renumber(mergeList(callKey, was.promised, my.promised, their.promised, older, removed, returned), Math.max(my.lastCall ?? 0, their.lastCall ?? 0))
  const [mine, theirs] = [follow(my, calls), follow(their, calls)]
  const changed = (u: TgUser, k: Field) => !equal(u[k], was[k])
  /** чью правку брать: меняли мы, и не спорим с более поздней чужой */
  const ours = (keys: Field[]) => keys.some((k) => changed(my, k)) && !(older && keys.some((k) => changed(their, k)))
  const out: Record<string, unknown> = { ...theirs }
  for (const k of new Set([...Object.keys(was), ...Object.keys(mine)]) as Set<Field>) if (!SPECIAL.has(k) && ours([k])) out[k] = mine[k]
  for (const { lead, rest } of TOGETHER) {
    const together = ours(lead) ? mine : lead.some((k) => changed(their, k)) ? theirs : null
    for (const k of [...lead, ...rest]) out[k] = (together ?? (ours([k]) ? mine : theirs))[k]
  }
  // человек откликнулся здесь, а там в ту же минуту насчитали ещё одно молчание: он живой
  if (changed(my, 'ignored') && changed(their, 'ignored')) out.ignored = Math.min(my.ignored, their.ignored)
  out.lastActive = Math.max(my.lastActive, their.lastActive)
  out.createdAt = Math.min(my.createdAt, their.createdAt)
  out.lastSent = Math.max(my.lastSent ?? 0, their.lastSent ?? 0) || undefined
  out.promised = calls.length || my.promised || their.promised ? calls : undefined
  out.lastCall = last || undefined
  const history = mergeList((h) => `${h.at}|${h.who}|${h.text}`, was.history, my.history, their.history).sort((a, b) => a.at - b.at)
  out.history = history.length ? history.slice(-HISTORY_MAX) : undefined
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k]
  return out as TgUser
}
