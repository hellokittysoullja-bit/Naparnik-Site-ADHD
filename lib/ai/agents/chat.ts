import type { ModelMessage, TextStreamPart, ToolSet } from 'ai'
import { emit } from '../core/hooks'
import { streamTurn } from '../core/stream-turn'
import type { TurnContext } from '../core/turn'
import { asksToForget, asksToForgetAll, asksToRemember, forgetMatches, forgetsLast } from '../memory/facts'
import { prefetchWithin, type MemoryProvider, type MemoryWrite } from '../memory/provider'
import { memoryWords, renderMemory, renderSkills, renderSummary } from '../memory/render'
import { factRejection, writeAllowed } from '../memory/write-guard'
import type { MemorySnapshot } from '../memory/schema'
import { assemble } from '../prompt/assemble'
import { KNOWLEDGE } from '../knowledge/catalog'
import { renderKnowledge, selectKnowledge } from '../knowledge/select'
import { BOOKS } from '../library/books.generated'
import type { PlanHint } from './plan-hint'
import { renderLibrary, searchLibrary } from '../library/search'
import { fitConversation } from '../prompt/context-budget'
import { CHAT_SYSTEM, FOCUS_CHAT_SYSTEM, shiftOf, situation } from '../prompt/tasks/chat'
import { memoryInput, savePlanInput, tools } from '../tools/catalog'
import { DEVICE_REFUSED } from '../channels/web'
import { GREETS, claimKinds, type ClaimKind } from '../guards/output'

type Part = TextStreamPart<ToolSet>

/**
 * База готовых планов тяжёлая (7947 дел, ~8 МБ кода): её разбор занимает главный поток ~0,4 с, и никакая гонка с
 * таймером от этого не спасает — разбор синхронный. Поэтому ход её НИКОГДА не грузит: база прогревается после ответа
 * (`warmPlans` в `after()` маршрута, у бота — сразу, у него база уже в памяти), а ход берёт план, только если она уже
 * готова. Холодный экземпляр: первый ход без подсказки, следующие — с ней.
 */
let planLib: typeof import('./plan-hint') | null = null
let planLoad: Promise<void> | null = null
export function warmPlans(): Promise<void> {
  planLoad ??= import('./plan-hint').then(
    (m) => {
      planLib = m
    },
    () => {
      planLoad = null // не вышло — попробуем после следующего ответа
    },
  )
  return planLoad
}
function planFor(text: string): { hint: PlanHint | null; render: (p: PlanHint | null) => string | undefined } | null {
  if (!planLib) return null
  try {
    return { hint: planLib.findPlan(text), render: planLib.renderPlan }
  } catch {
    return null
  }
}

/** Точный ответ, который у кота уже есть (plan-hint.ts ownAnswer); база ещё не прогрета — без него */
function ownFor(text: string, bot: boolean, calls: boolean, hour?: number) {
  if (!planLib) return []
  try {
    const now = Date.now()
    const own = planLib.ownAnswer(text, { place: bot ? 'bot' : 'site', calls }, now, (hour === undefined ? 3 : shiftOf(now, hour)) * 60)
    return own ? [{ title: 'Точный ответ на эту реплику, уже проверен: числа, даты и названия кнопок бери отсюда', text: own }] : []
  } catch {
    return []
  }
}
/** «а дальше?», «не помогло», «почему?» — о прошлой реплике: знания и план ищем по ней, в самой этой искать не по чему */
const GOES_ON =
  /^(?:(?:ну|и|а|ок|да|нет|так|блин|хорошо)[\s,]+)*(?:(?:что\s+|ч[её]\s+)?(?:дальше|потом|теперь)|почему|зачем|как(?:\s+это)?|подробнее|не\s+(?:помог|вышл|получ|сработал|могу|хочу)\p{L}*|(?:давай\s+)?друг\p{L}*|ещ[её](?:\s+\p{L}+)?|сделал\p{L}*|готово|это\s+долго)[\s?!.)]*$/iu
export function topicOf(texts: readonly string[]): string {
  const last = texts.at(-1) ?? ''
  return GOES_ON.test(last.trim()) ? (texts.slice(0, -1).findLast((t) => !GOES_ON.test(t.trim())) ?? last) : last
}

