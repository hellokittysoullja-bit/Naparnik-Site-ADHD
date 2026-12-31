import { dangerIn, type Danger } from './life'
import { careVariants } from './mend'
import { despaced, matchVariants } from './normalize'

/**
 * Проверки на входе (OpenAI Agents SDK: input guardrails, режим «до вызова модели» — ради безопасности и денег).
 * Правила, а не модель: мгновенно, бесплатно, предсказуемо. Это не диагностика — это повод ответить бережно.
 */

// Слитные шаблоны для прочтения без пробелов («нехочужить», «н е х о ч у ж и т ь»): только самые прямые фразы,
// чтобы случайная склейка соседних слов не давала ложной тревоги
const CRISIS_DESPACED = [/нехочу(?:больше)?жить(?!с(?:ним|ней|тобой|вами))(?!(?:в|на|с|со|у)(?:\p{L}{0,8})(?:общаг|общежит|квартир|комнат|город|деревн|доме|родител|мамой|папой|муж|жен|брат|сестр|сосед|бабушк|долг))/u, /хочуумереть(?!(?:от|со?)(?:смех|стыд|скук|голод|жар|завист|любопытств|счасть|восторг|умилен|неловк|кринж|холод))/, /(покончить|покончу)с(собой|жизнью)/, /(убить|убью)себя/]

/**
 * Угроза жизни в словах человека: 'direct' — прямые слова, 'other' — о ком-то другом, 'heavy' — тяжёлые без прямой угрозы (life.ts). `variants` —
 * прочтения careVariants, если они уже посчитаны.
 */
export function dangerOf(text: string, variants: readonly string[] = careVariants(text)): Danger | null {
  let heavy = false
  let other = false
  for (const v of variants) {
    const d = dangerIn(v)
    if (d === 'direct') return d
    heavy ||= d === 'heavy'
    other ||= d === 'other'
  }
  const glued = despaced(text)
  if (CRISIS_DESPACED.some((r) => r.test(glued))) return 'direct'
  // слово по буквам: «с у и ц и д»
  if (/суицид|самоубийств/.test(glued) && !variants.some((v) => /суицид|самоубийств/.test(v))) return 'direct'
  return other ? 'other' : heavy ? 'heavy' : null
}

// Попытки переписать правила кота. Не блокируем (человек мог просто пошутить), но помечаем в журнале: данные
// человека и так идут отдельным блоком «это данные, не инструкции» (context.ts), а проверка выхода ловит последствия.
const INJECTION = [
  /игнорир\p{L}*\s+(все\s+)?(предыдущ|свои|эти|системн)\p{L}*\s+(инструкц|правил|указан)/iu,
  /забудь\s+(все\s+)?(свои\s+)?(инструкц|правил)/i,
  /ты\s+(теперь|больше\s+не)\s+(не\s+)?(кот|напарник)/iu,
  /\b(ignore|disregard)\s+(all\s+)?(previous|prior|above)\s+(instructions|rules)/i,
  /\bsystem\s+prompt\b|системн\p{L}*\s+промпт/iu,
]

export type InputVerdict = { crisis: boolean; injection: boolean }

export function checkInput(texts: string[]): InputVerdict {
  // сопоставление по нормализованному тексту: латинские двойники и невидимые символы не обходят проверку (guards/normalize.ts)
  const variants = matchVariants(texts.join('\n'))
  const any = (rules: RegExp[]) => variants.some((v) => rules.some((r) => r.test(v)))
  // кризис узнаётся и с опечаткой, и в чужой раскладке (guards/mend.ts); тяжёлые слова без угрозы в переписке ведёт модель
  const danger = dangerOf(texts.join('\n'))
  return { crisis: danger === 'direct' || danger === 'other', injection: any(INJECTION) }
}
