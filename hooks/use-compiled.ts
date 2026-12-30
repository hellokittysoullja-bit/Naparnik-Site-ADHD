import { useEffect, useMemo, useState } from 'react'
import { CARE, type CareKey } from '@/lib/care-lines'
import { DUMP_MAX, type Dump } from '@/lib/dump-lines'
import { useWords } from '@/lib/words'

/** человек дописал: раньше этого слова кота под полем мигали бы на каждой букве */
const PAUSE_MS = 350

const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

/**
 * «Вывали всё» → записи в «Дела» (29.12, №65–68). Точнее делит сервер (/api/compile), но ждать его не нужно: пока он не
 * ответил, а без сети и всегда — тот же вход в самом телефоне (lib/dump.ts). Беду и чувства узнаёт телефон, поэтому кнопка
 * звонка от сети не зависит. `settled` — человек сделал паузу: только тогда кот отвечает под полем
 */
export function useCompiled(raw: string): Dump & { settled: boolean } {
  const text = raw.slice(0, DUMP_MAX).trim()
  const { readDump } = useWords()
  const local = useMemo(() => readDump(text), [text, readDump])
  const [answer, setAnswer] = useState<{ text: string; dump: Dump | null } | null>(null)
  useEffect(() => {
    if (!text) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setAnswer({ text, dump: null })
      fetch('/api/compile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { items?: unknown; reply?: unknown; care?: unknown; left?: unknown } | null) => {
          if (!d || !texts(d.items)) return
          const care = typeof d.care === 'string' && Object.hasOwn(CARE, d.care) ? (d.care as CareKey) : undefined
          const said = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
          setAnswer({ text, dump: { items: d.items, reply: said(d.reply), care, left: said(d.left) } })
        })
        .catch(() => {})
    }, PAUSE_MS)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [text])
  const mine = answer?.text === text ? answer : null
  // старый сервер или обрезанный ответ не отменяет то, что телефон уже понял: беда остаётся бедой
  const dump = mine?.dump && !(local.care && !mine.dump.care) ? mine.dump : local
  return { ...dump, settled: Boolean(mine) }
}
