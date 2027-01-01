"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFirstFrameReady } from "@/lib/first-frame";
import { useClientMount } from "@/hooks/use-client-mount";
import { useGradual } from "@/hooks/use-gradual";
import { AnimatePresence, motion, useReducedMotion } from "@/components/moving";
import Link from "next/link";
import { BookmarkMinus, BookmarkPlus, ChevronDown, Clock, Clock3, Eraser, Hammer, Trash2, Moon, Pencil, Play, SlidersHorizontal, Sparkles, Sun, Sunrise, X } from "lucide-react";
import { MascotDoll } from "@/components/mascot-doll";
import { DealIcon } from "@/components/deal-icon";
import { DealEditor, EDITING } from "@/components/deal-editor";
import { StepCheck } from "@/components/step-check";
import { BreakdownPrefs, readFineness, type Fineness } from "@/components/breakdown-prefs";
import { CatAnswer } from "@/components/cat-answer";
import { DumpBox } from "@/components/dump-box";
import { useBackClose } from "@/lib/back-stack";
import { breakHref, startOf, stepHref } from "@/lib/break-task";
import { readDraft } from "@/lib/draft";
import { CARE } from "@/lib/care-lines";
import { NO_DEALS, type Dump } from "@/lib/dump-lines";
import { lazyPart, warm } from "@/lib/lazy-part";
import { usePress, words } from "@/lib/words";
import {
  DAY_PARTS,
  dealIcon,
  dealsCount,
  saveMyReady,
  isMyReady,
  dropMyReady,
  clearDealEstimate,
  setDealEstimate,
  getCards,
  getDeals,
  getThoughts,
  nextWork,
  removeDeal,
  removeThought,
  restoreDeal,
  dealDone,
  isWhole,
  setDealWhen,
  toggleStep,
  toggleWhole,
  touchesDeals,
  upsertDeal,
  upsertDeals,
  type DayPart,
  type Deal,
  type Thought,
  type WinCard,
} from "@/lib/deals";
import { timeOfDeal } from "@/lib/deal-time";
import { peekStarts, todayKey } from "@/lib/memory";
import { post } from "@/lib/post";

/** Лист с текстами всех готовых дел нужен только по нажатию: качается следом за экраном, как в Фокусе */
const TemplatesSheet = lazyPart(() => import("@/components/templates-sheet").then((m) => m.TemplatesSheet));

/**
 * «Дела» — лента дня.
 * Образец — расписание Tiimo (research/25-deep-teardowns/img/tiimo-appstore-3.jpg): сверху день и полоса недели, ниже
 * разделы ANYTIME / MORNING / DAY / EVENING, в каждом карточки «значок в цветной плитке — название — время — кружок».
 * Что взято: полоса недели, четыре части дня, карточка со значком, отметка кружком, «длительность без часов»
 * («Anytime · 25 min»). Что не взято и почему: точное время начала и конца у каждого дела — у Tiimo это главная жалоба
 * («отстаю от плана и бросаю»), поэтому у нас только часть дня и минуты; «просрочено» не существует вовсе.
 * Сверху — поле «вывали всё» (их «Brain dump… with AI»: одно сообщение превращается в стопку карточек): несколько дел
 * одной строкой раскладываются карточками по очереди.
 */
const PART_ICON: Record<DayPart, typeof Sun> = { any: Clock3, morning: Sunrise, day: Sun, evening: Moon };
const nowPart = (h: number): DayPart => (h < 5 ? "evening" : h < 12 ? "morning" : h < 18 ? "day" : "evening");
const partOf = (d: Deal): DayPart => d.when ?? "any";
const DAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const EASE = [0.05, 0.7, 0.1, 1] as const;

