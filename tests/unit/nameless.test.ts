import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { breakdown, exactTitle, knownPlan, readyHit, readyPlan, readyTitle } from '@/lib/ai/agents/breakdown'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { compile } from '@/lib/ai/agents/compile'
import { oneStep } from '@/lib/ai/agents/one-step'
import { findPlan } from '@/lib/ai/agents/plan-hint'
import { askBreak } from '@/lib/break-client'
import { BLANK_STEPS, type BlankTitle } from '@/lib/blank-plans'
import { blankTitle, breakable, nameless } from '@/lib/break-task'
import { editDeal, getDeals, inField, keepStep, upsertDeal, upsertDeals } from '@/lib/deals'
import { listOf, readDump, splitDump } from '@/lib/dump'
import { NO_DEALS } from '@/lib/dump-lines'
import { simplePlan } from '@/lib/simple-plan'
import { stuckStep } from '@/lib/stuck-steps'
import { installStorage } from './storage-stub'

/**
 * 30.12, №28 и 64 с другого входа. «Обезьянка» написала в Фокусе просто «дело», нажала «Раздробить» — и база приняла слово за
 * описку в «Дела»: в списке появилась карточка «Дело» с планом «Составить список дел на завтра». То же слово приходило из
 * списков («курсовая, дело») и хвостов («и так далее»). Правило одно — `nameless`, и стоит оно там, где дело рождается
 */
const BLANK = ['дело', 'Дело', 'дело.', 'дело!', 'одно дело', 'моё дело', 'задача', 'задачу', 'что-то', 'что-нибудь', 'всё', 'не знаю', 'хз', 'привет', 'всё сразу', 'блин, дело', 'короче, всё', 'даже не знаю', 'всё остальное', 'и так далее', 'это']
/** пустые слова, с которых есть что начать, и название, под которым дело ляжет */
const WITH_PLAN = {
  Дела: 'Составить список дел на завтра',
  'задачи на завтра': 'Составить список дел на завтра',
  'Дела на сегодня': 'Составить план на день',
  'с чего начать?': 'Выбрать, с чего начать',
  'Не знаю, с чего начать': 'Выбрать, с чего начать',
  'Не могу начать...': 'Выйти из ступора',
  'ничего не могу делать': 'Выйти из ступора',
  'сделать одно дело': 'Сделать одно дело из списка',
  'слишком много дел': 'Выгрузить всё из головы',
  'сделать что-нибудь': 'Начать хоть с чего-то',
  'надо что-то делать': 'Начать хоть с чего-то',
  'надо уже с чего-то начать': 'Начать хоть с чего-то',
}
/** одно и то же теми словами, какими говорят: смысл не меняют ни «блин», ни «вообще», ни порядок слов */
const SAME: Record<string, string[]> = {
  'Выйти из ступора': [
    'не могу начать', 'я не могу начать', 'никак не могу начать', 'не могу никак начать', 'блин, я вообще никак не могу начать', 'опять не могу начать',
    'сегодня не могу ничего делать', 'не могу сегодня начать', 'сейчас никак не начну', 'всё-таки не могу начать', 'сегодня ничего не хочется делать', 'не могу заставить себя', 'не могу себя заставить', 'не могу заставить себя начать', 'не могу заставить себя что-то делать',
    'не получается начать', 'не начинается', 'никак не начну', 'я в ступоре', 'завис', 'ничего не делается', 'не могу сдвинуться с места',
    'ничего не хочу делать', 'не хочу ничего делать', 'не хочу делать ничего', 'мне ничего не хочется', 'не могу взяться',
  ],
  'Выбрать, с чего начать': [
    'с чего начать', 'с чего мне начать', 'с чего бы начать', 'с чего начинать', 'даже не знаю, с чего начать', 'я не знаю, за что взяться', 'не знаю за что хвататься',
    'что делать', 'что мне делать', 'что мне теперь делать', 'что делать дальше', 'с чего сегодня начать', 'не понятно, с чего начать', 'и что же делать', 'не понимаю, что делать', 'не могу решить, с чего начать', 'сделать все дела', 'начать делать дела',
  ],
  'Выгрузить всё из головы': ['много дел', 'слишком много дел', 'дел много', 'дел по горло', 'куча дел', 'у меня столько дел', 'накопилась куча дел', 'у меня висит много дел', 'дел невпроворот', 'дел выше крыши'],
  'Справиться с перегрузкой': ['слишком много всего', 'куча всего'],
  'Составить список дел на завтра': ['дела', 'мои дела', 'все дела', 'срочные задачи', 'мои дела на завтра', 'дела завтра'],
  'Составить план на день': ['дела на сегодня', 'мои дела сегодня'],
}
/** это уже дело, хотя назвать его можно точнее: план базы — тот же, а зовётся оно словами человека и в списке остаётся */
const OWN: Record<string, string> = {
  'Сделать хоть что-то': 'Начать хоть с чего-то',
  'Сделать хоть что-нибудь': 'Начать хоть с чего-то',
  'Начать хоть с чего-то': 'Начать хоть с чего-то',
  'Сделать хотя бы одно дело': 'Сделать одно дело из списка',
  'Взяться за дело': 'Выбрать, с чего начать',
  'Заняться делами': 'Выбрать, с чего начать',
}
/** слова пустые только на вид: еда, море, пара в институте, отдых. Кот не переспрашивает, а разламывает (в базе или у модели) */
const REAL = ['хочу есть', 'есть хочется', 'на море', 'хочу на море', 'завтра пара', 'пара завтра', 'хочу ничего не делать', 'не делать ничего', 'сегодня просто ничего не делать', 'хочу сделать хоть что-то', 'что есть']

