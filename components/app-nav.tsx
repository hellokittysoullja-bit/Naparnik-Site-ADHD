"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { ListChecks, Sprout, Timer } from "lucide-react";
import { CatSilhouette } from "@/components/icons/cat-silhouette";
import { getActiveSession, getUnseenWorldCount, sessionBadge, type SessionBadge } from "@/lib/memory";
import { NAV_PILL_CLASS, NAV_PILL_STYLE } from "@/components/nav-pill-style";
import { useShownPath, useTab } from "@/components/tabs";

/**
 * Нижний nav — только навигация ВНУТРИ приложения.
 * Путь назад на лендинг — в app-header (app/app/layout.tsx).
 * Принцип: bottom nav = core app actions, не site navigation.
 */
// Меню как в main: Дом · Фокус · Мир. «Дела» — не четвёртая вкладка, а отдельная круглая кнопка справа от меню, как у
// Tiimo (research/25-deep-teardowns/img/tiimo-appstore-3.jpg: четыре значка в общей плашке и отдельный круг справа).
// Выбор владельца 15.11: «дела будет как в б, а фокус останется»
const tabs = [
  { href: "/app", label: "Дом", icon: CatSilhouette, exact: true },
  { href: "/app/session", label: "Фокус", icon: Timer, exact: false },
  { href: "/app/world", label: "Мир", icon: Sprout, exact: false },
];


/** палец отпустил вкладку, а перехода нет (съехал в сторону): подсветка возвращается */
const LET_GO_MS = 350;