/** Полоса недели: сегодня выделено, в дни со стартом горит огонёк. Пустые дни просто тихие: «сломанного» не бывает (GM23) */
function WeekStrip({ day, lit }: { day: string; lit: Set<string> }) {
  const days = useMemo(() => {
    const today = new Date(`${day}T12:00`);
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return { key: todayKey(d), dow: DAYS[d.getDay()], num: d.getDate(), today: todayKey(d) === day, future: d > today };
    });
  }, [day]);
  return (
    <ol className="grid grid-cols-7 gap-1" aria-label="Эта неделя">
      {days.map((d) => (
        <li
          key={d.key}
          aria-current={d.today ? "date" : undefined}
          className={`flex flex-col items-center gap-0.5 rounded-2xl py-1.5 ${d.today ? "bg-white/10" : ""} ${d.future ? "opacity-45" : ""}`}
        >
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{d.dow}</span>
          <span className={`text-[17px] font-bold tabular-nums ${d.today ? "text-foreground" : "text-foreground/75"}`}>{d.num}</span>
          <span
            aria-hidden="true"
            className={`size-1.5 rounded-full ${lit.has(d.key) ? "bg-reward shadow-[0_0_8px_oklch(0.8_0.16_85/0.9)]" : "bg-transparent"}`}
          />
          {lit.has(d.key) && <span className="sr-only">был старт</span>}
        </li>
      ))}
    </ol>
  );
}

/** Тропинка из лапок под названием (предложение 18.11, ждёт согласования): шаг — отпечаток лапы нашего кота, сделанный
 *  загорается. Больше двенадцати шагов — двенадцать лапок и «+N» */
function PawTrail({ steps }: { steps: { done?: boolean }[] }) {
  const shown = steps.slice(0, 12);
  return (
    <span className="mt-1.5 flex items-center gap-[3px]" aria-hidden="true">
      {shown.map((st, k) => (
        <span key={`${k}-${st.done ? 1 : 0}`} className={`paw-dot ${st.done ? "paw-dot-on" : ""}`} style={{ rotate: `${k % 2 ? 8 : -8}deg` }} />
      ))}
      {steps.length > 12 && <span className="ml-0.5 font-mono text-[10px] text-muted-foreground">+{steps.length - 12}</span>}
    </span>
  );
}

/** Время дела после «Оценить» — плашка, как у goblin.tools, только по-русски (слова — lib/how-long.ts) */
function TimePill({ text, big = false }: { text: string; big?: boolean }) {
  return (
    <span className={`time-pill inline-flex items-center gap-1 rounded-full font-semibold tabular-nums ${big ? "h-7 px-2.5 text-[12.5px]" : "h-6 px-2 text-[11.5px]"}`}>
      <Clock className={big ? "size-3.5" : "size-3"} aria-hidden="true" />
      {text}
    </span>
  );
}

/** Дело не изменилось — его карточка не перерисовывается: отметка шага касается одной карточки, а не всей ленты (31.12).
 *  `i` — место в очереди въезда, не больше семи: у остальных карточек оно не меняется, когда сверху встало новое дело */
