import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { POST as breakRoute } from '@/app/api/breakdown/route'
import { POST as compileRoute } from '@/app/api/compile/route'
import { POST as estimateRoute } from '@/app/api/estimate/route'
import { breakdown } from '@/lib/ai/agents/breakdown'
import { GOBLIN_PLANS } from '@/lib/ai/agents/breakdown-goblin'
import { TASK_ALIASES } from '@/lib/ai/agents/breakdown-aliases'
import { breakInput, breakReply, compileReply, estimateReply, type BreakBody } from '@/lib/ai/answers'
import type { Asked, Told } from '@/lib/pocket-base'
import { botBreakdown } from '@/lib/tg/deps'
import { GOLDEN } from '../fixtures/breakdown-golden'
import { DETAILS } from '../fixtures/details'
import { TROUBLE } from '../fixtures/trouble'
import { URGENT_DEALS, URGENT_PHRASES } from '../fixtures/urgent'

/**
 * База в телефоне (30.12, владелец: «без интернета как с интернетом, всё из базы»). Проверяем сам собранный файл, а не исходник:
 * он запускается в пустом окружении, как поток в браузере, и на каждую фразу обязан ответить слово в слово как сервер,
 * у которого молчит нейросеть
 */
vi.mock('@/lib/ai/models', () => ({ modelChain: () => [] }))

const load = () => import('../../scripts/build-pocket.mjs') as Promise<{ buildPocket: (file: string) => Promise<string> }>
let dir: string
let code: string
let phone: (path: string, body: unknown) => { said: unknown; sure: boolean }

beforeAll(async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  dir = mkdtempSync(join(tmpdir(), 'pocket-'))
  const { buildPocket } = await load()
  code = readFileSync(await buildPocket(join(dir, 'base.js')), 'utf8')
  let told: Told | undefined
  const self: Record<string, unknown> = { postMessage: (t: Told) => (told = t) }
  self.self = self
  vm.runInNewContext(code, self)
  let id = 0
  phone = (path, body) => {
    const asked: Asked = { id: ++id, path, body: JSON.parse(JSON.stringify(body)) }
    ;(self.onmessage as (e: { data: Asked }) => void)({ data: asked })
    expect(told?.id).toBe(id)
    return { said: told?.said == null ? null : JSON.parse(told.said), sure: told!.sure }
  }
}, 60_000)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** как это видит экран: ответ сервера проходит через JSON */
const seen = (x: unknown) => JSON.parse(JSON.stringify(x))
const every = <T,>(list: readonly T[], n: number) => list.filter((_, i) => i % n === 0)
/** дела не из базы: план даёт глагол, а не база */
const LIVE = ['Согласовать макет баннера с Олегом', 'Отбалансировать стенд с Олегом', 'Собрать дирижабль из спичек', 'Дописать раздел диплома про методику', 'Перекантоваться у друзей', 'ыы', 'аоаоа', 'Hh', 'ахахах', 'дело', 'что-то', 'устал', 'не могу начать']