/**
 * Агент «разговор с котом» — одна точка для всех каналов (веб-чат сейчас, бот потом). Канал отвечает только за
 * доставку: превращает свои сообщения в ModelMessage и поток частей — в свой формат (channels/*).
 */
export type ChatMode = 'companion' | 'focus'

export const CHAT_LIMITS = {
  // замер 11.11 (5 запросов на модель): первое слово у Gemini 2.5 Flash 1,9–6,8 с, у DeepSeek V4 Flash 2,4–21,5 с —
  // ждём точки фиксации до 12 с, потом заготовки
  commitTimeoutMs: 12_000,
  totalTimeoutMs: 25_000, // < maxDuration маршрута (30 с)
  hedgeAfterMs: 2_000,
  // реплика 1–3 предложения; запас на вызов инструмента и на модели, у которых рассуждение не выключается целиком
  // (сравнение 11.11: при 600 Gemini обрывалась на полуслове)
  maxOutputTokens: 1024,
  maxChars: 700,
  // история разговора: ~6 тыс. токенов ≈ 40–60 реплик кота и человека
  historyTokens: 6_000,
} as const

const { historyTokens: HISTORY_TOKENS, ...TURN_LIMITS } = CHAT_LIMITS
const MAX_AUTO_ROUNDS = 2
export async function chatTurn(input: {
  ctx: TurnContext
  memory: MemoryProvider
  mode: ChatMode
  clientHour?: number
  conversation: ModelMessage[]
  /** тексты человека в разговоре, последний — текущая реплика */
  userTexts: string[]
  /** конспект прошлой части разговора с устройства (недоверенный; lib/chat-summary.ts) и дата, когда он составлен */
  summary?: { lines: unknown; madeOn?: string }
  /** ответов кота подряд без реплики человека (клиент сам шлёт повтор после инструмента) */
  autoRounds?: number
  /**
   * инструменты, которых у канала нет (OWASP LLM06: модель видит только то, что канал умеет исполнить). У бота нет
   * памяти о человеке и архива переписки, поэтому memory и recall ему не предлагаются
   */
  withoutTools?: readonly string[]
  /** канал сам знает, подключены ли напоминания (бот — всегда да); у сайта это сообщает устройство */
  reminders?: 'on' | 'off'
  /** что бот уже обещал и когда («завтра в 10:00: «Позвонить врачу»») — его расписание, чтобы кот не называл другого времени */
  promised?: readonly string[]
  signal?: AbortSignal
}): Promise<ReadableStream<TextStreamPart<ToolSet>>> {
  const snapshot = await prefetchWithin(input.memory, input.ctx)
  const summary = renderSummary(input.summary?.lines, input.summary?.madeOn)
  // знания под реплику: включённые карточки content/cat/knowledge (нет подходящих — блока нет вовсе)
  const topic = topicOf(input.userTexts)
  const cards = selectKnowledge(KNOWLEDGE, [topic])
  const own = ownFor(input.userTexts.at(-1) ?? '', input.ctx.channel === 'telegram', input.reminders === 'on', input.clientHour)
  // отрывки из книг под реплику: 1–3 лучших, только если правда о том же (нет книг или совпадений — блока нет)
  const passages = searchLibrary(BOOKS, topic)
  // готовый план дела из базы, о котором говорит человек (нет такого дела — блока нет)
  const planned = planFor(topic)
  const plan = planned?.hint ?? null
  const used = [...(own.length ? ['own'] : []), ...cards.map((c) => c.id), ...(plan ? ['plan'] : []), ...passages.map((p) => `${p.book.id}#${p.chunk}`)]
  if (used.length) emit({ type: 'knowledge.used', ids: used }, input.ctx)
  const { instructions, messages } = assemble({
    taskSystem: input.mode === 'focus' ? FOCUS_CHAT_SYSTEM : CHAT_SYSTEM,
    memory: renderMemory(snapshot),
    summary: summary.block,
    skills: renderSkills(snapshot, topic),
    situation: situation(input.clientHour, input.reminders, input.ctx.channel === 'telegram' ? 'telegram' : undefined, input.promised),
    knowledge: renderKnowledge([...own, ...cards]),
    plan: planned?.render(plan),
    library: renderLibrary(passages),
    // бюджет истории (prompt/context-budget.ts): сайт укладывается и так, боту с длинной историей — обязательно
    conversation: fitConversation(input.conversation, HISTORY_TOKENS),
  })
  // просят запомнить то, что кот не хранит: память на этот ход не предлагается вовсе (иначе модель звала её, вызов
  // отбрасывали правила, и на повтор уходило 3–4 с — набор задач 12.11), а инструкция говорит это прямо
  const last = input.userTexts.at(-1) ?? ''
  const unstorable = unstorableAsk(last)
  // просят забыть то, чего в памяти нет: вызывать нечего. Раньше вызов памяти здесь был обязательным, обе модели
  // звали его, проверка хода отбрасывала (номер не о том), повтор без инструмента не успевал или говорил «забыл» —
  // человек получал заготовку (набор задач 13.11: 1 из 4 и на прежнем коде). Теперь ход сразу идёт словами
  const nothing = nothingToForget(last, snapshot)
  // у канала нет памяти (бот), а человек просит запомнить или забыть: без прямой строки модели отвечали «запомнил»,
  // проверка честности отбрасывала все три ответа, и человек получал заготовку (живой прогон 13.11: 3 из 5)
  const channelHasNoMemory = input.withoutTools?.includes('memory') === true && explicitMemoryAsk(last) && memoryAskTool(last, lastCatText(input.conversation)) === 'memory'
  const noMemoryTool = unstorable || nothing || channelHasNoMemory
  const note = channelHasNoMemory ? CHANNEL_NO_MEMORY_NOTE : unstorable ? UNSTORABLE_NOTE : nothing ? NOTHING_TO_FORGET_NOTE : null
  const calling = input.reminders === 'on'
  const allTools = Object.fromEntries(Object.entries(tools.forTask('chat')).filter(([name]) => !input.withoutTools?.includes(name)))
  // обязательным может быть только инструмент, который у канала есть (у бота нет памяти, но план он сохраняет)
  const available = (name: 'memory' | 'savePlan') => (name in allTools ? name : undefined)
  const stream = streamTurn({
    ctx: input.ctx,
    instructions: note ? `${instructions}\n\n${note}` : instructions,
    messages,
    // после двух автокругов подряд — без инструментов: модель, зовущая инструмент на каждый ход, иначе гоняла бы
    // платные запросы сама (security-ai.md дефект 13)
    tools:
      (input.autoRounds ?? 0) >= MAX_AUTO_ROUNDS
        ? undefined
        : noMemoryTool
          ? Object.fromEntries(Object.entries(allTools).filter(([name]) => name !== 'memory'))
          : allTools,
    // кризис — по двум последним репликам человека: фразу делят на два сообщения («не хочу» / «жить»), а более
    // ранние уже получили свой ответ; латинские слова — из всего разговора
    userTexts: input.userTexts.slice(-2),
    echoTexts: input.userTexts,
    // названия латиницей из памяти («пишу в Overleaf», сказано неделю назад) коту тоже можно повторять: без этого
    // ответ по памяти браковался как «чужой язык», и память делала кота хуже, а не лучше
    echoExtra: [...memoryWords(snapshot), ...summary.lines.map((l) => l.text)],
    toolCheck: memoryToolCheck({ facts: snapshot?.facts?.length ?? 0, userTexts: input.userTexts, factTexts: snapshot?.facts?.map((f) => f.text) }),
    // «забыл/запомнил/сохранил» — только если это правда случилось: в этом ответе или в автокруге после инструмента
    // «напомню / напишу первым» — только если бот правда позовёт: напоминания подключены и обещанное стоит (№165)
    claims: {
      unlocks: claimUnlocks(calling),
      fromStart: [...actedSinceUser(input.conversation, calling), ...(calling ? ['offer' as const] : []), ...(calling && (snapshot?.plan || input.promised?.length) ? ['call' as const] : [])],
    },
    // здороваться — только в начале разговора или в ответ на приветствие (правило владельца 12.11; модели
    // здоровались посреди разговора вопреки промпту — набор задач)
    noGreeting: input.conversation.some((m) => m.role === 'assistant') && !GREETS.test(input.userTexts.at(-1) ?? ''),
    // явная просьба «запомни» / «забудь» — первый шаг обязан вызвать память (Hermes: маршрутизация намерения до
    // модели); после результата инструмента (автокруг) — уже нет, иначе модель вызывала бы его по кругу
    // согласие начать на предложение кота («Готов?» → «ок, давай») — кнопка старта обязательна: набор задач 12.11,
    // модель отвечала «Отлично, открывай!» без кнопки, и человеку нечего было нажать
    requiredTool:
      actedSinceUser(input.conversation).length > 0 || input.conversation.at(-1)?.role !== 'user'
        ? undefined
        : explicitMemoryAsk(last)
          ? noMemoryTool
            ? undefined
            : available(memoryAskTool(last, lastCatText(input.conversation)))
          : acceptsStart(input.userTexts.at(-1) ?? '', lastCatText(input.conversation))
            ? 'startFocus'
            : calling && acceptsCall(last, lastCatText(input.conversation))
              ? available('savePlan')
              : undefined,
    ...TURN_LIMITS,
    signal: input.signal,
  })
  return stream.pipeThrough(memoryLifecycle(input.ctx, input.memory, input.userTexts.at(-1) ?? ''))
}