const DealCard = memo(function DealCard({ deal, i, current, filling, onRemove }: { deal: Deal; i: number; current: boolean; filling: () => boolean; onRemove: (deal: Deal) => void }) {
  const reduce = useReducedMotion();
  const [still] = useState(filling);
  const [open, setOpen] = useState(false);
  // «Инструменты» под значком (как молоток у goblin.tools): «Сохранить как готовое дело» и «Оценить»
  const [tools, setTools] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toolNote, setToolNote] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // ушёл посреди правки («Дом», обновление страницы) — вернулся в неё же, набранное на месте (№57)
  const [editing, setEditing] = useState(() => readDraft(EDITING) === deal.id);
  useBackClose(tools, () => setTools(false));
  // меню закрывается тапом мимо него и Esc, как любое всплывающее меню
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tools) return;
    const away = (e: PointerEvent) => {
      if (!toolsRef.current?.contains(e.target as Node)) setTools(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setTools(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [tools]);
  // меню открывается вниз: у нижнего дела последние кнопки оказывались под нижней панелью — подводим их в кадр
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tools) menuRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [tools, reduce]);
  // «Дождаться ответа» таймером не делают: кнопка ведёт к шагу, который ждёт рук
  const { step, wait } = nextWork(deal.steps);
  const next = step ?? wait;
  const done = deal.steps.filter((s) => s.done).length;
  const all = deal.steps.length > 0 && done === deal.steps.length;
  // дело без своих шагов отмечается целиком (№31): раньше, чтобы его вычеркнуть, надо было сначала разломать
  const whole = isWhole(deal);
  const time = deal.estimated ? timeOfDeal(deal) : null;

  const runEstimate = async () => {
    setBusy(true);
    setToolNote(null);
    // «считаю» всегда 1–1,5 с (владелец 18.11): мгновенный ответ не читается как работа, а время — как оценка
    const hold = new Promise((r) => setTimeout(r, 1000 + Math.random() * 500));
    try {
      // дело без шагов оценивается по названию, с шагами — по шагам; ожидание (сохнет ночь, ждать решения) — отдельно
      const data = await post<{ minutes?: number[] | null; total?: { work: number; wait: number } }>("/api/estimate", {
        task: startOf(deal.title),
        steps: deal.steps.map((st) => startOf(st.text)),
      });
      await hold;
      if (data?.minutes) {
        setDealEstimate(deal.id, data.minutes, data.total);
        setTools(false);
      } else setToolNote("Не вышло оценить. Нажми ещё раз.");
    } finally {
      setBusy(false);
    }
  };

  return (
    // карточки встают по очереди, по 50 мс (не дольше восьми), 260 мс: так и «вываленные» дела раскладываются стопкой
    <motion.li
      layout={reduce ? false : "position"}
      initial={still ? false : reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, transition: { duration: 0.16 } }}
      transition={{ duration: reduce ? 0.1 : 0.26, delay: reduce ? 0 : i * 0.05, ease: EASE }}
      className={`deal-card relative rounded-[20px] ${current ? "deal-card-now" : ""} ${tools ? "z-30" : ""}`}
    >
      {editing ? (
        <DealEditor deal={deal} onClose={() => setEditing(false)} />
      ) : (
        <>
      {/* название выше (владелец 18.11): строка не по центру карточки, а от верха — под значком теперь «инструменты» */}
      <div className="flex items-start gap-3 p-3">
        <div className="flex shrink-0 flex-col items-center gap-2">
          <DealIcon name={dealIcon(deal.title)} size={40} done={all} />
          {/* под значком пусто: молоток переехал под зелёную кнопку (владелец 19.11) */}
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* закрытая карточка — до пяти строк: в одну строку час, телефон и адрес из дела уходили в многоточие (№65, 68) */}
          <span className={`${open ? "block" : "line-clamp-5"} text-[16px] font-bold leading-snug [overflow-wrap:anywhere] ${all ? "text-muted-foreground line-through decoration-reward/70" : ""}`}>{deal.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-widest text-muted-foreground">
            {whole ? (all ? "сделано" : "ещё не разломано") : all ? "все шаги сделаны" : `${done} из ${deal.steps.length}`}
            <ChevronDown className={`size-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </span>
          {time && (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <TimePill text={time.text} big />
              {/* долгое ожидание — не твоё время: «и ждать 3 дня» рядом, а не внутри суммы; у большого дела — «по кусочку» */}
              {time.more && <span className="text-[12px] font-medium text-muted-foreground">{time.more}</span>}
            </span>
          )}
          {deal.steps.length > 1 && <PawTrail steps={deal.steps} />}
        </button>
        <div ref={toolsRef} className="relative flex shrink-0 flex-col items-center gap-2">
          {next ? (
            <Link
              href={stepHref(next.text, { deal: deal.id })}
              aria-label={`Начать шаг: ${next.text}`}
              className="btn-press grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Play className="size-[18px] translate-x-[1px] fill-current" aria-hidden="true" />
            </Link>
          ) : deal.steps.length === 0 ? (
            <Link
              href={breakHref(deal.title, deal.id)}
              aria-label={`Разломать на шаги: ${deal.title}`}
              className="press grid size-11 shrink-0 place-items-center rounded-full border border-primary/40 bg-primary/10 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Sparkles className="size-[18px]" aria-hidden="true" />
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setTools((v) => !v);
              setToolNote(null);
              setReady(isMyReady(deal));
            }}
            aria-expanded={tools}
            aria-label={`Инструменты: ${deal.title}`}
            className={`press inline-flex h-7 w-11 items-center justify-center gap-0.5 rounded-full border text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tools ? "border-primary/60 bg-primary/12 text-primary" : "border-white/12"
            }`}
          >
            <Hammer className="size-3.5" aria-hidden="true" />
            <ChevronDown className={`size-3 transition-transform duration-200 ${tools ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
          {/* меню молотка всплывает поверх, как у goblin.tools (владелец 19.11): карточка не раскрывается */}
          <AnimatePresence>
            {tools && (
              <motion.div
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12 } }}
                transition={{ duration: reduce ? 0.1 : 0.18, ease: EASE }}
                style={{ transformOrigin: "top right" }}
                // запас снизу — высота нижней панели: до последней кнопки всегда можно докрутить
                ref={menuRef}
                className="pointer-events-none absolute right-0 top-full z-30 mt-2 w-[min(17.5rem,calc(100vw-3.5rem))] pb-[calc(5.5rem+var(--sab))]"
              >
              <div className="tool-menu pointer-events-auto flex flex-col gap-2 rounded-2xl p-2.5" role="group" aria-label="Инструменты">
                <button
                  type="button"
                  onClick={() => {
                    setTools(false);
                    setEditing(true);
                  }}
                  className="tool-btn"
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  Изменить дело
                </button>
                <button type="button" disabled={busy} onClick={() => void runEstimate()} className="tool-btn">
                  <Clock className={`size-4 ${busy ? "animate-spin [animation-duration:1.6s]" : ""}`} aria-hidden="true" />
                  {busy ? "Считаю время…" : "Оценить время"}
                </button>
                {deal.estimated && (
                  <button
                    type="button"
                    onClick={() => {
                      clearDealEstimate(deal.id);
                      setTools(false);
                    }}
                    className="tool-btn tool-btn-muted"
                  >
                    <Eraser className="size-4" aria-hidden="true" />
                    Очистить оценку
                  </button>
                )}
                <button
                  type="button"
                  disabled={whole}
                  onClick={() => {
                    if (ready) dropMyReady(deal.title);
                    else saveMyReady(deal);
                    setReady(!ready);
                    setToolNote(ready ? "Убрано из готовых. Само дело на месте." : "Теперь лежит в «Готовых шагах».");
                  }}
                  className="tool-btn"
                >
                  {ready ? <BookmarkMinus className="size-4" aria-hidden="true" /> : <BookmarkPlus className="size-4" aria-hidden="true" />}
                  {ready ? "Убрать из готовых" : "Сохранить как готовое дело"}
                </button>
                <span aria-hidden="true" className="my-0.5 h-px bg-white/8" />
                <button type="button" onClick={() => onRemove(deal)} className="tool-btn tool-btn-danger">
                  <Trash2 className="size-4" aria-hidden="true" />
                  Удалить дело
                </button>
                {toolNote && <p className="px-1 text-[13px] text-muted-foreground">{toolNote}</p>}
              </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0.1 : 0.24, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-1 border-t border-white/8 px-3 pb-3 pt-2.5">
              {whole && <StepCheck text={deal.title} done={all} onToggle={() => toggleWhole(deal.id)} />}
              {!whole && deal.steps.map((s, k) => (
                <StepCheck key={`${k}-${s.text}`} text={s.text} done={Boolean(s.done)} minutes={deal.estimated ? s.minutes : undefined} onToggle={() => toggleStep(deal.id, k)} />
              ))}
              {/* часть дня — без часов: «когда угодно» ничего не просрочивает */}
              <div className="mt-2 grid grid-cols-4 gap-1.5" role="group" aria-label="Когда">
                {DAY_PARTS.map((p) => {
                  const on = (deal.when ?? "any") === p.key;
                  const Icon = PART_ICON[p.key];
                  return (
                    <button
                      key={p.key}
                      type="button"
                      aria-pressed={on}
                      aria-label={p.label}
                      onClick={() => setDealWhen(deal.id, p.key)}
                      className={`press inline-flex h-11 items-center justify-center gap-1.5 rounded-full border text-[12.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        on ? "border-primary/60 bg-primary/12 text-primary" : "border-white/10 text-muted-foreground"
                      }`}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                      {p.short}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => onRemove(deal)}
                className="press -mb-1 inline-flex min-h-11 items-center gap-1.5 self-end px-1 text-[13px] font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
                Убрать дело
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
        </>
      )}
    </motion.li>
  );
});