describe('слово без дела не находит плана ни через одну дверь базы', () => {
  it.each(BLANK)('«%s»', async (t) => {
    expect([readyPlan(t), readyHit(t), readyTitle(t), exactTitle(t), knownPlan(t), findPlan(t), simplePlan(t)]).toEqual([null, null, null, null, null, null, null])
    expect(breakable(t)).toBe(false)
    expect((await breakdown({ task: t })).kind).not.toBe('steps')
    // «Не могу начать»: общий шаг, а не «первый шаг дела «Дело»»
    expect(await oneStep({ situation: 'other', task: t, level: 0, avoid: [] })).toMatchObject({ source: 'pool' })
  })
  it('план есть у немногих, и дело зовётся названием из базы, а не «Дела» и не «Не могу начать»', async () => {
    for (const [said, title] of Object.entries(WITH_PLAN)) {
      expect(breakable(said), said).toBe(true)
      expect(knownPlan(said), said).toMatchObject({ title, typo: true, steps: readyPlan(title)!.value.steps })
      expect(await breakdown({ task: said }), said).toMatchObject({ kind: 'steps', source: 'library', title })
    }
  })
  it('ни одно дело базы и ни один синоним этим правилом не потеряны', () => {
    for (const [title, aliases] of [...Object.keys(GOBLIN_PLANS).map((t) => [t, []] as const), ...Object.entries(TASK_ALIASES)])
      for (const said of [title, ...aliases]) if (nameless(said) || blankTitle(said)) expect(blankTitle(said), said).toBe(title)
  })
  it('жалоба другими словами — тот же план, что у самой жалобы, и записью она не становится', () => {
    for (const [title, all] of Object.entries(SAME))
      for (const said of all) {
        expect(nameless(said), said).toBe(true)
        expect(breakable(said), said).toBe(true)
        expect(knownPlan(said), said).toMatchObject({ title, typo: true })
        for (const read of [splitDump, compile]) {
          expect(readDump(said, read).items, said).toEqual([])
          expect(readDump(`${said}; помыть посуду`, read).items, said).toEqual(['Помыть посуду'])
        }
      }
  })
  it('«сделать хоть что-то» и «взяться за дело» — слова человека: остаются в списке и на карточке, план из базы', async () => {
    for (const [said, title] of Object.entries(OWN)) {
      expect(await breakdown({ task: said }), said).toMatchObject({ kind: 'steps', source: 'library', title: said, steps: readyPlan(title)!.value.steps })
      for (const read of [splitDump, compile]) expect(readDump(said.toLowerCase(), read).items, said).toEqual([said])
    }
  })
  it('двусмысленные слова: «есть», «пара», «море» — дела, а «есть дело» и «пара дел» — нет', () => {
    for (const said of REAL) expect([nameless(said), breakable(said)], said).toEqual([false, true])
    for (const said of ['есть дело', 'у меня есть одно дело', 'пара дел', 'море дел', 'есть несколько задач']) expect(nameless(said), said).toBe(true)
    for (const said of ['хочу ничего не делать', 'не делать ничего', 'сегодня просто ничего не делать']) expect(knownPlan(said)?.steps, said).toEqual(knownPlan('Ничего не делать')?.steps)
    for (const said of ['хочу есть', 'пора есть', 'начать есть', 'я очень хочу есть']) {
      expect(knownPlan(said), said).toMatchObject({ typo: false, steps: knownPlan('Поесть')?.steps })
      expect(readDump(`${said}, позвонить маме`, compile).items, said).toEqual([said === 'начать есть' ? 'Начать есть' : 'Поесть', 'Позвонить маме'])
    }
    // посреди разговора «есть» — не еда
    for (const said of ['у меня есть одна мысль', 'мне есть что сказать', 'есть вопрос']) expect(findPlan(said)?.title, said).not.toBe('Поесть')
  })
  it('то же самое с настоящим делом рядом — уже не жалоба', () => {
    for (const said of ['не могу начать курсовую', 'не знаю, с чего начать диплом', 'не могу заставить себя помыть посуду', 'что делать с налогами', 'много дел по работе', 'завис ноутбук', 'начать делать ремонт', 'сделать дела по дому', 'нечего делать на даче'])
      expect([nameless(said), blankTitle(said)], said).toEqual([false, undefined])
  })
  it('в разговоре «не могу начать» приносит коту план, а «что делать» — нет: это про то, о чём говорили', () => {
    for (const said of ['Не могу начать!', 'блин, никак не могу начать', 'Слишком много дел']) expect(findPlan(said)?.steps.length, said).toBeGreaterThan(3)
    for (const said of ['что делать?', 'И что мне делать', 'с чего начать', 'дело', 'всё']) expect(findPlan(said), said).toBeNull()
  })
  it('«Ничего не делать» — дело, и план у него свой, с сетью и без', () => {
    expect(nameless('Ничего не делать')).toBe(false)
    expect(knownPlan('Ничего не делать')?.title).toBe('Ничего не делать')
    expect(simplePlan('Ничего не делать')?.steps.join(' ')).toMatch(/Побыть в этом без спешки/)
  })
})