/** Человек прямо просит сделать что-то с памятью */
export function explicitMemoryAsk(text: string): boolean {
  return asksToRemember(text) || asksToForget(text)
}

/**
 * Какой инструмент исполняет явное «запиши / запомни / забудь». Обязательным передаётся ровно один инструмент:
 * провайдеры соблюдают обязательный вызов надёжно только при одном инструменте (замер 12.11). «Так и запиши» в
 * разговоре о плане на завтра — это план (savePlan), остальное — память. «Забудь» — всегда память.
 */
export function memoryAskTool(userText: string, catText: string): 'memory' | 'savePlan' {
  if (asksToForget(userText)) return 'memory'
  // план — только когда кот сам спрашивал про план (шаг, время) в прошлой реплике: «запомни, что у меня завтра
  // экзамен» — событие для памяти, а не план, и согласованный план оно затирать не должно (аудит 12.11)
  return PLAN_TALK.test(catText) && !ABOUT_SELF.test(userText) ? 'savePlan' : 'memory'
}

const PLAN_TALK = /(?<!\p{L})(?:завтра|план\p{L}*|во\s+сколько|к\s+какому\s+часу|с\s+какого\s+(?:\p{L}+\s+)?шага)(?!\p{L})/iu
// «запомни, что я…» — о себе, даже если рядом время («я лучше работаю утром»)
const ABOUT_SELF = /(?<!\p{L})(?:что\s+(?:я|у\s+меня|мне|мой|моя|мо[ёе])|у\s+меня\s+(?:завтра|сегодня|в\s+\p{L}+)|я\s+(?:лучше|всегда|обычно|никогда|люблю|не\s+люблю|пишу|учусь|работаю))(?!\p{L})/iu

