import { describe, expect, it } from 'vitest'
import { handleUpdate, SIT, T, type Deps } from '@/lib/tg/bot'
import { MemoryStore } from '@/lib/tg/store'
import { CARE, careText } from '@/lib/care'

/**
 * 29.12, №50, 51, 53. Бот без ИИ ломал на шаги любой текст: «мне плохо», «меня бросил парень», «вызвать скорую». Беда
 * теперь проверяется первой, а без ИИ отвечает тот же запасной кот, что на сайте.
 */
const CHAT = 77
function rig(opts: { ai?: boolean } = {}) {
  const store = new MemoryStore()
  const sent: { method: string; body: Record<string, unknown> }[] = []
  const broken: string[] = []
  const asked: string[] = []
  const deps: Deps = {
    store,
    send: async (method, body) => (sent.push({ method, body }), true),
    now: () => Date.UTC(2026, 11, 29, 12),
    site: 'https://adhd-naparnik.vercel.app',
    breakdown: async (task) => (broken.push(task), { steps: ['Раз', 'Два'], fallback: false }),
    converse: async (_u, t) => (asked.push(t), opts.ai ? { text: 'Мур.' } : null),
    known: () => false,
    sign: (v) => `sig${v}`,
    wait: async () => {},
  }
  const msg = (text: string, extra: Record<string, unknown> = {}) => handleUpdate({ message: { chat: { id: CHAT, type: 'private' }, text, ...extra } }, deps)
  const texts = () => sent.filter((s) => s.method === 'sendMessage').map((s) => String(s.body.text))
  const buttons = () => sent.flatMap((s) => ((s.body.reply_markup as { inline_keyboard?: { text: string }[][] } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.text))
  return { store, sent, deps, msg, texts, buttons, broken, asked, user: () => store.getUser(CHAT) }
}

describe('беда в боте: слова и номер, ничего больше', () => {
  const TROUBLE = [
    ['не хочу жить', careText(CARE.life)],
    ['вызвать скорую', careText(CARE['103'])],
    ['у нас пожар', careText(CARE['101'])],
    ['пахнет газом', careText(CARE['104'])],
    ['меня бьёт муж', careText(CARE.harm)],
  ] as const
  it.each(TROUBLE)('«%s» — и с ИИ, и без него', async (t, line) => {
    for (const ai of [true, false]) {
      const r = rig({ ai })
      await r.msg(t)
      expect(r.texts()).toEqual([line])
      expect(line).not.toContain('*')
      expect(r.broken).toEqual([])
      expect(r.asked).toEqual([])
      expect(r.buttons()).not.toContain(SIT)
      expect((await r.user())?.task).toBeUndefined()
    }
  })
  it('в ответ на «что разбить?», в «Разбей…» и в /break', async () => {
    for (const first of ['разбей', '🐾 Разбить задачу']) {
      const r = rig()
      await r.msg(first)
      await r.msg('вызвать скорую бабушке')
      expect(r.texts().at(-1)).toBe(careText(CARE['103']))
      expect(r.broken).toEqual([])
      // вопрос снят: следующее дело ломается как обычно, а не считается ответом на старый вопрос
      expect((await r.user())?.awaiting ?? null).toBeNull()
    }
    for (const t of ['разбей вызвать скорую', '/break вызвать скорую', 'помоги разбить: вызвать скорую']) {
      const r = rig()
      await r.msg(t)
      expect(r.texts(), t).toEqual([careText(CARE['103'])])
    }
  })
  it('пересланная новость о пожаре — не повод звонить, пересланное «не хочу жить» — повод', async () => {
    const r = rig({ ai: true })
    await r.msg('в доме пожар', { forward_origin: { type: 'user' } })
    expect(r.texts()).toEqual(['Мур.'])
    const x = rig({ ai: false })
    await x.msg('я не хочу жить', { forward_origin: { type: 'user' } })
    expect(x.texts()).toEqual([careText(CARE.life)])
  })
})

describe('бот без ИИ: дело — в шаги, остальное — разговор', () => {
  it.each(['мне плохо', 'я так устала', 'меня бросил парень', 'умер кот', 'всё бесполезно', 'сегодня дождь', 'мама опять ругалась', 'привет', 'спасибо', 'кто ты'])(
    '«%s» — без разбивки и без кнопки «Сесть с Котиком»',
    async (t) => {
      const r = rig()
      await r.msg(t)
      expect(r.broken).toEqual([])
      expect(r.buttons()).not.toContain(SIT)
      expect(r.texts()).toHaveLength(1)
      expect(r.texts()[0]).not.toContain('*')
    },
  )
  it.each([
    ['курсовая по истории', 'курсовая по истории'],
    ['устал, но надо доделать отчёт', 'доделать отчёт'],
    ['разобрать почту', 'разобрать почту'],
  ])('«%s» — ломается', async (t, deal) => {
    const r = rig()
    await r.msg(t)
    expect(r.broken).toEqual([deal])
    expect(r.buttons()).toContain(SIT)
  })
  it.each([
    ['меня укусила собака', 'Промыть рану водой с мылом 15 минут'],
    ['обожгла руку кипятком', 'Подержать ожог под прохладной водой'],
    ['украли телефон', '1. '],
    ['застряла в лифте', '1. '],
  ])('«%s» — шаги по порядку, а не разбивка и не таймер', async (t, first) => {
    const r = rig()
    await r.msg(t)
    expect(r.broken).toEqual([])
    expect(r.texts()).toHaveLength(1)
    expect(r.texts()[0]).toContain('по порядку')
    expect(r.texts()[0]).toContain(first)
    expect(r.texts()[0]).not.toContain('*')
    expect(r.buttons()).not.toContain(SIT)
  })
  it('«давай» при плане зовёт на шаг плана, и план остаётся', async () => {
    const r = rig()
    await r.msg('/start')
    const u = (await r.user())!
    u.plan = { task: 'Курсовая', firstStep: 'Открыть черновик' }
    await r.store.saveUser(u)
    await r.msg('давай')
    expect(r.buttons()).toContain(SIT)
    expect((await r.user())?.plan?.firstStep).toBe('Открыть черновик')
  })
  it('чужое пересланное сообщение не становится делом', async () => {
    const r = rig()
    await r.msg('Купи хлеб и молоко, буду поздно', { forward_origin: { type: 'user' } })
    expect(r.broken).toEqual([])
    expect(r.texts()).toEqual([T.forwardedNoAi])
  })
})

describe('бот без ИИ разбивает любое дело и честно говорит, что план простой (№164)', () => {
  /** настоящая разбивка сервера, а не заглушка: ключей в тестах нет, модель молчит */
  const real = async () => {
    const { breakdown } = await import('@/lib/ai/agents/breakdown')
    const r = rig()
    r.deps.breakdown = async (task) => {
      const b = await breakdown({ task })
      if (b.kind === 'care') return { steps: [], fallback: false, care: b.reply }
      if (b.kind === 'unclear') return { steps: [], fallback: true, care: 'Не понял дело.', unclear: true }
      return b.kind === 'steps' ? { steps: b.steps, fallback: b.source === 'fallback', title: b.title, simple: b.source === 'simple' } : { steps: [], fallback: true }
    }
    return r
  }
  it('дела нет в базе — простой план с припиской; есть — план базы без неё', async () => {
    const r = await real()
    await r.msg('Разбей собрать дирижабль из спичек')
    const odd = r.sent.map((s) => String(s.body.text ?? '')).join('\n')
    expect(odd).toContain(T.simplePlan)
    expect(odd.toLowerCase()).toContain('собрать дирижабль из спичек')
    expect((await r.user())?.steps?.length).toBeGreaterThanOrEqual(3)
    const known = await real()
    await known.msg('Разбей помыть посуду')
    const base = known.sent.map((s) => String(s.body.text ?? '')).join('\n')
    expect(base).not.toContain(T.simplePlan)
    expect((await known.user())?.steps?.length).toBeGreaterThanOrEqual(3)
  })
  it('«Разбей меня укусила собака» — план на эту минуту, без приписки «по-простому»', async () => {
    const r = await real()
    await r.msg('Разбей меня укусила собака')
    expect((await r.user())?.steps?.[0]).toBe('Промыть рану водой с мылом 15 минут')
    expect(r.sent.map((s) => String(s.body.text ?? '')).join('\n')).not.toContain(T.simplePlan)
  })
  it('длинное дело не роняет бота: план есть, слова человека на месте', async () => {
    const long = `Разбей ${'собрать документы на визу и ничего не забыть, '.repeat(60)}`
    const r = await real()
    await r.msg(long.slice(0, 4096))
    expect((await r.user())?.steps?.length).toBeGreaterThanOrEqual(3)
    expect((await r.user())?.task?.toLowerCase()).toContain('собрать документы на визу')
    for (const s of r.sent) expect(String(s.body.text ?? '').length).toBeLessThanOrEqual(4096)
  })
  it('«дело» и «что-то» — просьба назвать дело, и следующее сообщение разбивается, а не уходит в разговор (№64)', async () => {
    for (const said of [['разбей', 'дело'], ['Разбей что-нибудь'], ['/break это']]) {
      const r = await real()
      for (const t of said) await r.msg(t)
      expect(r.texts().at(-1) ?? r.sent.at(-1)?.body.text, said.join()).toBe('Не понял дело.')
      expect([(await r.user())?.task, (await r.user())?.steps ?? []], said.join()).toEqual([undefined, []])
      await r.msg('помыть посуду')
      expect(await r.user(), said.join()).toMatchObject({ task: 'Помыть посуду', awaiting: null })
    }
    // «разбей задачу» — ещё не дело, «задача по химии» — уже оно
    const r = await real()
    await r.msg('Разбей задачу')
    expect(r.texts()).toEqual([T.breakAsk])
    await r.msg('Разбей задачу по химии')
    expect((await r.user())?.task).toBe('Задача по химии')
  })
  it('набор букв — просьба, а не план', async () => {
    const r = await real()
    await r.msg('Разбей фывапролд ывап')
    expect((await r.user())?.steps ?? []).toEqual([])
    expect(r.sent.map((s) => String(s.body.text ?? '')).join('\n')).not.toContain(T.simplePlan)
  })
})
