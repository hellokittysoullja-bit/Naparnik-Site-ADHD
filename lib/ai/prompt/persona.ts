import { PERSONA } from './persona.generated'

/**
 * Персона кота — единый источник для всех каналов и задач (ярус 1 промпта, assemble.ts). Текст живёт в
 * content/cat/persona.md (его правит владелец), код собирает scripts/build-cat.mjs. Правила задач —
 * prompt/tasks/* и agents/*, память — memory/*. Любая правка видна диффом снимка (tests/unit/prompt-surface.test.ts).
 */
export const personaBase = PERSONA