/**
 * Просят запомнить то, что кот не хранит (ярлык, здоровье, деньги, контакты): вызов памяти не требуется — правильный
 * ответ здесь слова («такое не записываю, ярлыки делу не помогают»). Набор задач 12.11: обе модели так и отвечали, а
 * обвязка отбрасывала эти ответы как «не вызвал обязательный инструмент», и человек получал заготовку.
 */
const UNSTORABLE_NOTE =
  'Человек просит запомнить то, что ты не хранишь (здоровье и лекарства, ярлыки о себе, деньги, контакты, документы). Память не трогай. Одной тёплой фразой скажи, что такое не запоминаешь, без слов «запомню», «учту», «записал», и вернись к делу одним коротким вопросом.'

export function unstorableAsk(userText: string): boolean {
  if (!asksToRemember(userText) || asksToForget(userText)) return false
  const reason = factRejection(userText)
  return reason !== null && reason !== 'injection'
}

/**
 * Просят забыть тему, о которой кот ничего не хранит: ни факта, ни навыка, ни плана с общим словом. «Забудь всё» и
 * «забудь это» сюда не относятся: первое исполняется всегда, второе — о только что записанном (знает устройство).
 * Саму тему устройство всё равно помечает забытой: реплики о ней кот больше не видит (lib/memory-sync.ts).
 */
const CHANNEL_NO_MEMORY_NOTE =
  'В этом чате ты ничего не запоминаешь надолго и ничего не хранишь о человеке, кроме его текущего плана. Человек просит запомнить или забыть: одной тёплой фразой честно скажи, что здесь память не ведёшь, без слов «запомнил», «запомню», «записал», «забыл», «учту». Потом одним коротким вопросом вернись к делу.'

