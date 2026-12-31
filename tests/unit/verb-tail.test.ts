import { describe, expect, it } from 'vitest'
import { SIMPLE_PLANS, simpleKind } from '@/lib/verb-plans'
import { fromOrder, mendVerb, perfect, tail } from '@/lib/verb-tail'
import { simplePlan } from '@/lib/simple-plan'

/**
 * 31.12. Общий план «Записать, что должно получиться в конце» получало каждое шестое живое дело: запасные правила смотрели только на первое
 * слово и знали мало глаголов. Теперь — любой порядок слов, просьба, ошибка на слух, дело без глагола (lib/verb-tail.ts)
 */
const IS: Record<string, string> = {
  // глагол не первым
  'старый телевизор отвезти на дачу': 'go',
  'кастрюлю от нагара отскрести': 'clean',
  'к репетитору по физике записаться': 'signup',
  'документы для визы наконец собрать': 'gather',
  // ошибка на слух
  'записатся к окулисту': 'signup',
  'разобратся с квитанцией': 'sortout',
  'зделать презентацию': 'write',
  'паставить чайник': 'tiny',
  'аткрыть форточку': 'tiny',
  // просьба и рассказ о себе
  'покорми попугая': 'feed',
  'бросаю сигареты': 'quit',
  'погладь рубашку': 'iron',
  // несовершенный вид
  'платить за кружок': 'pay',
  'выбирать подарок сестре': 'choose',
  'сдавать отчётность': 'send',
  // без глагола
  'плесень на подоконнике': 'clean',
  'название для магазина': 'idea',
  'засор на кухне': 'unclog',
  // причина после «чтоб», «пока», «а то» — не дело
  'отпилить ветку, пока не упала на машину': 'workshop',
  'постирать шторы, а то гости придут': 'laundry',
  // «не»
  'не проспать экзамен': 'remember',
  'не есть после шести': 'quit',
  'выйти пораньше чтобы не опоздать на электричку': 'remember',
  'дневник не читать, дописать самому': 'finishText',
  // выбор
  'что надеть на выпускной': 'choose',
  'куда поехать на майские': 'choose',
}
/** слово одно, дела разные: здесь ошибались первые версии таблицы */
const TWINS: readonly (readonly [string, string, string, string])[] = [
  ['потушить капусту', 'cook', 'потушить свечи', 'tiny'],
  ['стерилизовать банки', 'clean', 'стерилизовать кота', 'signup'],
  ['пробить чек покупателю', 'ledger', 'пробить засор', 'unclog'],
  ['помыть кота', 'bath', 'помыть миску кота', 'clean'],
  ['уложить волосы', 'groom', 'уложить малыша', 'lull'],
  ['закрутить огурцы', 'cook', 'закрутить кран', 'workshop'],
  ['разбить палатку', 'setup', 'разобрать блендер', 'workshop'],
  ['накачать пресс', 'sport', 'накачать матрас', 'tiny'],
  ['внести аванс', 'pay', 'внести показания в таблицу', 'ledger'],
  ['выгрузить отчёт', 'export', 'выгрузить кирпичи', 'load'],
  ['обрезать малину', 'plant', 'обрезать видео', 'edit'],
  ['перевести другу деньги', 'pay', 'перевести ребёнка в другой класс', 'papers'],
  ['глянуть сериал', 'rest', 'глянуть договор', 'check'],
  ['снять макияж', 'groom', 'снять чехол с дивана', 'laundry'],
]

describe('хвост глаголов: своё начало у каждого занятия', () => {
  it('порядок слов, ошибки, просьбы, дела без глагола', () => {
    const wrong = Object.entries(IS).filter(([t, k]) => simpleKind(t) !== k).map(([t, k]) => `${t}: ${simpleKind(t)} вместо ${k}`)
    expect(wrong).toEqual([])
  })
  it('слово одно, а дела разные', () => {
    const wrong = TWINS.flatMap(([a, ka, b, kb]) => [[a, ka], [b, kb]]).filter(([t, k]) => simpleKind(t) !== k).map(([t, k]) => `${t}: ${simpleKind(t)} вместо ${k}`)
    expect(wrong).toEqual([])
  })
  it('таблица целая: у каждого вида есть план, глаголы не повторяются', () => {
    const { verb, thing, noun } = tail()
    const kinds = [...verb.values(), ...[...thing.values()].flatMap((r) => r.map((x) => x.kind)), ...noun.map((r) => r.kind)]
    // «-» — глагол знаком, а плана у него нет
    expect([...new Set(kinds)].filter((k) => k !== '-' && !(k in SIMPLE_PLANS))).toEqual([])
    expect([...thing.values()].flat().filter((r) => !r.starts.length || r.starts.some((s) => !s.trim()))).toEqual([])
    expect(verb.size).toBeGreaterThan(900)
  })
  it('настоящие слова не исправляются', () => {
    const words = 'плавать капать падать палить паковать пасти парковать повиснуть пресечь убирать улица страница находится задвигается держатся атаковать прервать'.split(' ')
    expect(words.filter((w, i) => mendVerb(w, (v) => simpleKind(v) !== 'general', i % 2 === 0) !== w)).toEqual([])
  })
  it('просьба и вид глагола', () => {
    expect(fromOrder('покорми')).toContain('покормить')
    expect(fromOrder('помой')).toContain('помыть')
    expect(fromOrder('глянь')).toContain('глянуть')
    expect(perfect('собирать')).toContain('собрать')
    expect(perfect('заряжать')).toContain('зарядить')
    expect(perfect('настраивать')).toContain('настроить')
  })
  it('общий план короткий: не больше получаса и без «что должно получиться в конце»', () => {
    const plan = simplePlan('Флоргнуть брундуляк')!
    expect(plan.steps).toHaveLength(4)
    expect(plan.minutes!.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(30)
    expect(plan.steps.join(' ')).not.toMatch(/в конце/)
  })
  it('таблетками не «закидываются», и свет не режут', () => {
    expect(simpleKind('закинуться таблетками')).toBe('general')
  })
})