const CARD_HUE = [88, 205, 320];

/** Сколько карточек видно, пока лента не прокручена: над ней шапка, неделя и поле (не меньше 320 px), карточка — от 84 px */
const FIRST_CARDS = () => (typeof window === "undefined" ? 10 : Math.max(4, Math.ceil((window.innerHeight - 320) / 84)));

/** Лента карточек: то, что на экране, сразу, хвост следом (hooks/use-gradual.ts) */
function DealList({ deals, row }: { deals: Deal[]; row: (d: Deal, i: number, filling: () => boolean) => ReactNode }) {
  const { count, filling } = useGradual(deals.length, FIRST_CARDS());
  return (
    <ul className="flex flex-col gap-2">
      <AnimatePresence initial={false}>{deals.slice(0, count).map((d, i) => row(d, i, filling))}</AnimatePresence>
    </ul>
  );
}

/** Прочитанное из памяти — новые объекты; дела, в которых ничего не поменялось, оставляем прежними */
function kept(was: Deal[] | null, now: Deal[]): Deal[] {
  if (!was) return now;
  const old = new Map(was.map((d) => [d.id, d]));
  const next = now.map((d) => {
    const o = old.get(d.id);
    return o && JSON.stringify(o) === JSON.stringify(d) ? o : d;
  });
  return next.length === was.length && next.every((d, i) => d === was[i]) ? was : next;
}

