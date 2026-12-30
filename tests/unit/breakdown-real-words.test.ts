import { describe, expect, it } from 'vitest'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { breakdown, readyHit, readyPlan } from '@/lib/ai/agents/breakdown'
import { SAME_AS, SLIPS } from '@/lib/ai/agents/breakdown-match'
import { lemmas } from '@/lib/ai/agents/russian-words'
import { simpleKind } from '@/lib/verb-plans'

/** №61 (29.12): слово, написанное правильно, не меняется на чужое — ни на это, ни на другое */
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const titles = [...Object.keys(GOBLIN_PLANS), ...Object.values(TASK_ALIASES).flat()].map(norm)

describe('слово написано правильно — на чужое не меняется', () => {
  it('«сделать тест» — про тест, а не про тесто: и план, и название', () => {
    for (const t of ['сделать тест', 'решить тест', 'написать тест', 'тест', 'тест по истории', 'сделать тест по английскому']) {
      const hit = readyPlan(t)
      expect(hit?.value.steps[0], t).toBe('Открыть тест и посмотреть, сколько в нём вопросов')
      expect(hit?.typo, t).toBe(false)
    }
    // без сети и без базы — то же дело
    for (const t of ['сделать тест', 'написать тест', 'проверочная', 'тест по истории']) expect(simpleKind(t), t).toBe('homework')
    expect(simpleKind('сделать тесто')).toBe('cook')
    expect(simpleKind('сделать тест на беременность')).not.toBe('homework')
  })
  it('другая форма того же слова — не опечатка: на экране остаются слова человека', async () => {
    for (const t of ['помыть окно', 'купить мыла', 'оплатить кредиты', 'позвонить бабушки', 'приготовить ужину']) {
      expect(readyPlan(t), t).toMatchObject({ typo: false })
      await expect(breakdown({ task: t })).resolves.toMatchObject({ source: 'library', title: t[0].toUpperCase() + t.slice(1) })
    }
    for (const [t, title] of [['помыть пасуду', 'Помыть посуду'], ['сделать отчот', 'Сделать отчёт'], ['снят квартиру', 'Снять квартиру']]) await expect(breakdown({ task: t })).resolves.toMatchObject({ source: 'library', title })
  })
  it('и такие же пары', () => {
    for (const t of ['купить марки', 'ушить платье', 'сварить греку', 'испечь браун', 'взять трубу', 'собрать аптеку', 'договориться о передаче', 'настойка компьютера'])
      expect(readyHit(t), t).toBeNull()
  })
  it('новые слова, которых нет в словаре, — тоже', () => {
    for (const t of ['купить сникеры', 'купить кроксы', 'купить смекту', 'снять влог', 'придумать мемы', 'купить тинт']) expect(readyHit(t), t).toBeNull()
  })
  it('само это дело на месте: «сделать тесто» — план теста', () => {
    expect(readyHit('сделать тесто')?.exact).toBe(true)
  })

  it('на всей базе: настоящее слово на букву дальше не уводит короткое дело в чужое', { timeout: 60_000 }, () => {
    const ABC = 'абвгдежзийклмнопрстуфхцчшщъыьэюя'
    /** все настоящие слова (в любой форме), до которых от слова одна правка и которые — не оно само */
    const neighbours = (w: string) => {
      const own = lemmas(w)
      const out = new Set<string>()
      for (let k = 0; k <= w.length; k++) {
        out.add(w.slice(0, k) + w.slice(k + 1))
        for (const c of ABC) out.add(w.slice(0, k) + c + w.slice(k)).add(w.slice(0, k) + c + w.slice(k + 1))
      }
      return [...out].filter((v) => v !== w && v.length > 3 && !SAME_AS[v] && lemmas(v).size > 0 && ![...lemmas(v)].some((l) => own.has(l)))
    }
    let checked = 0
    const wrong: string[] = []
    titles
      .filter((t) => /^[а-я]{4,} [а-я]{4,}$/.test(t))
      .forEach((t, i) => {
        if (i % 60) return
        const [verb, noun] = t.split(' ')
        for (const w of neighbours(noun)) {
          checked++
          const hit = readyHit(`${verb} ${w}`)
          // описки по правилу: слово из списка описок («омыть») и потерянный мягкий знак («сделать поест»)
          if (SLIPS.has(w) || lemmas(`${w}ь`).size > 0) continue
          // дело могло найтись честно: само есть в базе или это другая форма того же слова («купить йоду» → «Купить йод»)
          if (hit?.typo && !norm(hit.found).split(' ').some((x) => [...lemmas(x)].some((l) => lemmas(w).has(l)))) wrong.push(`${verb} ${w} → ${hit.title}`)
        }
      })
    expect(checked).toBeGreaterThan(200)
    expect(wrong).toEqual([])
  })
})

describe('настоящие опечатки по-прежнему узнаются', () => {
  it('в том числе те, что случайно стали другим словом, если остальные слова называют дело', () => {
    for (const [t, own] of [
      ['помыть посду', 'Помыть посуду'], ['купить мыла', 'Купить мыло'], ['помыть окно', 'Помыть окна'], ['седлать презентацию', 'Сделать презентацию'],
      ['снят квартиру', 'Снять квартиру'], ['купить пастельное бельё', 'Купить новое постельное бельё'], ['отдать ребёнка в спор', 'Отдать ребёнка в спорт'],
      ['отвести кошку к ветеринару', 'Сводить кота к ветеринару'], ['сделать уборку перец выездом', 'Сделать уборку перед выездом'],
    ])
      expect(readyHit(t)?.title, t).toBe(own)
  })
})

describe('словарь', () => {
  it('формы — к начальной, не слово — пусто', () => {
    expect([...lemmas('кредиты')]).toEqual(['кредит'])
    expect([...lemmas('задач')]).toEqual(['задача'])
    expect(lemmas('теста').has('тест') && lemmas('теста').has('тесто')).toBe(true)
    expect(lemmas('сдклать').size).toBe(0)
  })
})
