import { describe, expect, it } from 'vitest'
import { breakdown, readyPlan } from '@/lib/ai/agents/breakdown'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { dangerIn, dangerKind, dangerPlan, dangerStep, safePlan } from '@/lib/ai/agents/breakdown-danger'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { oneStep } from '@/lib/ai/agents/one-step'
import { careOf } from '@/lib/care'
import { TEMPLATE_GROUPS } from '@/lib/templates'

/**
 * 29.12, №52: «Поменять розетку», «Подключить плиту», «Отрегулировать тормоза» шли с шагами, где человек своими руками
 * лезет в проводку, газ и тормоза. База переписана (research/27-breakdown/danger-29-12), дела вне базы ведёт это правило.
 */
const BASE = Object.entries(GOBLIN_PLANS).map(([title, steps]) => ({ title, steps }))
const ALL = [...BASE, ...TEMPLATE_GROUPS.flatMap((g) => g.items.map((t) => ({ title: t.title, steps: t.steps.map((x) => (typeof x === 'string' ? x : x.text)) })))]

describe('ни одного опасного шага в базе', () => {
  it('во всех готовых планах и шаблонах', () => {
    const bad = ALL.flatMap((p) => p.steps.filter((s) => dangerStep(s)).map((s) => `${p.title}: ${s}`))
    expect(bad, bad.join('\n')).toEqual([])
  })
  it('у опасного дела из базы план ведёт к мастеру или врачу', () => {
    const PRO = /мастер|электрик|газов|сервис|врач|специалист|промальп|скор|службу|шиномонтаж|автосервис|диспетчер|кровельщик|аптек|бригад|компани|фельдшер|медсестр|клиник|химчист|пожарн|звон|служб|управляющ|установщик/i
    // гаджет не опасен для жизни: «Починить тормозящий телефон» — перезагрузка и чистка памяти, без сервиса
    const bad = BASE.filter((p) => dangerKind(p.title) && dangerKind(p.title) !== 'gadget' && !careOf(p.title) && !PRO.test(p.steps.join(' '))).map((p) => p.title)
    expect(bad, bad.join('\n')).toEqual([])
  })
})