export function AppNav() {
  const pathname = useShownPath();
  const go = useTab();
  // Подсветка отвечает на само касание, не дожидаясь ни отпущенного пальца, ни экрана (01.01)
  const [touched, setTouched] = useState<{ to: string; from: string } | null>(null);
  const lit = touched && touched.from === pathname ? touched.to : pathname;
  const tap = (href: string) => ({
    onNavigate: (e: { preventDefault: () => void }) => void (go(href) && e.preventDefault()),
    onPointerDown: (e: React.PointerEvent) => void (e.button === 0 && setTouched({ to: href, from: pathname })),
    onPointerCancel: () => setTouched(null),
    onPointerUp: () => void window.setTimeout(() => setTouched((t) => (t?.to === href ? null : t)), LET_GO_MS),
    onPointerLeave: () => void window.setTimeout(() => setTouched((t) => (t?.to === href ? null : t)), LET_GO_MS),
  });
  // null / undefined — память ещё не прочитана (первый кадр при обновлении): точку и минуты тогда показывает CSS по
  // атрибутам скрипта первого кадра (lib/app-prepaint.ts), а не прячет до ответа памяти
  const [worldUnseen, setWorldUnseen] = useState<boolean | null>(null);

  // К-Д · Активная сессия видна с любого экрана: бейдж оставшихся минут
  // на табе «Фокус» (паттерн активного звонка iOS). Ощущение контроля:
  // ушёл на Мир — сессия не «исчезла».
  const [session, setSession] = useState<SessionBadge | null | undefined>(undefined);
  useEffect(() => {
    const tick = async () => setSession(sessionBadge(await getActiveSession()));
    tick();
    const id = window.setInterval(tick, 20000);
    return () => window.clearInterval(id);
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith("/app/world")) {
      setWorldUnseen(false);
      return;
    }
    getUnseenWorldCount().then((n) => setWorldUnseen(n > 0));
  }, [pathname]);

  // Флаг иммерсивного режима ставит только Фокус (и знакомство перед переходом в него); на любом другом экране он
  // устаревший — снимаем до отрисовки, чтобы меню не пропало навсегда после сорванного перехода
  useLayoutEffect(() => {
    if (!pathname.startsWith("/app/session")) delete document.body.dataset.focusImmersive;
  }, [pathname]);

  // Знакомство — один путь без боковых выходов: меню нет уже в HTML. Раньше его прятал эффект знакомства после
  // первой отрисовки, и «Дом/Фокус/Мир» мелькали внизу при каждом входе с лендинга (02.11).
  if (pathname.startsWith("/app/start")) return null;

  return (
    <nav
      aria-label="Основная навигация"
      className="glass-nav fixed inset-x-0 bottom-0 z-50 border-t border-white/10 pb-[var(--sab)]"
    >
      <div className="mx-auto flex max-w-md items-center py-2 pr-3">
        <div className="flex flex-1 items-center justify-around">
        {tabs.map((tab) => {
          // чат переехал с Дома на /app/chat и открывается с Дома — Дом остаётся подсвеченным
          const on = (path: string) =>
            tab.exact ? path === tab.href || (tab.href === "/app" && (path === "/app/chat" || path.startsWith("/app/stuck"))) : path.startsWith(tab.href);
          const active = on(lit);
          const Icon = tab.icon;
          const showBadge = tab.href === "/app/world" && worldUnseen === true && !active;
          const preBadge = tab.href === "/app/world" && worldUnseen === null && !active;
          // идёт сессия, а человек на другом экране — минуты на вкладке «Фокус», на паузе — значок паузы, время вышло и
          // кот ждёт ответа — точка (№6)
          const timer = tab.href === "/app/session" && !active ? session : null;
          const preTimer = timer === undefined;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              {...tap(tab.href)}
              aria-current={on(pathname) ? "page" : undefined}
              className={`press relative flex flex-col items-center gap-1 rounded-2xl px-6 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {/* Подсветка активного таба — сразу на новом месте, в том же кадре, что и цвет подписи. Раньше она перетекала
                  пружиной (motion/react): на слабом телефоне кадры, где «Дом» уже горит, а подсветка ещё под «Миром»,
                  читались как две выбранные вкладки (16.11, покадровая съёмка владельцу) */}
              {active && <span className={NAV_PILL_CLASS} style={NAV_PILL_STYLE} aria-hidden="true" />}
              <span className="relative">
                <Icon
                  className="size-5"
                  strokeWidth={active ? 2.4 : 2}
                  aria-hidden="true"
                />
                {(showBadge || preBadge) && (
                  <span
                    data-pre-badge={preBadge ? "" : undefined}
                    className="absolute -right-1 -top-1 size-2 animate-pulse rounded-full bg-reward shadow-[0_0_6px_oklch(0.8_0.16_85/0.8)] motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                )}
                {timer !== null && (
                  <span
                    data-pre-timer={preTimer ? "" : undefined}
                    data-timer={timer?.kind}
                    className="absolute -right-3.5 -top-1.5 rounded-full bg-primary px-1 text-[9px] font-bold leading-4 text-primary-foreground"
                    aria-hidden="true"
                  >
                    {timer?.kind === "left" ? `${timer.minutes}м` : null}
                  </span>
                )}
              </span>
              <span className="relative">{tab.label}</span>
              {showBadge && <span className="sr-only">— есть новое</span>}
              {timer && (
                <span className="sr-only">
                  {timer.kind === "left" ? `— идёт сессия, осталось ${timer.minutes} мин` : timer.kind === "pause" ? "— сессия на паузе" : "— время вышло, кот ждёт ответа"}
                </span>
              )}
            </Link>
          );
        })}
        </div>
        {/* «Дела» — круглая кнопка-записка справа (бумажный цвет записок Дома: дела — это список на бумажке). Не цвет
            главной кнопки: на Доме лаймовая «Разломать на шаг» должна оставаться самой заметной. Без подписи, как у
            источника; название — для экранного диктора и в подсказке */}
        <Link
          href="/app/deals"
          aria-label="Дела"
          title="Дела"
          {...tap("/app/deals")}
          aria-current={pathname.startsWith("/app/deals") ? "page" : undefined}
          onTouchStart={() => {}}
          className="deals-orb press grid size-[52px] shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          data-active={lit.startsWith("/app/deals") ? "" : undefined}
        >
          <ListChecks className="size-6" strokeWidth={2.3} aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}
