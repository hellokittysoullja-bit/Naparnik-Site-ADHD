import type { UIMessage } from 'ai'
import { startOf } from '@/lib/start-of'

/**
 * Сколько разговора едет на сервер: у запроса потолок 128 КБ (app/api/companion). Тридцать длинных реплик в него не
 * помещались, сервер отвечал отказом, и кот до конца разговора говорил заготовками (29.12). Место уступают старые
 * реплики, последняя едет всегда; простыня текста — своим началом.
 */
const ROOM = 90 * 1024
const ONE = 12_000

const size = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length

/** план дела под карточкой «Начинаю» нужен только телефону (lib/cat-line.ts): модель видела бы одно и то же десять раз */
function withoutPlan<P extends UIMessage['parts'][number]>(p: P): P {
  if (p.type !== 'tool-startFocus' || !('input' in p) || !p.input) return p
  const { firstStep, minutes } = p.input as { firstStep?: unknown; minutes?: unknown }
  return { ...p, input: { firstStep, ...(minutes === undefined ? {} : { minutes }) } }
}

export function fitMessages<M extends UIMessage>(messages: readonly M[]): M[] {
  const out: M[] = []
  let room = ROOM
  for (const m of [...messages].reverse()) {
    const parts = m.parts.map((p) => (p.type === 'text' && p.text.length > ONE ? { ...p, text: startOf(p.text, ONE) } : withoutPlan(p)))
    const lean = { ...m, parts } as M
    const need = size(lean)
    if (out.length && need > room) break
    room -= need
    out.unshift(lean)
  }
  return out
}
