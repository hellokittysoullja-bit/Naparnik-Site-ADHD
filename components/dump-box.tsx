"use client";

import { useEffect, useState } from "react";
import { LayoutList, Plus } from "lucide-react";
import { CatAnswer } from "@/components/cat-answer";
import { useCompiled } from "@/hooks/use-compiled";
import { CARE } from "@/lib/care-lines";
import { readDraft, saveDraft } from "@/lib/draft";
import { cutDump } from "@/lib/dump-lines";
import { dealsCount, upsertDeals } from "@/lib/deals";
import { usePress } from "@/lib/words";

/** Убранство записки «вывали всё» — как у карточки первого шага в Фокусе: петельки по углам, печать-звезда «×N» (сколько
 *  дел найдено в строке; пока ни одного — четвёртая петелька), красные лапки и звёздочки справа от кнопок */
function DumpDeco({ count }: { count: number }) {
  const loop = (
    <svg viewBox="0 0 26 26" className="size-full overflow-visible">
      <path d="M5 5 C12 7 20 13 20 18 C20 22.5 15 23.5 12.5 20.5 C10 17.5 9.5 11 5 5 Z" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <circle cx="5" cy="5" r="4.6" fill="currentColor" />
    </svg>
  );
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span className="note-loop -left-[7px] -top-[7px]">{loop}</span>
      <span className="note-loop -bottom-[7px] -left-[7px] -scale-y-100">{loop}</span>
      <span className="note-loop -bottom-[7px] -right-[7px] -scale-100">{loop}</span>
      {count > 0 ? (
        <span className="note-seal -right-[18px] -top-[20px]">
          <span className="note-seal-box"><span className="note-seal-star" /></span>
          <span className="relative">×{count}</span>
        </span>
      ) : (
        <span className="note-loop -right-[7px] -top-[7px] -scale-x-100">{loop}</span>
      )}
      <span className="note-paw bottom-[30px] right-[18px] rotate-[14deg]" />
      <span className="note-paw bottom-[16px] right-[44px] rotate-[4deg] scale-75 opacity-80" />
      <span className="note-star bottom-[44px] right-[52px] size-[9px] [animation-delay:.6s]" />
    </span>
  );
}

/**
 * «Вывали всё»: одна строка — несколько дел. Сколько дел найдено, видно до нажатия. Подпись — как «Какое дело сейчас висит?»
 * на Доме (владелец 18.11): над запиской, на тёмном фоне. Записка — та же, что карточка первого шага в Фокусе; поле — общее
 * `.field`; кнопки — как «Раздробить» и «Готовые шаги» Фокуса (подпись «Готовые» — две в ряд на узком телефоне).
 *
 * Текст поля живёт здесь, а не в экране «Дел» (29.12): каждая буква перерисовывала весь список — при сорока делах вдвое
 * дороже самой буквы (то же, что было в переписке, components/chat-composer.tsx).
 */
export function DumpBox({ clientMount, onTemplates }: { clientMount: boolean; onTemplates: () => void }) {
  // набранное и не положенное ждёт в поле: ушёл на другой экран, обновил страницу, закрыл мини-апп (№34)
  const [dump, setDumpText] = useState(() => (clientMount ? readDraft("dump") : ""));
  useEffect(() => {
    if (!clientMount) setDumpText(readDraft("dump"));
  }, [clientMount]);
  const setDump = (v: string) => {
    setDumpText(v);
    saveDraft("dump", v);
  };
  // Поток мыслей → дела (hooks/use-compiled.ts): точнее делит сервер, без сети — телефон. Текст длиннее 4000 знаков
  // кладётся по частям: остаток не обрезается, а остаётся в поле
  const [part, rest] = cutDump(dump);
  const found = useCompiled(part);
  const items = found.items;
  const [unkept, setUnkept] = useState(false);
  const addDump = usePress(() => {
    if (!items.length) return;
    // новые дела встают сверху, порядок ввода сохраняется. Слова о беде делом не становятся, но и не стираются
    setUnkept(!upsertDeals(items));
    setDump([found.left, rest].filter(Boolean).join("\n"));
  });
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="dump" className="text-[16px] font-extrabold leading-[22px] text-[oklch(0.93_0.04_90)]">
        Вывали всё, что в голове
      </label>
      <form
        className="note-card relative flex flex-col gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          addDump();
        }}
      >
        <DumpDeco count={items.length} />
        <textarea
          id="dump"
          value={dump}
          onChange={(e) => setDump(e.target.value)}
          rows={2}
          placeholder="отчёт, записаться к врачу, ещё посуда со вчера"
          className="field"
          enterKeyHint="enter"
          autoCapitalize="sentences"
        />
        <div className="flex flex-nowrap gap-2">
          <button type="submit" disabled={!items.length} className="note-btn note-btn-go flex-1 justify-center whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring !px-4 !text-sm">
            <span className="inline-flex items-center gap-2 py-2">
              <Plus className="size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
              {items.length > 1 ? `Положить ${dealsCount(items.length)}` : "Положить в Дела"}
            </span>
          </button>
          <button type="button" onClick={onTemplates} className="note-btn whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring !px-4 !text-sm">
            <span className="inline-flex items-center gap-2 py-2">
              <LayoutList className="size-4 shrink-0" aria-hidden="true" />
              Готовые
            </span>
          </button>
        </div>
        {/* текст есть, а класть нечего — кот говорит почему, а не молчит бледной кнопкой (№66). Беда — сразу, чувство —
            когда человек дописал. Под кнопками, чтобы они не уезжали из-под пальца */}
        {found.reply && (found.care || found.settled) ? (
          <CatAnswer reply={found.reply} care={found.care && CARE[found.care]} typing paper className="px-0.5 pb-1.5" />
        ) : (
          unkept && !dump && <CatAnswer reply="Телефон не даёт мне *запомнить*. Дела побудут тут, пока страница открыта." paper className="px-0.5 pb-1.5" />
        )}
      </form>
    </div>
  );
}
