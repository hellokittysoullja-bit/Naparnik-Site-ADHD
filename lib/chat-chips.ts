import type { MemoryContext } from '@/lib/memory'

/**
 * #16 · Контекстные быстрые ответы вместо трёх фиксированных.
 *
 * Три вечных чипа («Не могу начать», «Раздроби задачу», «Тяжело сегодня») не
 * попадают в момент: утром с готовым планом человеку нужно не «раздроби», а
 * «поехали»; после недельной паузы — не «тяжело», а способ вернуться без
 * объяснений. По Hick's Law промах по варианту стоит не лишнего чтения, а
 * остановки: для СДВГ-аудитории это выход из приложения.
 *
 * Всегда ровно три (Хик), и первый — самый вероятный в этот момент. У каждого чипа есть своя ветка в запасном мозге
 * (lib/scripted-companion.ts): без ИИ «Меня не было…» становилось делом с кнопкой «Начинаю» (29.12, tests/unit/chat-chips).
 */
export function buildSuggestions(memory: MemoryContext | null, hour: number): string[] {
  const chips: string[] = []
  const plan = memory?.plan ?? null
  const daysAway = memory?.patterns?.daysAway ?? null
  const totalStarts = memory?.patterns?.totalStarts ?? 0

  // Вернулся после паузы — это главный контекст, важнее времени суток.
  // Возврат без объяснений и без стыда: ровно то, чего проект не делает.
  if (daysAway !== null && daysAway >= 3) {
    chips.push('Меня не было, начнём заново')
  }

  // Есть незакрытый план: первый шаг уже сформулирован, нужен только толчок.
  if (plan?.firstStep) {
    chips.push(`Поехали: ${truncateChip(plan.firstStep)}`)
  } else if (hour >= 20 || hour < 4) {
    // Вечер — время положить план на утро, а не начинать спринт.
    chips.push('Положим план на утро')
  } else {
    chips.push('Не могу заставить себя начать')
  }

  if (!plan) chips.push('Раздроби мне задачу')
  if (hour >= 20 || hour < 4) chips.push('Не могу остановиться и лечь')
  else chips.push('Просто тяжело сегодня')

  // Новичку нужен самый маленький возможный вход.
  if (totalStarts === 0) chips.push('С чего вообще начать')

  return Array.from(new Set(chips)).slice(0, 3)
}

/** Чип должен читаться одним взглядом — длинный первый шаг режем по слову. */
function truncateChip(s: string): string {
  const t = s.trim()
  if (t.length <= 22) return t
  const cut = t.slice(0, 22)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > 10 ? cut.slice(0, sp) : cut).trim()}…`
}
