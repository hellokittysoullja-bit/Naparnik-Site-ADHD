"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/reduced-motion";
import { Check, Plus, X } from "lucide-react";
import { CatAnswer } from "@/components/cat-answer";
import { useBackClose } from "@/lib/back-stack";
import type { Care } from "@/lib/care-lines";
import { editDeal, type Deal } from "@/lib/deals";
import { clearDraft, readDraft, saveDraft } from "@/lib/draft";
import { usePress, words } from "@/lib/words";

/** Какое дело сейчас правят. Ушёл с экрана, не закрыв форму, — вернулся в неё же */
export const EDITING = "edit";
const keyOf = (deal: Deal) => `edit:${deal.id}`;
const printOf = (deal: Deal) => deal.steps.map((s) => s.text).join("\n");

/** почему с таким названием не сохранить */
const WHY = { taken: "Такое дело уже есть. Назови чуть иначе.", nameless: "Что это за дело? Назови так, чтобы потом узнать." };
/** шаг в форме: `n` — каким по счёту он был в деле, у нового шага нет */
type Row = { text: string; n?: number };
/** Недописанная правка (№57): живёт до «Готово» или «Отмена». Шаги дела с тех пор сменились — своё остаётся только название */
function restore(deal: Deal): { title: string; steps: Row[] } {
  const fresh = { title: deal.title, steps: deal.steps.map((s, n): Row => ({ text: s.text, n })) };
  try {
    const d = JSON.parse(readDraft(keyOf(deal)) || "null") as { title: string; of: string; steps: Row[] } | null;
    if (typeof d?.title !== "string") return fresh;
    return { title: d.title, steps: d.of === printOf(deal) && Array.isArray(d.steps) ? d.steps.filter((s) => typeof s?.text === "string") : fresh.steps };
  } catch {
    return fresh;
  }
}

/** Поле в рост текста: длинный шаг виден целиком. `field-sizing` в Safari есть не везде — высоту ставим сами */
function GrowField({ value, onChange, label, className = "", autoFocus = false }: { value: string; onChange: (v: string) => void; label: string; className?: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 3}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      aria-label={label}
      autoFocus={autoFocus}
      enterKeyHint="done"
      autoCapitalize="sentences"
      onChange={(e) => onChange(e.target.value.replace(/\n+/g, " "))}
      // перенос строки в шаге не нужен: Enter — «готово с этим полем», клавиатура закрывается
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={`field deal-edit-field ${className}`}
    />
  );
}

/** Правка дела прямо в карточке (29.12): название, шаги, «Добавить шаг», крестик у шага. Ничего не меняется до «Готово» */
export function DealEditor({ deal, onClose }: { deal: Deal; onClose: () => void }) {
  const [draft] = useState(() => restore(deal));
  const [title, setTitle] = useState(draft.title);
  const nextKey = useRef(draft.steps.length);
  const [steps, setSteps] = useState<(Row & { key: number; fresh?: boolean })[]>(() => draft.steps.map((s, key) => ({ ...s, key })));
  useEffect(() => {
    saveDraft(EDITING, deal.id);
    const own = title !== deal.title || steps.length !== deal.steps.length || steps.some((s, i) => s.text !== deal.steps[i].text);
    if (own) saveDraft(keyOf(deal), JSON.stringify({ title, of: printOf(deal), steps: steps.map(({ text, n }) => ({ text, n })) }));
    else clearDraft(keyOf(deal));
  }, [deal, title, steps]);
  const was = (s: Row) => (s.n === undefined ? undefined : deal.steps[s.n]);
  /** «Назад» и Esc закрывают форму, а набранное ждёт в ней же; «Готово» и «Отмена» — его больше нет */
  const close = (keep = false) => {
    clearDraft(EDITING);
    if (!keep) clearDraft(keyOf(deal));
    onClose();
  };
  useBackClose(true, () => close(true));
  const [why, setWhy] = useState<keyof typeof WHY | null>(null);
  // беда в названии или шаге — помощь прямо в форме, в дело эти слова не ложатся (№50). Смотрим только то, что человек сейчас
  // написал: старые слова дела правке остального не мешают
  const [care, setCare] = useState<Care | null>(null);
  const trouble = () => {
    const wrote = [title !== deal.title ? title : "", ...steps.map((s) => (s.text === was(s)?.text ? "" : s.text))].filter(Boolean);
    const found = wrote.map((t) => words().careOf(t)).find(Boolean) ?? null;
    setCare(found);
    return found !== null;
  };
  const save = usePress(() => {
    if (trouble()) return;
    const r = editDeal(deal.id, title, steps.map((s) => ({ text: s.text, was: was(s) })));
    if (r === "ok") close();
    else setWhy(r === "empty" ? null : r);
  });
  // форма выше карточки: «Готово» оказывалась под нижней панелью — подводим её в кадр целиком (не влезает — от названия)
  const formRef = useRef<HTMLFormElement>(null);
  const reduce = useReducedMotion();
  const calm = useRef(reduce);
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: "nearest", behavior: calm.current ? "auto" : "smooth" });
  }, []);
  return (
    <form
      ref={formRef}
      aria-label={`Правка: ${deal.title}`}
      className="flex scroll-mb-[calc(5.5rem+var(--sab))] scroll-mt-[calc(0.75rem+var(--sat))] flex-col gap-2.5 p-3"
      onKeyDown={(e) => e.key === "Escape" && close(true)}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <GrowField
        value={title}
        onChange={(v) => {
          setTitle(v);
          setWhy(null);
          setCare(null);
        }}
        label="Название дела"
        className="deal-edit-title"
      />
      {why && (
        <p role="status" className="px-1 text-[13px] text-muted-foreground">
          {WHY[why]}
        </p>
      )}
      {steps.length > 0 && (
        <ol className="flex flex-col gap-2">
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="grid w-5 shrink-0 place-items-center text-[14px] font-bold tabular-nums text-muted-foreground">
                {was(s)?.done ? <Check className="size-4 text-reward" strokeWidth={3} role="img" aria-label="сделан" /> : i + 1}
              </span>
              <GrowField
                value={s.text}
                autoFocus={s.fresh}
                onChange={(text) => {
                  setCare(null);
                  setSteps((all) => all.map((x) => (x.key === s.key ? { ...x, text } : x)));
                }}
                label={`Шаг ${i + 1}`}
              />
              <button
                type="button"
                aria-label={`Убрать шаг ${i + 1}`}
                onClick={() => {
                  setCare(null);
                  setSteps((all) => all.filter((x) => x.key !== s.key));
                }}
                className="press -mr-1.5 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <button
        type="button"
        onClick={() => setSteps((all) => [...all, { key: nextKey.current++, text: "", fresh: true }])}
        className="press inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-1 text-[15px] font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="size-4" strokeWidth={3} aria-hidden="true" />
        Добавить шаг
      </button>
      {care && <CatAnswer reply={care.line} care={care} />}
      <div className="flex gap-2 pb-1 pt-0.5">
        <button type="submit" disabled={!title.trim()} className="note-btn note-btn-go flex-1 justify-center !text-[15px]">
          Готово
        </button>
        <button type="button" onClick={() => close()} className="note-btn justify-center !px-5 !text-[15px]">
          Отмена
        </button>
      </div>
    </form>
  );
}