/** Мысль, записанная посреди сессии. «В дела» кладёт её целиком, как записана; чувство или беда делом не становится (№53) */
function ThoughtRow({ thought }: { thought: Thought }) {
  const [answer, setAnswer] = useState<Dump | null>(null);
  const toDeals = usePress(() => {
    const { readDump, asWritten } = words();
    const d = readDump(thought.text, (t) => [asWritten(t)]);
    if (d.items.length) upsertDeals(d.items);
    if (d.items.length && !d.care) removeThought(thought.id);
    else setAnswer(d);
  });
  return (
    <div className="deal-card flex flex-col rounded-2xl px-3 py-1.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-[14.5px] [overflow-wrap:anywhere]">{thought.text}</span>
        <button
          type="button"
          onClick={toDeals}
          className="press inline-flex h-11 shrink-0 items-center rounded-full border border-white/10 px-3 text-[12.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          В дела
        </button>
        <button type="button" onClick={() => removeThought(thought.id)} aria-label="Убрать мысль" className="press grid size-11 shrink-0 place-items-center text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-4" />
        </button>
      </div>
      {answer?.reply && <CatAnswer reply={answer.reply === NO_DEALS ? "Это пока не дело, и это нормально. Пусть *полежит* тут." : answer.reply} care={answer.care && CARE[answer.care]} className="pb-1.5 pt-1" />}
    </div>
  );
}