describe('без сети и без сервера — то же самое', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))))
  afterEach(() => vi.unstubAllGlobals())
  it('«дело» — просьба сказать словами; «не могу начать» — план с названием из базы', async () => {
    expect(await askBreak({ task: 'дело' })).toEqual({ kind: 'unclear' })
    for (const [said, title] of [...Object.entries(WITH_PLAN), ...Object.entries(SAME).flatMap(([t, all]) => all.map((x) => [x, t]))])
      expect(await askBreak({ task: said }), said).toMatchObject({ kind: 'steps', source: 'simple', title })
    for (const said of Object.keys(OWN)) {
      const own = await askBreak({ task: said })
      expect(own, said).toMatchObject({ kind: 'steps', source: 'simple' })
      // названия нет — карточка зовётся словами человека
      expect(own, said).not.toHaveProperty('title')
    }
  })
  it('и план тот же, шаг в шаг и минута в минуту: общего «Записать, что должно получиться в конце» на «дел по горло» нет', async () => {
    for (const title of Object.keys(BLANK_STEPS)) {
      const base = knownPlan(title)!
      expect(simplePlan(title), title).toEqual({ steps: base.steps, minutes: base.minutes })
    }
    const said = [...Object.entries(WITH_PLAN), ...Object.entries(OWN), ...Object.entries(SAME).flatMap(([t, all]) => all.map((x) => [x, t] as const))]
    for (const [text, title] of said) {
      const plan = await askBreak({ task: text })
      expect(plan.kind === 'steps' && plan.steps.map((s) => s.text), text).toEqual(BLANK_STEPS[title as BlankTitle].map(([step]) => step))
    }
  })
  it('эти планы — для человека в ступоре: первый шаг не дольше двух минут, без «вы», приказов и тире', () => {
    for (const [title, plan] of Object.entries(BLANK_STEPS)) {
      if (!/^Составить|^Поесть/.test(title)) expect(plan[0][1], title).toBeLessThanOrEqual(2)
      for (const [step] of plan) expect(step, title).not.toMatch(/[—–]|\.$|(?<!\p{L})(?:вы|вас|вам|ваш\p{L}*)(?!\p{L})|(?:ете|ите|йте|ьте)(?:сь)?(?!\p{L})/iu)
    }
  })
})