describe('файл базы для телефона', () => {
  // качается один раз на версию, в простое и после того, как кот ожил: страницы от неё не тяжелее
  // 31.12: предел поднят с 2150 осознанно — в файл вошли маленькая модель смысла (~440 КБ), три круга строк планов по живым
  // фразам (~440 КБ) и две с лишним тысячи слов. По сети с brotli выходит ~2,5 МБ.
  // 01.01: 3250 → 3800 осознанно — планы к живым фразам: ещё 169 тысяч сочетаний «действие + предмет» и 13 тысяч слов. Строки рамок теперь
  // лежат номерами слов (frame-store.ts), иначе вышло бы 4,4 МБ.
  // Файл качается один раз на версию, в простое, после того как кот ожил; страницы от него не тяжелеют
  // 01.01, вечер: 3800 → 4100 → 4300 осознанно. Вес пересмотрен отдельным шагом: планы и слова уже лежат номерами, словарь повторов дал бы
  // ещё 2–3 %, дальше пришлось бы выбрасывать планы. Новые строки прибавляют по ~4 КБ на сотню дел; открывается файл в 2,5 раза быстрее
  it('весит столько, сколько можно скачать впрок: база, 23 тысячи слов, действия, ответы, справочник и модель смысла ≤ 4,2 МБ сжатыми', () => {
    expect(Math.round(gzipSync(code, { level: 6 }).length / 1024)).toBeLessThanOrEqual(4300)
  })
  it('план каждого десятого дела базы и каждого двадцатого синонима — как у сервера', async () => {
    const said = [...every(Object.keys(GOBLIN_PLANS), 10), ...every(Object.values(TASK_ALIASES).flat(), 20)]
    expect(said.length).toBeGreaterThan(1500)
    const other: string[] = []
    for (const task of said) {
      const mine = phone('/api/breakdown', { task })
      if (!mine.sure || JSON.stringify(mine.said) !== JSON.stringify(seen(breakReply(await breakdown(breakInput({ task })))))) other.push(task)
    }
    expect(other).toEqual([])
  }, 60_000)
  it('живые фразы, опечатки, беда, срочное и дела не из базы — как у сервера без нейросети', async () => {
    const said = [...GOLDEN.map(([t]) => t), ...every(Object.values(TROUBLE).flat(), 6), ...every(Object.values(URGENT_PHRASES).flat(), 4), ...every(Object.values(URGENT_DEALS).flat(), 4), ...LIVE]
    expect(said.length).toBeGreaterThan(400)
    const other: string[] = []
    for (const task of said) if (JSON.stringify(phone('/api/breakdown', { task }).said) !== JSON.stringify(seen(breakReply(await breakdown(breakInput({ task })))))) other.push(task)
    expect(other).toEqual([])
  }, 60_000)
  it('«Ещё мельче», силы и размер шагов — те же', async () => {
    const asks: BreakBody[] = [
      { task: 'Написать введение', parent: 'Написать курсовую', siblings: ['Составить план', 'Написать заключение'] },
      { task: 'Помыть посуду', more: true },
      { task: 'Собрать материалы по теме', parent: 'Подготовить доклад', siblings: ['Определить тему доклада'], energy: 'low' },
      { task: 'Убраться дома', energy: 'low', fineness: 'fine' },
      { task: 'Разобрать шкаф', context: { sphere: 'Дом', blocker: 'Не знаю, с чего' } },
      { task: 'д'.repeat(290) + '🙂🙂🙂🙂🙂🙂' },
    ]
    for (const body of asks) expect(phone('/api/breakdown', body).said, body.task).toEqual(seen(breakReply(await breakdown(breakInput(body)))))
  })
  it('знает точно — говорит точно; дело не из базы — «нужна нейросеть»', () => {
    for (const t of ['Помыть посуду', 'помыть пасуду', 'не хочу жить', 'укусила собака', 'починить розетку', 'реферат по истории', 'устал']) expect(phone('/api/breakdown', { task: t }).sure, t).toBe(true)
    // «согласовать макет» с 31.12 складывает конструктор (compose.ts), и для него нейросеть не нужна
    expect(phone('/api/breakdown', { task: 'Согласовать макет баннера с Олегом' }).sure).toBe(true)
    for (const t of ['Отбалансировать стенд с Олегом', 'ыы']) expect(phone('/api/breakdown', { task: t }).sure, t).toBe(false)
  })
  it('«Оценить время»: минуты и сумма — как у сервера', () => {
    const deals = [
      ...every(Object.entries(GOBLIN_PLANS), 90).map(([task, steps]) => ({ task, steps: [...steps] })),
      { task: 'Диплом', steps: ['Открыть файл', 'Написать первую главу', 'Выучить 20 билетов'] },
      { task: 'Собрать дирижабль', steps: [] },
      { task: 'Пойти к психиатру', steps: [] },
    ]
    for (const d of deals) expect(phone('/api/estimate', d), d.task).toEqual({ said: seen(estimateReply(d)), sure: true })
  }, 60_000)
  it('«Вывали всё»: дела разложены так же, как на сервере', () => {
    const texts = [...every(DETAILS.map(([t]) => t), 3), 'Блин надо маме позвонить и посуду помыть, а ещё отчёт висит с прошлой недели', 'Аптека: нурофен, бинт', 'мне страшно и я не хочу жить']
    for (const text of texts) expect(phone('/api/compile', { text }), text).toEqual({ said: seen(compileReply({ text })), sure: true })
  }, 60_000)
  it('сами маршруты отвечают тем же', async () => {
    let ip = 0
    const ask = async (route: (r: Request) => Promise<Response>, body: unknown) =>
      (await route(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': `10.9.0.${++ip}` }, body: JSON.stringify(body) }))).json()
    for (const task of ['сделать дз к истории', 'вызаать скрую', 'Согласовать макет баннера с Олегом', 'Отбалансировать стенд с Олегом', 'ыыы']) expect(phone('/api/breakdown', { task }).said, task).toEqual(await ask(breakRoute, { task }))
    const deal = { task: 'Написать реферат', steps: ['Открыть пустой файл', 'Пересказать их своими словами'] }
    expect(phone('/api/estimate', deal).said).toEqual(await ask(estimateRoute, deal))
    const text = 'отчёт, записаться к врачу, ещё посуда со вчера'
    expect(phone('/api/compile', { text }).said).toEqual(await ask(compileRoute, { text }))
  })
  it('одно дело — один ответ: сайт, телефон без сети и бот; дела, которые складывает конструктор, и вопрос «что именно»', async () => {
    // список собранных дел (research/27-breakdown/batch13) и их другие формулировки, голые действия и опечатки в них
    const made = readFileSync('research/27-breakdown/batch13/deeds.txt', 'utf8').split('\n').filter((l) => l && !/^(?:#| )/.test(l)).flatMap((l) => l.split('; '))
    const other = readFileSync('research/27-breakdown/batch13/variations.txt', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(' = ')[0])
    const said = [...every(made, 60), ...every(other, 60), 'помыть', 'хочу купить', 'помыт хомяка', 'помыть хомяка в субботу вечером']
    expect(said.length).toBeGreaterThan(400)
    const apart: string[] = []
    for (const task of said) {
      const site = breakReply(await breakdown(breakInput({ task })))
      const mine = phone('/api/breakdown', { task })
      const bot = await botBreakdown(task)
      const same = 'title' in site ? bot.title === site.title && JSON.stringify([bot.steps, bot.minutes]) === JSON.stringify([site.steps, site.minutes]) : bot.steps.length === 0 && bot.care === ('question' in site ? site.question : undefined)?.replace(/\*/g, '')
      if (!mine.sure || JSON.stringify(mine.said) !== JSON.stringify(seen(site)) || !same) apart.push(task)
    }
    expect(apart).toEqual([])
  }, 60_000)
  it('непонятный вопрос не роняет поток', () => {
    expect(phone('/api/unknown', {})).toEqual({ said: null, sure: false })
    expect(phone('/api/breakdown', {})).toEqual({ said: null, sure: false })
    expect(phone('/api/breakdown', { task: 'Помыть посуду' }).sure).toBe(true)
  })
})
