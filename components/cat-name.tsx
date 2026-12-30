'use client'

import { useState } from 'react'
import { CatAnswer } from '@/components/cat-answer'
import { Button } from '@/components/ui/button'
import type { Care } from '@/lib/care-lines'
import { mirrorCompanionName } from '@/lib/checkin'
import { clearDraft, readDraft, saveDraft } from '@/lib/draft'
import { saveCompanionName } from '@/lib/memory'
import { usePress, words } from '@/lib/words'

/**
 * Имя кота. Первый раз его просит сам кот в переписке, поменять можно строкой в «Как дробить» (30.12, №42): раньше имя
 * давали один раз и навсегда, опечатка оставалась с котом до «Забудь всё». `now` — как его зовут сейчас.
 */
export function CatNameForm({ now = null, onNamed }: { now?: string | null; onNamed?: (name: string) => void }) {
  // недописанное имя ждёт в поле, как и всё набранное (№34)
  const [draft, setDraft] = useState(() => readDraft('name') || now || '')
  const [care, setCare] = useState<Care | null>(null)
  const [given, setGiven] = useState<string | null>(null)
  const name = draft.trim()
  const give = usePress(async () => {
    if (!name || name === (given ?? now)) return
    // беда вместо имени — помощь под полем, именем кота эти слова не становятся (№50)
    const found = words().careOf(name)
    setCare(found)
    if (found) return
    await saveCompanionName(name)
    clearDraft('name')
    // имя нужно и весточкам: их пишет service worker, а он видит только IndexedDB
    void mirrorCompanionName(name)
    setGiven(name)
    onNamed?.(name)
  })
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        give()
      }}
    >
      <div className="flex gap-2">
        {/* 44 px — минимум для пальца; 16 px шрифт — мельче Safari увеличивает страницу при касании поля */}
        <input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            saveDraft('name', e.target.value === now ? '' : e.target.value)
            setCare(null)
            setGiven(null)
          }}
          placeholder="Как меня зовут?"
          maxLength={24}
          enterKeyHint="done"
          aria-label="Имя для напарника"
          className="field field-compact min-w-0 flex-1"
        />
        <Button type="submit" size="sm" className="h-12" disabled={!name || name === (given ?? now)}>
          Так и зовут
        </Button>
      </div>
      {care && <CatAnswer reply={care.line} care={care} />}
      {given && (
        <p role="status" className="text-[14px] leading-snug text-muted-foreground">
          Запомнил. Теперь я {given}.
        </p>
      )}
    </form>
  )
}
