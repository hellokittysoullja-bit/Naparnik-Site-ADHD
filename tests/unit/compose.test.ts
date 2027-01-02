import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INSIDE, composed, widely } from '@/lib/ai/agents/compose'
import { knownPlan } from '@/lib/ai/agents/breakdown-base'
import { NOUN_CLASSES } from '@/lib/ai/agents/nouns-pack'
import { VERB_FORMS_PACK } from '@/lib/ai/agents/verbs-pack'

// Конструктор планов: действие × предмет × уточнения (lib/ai/agents/compose.ts, рамки — frames-*.ts, слова — research/27-breakdown/batch13).
const { byWord } = INSIDE.actions()
const blocks = [...new Set(byWord.keys().flatMap((w) => byWord.get(w)!.map((a) => a.block)))]
const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const deeds = readFileSync('research/27-breakdown/batch13/deeds.txt', 'utf8').split('\n').filter((l) => l && !/^[#\s]/.test(l)).flatMap((l) => l.split('; '))
const steps = (t: string) => knownPlan(t)?.steps.join(' | ')
/** случайность с зерном: упавший прогон повторяется один в один */
const dice = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646

describe('рамки: сторож опечаток', () => {
  it('класс, ссылка, минуты, место вставки и знаки — в каждой строке каждой рамки', () => {
    const classes = new Set(NOUN_CLASSES.split(' '))
    const places = new Set('и р д в т п он его ему им него нему ним нём куда слова 2и 2р 2д 2в 2т 2п'.split(' '))
    const bad: string[] = []
    let rows = 0
    for (const b of blocks)
      for (const r of INSIDE.rowsOf(b)) {
        rows++
        for (const c of [...r.classes, ...r.less.flatMap((g) => [...g.classes]), ...(r.near?.classes ?? [])]) if (!classes.has(c)) bad.push(`${b.head}: нет класса «${c}»`)
        if (/\{2/.test(r.steps ?? '') && !r.near) bad.push(`${b.head}: второе слово без «+»: ${r.who}`)
        if (r.go) {
          if (!byWord.heads(r.go).length) bad.push(`${b.head}: нет действия «${r.go}»`)
          continue
        }
        const list = r.steps?.split(';').map((s) => s.trim()) ?? []
        if (list.length < 3 || list.length > 8) bad.push(`${b.head}: шагов ${list.length}: ${r.steps}`)
        for (const s of list) {
          if (!/^\S.* [1-9]\d*$/.test(s)) bad.push(`${b.head}: нет минут: ${s}`)
          if (/[—–.!?]|\s-\s/.test(s)) bad.push(`${b.head}: тире или точка: ${s}`)
          for (const [, p] of s.matchAll(/\{([^}]*)\}/g)) if (p.includes('|') ? p.split('|').length !== 4 : !places.has(p)) bad.push(`${b.head}: место {${p}}`)
        }
      }
    expect(rows).toBeGreaterThan(1300)
    expect(bad).toEqual([])
  })
  it('словари собраны после последней правки: каждое действие и каждый предмет на месте', () => {
    // пересобрать: research/27-breakdown/batch13/README.md
    const verbs = new Set(VERB_FORMS_PACK.split(';').map((row) => row.split(':')[0]))
    const lostVerbs = byWord.keys().filter((v) => /(?:ть|ти|чь)(?:ся|сь)?$/.test(v) && !verbs.has(v))
    // сленг, которого нет в словаре форм: понимается как написан
    expect([...new Set(lostVerbs)].filter((v) => !['запостить', 'постить', 'зарегать'].includes(v))).toEqual([])
    const lines = ['nouns.txt', 'nouns-rows.txt'].flatMap((f) => readFileSync(`research/27-breakdown/batch13/${f}`, 'utf8').split('\n')).filter((l) => /^[а-яё_]+: /.test(l))
    const said = lines.flatMap((l) => l.slice(l.indexOf(': ') + 2).split(', ').map((w) => plain(w.trim()))).filter((w) => /^[а-я0-9a-z -]+$/.test(w))
    expect(said.length).toBeGreaterThan(5000)
    const known = (w: string) => INSIDE.nounAt(w.split(' '), 0)?.to === w.split(' ').length
    expect(said.filter((w) => !known(w))).toEqual([])
  })
})

describe('план читается так, будто написан для этого дела', () => {
  it('случайные дела из списка: план есть, слова вставлены, минуты стоят', () => {
    const rnd = dice(20261231)
    expect(deeds.length).toBeGreaterThan(10_000)
    const bad: string[] = []
    for (let i = 0; i < 1500; i++) {
      const deed = deeds[Math.floor(rnd() * deeds.length)]
      const plan = knownPlan(deed)
      if (!plan) bad.push(`${deed}: нет плана`)
      else if (plan.steps.length !== plan.minutes?.length || plan.steps.length < 3 || plan.steps.some((s) => /[{}]|undefined|\s{2}|^\s|\s$/.test(s) || !/^[А-ЯЁA-Z«0-9]/.test(s)) || plan.minutes.some((m) => !(m > 0))) bad.push(`${deed}: ${plan.steps.join('; ')}`)
    }
    expect(bad).toEqual([])
  })
  it('когда, как срочно и вежливо сказано — план тот же', () => {
    const rnd = dice(7)
    const around: ((t: string) => string)[] = [
      (t) => `${t} завтра`, (t) => `${t} вечером`, (t) => `завтра ${t}`, (t) => `надо ${t}`, (t) => `хочу ${t}`, (t) => `${t} срочно`, (t) => `${t} сегодня вечером`,
      (t) => `мне нужно ${t} до пятницы`, (t) => `${t}!!!`, (t) => `не забыть ${t}`, (t) => `${t}, пока не забыл`, (t) => t.toUpperCase(),
    ]
    const bad: string[] = []
    for (let i = 0; i < 1200; i++) {
      const deed = deeds[Math.floor(rnd() * deeds.length)]
      const said = around[i % around.length](deed)
      if (steps(said) !== steps(deed)) bad.push(`${said}: ${steps(said)} ≠ ${steps(deed)}`)
    }
    // слова «до пятницы» и «завтра» иногда стоят и в самом деле: одно на двести
    expect(bad.length).toBeLessThanOrEqual(6)
  })
  it('бессмысленных пар нет: чужой предмет плана не получает', () => {
    const soup = 'сварить пожарить потушить запечь засолить замариновать'.split(' ')
    const things = 'шкаф диван телевизор куртку ноутбук договор отчёт книгу машину велосипед розетку ковёр кроссовки'.split(' ')
    const bad = [
      ...soup.flatMap((v) => things.map((n) => `${v} ${n}`)),
      ...['покормить', 'выгулять', 'вычесать'].flatMap((v) => ['шкаф', 'отчёт', 'куртку', 'суп', 'машину'].map((n) => `${v} ${n}`)),
      ...['распечатать', 'отсканировать', 'зашить', 'постирать'].flatMap((v) => ['суп', 'борщ'].map((n) => `${v} ${n}`)),
      ...['подстричь', 'полить'].flatMap((v) => ['диван', 'отчёт', 'ноутбук'].map((n) => `${v} ${n}`)),
    ].filter((t) => composed(t))
    expect(bad).toEqual([])
  })
})

describe('незнакомое слово остаётся незнакомым', () => {
  it('«мантры» — не «манты», «впарить» — не «выпарить», «дайсон» — не «дайкон»', () => {
    expect(steps('почитать мантры')).not.toMatch(/фарш|тест|вар/i)
    expect(steps('почистить дайсон')).toMatch(/фильтр|насадк/i)
    expect(steps('купить дайсон')).not.toMatch(/дайкон/i)
    for (const said of ['впарить пылесос', 'разозлить соседа', 'порулить машиной', 'додавить прыщ']) expect(composed(said), said).toBeNull()
  })
})

describe('подробности дела', () => {
  it('те, что дела не меняют, ведут к готовому плану базы', () => {
    for (const [said, deed] of [
      ['сварить яйца для салата', 'сварить яйца'], ['налепить пельменей с мужем', 'налепить пельменей'], ['поменять сгоревшую лампочку в фаре', 'поменять лампочку в фаре'],
      ['накраситься на собес', 'накраситься'], ['забрать наличку в банкомате на репетитора', 'забрать наличку в банкомате'],
    ]) expect([said, steps(said)]).toEqual([said, steps(deed)])
  })
  it('те, что меняют, — нет: слив в мойке не бачок, мастер по ногтям не сантехник', () => {
    expect(steps('наладить слив в кухонной мойке')).toMatch(/сантехник/i)
    expect(steps('наладить слив в кухонной мойке')).not.toMatch(/бачк|унитаз/i)
    expect(steps('позвонить мастеру по ногтям')).not.toMatch(/ремонт|полом/i)
    expect(steps('убрать снег с балкона')).toMatch(/нет ли людей/i)
    expect(steps('сделать заготовки на банкет')).not.toMatch(/банк[иу]/i)
    expect(steps('помыл бы дочу')).not.toMatch(/дач/i)
  })
  it('ни один предмет не теряется: через «и», через запятую, «в банк и в аптеку»', () => {
    for (const [said, all] of [
      ['купить молоко, хлеб и яйца', ['молоко', 'хлеб', 'яйца']], ['позвонить маме и папе', ['маму', 'папу']], ['сходить в банк и в аптеку', ['банк', 'аптеку']],
      ['помыть собаку и кошку', ['собак', 'кошку']], ['отписаться от старого провайдера и вернуть роутер', ['договор', 'роутер']], ['постирать шторы, плед и покрывало', ['шторы', 'плед', 'покрывало']],
    ] as const) for (const w of all) expect([said, w, steps(said)?.includes(w)]).toEqual([said, w, true])
  })
  it('местоимение и союз — не предметы: слово с пустой основой съедало «и», и вторая вещь пропадала', () => {
    const small = 'и а но или да же бы ли не ни я меня мне мы нас нам ты тебя вы вас он его ему она её ей они их им в во на по с со к ко у о об за из от до для без'.split(' ')
    for (const w of small) expect([w, INSIDE.nounAt([w], 0), widely(() => INSIDE.nounAt([w], 0))]).toEqual([w, null, null])
  })
  it('слова рядом меняют само действие', () => {
    expect(composed('ящик комода не задвигается, посмотреть направляющие')?.verb).toBe('починить')
    expect(composed('поставить телефон на зарядку')?.verb).toBe('зарядить')
    expect(composed('занести новые поступления в электронный каталог')?.verb).toBe('внести')
  })
  it('опасное — безопасным планом', () => {
    expect(steps('помыть хомяка')).toMatch(/пес[ко]/i)
    expect(steps('помыть хомяка')).not.toMatch(/ванн|душ/i)
    expect(steps('убрать снег с крыши')).toMatch(/управляющ/i)
    expect(steps('отмочить руки от краски растворителем')).toMatch(/растворителе кожу не держать/i)
    expect(steps('починить розетку в детской')).toMatch(/электрик/i)
  })
})

describe('скорость', () => {
  // первый раз действие ещё и раскрывается (его строки лежат упакованными), поэтому мерим второй
  it('тысяча разных дел — в среднем быстрее 8 мс на каждое (на стенде около 2)', () => {
    const rnd = dice(99)
    const said = Array.from({ length: 1000 }, () => `${deeds[Math.floor(rnd() * deeds.length)]} завтра`)
    for (const s of said) knownPlan(s)
    const t0 = performance.now()
    for (const s of said) knownPlan(s)
    expect((performance.now() - t0) / said.length).toBeLessThan(8)
  })
  // 02.01: одиночные дела мерили, а эти нет, и «сделать то — и то — и то» думало по полторы секунды
  it('дело из нескольких — тоже: «и», «или», тире, двоеточие, список (на стенде около 15 мс)', () => {
    knownPlan('помыть кошку вечером')
    const rnd = dice(7)
    const deed = () => deeds[Math.floor(rnd() * deeds.length)]
    const said = [' и ', ' или ', ' — ', ': ', ', потом ', ', ', '\n'].flatMap((glue) => Array.from({ length: 12 }, () => [deed(), deed(), deed()].join(glue)))
    const t0 = performance.now()
    for (const s of said) knownPlan(s)
    expect((performance.now() - t0) / said.length).toBeLessThan(90)
  })
})