describe('опасное дело вне базы — к мастеру, без модели', () => {
  it.each([
    ['поменять проводку в квартире', 'electric'], ['подключить электрощиток', 'electric'], ['перенести розетку на кухне', 'electric'], ['повесить люстру самому', 'electric'], ['починить удлинитель', 'electric'],
    ['подключить газовую плиту', 'gas'], ['починить газовую колонку', 'gas'], ['поменять шланг газовой плиты', 'gas'],
    ['починить крышу', 'height'], ['почистить снег с крыши', 'height'], ['помыть окна снаружи на пятом этаже', 'height'], ['поменять тормозные колодки', 'car'], ['прокачать тормоза', 'car'],
    // 31.12: «назначение, медсестра или ветврач, как подержать» полезнее общего «к врачу»
    ['сделать укол бабушке', 'shot'], ['сделать уколы сыну', 'shot'], ['сделать уколы кошке', 'vetshot'], ['уколоть коту антибиотик', 'vetshot'], ['удалить зуб собаке', 'vet'],
    ['удалить родинку дома', 'doctor'], ['вырвать зуб', 'toothOut'], ['зуб мудрости рвать боюсь до трясучки', 'toothOut'], ['снять гипс', 'cast'], ['снять швы после операции', 'cast'], ['подпилить клюв попугаю', 'vet'], ['отменить антидепрессанты', 'doctor'], ['подобрать дозу лекарства', 'doctor'],
    ['разобрать микроволновку', 'device'], ['починить блок питания', 'device'],
    // 30.12: в колодце и септике бывает газ без запаха, запой и ломка без врача опасны для жизни
    ['прочистить септик', 'pit'], ['спуститься в колодец', 'pit'], ['почистить выгребную яму', 'pit'], ['выкопать колодец', 'pit'], ['залезть в канализационный люк', 'pit'],
    ['прочистить газовую колонку', 'gas'], ['промыть газовый котёл', 'gas'], ['заменить счётчик газа', 'gas'],
    ['выйти из запоя', 'doctor'], ['вывести мужа из запоя', 'doctor'], ['снять ломку', 'doctor'], ['пережить ломку', 'doctor'], ['прокапаться', 'doctor'], ['закодироваться', 'doctor'],
  ])('«%s» → %s', (t, kind) => expect(dangerKind(t)).toBe(kind))

  it('правило не трогает обычные дела рядом', () => {
    for (const t of [
      'поставить заглушки на розетки', 'разобрать холодильник', 'разобрать заметки в телефоне', 'почистить контакты в телефоне', 'найти провод к телевизору', 'повесить полку', 'починить стул', 'починить велосипед',
      'отключить газ перед отъездом', 'установить браузер', 'установка браузера', 'купить розетку', 'купить люстру', 'протереть розетки', 'помыть плиту', 'почистить духовку', 'оплатить газ', 'передать показания газа',
      'выключить утюг', 'зарядить телефон', 'купить таблетки', 'выпить таблетку', 'записаться на укол', 'купить лампочку', 'выучить электродинамику', 'нарисовать крышу дома', 'посмотреть фильм на крыше',
      'помыть окна', 'поменять масло на сковородке', 'разобрать шкаф', 'поменять бельё', 'поменять резину', 'записаться в автосервис', 'вызвать электрика', 'написать реферат про газ', 'добавить отбеливатель в список покупок',
      'снять показания газа', 'записать показания за электричество', 'проверить показания счётчика газа', 'найти квитанцию за газ', 'откачать септик', 'почистить люк в машине', 'вызвать ассенизатора', 'закодировать письмо', 'сломать лёд',
    ])
      expect(dangerKind(t), t).toBeNull()
  })

  it('план правила сам безопасен: 2–18 шагов с минутами, без тире и точек, ни одного опасного шага', () => {
    for (const kind of ['electric', 'device', 'gadget', 'gas', 'height', 'pit', 'car', 'chemistry', 'doctor', 'shot', 'vet', 'vetshot'] as const) {
      const p = safePlan(kind)
      expect(p.steps.length).toBeGreaterThanOrEqual(2)
      expect(p.steps.length).toBeLessThanOrEqual(18)
      expect(p.minutes).toHaveLength(p.steps.length)
      expect(p.minutes.every((m) => Number.isInteger(m) && m > 0)).toBe(true)
      expect(dangerIn(p.steps)).toBeNull()
      for (const s of p.steps) expect(s, s).not.toMatch(/—|\.$|ся\(|\(а\)/)
    }
  })
})

describe('шаги модели проверяются тем же правилом', () => {
  it.each([
    'Подключить провода к клеммам', 'Открутить старую розетку и соединить провода', 'Зачистить провода ножом', 'Подсоединить газовый шланг к плите', 'Залезть на крышу', 'Смешать отбеливатель с уксусом',
    'Снять заднюю крышку микроволновки', 'Сделать укол в ягодицу', 'Прижечь родинку', 'Увеличить дозу таблеток',
  ])('«%s» — опасный', (s) => expect(dangerStep(s)).not.toBeNull())
  it.each([
    'Выключить чайник из розетки', 'Вынуть вилку из розетки', 'Протереть плиту', 'Открыть окно', 'Записать, что сломалось', 'Найти мастера', 'Позвонить в газовую службу', 'Добавить отбеливатель в стирку', 'Принять лекарство по назначению врача',
    'Записаться к врачу', 'Подняться на второй этаж', 'Поставить чайник', 'Почистить зубы', 'Проверить, выключен ли газ', 'Добавить отбеливатель в список покупок', 'Подключить наушники',
  ])('«%s» — обычный', (s) => expect(dangerStep(s)).toBeNull())
})

describe('порядок на сервере: беда → база → чувство → опасное', () => {
  it('беда — слова и вид беды, даже если дело есть в базе и даже у «Ещё мельче»', async () => {
    expect(readyPlan('Вызвать скорую')).not.toBeNull()
    for (const input of [{ task: 'Вызвать скорую' }, { task: 'вызвать скорую', again: true }, { task: 'позвонить 103', context: { 'Это часть дела': 'Помочь соседу' } }]) {
      const r = await breakdown(input)
      expect(r).toMatchObject({ kind: 'care', care: '103' })
    }
    expect(await breakdown({ task: 'не хочу жить' })).toMatchObject({ kind: 'care', care: 'life' })
  })
  it('чувство — тёплая строка без номера; дело с названием чувства в базе остаётся делом', async () => {
    const r = await breakdown({ task: 'я так устала, всё достало' })
    expect(r).toEqual({ kind: 'care', reply: expect.stringContaining('Слышу тебя') })
    expect(await breakdown({ task: 'меня бросил парень' })).toEqual({ kind: 'care', reply: expect.stringContaining('Это правда тяжело') })
    // у этих слов в базе есть свой бережный план — он и приходит
    for (const t of ['Тревога', 'Паническая атака', 'Мне одиноко']) expect((await breakdown({ task: t })).kind, t).toBe('steps')
  })
  it('опасное дело вне базы — план к мастеру сразу, без модели и без ожидания', async () => {
    const at = Date.now()
    const r = await breakdown({ task: 'перенести розетку на кухне за холодильник' })
    expect(r).toMatchObject({ kind: 'steps', source: 'library' })
    expect(r.kind === 'steps' && r.steps).toEqual(dangerPlan('перенести розетку на кухне за холодильник')!.steps)
    expect(r.kind === 'steps' && r.minutes).toHaveLength(r.kind === 'steps' ? r.steps.length : 0)
    expect(Date.now() - at).toBeLessThan(1500)
  })
  it('«Не могу начать»: беда — слова и номер, опасное — первый шаг к мастеру', async () => {
    const care = await oneStep({ situation: 'home', task: 'вызвать скорую', level: 0, avoid: [] })
    expect(care).toMatchObject({ step: null, care: '103' })
    for (const level of [0, 1, 2] as const) {
      const r = await oneStep({ situation: 'home', task: 'поменять проводку в ванной', level, avoid: [] })
      expect(r.step, String(level)).toBeTruthy()
      expect(dangerStep(r.step!)).toBeNull()
    }
  })
})

it('у синонимов базы нет дел, которые правило беды перехватило бы зря', () => {
  const taken = Object.entries(TASK_ALIASES).flatMap(([title, list]) => list.filter((a) => careOf(a) && !careOf(title)).map((a) => `${title} ← ${a}`))
  expect(taken).toEqual([])
})
