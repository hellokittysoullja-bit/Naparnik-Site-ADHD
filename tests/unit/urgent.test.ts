import { describe, expect, it } from 'vitest'
import { knownPlan } from '@/lib/ai/agents/breakdown'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { dangerPlan } from '@/lib/ai/agents/breakdown-danger'
import { estimateTotal } from '@/lib/ai/agents/estimate'
import { findPlan } from '@/lib/ai/agents/plan-hint'
import { careOf } from '@/lib/care'
import { startsWithVerb } from '@/lib/infinitive'
import { scriptedReply } from '@/lib/scripted-companion'
import { simplePlan } from '@/lib/simple-plan'
import { URGENT, urgentIn, urgentPlan } from '@/lib/urgent'
import { NOT_URGENT, URGENT_DEALS, URGENT_PHRASES } from '../fixtures/urgent'

/**
 * «Меня укусила собака» — не дело, и в базе такого нет: без нейросети человек получал «Записать, что должно получиться в
 * конце», а с карточкой «Начинаю» — таймер (29.12, №51, 53, 164). Планы на такие минуты лежат в lib/urgent.ts и работают
 * везде: разбивка, «Не могу начать», переписка, бот — и без ИИ, и без сети
 */
const PHRASES = Object.entries(URGENT_PHRASES).flatMap(([key, list]) => list.map((t) => [key, t] as const))

describe('что случилось — узнаётся', () => {
  it('у каждой ситуации есть живые фразы, и каждая ведёт в свою', () => {
    expect(Object.keys(URGENT_PHRASES).sort()).toEqual(Object.keys(URGENT).sort())
    expect(PHRASES.filter(([key, t]) => urgentIn(t) !== key).map(([key, t]) => `${key}: ${t} → ${urgentIn(t)}`)).toEqual([])
  })
  it('в любом виде: заглавными, без точек, с «ё» и без, с «ой, что делать»', () => {
    const odd = (t: string) => [t.toUpperCase(), t.replace(/ё/g, 'е'), `Ой, ${t}, что делать?`, `${t}!!! помогите`, `блин ${t}`]
    expect(PHRASES.flatMap(([key, t]) => odd(t).filter((v) => urgentIn(v) !== key))).toEqual([])
  })
  it('дела, рассказы и образные слова — не «случилось»', () => {
    expect(NOT_URGENT.filter((t) => urgentIn(t))).toEqual([])
  })
  it('записанное делом — тоже: «снять зубную боль», «вправить палец», «высушить телефон»', () => {
    const wrong = Object.entries(URGENT_DEALS).flatMap(([key, list]) => list.filter((t) => urgentIn(t) !== key).map((t) => `${key}: ${t} → ${urgentIn(t)}`))
    expect(wrong).toEqual([])
    // «надо», «срочно», «пожалуйста» и заглавные буквы ничего не меняют
    const odd = (t: string) => [`надо ${t}`, `срочно ${t}`, `надо срочно ${t}`, `как ${t}`, `${t}, пожалуйста`, `${t[0].toUpperCase()}${t.slice(1)}!`]
    expect(Object.entries(URGENT_DEALS).flatMap(([key, list]) => list.flatMap((t) => odd(t).filter((v) => urgentIn(v) !== key)))).toEqual([])
  })
  it('помочь тому, с кем это случилось, — план про то, что случилось', () => {
    for (const [t, key] of [['помочь ребёнку, он упал', 'kidFall'], ['помочь маме, у неё болит спина', 'spine'], ['успокоить дочку, её укусила оса', 'sting'], ['спасти кота, его тошнит', 'petBad']] as const) expect(urgentIn(t), t).toBe(key)
  })
  it('у дела из базы на сервере свой, выверенный план: срочный его не подменяет', () => {
    const wrong = Object.keys(GOBLIN_PLANS).filter((t) => startsWithVerb(t) && urgentIn(t) && (knownPlan(t)?.from !== 'base' || knownPlan(t)?.title !== t))
    expect(wrong).toEqual([])
  })
})

describe('планы на эту минуту', () => {
  const STEPS = Object.entries(URGENT).flatMap(([key, c]) => c.steps.map(([text, minutes], i) => ({ key, text, minutes, first: i === 0 })))
  it('4–7 шагов по правилам базы: неопределённая форма, без точки, тире и рода', () => {
    for (const [key, c] of Object.entries(URGENT)) {
      expect(c.steps.length, key).toBeGreaterThanOrEqual(4)
      expect(c.steps.length, key).toBeLessThanOrEqual(7)
      expect(new Set(c.steps.map(([t]) => t)).size, key).toBe(c.steps.length)
    }
    for (const { key, text, minutes } of STEPS) {
      expect(text, key).toMatch(/^[А-ЯЁ]/)
      expect(text, `${key}: ${text}`).not.toMatch(/[.!]$|—|\(а\)|(?<!\p{L})(?:ты|тебе|сам|самому|самой|готов|должен|должна|уверен)(?!\p{L})/u)
      expect(text.length, `${key}: ${text}`).toBeLessThanOrEqual(80)
      expect(text.split(/[\s,:]+/).some((w) => /(?:ть|ти|чь)(?:ся|сь)?$/.test(w)), `${key}: ${text}`).toBe(true)
      expect(minutes, `${key}: ${text}`).toBeGreaterThanOrEqual(1)
      expect(minutes, `${key}: ${text}`).toBeLessThanOrEqual(60)
    }
  })
  it('без названий лекарств: какие подходят, знают врач и аптека', () => {
    const drugs = /парацетамол|нурофен|ибупрофен|но-?шп|анальгин|аспирин|смект|регидрон|супрастин|лоратадин|цитрамон|кеторол|кетанов|диклофенак|нимесил|активированн|зел[её]нк|йод/i
    expect(STEPS.filter((s) => drugs.test(s.text)).map((s) => s.text)).toEqual([])
  })
  it('первый шаг можно сделать сразу: не «если», не сборы и не долгая дорога', () => {
    for (const s of STEPS.filter((x) => x.first)) {
      expect(s.text, s.key).not.toMatch(/^(?:Если|Поехать|Сходить|Записаться)/)
      expect(s.minutes, `${s.key}: ${s.text}`).toBeLessThanOrEqual(20)
    }
  })
  it('где может стать хуже, есть строка «Если …, звонить»', () => {
    const body = ['bite', 'sting', 'sunburn', 'heat', 'burn', 'cut', 'fracture', 'kidFall', 'elderFall', 'head', 'fall', 'kidVomit', 'kidFever', 'vomit', 'hangover', 'pressureHigh', 'pressureLow', 'dizzy', 'belly', 'headache', 'tooth', 'boneInThroat', 'spine', 'allergy', 'eye', 'nose', 'fever', 'cold'] as const
    for (const key of body) expect(URGENT[key].steps.at(-1)![0], key).toMatch(/^Если .+ звонить 103$/)
  })
  it('совет «Если …, звонить 103» не открывает помощь вместо шага', () => {
    expect(STEPS.filter((s) => s.text.startsWith('Если') && careOf(s.text)).map((s) => s.text)).toEqual([])
    // а настоящая беда теми же словами — открывает
    for (const t of ['если он не дышит, звонить 103?', 'мне плохо, звонить 103', 'мама не дышит, звонить 103', 'если я не хочу жить, звонить 112']) expect(careOf(t), t).toBeTruthy()
  })
})

