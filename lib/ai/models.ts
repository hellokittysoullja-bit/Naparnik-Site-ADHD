import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { google } from '@ai-sdk/google'
import type { LanguageModel, streamText } from 'ai'
import type { TaskName } from './core/turn'
import { spareEnv } from './spare'

/**
 * Реестр моделей обвязки (research/20-ai-harness/design.md §2, «провайдеры» Hermes): задача → цепочка моделей.
 * Первая отвечает, следующая — только если первая не уложилась в бюджет времени или упала. Последний рубеж —
 * заготовленная реплика задачи (её даёт harness, не этот файл): кот не молчит никогда.
 *
 * AnyModel (anymodel.org) — OpenAI-совместимый посредник; ключ только на сервере (ANYMODEL_API_KEY, Vercel Sensitive).
 * У моделей «с рассуждением» по умолчанию весь лимит мог уйти на рассуждение (DeepSeek: пустой ответ за 23 с, замер 11.11),
 * поэтому рассуждение выключено для всех вызовов (reasoning_effort: none).
 * Без ключа AnyModel — прежний путь через Google (как было до обвязки), без обоих — сразу заготовки.
 */
export const ANYMODEL_BASE_URL = 'https://anymodel.org/v1'

export type ModelStep = {
  id: string
  model: LanguageModel
  /** чей это ключ и баланс: предохранитель размыкает поставщика целиком при 401/402/403 (core/breaker.ts) */
  provider?: ProviderName
  /** настройки вызова, понятные только этому поставщику (например, выключенное рассуждение) */
  options?: Parameters<typeof streamText>[0]['providerOptions']
  /** устойчивее к взлому промпта: при подозрении цепочка начинается с неё (core/middleware.ts) */
  robust?: boolean
}

let anymodel: ReturnType<typeof createOpenAICompatible> | null = null

/**
 * Запасной поставщик (01.01): любой сервис с протоколом OpenAI — Groq, Cerebras, Mistral, OpenRouter. Включается тремя переменными
 * в Vercel, без правки кода: SPARE_AI_URL (https://api.groq.com/openai/v1), SPARE_AI_KEY, SPARE_AI_MODEL. Имя компании —
 * SPARE_AI_NAME: оно само появляется в политике (app/privacy), потому что туда уходят слова человека
 */
let spare: { url: string; of: ReturnType<typeof createOpenAICompatible> } | null = null

function anyModel() {
  const apiKey = process.env.ANYMODEL_API_KEY
  if (!apiKey) return null
  anymodel ??= createOpenAICompatible({
    name: 'anymodel',
    baseURL: ANYMODEL_BASE_URL,
    apiKey,
    includeUsage: true,
    // рассуждение выключено у всех задач реального времени: кот отвечает за секунды, а не за десятки
    transformRequestBody: (body) => ({ ...body, reasoning_effort: 'none' }),
  })
  return anymodel
}

/**
 * Профили моделей — данные, а не ветки кода (Hermes providers/base.py: профиль провайдера как запись).
 * robust — устойчивее к взлому промпта (core/middleware.ts ставит её первой при подозрении).
 */
type Profile = { provider: ProviderName; id: string; robust?: boolean }

/**
 * Поставщики — независимые точки отказа (свой хост, свой ключ, свой баланс). До 13.11 все три модели шли через один
 * AnyModel: его заминка или кончившийся баланс тихо выключали ИИ у всех (аудит 12.11, находка 25; живой прогон 13.11:
 * в 3 запросах из 12 не ответила ни одна из трёх моделей разом). Второй поставщик включается ключом в окружении, без
 * правки кода; без ключа его звено в цепочку не попадает.
 */
export type ProviderName = 'anymodel' | 'google' | 'spare'

const PROVIDERS: Record<ProviderName, { available: () => boolean; step: (p: Profile) => ModelStep | null }> = {
  anymodel: {
    available: () => !!process.env.ANYMODEL_API_KEY,
    step: (p) => {
      const am = anyModel()
      return am && { id: p.id, model: am.chatModel(p.id), provider: 'anymodel', robust: p.robust }
    },
  },
  // Gemini напрямую у Google: тот же ответ кота, другой хост и другой счёт. Рассуждение выключено, как у AnyModel
  google: {
    available: () => !!process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    step: (p) => ({
      id: `google/${p.id}`,
      model: google(p.id),
      provider: 'google',
      robust: p.robust,
      options: { google: { thinkingConfig: { thinkingBudget: 0 } } },
    }),
  },
  spare: {
    available: () => !!spareEnv(),
    step: (p) => {
      const env = spareEnv()
      if (!env) return null
      if (spare?.url !== env.url) spare = { url: env.url, of: createOpenAICompatible({ name: 'spare', baseURL: env.url, apiKey: env.key, includeUsage: true }) }
      return { id: `spare/${env.model}`, model: spare.of.chatModel(env.model), provider: 'spare', robust: p.robust }
    },
  },
}

