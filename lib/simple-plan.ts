import { ON_PAPER, dangerPlan, safePlan, type Danger } from '@/lib/ai/agents/breakdown-danger'
import { BLANK_STEPS } from '@/lib/blank-plans'
import { nameless } from '@/lib/break-task'
import { coresOf } from '@/lib/lines'
import { urgentPlan } from '@/lib/urgent'
import { squash } from '@/lib/stretch'
import { anyPlan, finerPlan, readable, simpleKind } from '@/lib/verb-plans'

export { urgentPlan }

/**
 * План, когда нейросеть молчит или сети нет (29.12, №164) — один и тот же на сервере (lib/ai/agents/breakdown.ts) и в
 * телефоне (lib/break-client.ts, грузится отдельным куском заранее). Порядок: опасное — через мастера или врача,
 * остальное — по глаголу, незнакомое — общий путь до конца дела. Набор букв («фывапр») и слова без дела («что-то») — null: кот просит написать словами.
 */
export type SimplePlan = { steps: string[]; minutes: number[]; /** план только по глаголу: ничего опасного и срочного в деле не узнали */ plain?: true }

/** Простой план не знает подробностей дела: руками рядом с током, газом и высотой — только мастер, даже когда правило
 * опасного не узнало дело («зашаманить проводку»). Купить провод или позвонить газовщикам это не мешает */
const NEAR: readonly (readonly [Danger, RegExp])[] = [
  ['gas', / (?:газа?|газов\p{L}*|газом|пропан\p{L}*) /u],
  ['pit', / (?:колод(?:ец|ца|це|цем|цы)|септик\p{L}*|выгребн\p{L}*) /u],
  ['electric', / (?:провод(?:а|ов|ам|ами|к\p{L}*)?|кабел\p{L}*|розет\p{L}*|электр(?!он|озубн|обритв|ощ[её]тк|осамокат|огитар|опиан|овел|омобил|окар|огрелк|оодеял)\p{L}*|щит(?:ок|к\p{L}*)|люстр\p{L}*|выключател\p{L}*|220) /u],
  ['device', / (?:бойлер\p{L}*|водонагревател\p{L}*|микроволнов\p{L}*|трансформатор\p{L}*) /u],
  ['height', / (?:крыш\p{L}*|кровл\p{L}*|карниз\p{L}* дома|фасад\p{L}*|дымоход\p{L}*|на высоте) /u],
  // болезнь и травма — не «сделать первый маленький кусок», а врач; если станет хуже — 103 в том же плане
  ['doctor', / (?:болит|болят|(?:за|раз)болел\p{L}*|тошнит|рвет|вырвало|голова кружится|кружится голова|температура|температурит|знобит|кашляю|кашляет|кашель|насморк|перелом|вывих\p{L}*|подвернул\p{L}*|растяжение|ушиб\p{L}*|об[жо]ж?ег\p{L}*|обожг\p{L}*|ожог|порезал(?:ся|ась)?|укусил[аи]?|укус|немеет|немеют|онемел\p{L}*|отравил(?:ся|ась|ись)|отравление|давление (?:скачет|высокое|низкое|упало|поднялось|\p{N}+)|сыпь|понос|диарея|запор|воспалил\p{L}*|гноится|опухл[аио]|опух) /u],
  ['doctor', / сломал[аи]? (?:\p{L}+ )?(?:рук|ног(?!о?т)|пал[еь]ц|ребр|ключиц|нос|зуб|запясть|лодыжк)\p{L}* | (?:перепутал|выпил|принял)[аи]? (?:\p{L}+ )?(?:лекарств|таблет|доз)\p{L}* /u],
]
const BY_HAND = new Set(['general', 'setup', 'fix', 'make', 'sort', 'check', 'finish', 'cancel', 'gather', 'tiny', 'sortout', 'mend', 'batch', 'workshop', 'yard', 'transfer', 'settings', 'measure', 'charge', 'fire', 'load'])
/** помыть люстру и газовую плиту можно самому, а чистить дымоход — нет; «пережить отравление» — это врач, а не «побыть без спешки» */
const ONLY: Readonly<Record<string, readonly Danger[]>> = { clean: ['height', 'pit'], calm: ['doctor'], rest: ['doctor'] }
const nearDanger = (task: string): Danger | null => {
  const kind = simpleKind(task)
  const only = ONLY[kind]
  if (!only && !BY_HAND.has(kind)) return null
  const t = ` ${task.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  if (ON_PAPER.test(t)) return null
  return NEAR.find(([danger, re]) => (!only || only.includes(danger)) && re.test(t))?.[0] ?? null
}

/** «не могу начать», «дел по горло» — тот же план, что с сетью */
const BLANK = new Map<string, readonly (readonly [string, number])[]>(Object.entries(BLANK_STEPS).map(([title, plan]) => [title.toLowerCase(), plan]))

export function simplePlan(said: string): SimplePlan | null {
  const task = squash(said)
  const same = BLANK.get(task.trim().toLowerCase())
  if (same) return { steps: same.map(([text]) => text), minutes: same.map(([, minutes]) => minutes) }
  // что-то случилось прямо сейчас — свой короткий план: первый шаг сразу, номер службы последней строкой
  const now = urgentPlan(task)
  if (now) return { steps: now.steps, minutes: now.minutes }
  const danger = dangerPlan(task)
  if (danger) return { steps: danger.steps, minutes: danger.minutes }
  const near = nearDanger(task)
  if (near) return safePlan(near)
  if (!readable(task) || nameless(task)) return null
  // «Кухня: помыть плиту» — план по делу внутри записи с меткой
  const p = anyPlan([task, ...coresOf(task)].find(knowsVerb) ?? task)
  return { steps: p.map((s) => s.text), minutes: p.map((s) => s.minutes), plain: true }
}

/** «Ещё мельче» без нейросети: большой шаг — по глаголу или по пять минут; маленький мельче не делаем — null */
export function simpleFiner(step: string, minutes: number | undefined): SimplePlan | null {
  if (dangerPlan(step) || nearDanger(step)) return null
  const p = finerPlan(step, minutes)
  return p && { steps: p.map((s) => s.text), minutes: p.map((s) => s.minutes) }
}

/** глагол дела знаком — разбираем уверенно, а не общим путём */
export const knowsVerb = (task: string) => simpleKind(task) !== 'general'