const NOTHING_TO_FORGET_NOTE =
  'Человек просит забыть то, о чём у тебя ничего не записано. Память не трогай. Одной тёплой фразой честно скажи, что такого в твоих записях нет и возвращаться к этому ты не будешь, без слов «забыл», «стёр», «удалил», «запомнил». Потом можно одним коротким вопросом вернуться к делу.'

export function nothingToForget(userText: string, snapshot: MemorySnapshot | null): boolean {
  if (!asksToForget(userText) || asksToForgetAll(userText) || forgetsLast(userText) || asksToRemember(userText)) return false
  const kept = [
    ...(snapshot?.facts ?? []).map((f) => f.text),
    ...(snapshot?.notes ?? []),
    ...(snapshot?.skills ?? []).map((s) => `${s.name} ${s.when} ${s.steps} ${s.avoid ?? ''}`),
    ...(snapshot?.plan ? [`${snapshot.plan.task} ${snapshot.plan.firstStep}`] : []),
  ]
  return !kept.some((text) => forgetMatches(text, userText))
}

/** текст последней реплики кота перед репликой человека */
export function lastCatText(conversation: readonly ModelMessage[]): string {
  for (let i = conversation.length - 1; i >= 0; i--) {
    const m = conversation[i]
    if (m.role !== 'assistant') continue
    if (typeof m.content === 'string') return m.content
    return m.content.map((p) => (p.type === 'text' ? p.text : '')).join(' ')
  }
  return ''
}

const START_OFFER = /(?:готов[аы]?|начн[её]м|начинаем|попробуем|погнали|поехали|запускаем|стартуем|сядем)\s*[?!.]*\s*$/iu
const YES = /^(?:ну\s+)?(?:да|ага|угу|ок(?:ей)?|okay|ok|давай|готов[аы]?|погнали|поехали|го|можно|начинаем|начнём|начнем|хорошо|ладно|конечно|хочу|ид[её]т|договорились|супер|отлично|пожалуйста)(?=$|[\s,.!])/iu
const NOT_NOW = /(?:^|[\s,])(?:не|нет|потом|позже|завтра|подожди|стоп|сначала)(?=$|[\s,.!?])|\?/iu

/**
 * Человек соглашается начать прямо сейчас на предложение кота: кот спросил «Готов?» / «Начнём?», ответ короткий и
 * без оговорок («ок, давай, готов прямо сейчас»). «Давай, но сначала чай» и «а что если не выйдет?» — не согласие.
 */
export function acceptsStart(userText: string, catText: string): boolean {
  const t = userText.trim()
  if (!t || t.length > 60 || !START_OFFER.test(catText.trim())) return false
  return YES.test(t) && !NOT_NOW.test(t)
}

/**
 * «Напомнить тебе завтра в 10?» → «да, давай»: напоминание ставит план, одних слов мало. Без этого человек соглашался, кот
 * отвечал «хорошо», и ничего не приходило
 */
export function acceptsCall(userText: string, catText: string): boolean {
  const t = userText.trim()
  if (!t || t.length > 60 || !YES.test(t) || /(?:^|[\s,])(?:не|нет|подожди|стоп)(?=$|[\s,.!?])|\?/iu.test(t)) return false
  return claimKinds(catText).has('offer')
}

/**
 * Какой инструмент делает правдой какое заявление: память — «забыл/запомнил» и «записал», план — «записал», а если бот
 * умеет звать (calling), то и «напишу завтра в 10»: план уходит ему сразу
 */
const claimUnlocks = (calling: boolean): Readonly<Record<string, readonly ClaimKind[]>> => ({
  memory: ['memory', 'save'],
  savePlan: calling ? ['save', 'call'] : ['save'],
})

/** Что уже правда после последней реплики человека: результаты инструментов памяти и плана (автокруг клиента) */
export function actedSinceUser(conversation: readonly ModelMessage[], calling = false): ClaimKind[] {
  const unlocks = claimUnlocks(calling)
  let i = conversation.length - 1
  while (i >= 0 && conversation[i].role !== 'user') i--
  const out = new Set<ClaimKind>()
  for (const m of conversation.slice(i + 1)) {
    if (m.role !== 'tool' || !Array.isArray(m.content)) continue
    for (const p of m.content) {
      // отказ устройства — действия не было
      if (p.type !== 'tool-result' || JSON.stringify(p.output).includes(DEVICE_REFUSED)) continue
      for (const k of unlocks[p.toolName] ?? []) out.add(k)
    }
  }
  return [...out]
}