export function DealsScreen() {
  // переход по меню — дела из памяти в первом же кадре (hooks/use-client-mount.ts); раньше список появлялся кадром позже экрана
  const clientMount = useClientMount();
  const [deals, setDeals] = useState<Deal[] | null>(() => (clientMount ? getDeals() : null));
  // при обновлении страница видна сразу с делами (lib/first-frame.ts)
  useFirstFrameReady(deals !== null);
  const [thoughts, setThoughts] = useState<Thought[]>(() => (clientMount ? getThoughts() : []));
  const [cards, setCards] = useState<WinCard[]>(() => (clientMount ? getCards() : []));
  const [lit, setLit] = useState<Set<string>>(() => (clientMount ? new Set(peekStarts().map((s) => s.date)) : new Set()));
  const [templates, setTemplates] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const [fineness, setFineness] = useState<Fineness>("normal");
  // какой сегодня день, знает только телефон: вшитая при выкладке дата назавтра уже чужая, и React рисовал весь экран заново
  // при каждом открытии (31.12). До чтения памяти страница и так придержана (useFirstFrameReady)
  const [day, setDay] = useState<string | null>(() => (clientMount ? todayKey() : null));
  // часть дня: её дела стоят первыми. Место дело держит до следующего захода: нажал «Утро» — карточка не выдёргивается
  // из-под пальца (владелец 30.12, №19)
  const [now, setNow] = useState<DayPart>(() => (clientMount ? nowPart(new Date().getHours()) : "any"));
  const [placed, setPlaced] = useState<ReadonlyMap<string, DayPart>>(() => new Map((deals ?? []).map((d) => [d.id, partOf(d)])));
  useEffect(() => {
    const load = (e?: Event) => {
      if (!touchesDeals(e)) return;
      setDeals((was) => kept(was, getDeals()));
      setThoughts(getThoughts());
      setCards(getCards());
      setLit(new Set(peekStarts().map((s) => s.date)));
    };
    // вернулись к экрану, который открыт с утра: часть дня уже другая, и порядок с ней
    let part: DayPart = "any";
    const arrange = () => {
      if (document.visibilityState === "hidden") return;
      setDay(todayKey());
      const next = nowPart(new Date().getHours());
      if (next === part) return;
      part = next;
      setNow(next);
      setPlaced(new Map(getDeals().map((d) => [d.id, partOf(d)])));
    };
    load();
    arrange();
    setFineness(readFineness());
    window.addEventListener("naparnik:memory", load);
    document.addEventListener("visibilitychange", arrange);
    return () => {
      window.removeEventListener("naparnik:memory", load);
      document.removeEventListener("visibilitychange", arrange);
    };
  }, []);

  // лист «Готовые» — заранее: когда сеть пропадёт, качать его будет поздно
  useEffect(() => warm(), []);

  // «Вернуть»: удалить — одно касание, поэтому место дела ещё 5 секунд занимает строка с возвратом (инлайн, не всплывашка)
  const [removed, setRemoved] = useState<{ deal: Deal; index: number } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 5000);
    return () => clearTimeout(t);
  }, [removed]);
  const remove = useCallback((deal: Deal) => {
    setRemoved({ deal, index: Math.max(0, getDeals().findIndex((d) => d.id === deal.id)) });
    removeDeal(deal.id);
  }, []);
  // Сделанные дела — в свёрнутой строке под несделанными. Только что законченное остаётся на месте до следующего захода:
  // отметка последнего шага не должна выдёргивать карточку из-под пальца
  const [finished, setFinished] = useState<ReadonlySet<string> | null>(() => (deals ? new Set(deals.filter(dealDone).map((d) => d.id)) : null));
  if (deals && !finished) setFinished(new Set(deals.filter(dealDone).map((d) => d.id)));
  // дело начали заново — когда закончится снова, оно тоже сначала постоит на месте
  const again = deals?.find((d) => finished?.has(d.id) && !dealDone(d));
  if (finished && again) setFinished(new Set([...finished].filter((id) => id !== again.id)));
  const [doneOpen, setDoneOpen] = useState(false);
  const folded = (d: Deal) => dealDone(d) && Boolean(finished?.has(d.id));
  // новое дело встаёт по своей части дня один раз — и тоже ждёт на месте
  const fresh = deals?.filter((d) => !placed.has(d.id)) ?? [];
  if (fresh.length) setPlaced(new Map([...placed, ...fresh.map((d) => [d.id, partOf(d)] as const)]));
  const list = [...(deals ?? [])];
  if (removed && !list.some((d) => d.id === removed.deal.id)) list.splice(removed.index, 0, removed.deal);
  // утром первыми идут дела с меткой «Утро», днём и вечером — свои; за ними остальные в прежнем порядке
  const inOrder = [now, ...DAY_PARTS.map((p) => p.key).filter((k) => k !== now)].flatMap((part) => list.filter((d) => (placed.get(d.id) ?? partOf(d)) === part));
  const active = inOrder.filter((d) => !folded(d));
  const past = inOrder.filter(folded);
  const openCount = (deals ?? []).filter((d) => !folded(d)).length;
  const row = (d: Deal, i: number, filling: () => boolean) =>
    removed?.deal.id === d.id ? (
      <li key={`removed-${d.id}`} role="status" className="deal-card flex items-center gap-2 rounded-[20px] py-1.5 pl-4 pr-2">
        <span className="min-w-0 flex-1 truncate text-[14.5px] text-muted-foreground">Убрал «{d.title}»</span>
        <button
          type="button"
          onClick={() => {
            restoreDeal(removed.deal, removed.index);
            setRemoved(null);
          }}
          className="press inline-flex h-11 shrink-0 items-center rounded-full px-3 text-[14.5px] font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Вернуть
        </button>
      </li>
    ) : (
      <DealCard key={d.id} deal={d} i={Math.min(i, 7)} current={!dealDone(d) && partOf(d) === now && now !== "any"} filling={filling} onRemove={remove} />
    );
  const today = day ? new Date(`${day}T12:00`) : null;
  const empty = deals && deals.length === 0 && thoughts.length === 0 && !removed;

  return (
    <main className="app-page-enter relative z-10 mx-auto flex w-full max-w-md flex-col gap-4 px-4 pb-28 pt-[max(1.25rem,var(--sat))]">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-[30px] font-bold leading-none tracking-[-0.02em]">{today?.toLocaleDateString("ru-RU", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase())}</h1>
          {/* дата — тем же шрифтом, что «Какое дело сейчас висит?» на Доме (владелец 18.11) */}
          <p className="mt-1.5 text-[16px] font-extrabold leading-[22px] text-[oklch(0.93_0.04_90)]">{today?.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}</p>
        </div>
        <button
          type="button"
          onClick={() => setPrefs(true)}
          aria-label="Как дробить: размер шагов и просьбы"
          className="press grid size-11 place-items-center rounded-full border border-white/10 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SlidersHorizontal className="size-[18px]" aria-hidden="true" />
        </button>
      </header>
      {day && <WeekStrip day={day} lit={lit} />}

      <DumpBox clientMount={clientMount} onTemplates={() => setTemplates(true)} />

      {/* Мысль с таймера — сразу под полем (владелец 30.12, №20): под всеми делами её просто не видели */}
      {thoughts.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.2em] text-primary/90">мысли на потом</h2>
          {thoughts.map((t) => (
            <ThoughtRow key={t.id} thought={t} />
          ))}
        </section>
      )}

      {empty && (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <MascotDoll expression="calm" size={120} label="Напарник" />
          <p className="max-w-64 text-[15px] text-muted-foreground">Пока пусто, и это ноль, а не минус. Вывали дела сюда или возьми готовое.</p>
        </div>
      )}

      {/* Одна лента: «N дел» вместо разделов по части дня (владелец 18.11, подпись — как «Какое дело сейчас висит?»).
          Дела текущей части дня — сверху и в рамке (30.12), за ними «любое», утро, день, вечер */}
      {active.length > 0 && (
        <section aria-label="Дела" className="flex flex-col gap-2">
          {openCount > 0 && <h2 className="text-[16px] font-extrabold leading-[22px] text-[oklch(0.93_0.04_90)]">{dealsCount(openCount)}</h2>}
          <DealList deals={active} row={row} />
        </section>
      )}
      {past.length > 0 && (
        <section aria-label="Сделанные дела" className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setDoneOpen((v) => !v)}
            aria-expanded={doneOpen}
            className="press inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-[16px] font-extrabold leading-[22px] text-[oklch(0.93_0.04_90)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Сделано · {past.filter((d) => d.id !== removed?.deal.id).length}
            <ChevronDown className={`size-4 transition-transform duration-200 ${doneOpen ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
          {doneOpen && <DealList deals={past} row={row} />}
        </section>
      )}

      {/* Копилка итогов сессий (у Shimmer — лента карточек «ни одно озарение не теряется») */}
      {cards.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[16px] font-extrabold leading-[22px] text-primary/90">Что получилось</h2>
          <ul className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {cards.slice(0, 8).map((c, i) => (
              <li
                key={c.id}
                className="win-card flex min-h-[104px] w-[150px] shrink-0 snap-start flex-col gap-1.5 rounded-2xl p-3"
                style={{ ["--tilt" as string]: `${i % 2 ? 1.5 : -1.5}deg`, ["--hue" as string]: CARD_HUE[i % 3], ["--d" as string]: `${Math.min(i, 5) * 60}ms` }}
              >
                <p className="line-clamp-3 text-[13px] font-bold leading-[1.25] [overflow-wrap:anywhere]">{c.win}</p>
                <p className="mt-auto font-mono text-[10px] font-semibold uppercase tracking-wider opacity-75">
                  {[c.at && new Date(c.at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }), c.minutes && `${c.minutes} мин`].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <TemplatesSheet
        open={templates}
        onClose={() => setTemplates(false)}
        onPick={(t) => {
          upsertDeal(t.title, t.steps.map((s) => ({ text: s.text, minutes: s.minutes })));
          setTemplates(false);
        }}
      />
      <BreakdownPrefs open={prefs} onClose={() => setPrefs(false)} fineness={fineness} onFineness={setFineness} />
    </main>
  );
}
