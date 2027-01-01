import { describe, expect, it } from 'vitest'
import { answerWithoutModel } from '@/lib/ai/agents/breakdown-base'
import { fromEnglish } from '@/lib/ai/agents/english'
import { drawn, rephrased } from '@/lib/ai/agents/rephrase'
import { saidAs } from '@/lib/ai/agents/said-as'
import { fromLayout } from '@/lib/translit'

type Plan = { kind: string; source?: string; title?: string; steps?: string[]; question?: string }
const plan = (task: string) => answerWithoutModel({ task }) as Plan
const steps = (task: string) => plan(task).steps?.map((s) => (typeof s === 'string' ? s : (s as { text: string }).text)).join(' · ') ?? ''

describe('дело сказано не по порядку (01.01)', () => {
  // слева — как пишут, справа — то же дело по порядку
  it.each([
    ['черчение доделать чертёж гайки', 'доделать чертёж гайки'],
    ['физхим лаб отчёт с графиками', 'отчёт с графиками'],
    ['увлажнитель воздуха налить воды и включить', 'включить увлажнитель'],
    ['маску сварочную новую бы', 'купить сварочную маску'],
    ['съездить на дачу полить цветы', 'полить цветы'],
  ])('%s → %s', (said, same) => {
    expect(steps(said)).toBe(steps(same))
    expect(plan(said).source).toBe('library')
  })
  it('на рынок за творогом, в аптеку за каплями — сходить', () => {
    for (const t of ['на рынок за творогом', 'в аптеку за каплями', 'к стоматологу на чистку']) expect(plan(t).source, t).toBe('library')
  })
  it('курсовая названа первой, подробности потом', () => {
    for (const t of ['курсовая по эконометрике регрессия в гретл', 'курсач по деталям машин пояснилка 40 стр']) expect(steps(t), t).toMatch(/раздел|страниц/)
  })
  it('рассказ и чувства делом не становятся', () => {
    for (const t of ['боюсь собак', 'у меня кот', 'забыл телефон дома', 'есть расписание', 'анализ продаж без анализа крови']) expect(rephrased(t).some((x) => /^(?:собак|кот|телефон дома|расписание|анализ)$/.test(x)), t).toBe(false)
  })
  it('«анализ продаж» не теряет продажи', () => {
    expect(rephrased('анализ продаж')).not.toContain('анализ')
    expect(steps('анализ продаж')).not.toContain('лаборатор')
  })
  it('несколько дел через запятую не сокращаются до одного', () => expect(rephrased('хлеб, стирка, позвонить маме')).toEqual([]))
})

describe('сказано иначе, а дело известное', () => {
  it.each([
    ['сменить зимнюю на летнюю', 'поменять резину'],
    ['горит чек', 'загорелся чек'],
    ['10000 шагов', 'пройти 10000 шагов'],
    ['шваброй пройтись по всей квартире', 'помыть полы'],
    ['чехол от дивана снять и прокрутить в машинке', 'постирать чехол от дивана'],
    ['неделю без новостей', 'отказаться от новостей'],
    ['проверить нет ли штрафов', 'проверить штрафы'],
    ['огэ матем', 'подготовиться к огэ по математике'],
    ['айда на турники', 'сходить на турники'],
    ['отв. на письмо', 'ответить на письмо'],
    ['посчитать з/п', 'посчитать зарплату'],
    ['квитки разобрать', 'квитанции разобрать'],
    ['подготовиться к b2', 'подготовиться к экзамену по языку'],
    ['код из смс не приходит', 'дождаться кода из смс'],
    ['надо сменить зимнюю на летнюю', 'поменять резину'],
  ])('%s → %s', (said, known) => {
    expect(saidAs(said)).toBe(known)
    expect(plan(said).source, said).toBe('library')
  })
  it('похожее, но другое, остаётся собой', () => {
    for (const t of ['заменить перегоревший тэн в водонагревателе', 'поменять сгоревшую лампочку в фаре', 'позвонить в поликлинику перенести справку', 'зайти в госуслуги', 'купить чехол', 'решить задачу']) expect(saidAs(t), t).toBe(t)
  })
  it('названием остаются слова человека', () => {
    expect(plan('сменить зимнюю на летнюю').title).toBe('Сменить зимнюю на летнюю')
    expect(plan('квитки разобрать').title).toBe('Квитки разобрать')
  })
})

describe('значки, раскладка, английский', () => {
  it('значок читается словом, одинаковые — один раз', () => {
    expect(drawn('оплатить 💡')).toBe('оплатить свет')
    expect(drawn('💊💊 выпить')).toBe('таблетки выпить')
    expect(plan('оплатить 💡').source).toBe('library')
  })
  it('забыли переключить раскладку', () => {
    expect(fromLayout('gjvsnm gjcele')).toBe('помыть посуду')
    expect(fromLayout('submit report')).toBeNull()
    expect(fromLayout('react native')).toBeNull()
    expect(steps('gjvsnm gjcele')).toBe(steps('помыть посуду'))
  })
  it('цифры и звёздочки вместо букв', () => {
    expect(steps('п3р3в3сти д3ньги маме')).toBe(steps('перевести деньги маме'))
    for (const t of ['сдать 6-ндфл', 'купить 4g модем', 'купить 2 батона']) expect(plan(t).kind, t).toBe('steps')
  })
  it('по-английски — только когда знакомо каждое слово', () => {
    expect(fromEnglish('call mom')).toBe('позвонить маме')
    expect(fromEnglish('water plants')).toBe('полить цветы')
    expect(fromEnglish('buy water')).toBe('купить воду')
    for (const t of ['notion template', 'react native', 'harry potter']) expect(fromEnglish(t), t).toBeNull()
    expect(plan('buy milk').source).toBe('library')
  })
})