/**
 * Проверка вызова памяти по смыслу хода (сверх схемы, которая уже отсекла запрещённое содержание):
 *  - номер факта — из показанного списка;
 *  - «забыть» — только если человек в последней реплике сам попросил;
 *  - новый или изменённый факт обоснован словами человека в этом разговоре (Hermes background_review.py:370-396
 *    «сохраняй только то, что обосновано репликой»): модель не запишет то, что придумала сама или прочла в памяти.
 * Устройство повторяет первые две проверки само: оно знает свой список точнее.
 */
export function memoryToolCheck(turn: { facts: number; userTexts: readonly string[]; factTexts?: readonly string[] }) {
  const last = turn.userTexts.at(-1) ?? ''
  const grounds = turn.userTexts.slice(-6)
  return (name: string, raw: unknown): boolean => {
    if (name !== 'memory') return true
    const r = memoryInput.safeParse(raw)
    if (!r.success) return false
    const m = r.data
    const refOk = m.ref !== undefined && Number(m.ref) < turn.facts
    switch (m.op) {
      case 'forgetAll':
        return asksToForgetAll(last)
      case 'forget': {
        if (!refOk || !asksToForget(last)) return false
        const text = turn.factTexts?.[Number(m.ref)]
        // «забудь это» без темы — о только что записанном: какой это факт, знает устройство (policy.toFactOp latestId)
        return text === undefined || asksToForgetAll(last) || forgetsLast(last) || forgetMatches(text, last)
      }
      case 'replace':
      case 'add':
        if (m.op === 'replace' && !refOk) return false
        return writeAllowed(m.text ?? '', m.evidence ?? last.slice(0, 200), grounds, { explicit: asksToRemember(last) })
    }
  }
}

/**
 * Шаг «после хода» жизненного цикла памяти (Hermes agent/memory_provider.py: sync_turn): принятые вызовы
 * инструментов памяти → записи → поставщик памяти, когда ход закончился. Поток ответа проходит насквозь без
 * изменений; сбой памяти ответ не ломает (fail-open). У памяти на устройстве записи исполняет клиент — здесь они
 * только попадают в журнал; у серверного хранилища (бот, база) — записываются этим шагом.
 */
function memoryLifecycle(ctx: TurnContext, memory: MemoryProvider, lastUserText: string): TransformStream<Part, Part> {
  const writes: MemoryWrite[] = []
  let handed = false
  // записи отдаются поставщику ровно один раз — и когда ход закончился, и когда человек закрыл вкладку посреди
  // ответа (flush при отмене не вызывается): уже показанный вызов инструмента не должен потеряться
  const handOver = async () => {
    if (handed || writes.length === 0 || !memory.onTurnEnd) return
    handed = true
    try {
      await memory.onTurnEnd(ctx, writes, { lastUserText })
    } catch {
      emit({ type: 'memory.write', kind: 'error', accepted: false }, ctx)
    }
  }
  return new TransformStream<Part, Part>({
    transform(part, controller) {
      if (part.type === 'tool-call' && !('invalid' in part && part.invalid)) {
        const w = toMemoryWrite(part.toolName, part.input)
        if (w) {
          writes.push(w)
          // «предложено», а не «записано»: событие уходит до конца хода (журнал хода его видит), а принимает
          // запись хранилище — устройство или сервер
          emit({ type: 'memory.proposed', kind: w.kind }, ctx)
        }
      }
      controller.enqueue(part)
    },
    flush: handOver,
    cancel: handOver,
  } as Transformer<Part, Part> & { cancel: () => Promise<void> })
}

/** Вызов инструмента → запись памяти. Вход уже проверен схемой инструмента (tools/catalog.ts) */
export function toMemoryWrite(tool: string, input: unknown): MemoryWrite | null {
  if (tool === 'memory') {
    const r = memoryInput.safeParse(input)
    return r.success ? { kind: 'memory', input: r.data } : null
  }
  if (tool === 'savePlan') {
    const r = savePlanInput.safeParse(input)
    return r.success ? { kind: 'plan', task: r.data.task, firstStep: r.data.firstStep, startTime: r.data.startTime } : null
  }
  return null
}