/**
 * Выбор владельца 13.12 по двум замерам на настоящем промпте кота — ночью (77 моделей) и днём (10 лучших),
 * research/35-anymodel-bench:
 *  - основная Gemini 2.5 Flash по маршруту gc: первое слово ~1 с и ночью, и днём, 9 из 9 ответов в обоих замерах;
 *  - резерв Gemini 2.5 Flash Thinking по маршруту ag (рассуждение выключено, как у всех): 1,1 с ночью, 1,5 с днём,
 *    без сбоев — другой маршрут той же семьи;
 *  - третья GLM 5.2: медленнее (первое слово ~3,5 с), зато лучшее качество ответа среди стабильных и ни одного сбоя;
 *    заменила DeepSeek V4 Flash (15–19 с до первого слова).
 * Отброшены: GPT-6 Luna (ночью 1,3 с, днём 14–20 с и обрывы на обоих маршрутах), Gemini 3 Flash (днём «модель занята»
 * 8 раз из 9). Пометку robust не ставим: устойчивость к взлому у моделей не сравнивалась.
 */
export const PRIMARY_MODEL = 'gc/gemini-2.5-flash'
export const RESERVE_MODEL = 'ag/gemini-2.5-flash-thinking'
export const FALLBACK_MODEL = 'glm/glm-5.2'

/**
 * Независимый поставщик вне AnyModel: Gemini 2.5 Flash напрямую у Google (нужен GOOGLE_GENERATIVE_AI_API_KEY) — на случай,
 * когда лежит весь AnyModel; без ключа в цепочку не попадает
 */
export const INDEPENDENT_MODEL = 'gemini-2.5-flash'

const PROFILES = {
  primary: { provider: 'anymodel', id: PRIMARY_MODEL },
  reserve: { provider: 'anymodel', id: RESERVE_MODEL },
  fallback: { provider: 'anymodel', id: FALLBACK_MODEL },
  independent: { provider: 'google', id: INDEPENDENT_MODEL },
  spare: { provider: 'spare', id: 'spare' },
} satisfies Record<string, Profile>

/**
 * Порядок по умолчанию. Независимый поставщик стоит последним намеренно: он дороже (цена Google против цены
 * посредника), и при здоровом AnyModel до него дело не доходит. Когда AnyModel сбоит, предохранитель переносит его
 * звенья в конец, и независимый оказывается первым без ожидания страховки.
 */
const DEFAULT_ROUTE = ['primary', 'reserve', 'fallback', 'independent', 'spare'] as const

/**
 * Маршруты задач (Hermes hermes_cli/config_defaults.py: у каждой вспомогательной задачи свой маршрут). Сейчас у
 * всех задач одна цепочка — так решил владелец («одна модель везде»); таблица — место, где задаче дают свою
 * модель (например, дешёвую для фоновой выжимки памяти), не трогая ядро и маршруты.
 */
const ROUTES: Record<TaskName, readonly (keyof typeof PROFILES)[]> = {
  test: DEFAULT_ROUTE,
  chat: DEFAULT_ROUTE,
  'session-voice': DEFAULT_ROUTE,
  // разбивка — ответ за ≤ 3 с (владелец 16.11, у goblin.tools ~1 с): GLM 5.2 (первое слово ~3,5 с) в этот срок не влезает,
  // поэтому страхуют Gemini по второму маршруту и Gemini напрямую у Google (если есть ключ)
  breakdown: ['primary', 'reserve', 'independent', 'spare'],
  'onboarding-first-step': DEFAULT_ROUTE,
  'memory-extract': DEFAULT_ROUTE,
  recall: DEFAULT_ROUTE,
  summarize: DEFAULT_ROUTE,
  // один шаг «Не могу начать» — тот же быстрый маршрут, что у разбивки
  'one-step': ['primary', 'reserve', 'independent', 'spare'],
}

/**
 * Запасной путь без ключа AnyModel — ТОТ ЖЕ, что был у маршрутов до обвязки, чтобы вливание в main ничего не
 * ухудшило, пока ключ не лежит в Vercel: есть ключ Google — Gemini напрямую (чат на Flash, разовые задачи на
 * Flash-Lite), нет — AI Gateway (на Vercel он работает без ключа; вне Vercel ответ не придёт, и канал возьмёт
 * заготовку, как и раньше). Модели шлюза указаны строкой, провайдер выбирает сам AI SDK.
 */
function legacyChain(task: TaskName): ModelStep[] {
  const last = PROVIDERS.spare.step(PROFILES.spare)
  // запасной поставщик есть, а главного ключа нет: он и отвечает, прежний путь остаётся за ним
  const after = last ? [last] : []
  const chat = task === 'chat'
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const id = chat ? 'gemini-2.5-flash' : 'gemini-2.5-flash-lite'
    return [{ id, model: google(id), provider: 'google' }, ...after]
  }
  const id = chat ? 'google/gemini-3.6-flash' : 'openai/gpt-5.4-nano'
  return last ? after : [{ id, model: id }]
}

export function modelChain(task: TaskName): ModelStep[] {
  if (!PROVIDERS.anymodel.available()) return legacyChain(task)
  return ROUTES[task].flatMap((k) => {
    const p: Profile = PROFILES[k]
    const provider = PROVIDERS[p.provider]
    const step = provider.available() ? provider.step(p) : null
    return step ? [step] : []
  })
}

/** Какие поставщики сейчас настроены (для страницы здоровья; имена, не ключи) */
export function configuredProviders(): ProviderName[] {
  return (Object.keys(PROVIDERS) as ProviderName[]).filter((n) => PROVIDERS[n].available())
}

/** Для тестов: сбросить кэш провайдера после смены переменных окружения */
export function resetModelsForTests() {
  anymodel = null
  spare = null
}