describe('в списке пустая запись не становится карточкой', () => {
  const LISTS: [string, string[]][] = [
    ['курсовая, дело', ['Курсовая']],
    ['дело, курсовая', ['Курсовая']],
    ['дело\nкурсовая\nстирка', ['Курсовая', 'Стирка']],
    ['курсовая, что-то ещё', ['Курсовая']],
    ['курсовая, всё остальное', ['Курсовая']],
    ['посуда, стирка и т.д.', ['Посуда', 'Стирка']],
    ['посуда, стирка итп', ['Посуда', 'Стирка']],
    ['посуда, стирка, и так далее', ['Посуда', 'Стирка']],
    ['посуда, стирка и всё такое', ['Посуда', 'Стирка']],
    ['посуда, стирка, вот и всё', ['Посуда', 'Стирка']],
    ['посуда, стирка и т. п. Позвонить маме', ['Посуда', 'Стирка', 'Позвонить маме']],
  ]
  it.each(LISTS)('«%s»', (text, want) => {
    expect(readDump(text).items).toEqual(want)
    expect(readDump(text, compile).items).toHaveLength(want.length)
    for (const t of readDump(text, compile).items) expect(nameless(t), t).toBe(false)
    expect(inField(text, splitDump)).toEqual(want)
  })
  it('одни пустые слова: кот отвечает, а не кладёт', () => {
    for (const t of ['дело', 'дело; ещё дело', 'дело, задача', 'всё, что-нибудь', 'дела']) {
      expect(readDump(t), t).toEqual({ items: [], reply: NO_DEALS })
      expect(readDump(t, compile), t).toEqual({ items: [], reply: NO_DEALS })
    }
  })
  it('слова, за которыми стоит дело, остаются', () => {
    for (const [t, want] of [
      ['купить ручки и т. п. мелочи', ['Купить ручки и т. п. мелочи']],
      ['купить хлеб и всё для салата', ['Купить хлеб и всё для салата']],
      ['написать «и так далее» в конце', ['Написать «и так далее» в конце']],
      ['торт и др', ['Торт и др']],
      ['собрать вещи (ключи, документы и т. д.)', ['Собрать вещи (ключи, документы и т. д.)']],
      ['ничего не делать, посуда', ['Ничего не делать', 'Посуда']],
      ['5 задач по химии, посуда', ['5 задач по химии', 'Посуда']],
    ] as const)
      expect(readDump(t).items, t).toEqual(want)
  })
  it('поле одного дела: одно — словами человека как есть, список — без пустых, одни пустые — одной строкой', () => {
    installStorage()
    expect(inField(' - курсовая ', listOf)).toEqual(['- курсовая'])
    expect(inField('дело; курсовая; стирка', listOf)).toEqual(['курсовая', 'стирка'])
    expect(inField('дело; ещё дело', listOf)).toEqual(['дело; ещё дело'])
    expect(inField('', listOf)).toEqual([''])
  })
  it('последний рубеж — сама память: пустую запись списком не положить', () => {
    installStorage()
    expect(upsertDeals(['Дело', 'Посуда', 'Что-то ещё', 'всё'])).toBe(true)
    expect(getDeals().map((d) => d.title)).toEqual(['Посуда'])
  })
  // 30.12, случайная проверка: в «Изменить дело» дело назвали «дело», и карточка-заглушка всё-таки родилась
  it('ни по одному, ни отложенным шагом, ни новым названием — тоже', () => {
    installStorage()
    for (const t of ['дело', 'Что-то ещё', 'остальное', 'задача']) {
      expect(upsertDeal(t, [{ text: 'Начать' }]), t).toBeNull()
      expect(keepStep(t), t).toBeNull()
    }
    expect(getDeals()).toEqual([])
    const { id } = upsertDeal('Посуда', [{ text: 'Собрать' }])!
    expect(editDeal(id, 'дело', [{ text: 'Собрать' }])).toBe('nameless')
    expect(getDeals().map((d) => d.title)).toEqual(['Посуда'])
    expect(keepStep('Собрать')).toBe('Посуда')
  })
  it('старая карточка «Дело» из прошлой версии живёт как прежде: правится, ждёт отложенный шаг, получает имя', () => {
    installStorage().data.set('naparnik:deals', JSON.stringify([{ id: 'old', title: 'Дело', createdAt: 1, steps: [{ text: 'Открыть файл' }] }]))
    expect(editDeal('old', 'дело', [{ text: 'Открыть файл' }, { text: 'Написать' }])).toBe('ok')
    expect(keepStep('дело')).toBe('дело')
    expect(upsertDeal('дело')?.id).toBe('old')
    expect(editDeal('old', 'Отчёт', [{ text: 'Открыть файл' }])).toBe('ok')
    expect(getDeals().map((d) => d.title)).toEqual(['Отчёт'])
  })
})

describe('«Не могу начать» с пустым словом — как без дела', () => {
  it('ни заголовка «Дело: …», ни разбивки слова «дело»', () => {
    for (const t of ['дело', 'Дела', 'задача', 'что-то', 'не могу начать'])
      for (const kind of ['fear', 'unclear', 'tired', 'bored', 'big'] as const) {
        expect(stuckStep(kind, t), `${kind} / ${t}`).toEqual(stuckStep(kind, ''))
        expect(stuckStep(kind, '', t), `${kind} / слово ${t}`).toEqual(stuckStep(kind, ''))
      }
  })
})
