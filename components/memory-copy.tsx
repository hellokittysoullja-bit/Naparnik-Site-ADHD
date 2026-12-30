'use client'

import { useEffect, useRef, useState } from 'react'
import { EmphasisText } from '@/components/emphasis-text'
import { Island } from '@/components/island'
import { useClientMount } from '@/hooks/use-client-mount'
import { hasMemory, returnCopy, saveCopy, type Returned } from '@/lib/backup'
import { hapticDone } from '@/lib/haptics'
import { inTelegram } from '@/lib/tg-webapp'

const BUTTON = 'press flex min-h-12 flex-1 items-center justify-center rounded-2xl border border-white/15 px-3 text-center text-[15px] font-semibold leading-tight'

const NOT_BACK: Record<Exclude<Returned, { ok: true }>['why'], string> = {
  foreign: 'Это не похоже на мою копию. Поищи файл, который называется *«Напарник, копия …»*.',
  broken: 'Файл пришёл не целиком. Возьми его ещё раз *с прошлого телефона*.',
  room: 'На телефоне не хватило места. Тут всё *осталось как было*. Освободи немного и попробуй снова.',
  closed: 'Телефон не даёт мне *запомнить*. Открой сайт в обычной вкладке, не в приватной.',
}

/** Остров и под ним — копия памяти файлом: вернул копию — остров сразу с ней (29.12, №166) */
export function World() {
  const [returned, setReturned] = useState(0)
  return (
    <Island reread={returned}>
      <MemoryCopy onBack={() => setReturned((n) => n + 1)} />
    </Island>
  )
}

function MemoryCopy({ onBack }: { onBack: () => void }) {
  const client = useClientMount()
  const [full, setFull] = useState(() => client && hasMemory())
  const [tg, setTg] = useState(() => client && inTelegram())
  const [said, setSaid] = useState('')
  const pick = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setFull(hasMemory())
    setTg(inTelegram())
  }, [])

  async function save() {
    const how = await saveCopy()
    if (!how) return
    hapticDone()
    setSaid(
      how === 'shared'
        ? 'Готово. Держи её там, где *не потеряется*. Внутри наш разговор, чужим не отправляй.'
        : 'Файл *«Напарник, копия …»* в загрузках. Если его там нет, открой сайт в обычном браузере.',
    )
  }

  async function back(file: File) {
    // больше памяти браузера (5 млн знаков) копия быть не может: выбранное по ошибке видео не читаем вовсе
    if (file.size > 20_000_000) return setSaid(NOT_BACK.foreign)
    let text = ''
    try {
      text = await file.text()
    } catch {
      /* файл не прочитался (лежит в облаке без сети) — ниже скажем, что пришёл не целиком */
    }
    const r: Returned = text ? returnCopy(text) : { ok: false, why: 'broken' }
    if (!r.ok) return setSaid(NOT_BACK[r.why])
    hapticDone()
    setFull(hasMemory())
    setSaid(r.added ? `*Всё на месте.* Стартов: ${r.starts}, дел: ${r.deals}.` : 'Тут уже всё это есть. *Ничего не потерялось.*')
    onBack()
  }

  return (
    <section aria-label="Копия острова и дел" className="glass flex flex-col gap-3 rounded-2xl p-4">
      <p className="text-pretty text-sm leading-relaxed text-secondary-foreground">
        {tg
          ? 'Остров и дела хранятся в твоём Telegram. На новом телефоне они вернутся сами.'
          : full
            ? 'Остров и дела хранятся только на этом телефоне. Сохрани копию, и на новом я верну всё как было.'
            : 'Остров остался на другом телефоне? Сохрани там копию, а здесь верни её.'}
      </p>
      <div className="flex gap-2">
        {full && !tg && (
          <button type="button" onClick={() => void save()} className={BUTTON}>
            Сохранить копию
          </button>
        )}
        <button type="button" onClick={() => pick.current?.click()} className={BUTTON}>
          Вернуть из копии
        </button>
      </div>
      <input
        ref={pick}
        type="file"
        accept=".txt,text/plain"
        aria-label="Файл с копией"
        tabIndex={-1}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          // тот же файл можно выбрать ещё раз
          e.target.value = ''
          if (file) void back(file)
        }}
      />
      {said && (
        <p role="status" className="text-pretty text-[15px] font-semibold leading-[1.35]">
          <EmphasisText text={said} />
        </p>
      )}
    </section>
  )
}