describe('один план во всех местах', () => {
  const calm = PHRASES.filter(([, t]) => !careOf(t))
  it('разбивка без модели: срочное раньше поиска, который превращал случившееся в дело', () => {
    for (const [t, from, first] of [
      ['удалила переписку', 'urgent', 'Заглянуть в корзину и в «Недавно удалённые»'],
      ['отключили свет', 'urgent', 'Посмотреть, есть ли свет у соседей'],
      ['отключили воду', 'urgent', 'Закрыть все краны, чтобы потом не залило'],
      ['болит спина', 'urgent', 'Лечь на ровное, колени согнуть'],
      ['перевёл деньги мошенникам', 'urgent', 'Позвонить в банк по номеру с карты и сказать про мошенников'],
      ['меня взломали', 'urgent', 'Открыть восстановление доступа с другого устройства'],
      // база знает именно этот случай — её план подробнее
      ['потерял паспорт', 'base', null],
      ['болит зуб', 'base', null],
      ['удалить переписку', 'base', null],
      ['помыть посуду', 'base', null],
    ] as const) {
      const plan = knownPlan(t)
      expect(plan?.from, t).toBe(from)
      if (first) expect(plan!.steps[0], t).toBe(first)
    }
  })
  it('у каждой фразы план есть без модели, и он не из чужого дела', () => {
    for (const [key, t] of calm) {
      const plan = knownPlan(t)
      expect(plan, t).toBeTruthy()
      // из базы — только если само найденное дело об этом же
      if (plan!.from === 'base') expect(urgentIn(plan!.title), `${t} → ${plan!.title}`).toBeTruthy()
      else expect(plan!.steps, t).toEqual(urgentPlan(t)!.steps)
      expect(plan!.minutes?.length, key).toBe(plan!.steps.length)
    }
  })
  it('в телефоне без сети — те же шаги', () => {
    for (const [, t] of calm) expect(simplePlan(t)?.steps, t).toEqual(urgentPlan(t)!.steps)
  })
  it('время дела и подсказка коту — по тому же плану', () => {
    expect(estimateTotal({ task: 'меня укусила собака', steps: [] }).work).toBeGreaterThan(20)
    expect(findPlan('меня вчера укусила собака, что делать')?.steps[0]).toBe('Промыть рану водой с мылом 10 минут')
    expect(findPlan('удалила переписку, что делать')?.steps[0]).toMatch(/корзину/)
  })
  it('опасное своими руками по-прежнему ведёт к мастеру', () => {
    expect(dangerPlan('починить розетку в коридоре')).toBeTruthy()
    expect(knownPlan('подключить щиток')?.from).not.toBe('urgent')
  })
})

describe('переписка без ИИ', () => {
  const say = (t: string) => scriptedReply(t, null, 14, false, urgentPlan)
  it('на случившееся — шаги по порядку, без карточки с таймером', () => {
    for (const [, t] of PHRASES.filter(([, p]) => !careOf(p))) {
      const now = urgentPlan(t)!
      const reply = say(t)
      if (!now.first && reply.deal) continue
      expect(reply.text, t).toContain(`1. ${now.steps[0]}`)
      expect(reply.text, t).toContain(`${now.steps.length}. ${now.steps.at(-1)}`)
      expect(reply.startStep, t).toBeUndefined()
    }
  })
  it('беда важнее, просьба напомнить — напоминание, а названное дело важнее мелочи', () => {
    expect(say('ребёнок проглотил батарейку').text).toContain('103')
    expect(say('ребёнок проглотил батарейку').text).not.toContain('1. ')
    expect(say('напомни завтра про градусник, а то разбил').text).not.toContain('Вывести всех')
    expect(say('сел телефон, а надо написать отчёт').deal).toMatch(/отчёт/)
    expect(say('порезал палец, а надо дописать отчёт').text).toContain('Прижать порез')
  })
  it('куска с планами нет (сеть пропала раньше) — прежний ответ, а не ошибка', () => {
    expect(scriptedReply('меня укусила собака', null, 14).text.length).toBeGreaterThan(10)
  })
})
