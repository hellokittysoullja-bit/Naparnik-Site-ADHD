"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { HOLD_ROUTES } from "@/lib/first-frame";
import { useShownPath } from "@/components/tabs";
import { useReducedMotion } from "@/lib/reduced-motion";
import { getFinds, getStarts, markHome } from "@/lib/memory";
import { LANDMARK_COUNT } from "@/lib/island-elements";
import { Aurora } from "@/components/aurora";
import { LivePiece } from "@/components/live-piece";
import { RIDGE_TINT, landmarkAnchors, landmarkNodes, landmarkParts, type Box } from "@/lib/island-sprites";
import { RIDGE, moonPhase, phaseForHour, type SkyPhase } from "@/lib/sky";

/**
 * Тихий ночной фон приложения — континуитет со сценой лендинга без её драмы.
 *
 * /app открывают десятки раз в день, поэтому сцена подчинена трём правилам,
 * которые разрешают противоречие «живое vs. не отвлекающее»:
 *
 *  1) ДИЕГЕТИЧНОСТЬ — двигается только то, что двигалось бы в реальном мире
 *     (небо, дыхание существа). Ни одна UI-поверхность не пульсирует.
 *  2) МЕДЛЕННОСТЬ — 7–23с. Habituation выжигает быстрый цикл, а не движение
 *     как таковое; на этих периодах глаз не ловит «анимацию».
 *  3) КОНТИНГЕНТНОСТЬ — самое заметное движение (сияние) появляется только
 *     как ответ на заработанное событие, а не по таймеру. Награда не
 *     приедается, потому что она заслужена.
 *
 * Рендерится один раз в app/app/layout.tsx (fixed, вне потока документа) и
 * живёт через все переходы Дом/Фокус/Мир без перемонтирования.
 *
 * БЕЗ отрицательного z-index (сознательно): и <html>, и <body> здесь несут
 * собственный явный bg-background. В этой связке z-index < 0 на fixed-элементе
 * прячет его под фон корневого элемента — эмпирически подтверждено. Порядок в
 * DOM (этот блок рендерится ПЕРВЫМ) при z-index: auto даёт тот же результат.
 */

const STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6, 14, 1.5, 0.32],
  [9, 78, 1.5, 0.26],
  [15, 42, 1.5, 0.22],
  [23, 88, 2, 0.3],
  [31, 20, 1.5, 0.2],
  [38, 64, 1.5, 0.26],
  [46, 8, 1.5, 0.18],
  [54, 92, 2, 0.24],
  [62, 34, 1.5, 0.18],
  [70, 72, 1.5, 0.24],
  [79, 16, 1.5, 0.16],
  [87, 56, 1.5, 0.2],
];



/**
 * НЕБО ПО ЧАСУ СУТОК.
 *
 * Сцена уже читала прогресс (луна за 10-й старт, сияние за редкую находку),
 * но не читала время: в 4 утра и в 2 дня фон был буквально одним и тем же
 * градиентом. Для продукта, у которого ночь — отдельная продуктовая ветка со
 * своим текстом и инвертированным целевым действием, это было расхождение
 * каналов: реплика говорила «сейчас 4:14, ночь не время начинать», а сцена
 * за ней показывала ровно то же самое, что в полдень.
 *
 * КРИТИЧНО: светлота всех нижних стопов держится в коридоре 0.152–0.172 —
 * там же, где живёт --background (0.17). Продукт dark-first, и все замеренные
 * контрасты (muted-foreground = 6.63:1 и т.д.) посчитаны против этого
 * коридора. Поэтому «день» отличается от «ночи» НЕ яркостью, а оттенком и
 * насыщенностью: холодная бирюза днём против глубокого индиго ночью, тёплая
 * кромка на рассвете и в сумерках. Сцена честно меняется в течение суток, но
 * ни один текст не теряет контраст ни в один час — вариация уходит в
 * hue/chroma, а не в lightness.
 */
const SKY: Record<
  SkyPhase,
  { top: string; mid: string; bottom: string; stars: number; hearth: number }
> = {
  night: {
    top: "oklch(0.2 0.035 268)",
    mid: "oklch(0.168 0.018 205)",
    bottom: "oklch(0.152 0.009 145)",
    stars: 1,
    hearth: 1,
  },
  dawn: {
    top: "oklch(0.215 0.032 278)",
    mid: "oklch(0.203 0.042 42)",
    bottom: "oklch(0.168 0.018 62)",
    stars: 0.22,
    hearth: 0.72,
  },
  day: {
    top: "oklch(0.232 0.028 218)",
    mid: "oklch(0.206 0.02 176)",
    bottom: "oklch(0.172 0.011 142)",
    stars: 0,
    hearth: 0.48,
  },
  dusk: {
    top: "oklch(0.198 0.036 288)",
    mid: "oklch(0.2 0.046 32)",
    bottom: "oklch(0.163 0.019 88)",
    stars: 0.5,
    hearth: 1,
  },
};

const PHASES: SkyPhase[] = ["night", "dawn", "day", "dusk"];

/*
 * ПЕРВЫЙ КАДР ПРИ ОБНОВЛЕНИИ (16.11). До монтирования фон не знает ни часа, ни памяти — раньше рисовал ночь без
 * ориентиров, а потом днём перетекал в день и «выращивал» гряду, луну и сияние на глазах. Теперь час и память читает
 * скрипт первого кадра (lib/app-prepaint.ts) и ставит атрибуты на <html>; эти правила показывают по ним то же, что
 * фон нарисует после монтирования. Действуют только с [data-pre] (до монтирования), значения — из тех же SKY и RIDGE.
 */
const PRE = "[data-app-backdrop][data-pre]";
const PREPAINT_CSS = [
  ...PHASES.flatMap((p) => [
    `html[data-sky="${p}"] ${PRE} [data-sky-layer]{opacity:0!important}`,
    `html[data-sky="${p}"] ${PRE} [data-sky-layer="${p}"]{opacity:1!important}`,
    `html[data-sky="${p}"] ${PRE} :is([data-stars],[data-moon-svg]){opacity:${SKY[p].stars}!important}`,
    `html[data-sky="${p}"] ${PRE} [data-hearth]{opacity:${SKY[p].hearth}!important}`,
  ]),
  `html:not([data-lm]) ${PRE} [data-lm-svg],html[data-lm="0"] ${PRE} [data-lm-svg]{display:none}`,
  ...Array.from({ length: RIDGE.length }, (_, c) =>
    `html[data-lm="${c}"] ${PRE} :is(${Array.from({ length: RIDGE.length - c }, (_, k) => `[data-lm-i="${c + k}"]`).join(",")}){display:none}`,
  ),
  `html:is(:not([data-lm]),[data-lm="0"],[data-lm="1"],[data-lm="2"],[data-lm="3"]) ${PRE} [data-lm-smoke]{display:none}`,
  `@media (prefers-reduced-motion: reduce){${PRE} [data-lm-smoke]{display:none}}`,
  `html:not([data-moon]) ${PRE} [data-moon-svg]{display:none}`,
  `${PRE} [data-moon-shade]{transform:translateX(calc(var(--moon-dx, 0) * 1px))}`,
  `html:not([data-aurora]) ${PRE} [data-aurora-layer]{display:none}`,
].join("");


/** экраны, где общий фон с грядой виден (на остальных — своя сцена) */
const RIDGE_ROUTES = ["/app/world", "/app/deals", "/app/stuck"];

export function AppBackdrop() {
  const [hasAurora, setHasAurora] = useState(false);
  const [hasMoon, setHasMoon] = useState(false);
  // Фазу считаем в состоянии, а не при рендере: Date.now() на сервере и на
  // клиенте различаются → hydration mismatch. Тот же паттерн React #418,
  // что уже поймали в маскоте на prefers-reduced-motion.
  const [phase, setPhase] = useState<number | null>(null);
  // Час и число ориентиров — тоже только после монтирования, по той же
  // причине, что и фаза луны выше: страницы /app статически пререндерены, час
  // сборки почти никогда не совпадает с часом визита. До гидратации показываем
  // «ночь» (совпадает с серверным HTML), после — настоящую фазу; переход не
  // мигает, потому что слои неба меняются кроссфейдом по opacity.
  const [hour, setHour] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [landmarks, setLandmarks] = useState(0);
  // #2 · Ориентир, выросший за только что законченную сессию, ждёт своего
  // первого показа на Доме, а не проигрывает прорастание где придётся
  // (сцена одна на все три экрана и не перемонтируется между ними).
  const [pendingGrowth, setPendingGrowth] = useState<number | null>(null);
  const [grownIndex, setGrownIndex] = useState<number | null>(null);
  const pathname = useShownPath();
  // ушли с экрана, который скрывал страницу до готовности (знакомство уводит вернувшегося домой и т. п.), — запрет снят
  useLayoutEffect(() => {
    if (!(HOLD_ROUTES as readonly string[]).includes(pathname)) (window as unknown as { __nfReady?: () => void }).__nfReady?.();
  }, [pathname]);
  const reduceMotion = useReducedMotion();

  // #ЖИВОЙ МИР · Падающая звезда и светлячок — редкие, диегетичные события
  // ночного неба. Не декорация на таймере, а РЕДКИЕ случайные явления
  // (минуты между появлениями, каждое живёт секунды) — та же логика
  // контингентности, что у сияния/очага: заметное движение должно быть
  // редким, чтобы не приесться, но здесь источник редкости — вероятность,
  // не заработанное событие (мир живёт сам по себе, не только в ответ на
  // пользователя). Одно явление за раз, никогда оба разом.
  const [shootingStar, setShootingStar] = useState<{ id: number; top: number; left: number } | null>(null);
  const [firefly, setFirefly] = useState<{ id: number; top: number; left: number } | null>(null);

  useEffect(() => {
    let alive = true;

    const readMemory = () => {
      void Promise.all([getFinds(), getStarts()]).then(([finds, starts]) => {
        if (!alive) return;
        // каждый визит в /app продлевает метку «уже свой» (и ставит её тем, кто пришёл до её появления)
        markHome(starts.length > 0);
        setHasAurora(finds.some((f) => f.key === "aurora"));
        setHasMoon(starts.length >= LANDMARK_COUNT);
        const count = Math.min(starts.length, RIDGE.length);
        setLandmarks(count);
        // Сколько ориентиров человек уже видел на горизонте — сравнение с
        // count ловит рост между визитами. Не пишем сюда сами: запись
        // "видел" происходит только когда прорастание реально показано
        // (см. эффект на pathname ниже), иначе гонка с несколькими вкладками
        // могла бы съесть анимацию до того, как человек попал на Дом.
        let seen = 0;
        try {
          seen = Number(window.localStorage.getItem("naparnik:ridgeSeen")) || 0;
        } catch {
          /* приватный режим */
        }
        if (count > seen) setPendingGrowth(count - 1);
        // луна за час сдвигается на тысячную: без округления каждая запись в память перерисовывала весь фон (31.12)
        setPhase(Math.round(moonPhase(new Date()) * 1000) / 1000);
        // «смонтирован» — вместе с памятью, одним обновлением: если час и признак ставить раньше, был кадр, где фон уже
        // не первый (правила первого кадра сняты), а ориентиры ещё 0 — гряда пропадала и возвращалась (16.11)
        setHour(new Date().getHours());
        setMounted(true);
      });
    };
    readMemory();

    // Час пересчитываем раз в 5 минут: сессия фокуса легко переживает смену
    // фазы, и небо обязано догнать реальность без перезагрузки страницы.
    const tick = window.setInterval(() => setHour(new Date().getHours()), 300_000);
    // Сцена живёт в layout и НЕ перемонтируется при переходах Дом/Фокус/Мир —
    // без явного сигнала гряда показывала бы вчерашний остров до перезагрузки.
    // lib/memory шлёт это событие на каждую запись.
    // Записи бывают частые (сессия, переписка), а фону нужны только старты и находки: чужие ключи не перечитываем. Событие без
    // ключа — «память изменилась вся» (другая вкладка, возврат копии).
    const onWrite = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string } | null>).detail?.key;
      if (!key || key === "naparnik:starts" || key === "naparnik:finds") readMemory();
    };
    window.addEventListener("naparnik:memory", onWrite);
    document.addEventListener("visibilitychange", readMemory);
    return () => {
      alive = false;
      window.clearInterval(tick);
      window.removeEventListener("naparnik:memory", onWrite);
      document.removeEventListener("visibilitychange", readMemory);
    };
  }, []);

  // #2 · Прорастание играет один раз — в момент, когда человек реально
  // видит горизонт: на экране, где этот фон есть. На Доме, в Фокусе и (с 19.11) в
  // переписке своя ночная сцена, а этот фон скрыт — там рост ушёл бы в невидимое
  // и сгорел (проверка 13.11). Как только показали — фиксируем «видел».
  useEffect(() => {
    if (!RIDGE_ROUTES.includes(pathname) || pendingGrowth === null) return;
    setGrownIndex(pendingGrowth);
    try {
      window.localStorage.setItem("naparnik:ridgeSeen", String(pendingGrowth + 1));
    } catch {
      /* приватный режим */
    }
    setPendingGrowth(null);
  }, [pathname, pendingGrowth]);

  const skyPhase: SkyPhase = mounted ? phaseForHour(hour) : "night";
  const sky = SKY[skyPhase];
  const isDark = skyPhase === "night" || skyPhase === "dusk";

  // Фаза неба — и на <html>: по ней берёт цвет рамка острова (globals.css). Ставит её скрипт первого кадра, но он работает
  // один раз: час сменился на открытом экране или в /app пришли с лендинга — обновляем здесь
  useLayoutEffect(() => {
    if (mounted) document.documentElement.dataset.sky = skyPhase;
  }, [mounted, skyPhase]);

  useEffect(() => {
    if (reduceMotion || !isDark) {
      setShootingStar(null);
      setFirefly(null);
      return;
    }
    let starTimer: number;
    let starClear: number;
    let fireflyTimer: number;
    let fireflyClear: number;

    // Интервалы намеренно случайные и длинные (минуты, не секунды): редкость
    // — это и есть эффект. Частое явление читалось бы как декоративный тик,
    // не как «мир живёт сам по себе».
    const scheduleStar = () => {
      const delay = 70_000 + Math.random() * 160_000; // ~1.2–3.8 мин
      starTimer = window.setTimeout(() => {
        setShootingStar({
          id: Date.now(),
          top: 5 + Math.random() * 16,
          left: 8 + Math.random() * 48,
        });
        starClear = window.setTimeout(() => setShootingStar(null), 1300);
        scheduleStar();
      }, delay);
    };
    const scheduleFirefly = () => {
      const delay = 45_000 + Math.random() * 110_000; // ~45с–2.5 мин
      fireflyTimer = window.setTimeout(() => {
        setFirefly({
          id: Date.now(),
          top: 60 + Math.random() * 9,
          left: 12 + Math.random() * 62,
        });
        fireflyClear = window.setTimeout(() => setFirefly(null), 5400);
        scheduleFirefly();
      }, delay);
    };
    scheduleStar();
    scheduleFirefly();
    return () => {
      window.clearTimeout(starTimer);
      window.clearTimeout(starClear);
      window.clearTimeout(fireflyTimer);
      window.clearTimeout(fireflyClear);
    };
  }, [reduceMotion, isDark]);

  /*
   * Освещённая доля диска и сторона освещения. Растущая луна (phase < 0.5)
   * освещена справа, убывающая — слева. Рисуем маской: тёмный круг
   * съезжает по диску — та же механика, что видит глаз в небе.
   */
  const lit = phase === null ? 0 : 1 - Math.abs(phase * 2 - 1); // 0..1
  const waxing = phase !== null && phase < 0.5;
  // гряда: до чтения памяти — все места (лишние прячет PREPAINT_CSS), после — заработанные
  const ridge = mounted ? landmarks > 0 : true;
  const ridgeCount = mounted ? landmarks : RIDGE.length;
  const smoke = mounted ? landmarks > 3 && !reduceMotion : true;
  const maskShift = phase === null ? 0 : (waxing ? -1 : 1) * (1 - lit) * 1.9;

  return (
    <div
      aria-hidden="true"
      data-app-backdrop=""
      data-pre={mounted ? undefined : ""}
      className="pointer-events-none fixed inset-0 overflow-hidden"
    >
      {/* На Доме фон скрыт (своя ночная сцена, body[data-home-camp]), а его HTML стоял в документе раньше Дома: ~16 КБ,
          которые браузер разбирал до первого кадра Дома. На слабом телефоне он успевал нарисовать кадр, где есть только
          этот фон, а Дома ещё нет (16.11, покадровая съёмка обновления). Поэтому при загрузке Дома содержимое фона в HTML
          не приходит; оно собирается после монтирования (скрытым, как и было) и готово к переходу на другой экран */}
      {(pathname !== "/app" || mounted) && (
      <>
      {/* первый кадр при обновлении — по часу и памяти из скрипта (PREPAINT_CSS выше); одинаков на сервере и клиенте */}
      <style>{PREPAINT_CSS}</style>
      {/* НЕБО. Четыре слоя стоят всегда, видимость решает opacity: градиенты
          браузер между кадрами не интерполирует, а кроссфейд по opacity
          интерполирует идеально и считает на композиторе, без перерисовки
          страницы. Час меняется — сцена перетекает, а не переключается. */}
      {PHASES.map((p) => (
        <div
          key={p}
          data-sky-layer={p}
          className="absolute inset-0 transition-opacity duration-[1200ms] ease-out motion-reduce:transition-none"
          style={{
            opacity: p === skyPhase ? 1 : 0,
            background: `linear-gradient(to bottom, ${SKY[p].top} 0%, ${SKY[p].mid} 42%, ${SKY[p].bottom} 100%)`,
          }}
        />
      ))}
      {/* Кинематографичная виньетка: на телефоне края почти не тронуты, на
          широком десктопе зона за колонкой контента уходит в тень — пустота
          по бокам читается как намеренное «letterbox». */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 82% 82% at 50% 42%, transparent 52%, oklch(0.12 0.006 130 / 0.55) 100%)",
        }}
      />
      {/* Дальнее эхо очага — едва тёплое пятно вверху, не движется. */}
      <div
        className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/3 rounded-full opacity-80 blur-3xl"
        style={{
          width: "clamp(18rem, 34vw, 40rem)",
          height: "clamp(18rem, 34vw, 40rem)",
          background:
            "radial-gradient(ellipse at center, oklch(0.72 0.17 55 / 0.08) 0%, transparent 65%)",
        }}
      />

      {/* Зерно: последний штрих плоского фона — разница между «плоско» и
          «дорого» физически в нём. Турбулентность вместо PNG. */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='90' height='90'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
          backgroundRepeat: "repeat",
          opacity: 0.035,
          mixBlendMode: "overlay",
        }}
      />
      {/* ЗВЁЗДЫ гаснут к рассвету и зажигаются к сумеркам — час суток
          читается с одного взгляда, до всякого текста. */}
      <div
        data-stars=""
        className="absolute inset-0 transition-opacity duration-[1200ms] motion-reduce:transition-none"
        style={{ opacity: sky.stars }}
      >
        {STARS.map(([top, left, size, alpha], i) => (
          <span
            key={i}
            className="absolute rounded-full"
            style={{
              top: `${top}%`,
              left: `${left}%`,
              width: `clamp(${size * 1}px, ${size * 0.14}vw, ${size * 1.9}px)`,
              height: `clamp(${size * 1}px, ${size * 0.14}vw, ${size * 1.9}px)`,
              backgroundColor: `oklch(0.92 0.01 210 / ${alpha})`,
            }}
          />
        ))}
      </div>

      {/* ЗЕМЛЯ. Без неё чат висел в чёрной пустоте. Два холма-силуэта дают
          сцене пол, а разговору — место действия: ночной остров, не void.
          h-[38vh]: док ввода + таб-бар перекрывают нижние ~130px — при 22vh
          от холмов оставалась полоска в 18px.

          ТРИ СЛОЯ ГЛУБИНЫ, не два. Дальний холм, НА нём заработанные
          ориентиры, и только потом ближний холм поверх их оснований. Порядок в
          DOM здесь и есть перспектива: ближний холм честно перекрывает
          подножия дальних построек, поэтому остров читается уходящим вдаль, а
          не наклейками поверх фона. */}
      <svg
        className="absolute inset-x-0 bottom-0 h-[38vh] w-full"
        viewBox="0 0 100 30"
        preserveAspectRatio="none"
      >
        <path
          d="M0 16 Q 18 9 36 13 T 70 12 Q 86 10 100 14 L 100 30 L 0 30 Z"
          fill="oklch(0.21 0.025 140)"
        />
      </svg>

      {/* ТВОЙ ОСТРОВ НА ГОРИЗОНТЕ. Награда за старты жила только на вкладке
          «Мир»: чтобы увидеть выросшее, надо было специально пойти смотреть.
          Теперь каждый заработанный ориентир стоит силуэтом на гряде ЗА
          разговором — доказательство прогресса попадает в поле зрения на
          самом частом экране продукта, без единого лишнего тапа и без цифры
          «3 из 10», которая говорит уму, но не глазу. Пустой горизонт у
          новичка — тоже честное состояние: то самое «до», на фоне которого
          первый росток будет виден.

          Размер — как у рисунка 400×80, вписанного в полосу 104vw × 13vh по
          нижнему краю (RIDGE_BOX): ориентиры не растягиваются вместе с
          холмами, а 4% запаса по ширине не дают срезать крайние.

          Те же рисунки, что на карте «Мира», но притушены до силуэтов — массы
          на фоне неба, а не яркие иконки, спорящие за внимание с текстом.
          Краски подменены (RIDGE_TINT), а не CSS-фильтром. Живое — кроны,
          пламя, фонарь, дым — стоит отдельно, ниже (Ridge, часть "live"). */}
      {/* до монтирования стоят все места гряды, лишние скрыты по числу стартов из скрипта первого кадра; после — ровно
          landmarks тех же узлов (ключи совпадают — ничего не пересоздаётся, качание деревьев не сбивается) */}
      {ridge && <Ridge part="still" count={ridgeCount} grownIndex={grownIndex} smoke={smoke} />}

      {/* ─── Всё, что ниже, движется. Выше — неподвижная картинка: браузер рисует её один раз. Порядок важен для скорости:
          движок Safari каждому слою, стоящему ПОСЛЕ движущегося, заводит свою картинку размером с этот слой (31.12) ─── */}
      {(mounted ? hasAurora : true) && <Aurora />}

      {/* ЖИВОЙ МИР · падающая звезда — редкое явление ночного неба, не тик
          таймера (см. планирование выше). Одна на раз, короткая (1.3с),
          и полностью пропадает без следа — реальная падающая звезда не
          оставляет ничего после себя. */}
      {shootingStar && (
        <span
          key={shootingStar.id}
          aria-hidden="true"
          className="shooting-star absolute"
          style={{ top: `${shootingStar.top}%`, left: `${shootingStar.left}%` }}
        />
      )}

      {/* ЖИВОЙ МИР · светлячок у гряды — тёплая (тот же оттенок 55, что очаг)
          редкая искра над травой, не над репликами. Живёт секунды, дрейфует,
          гаснет — не зовёт внимание, только даёт сцене дышать. */}
      {firefly && (
        <span
          key={firefly.id}
          aria-hidden="true"
          className="firefly absolute rounded-full"
          style={{ top: `${firefly.top}%`, left: `${firefly.left}%` }}
        />
      )}

      {/* #20 · ЛУНА — 10-я награда, дальше живёт по реальному календарю.
          В новолуние (lit < 0.06) не рисуем вовсе: пустое небо в новолуние —
          это и есть достоверность, а не потерянный элемент.

          opacity: sky.stars — раньше луна показывалась с полным гало в ЛЮБОЙ
          час, потому что писалась ещё для целиком статичного неба: тогда
          «всегда видна» было единственно верным выбором, час суток попросту
          не существовал. Час суток теперь существует (см. фазы неба выше),
          и не увязать луну с ним значило бы держать на полуденном небе
          светящийся диск — новый шов между двумя механиками, которого не
          было ни в одной из них по отдельности. sky.stars уже кодирует ровно
          нужную величину («насколько сейчас темно для неба») — не считать
          её заново, а разделить с тем же сигналом, что гасит звёзды. */}
      {(mounted ? hasMoon && phase !== null && lit > 0.06 : true) && (
        // moon-drift: луна не висит гвоздём — за 4 минуты едва заметно
        // смещается на несколько пикселей, как небесное тело в реальном
        // движении. Цикл настолько медленный, что глаз не ловит «анимацию»,
        // только ощущение, что небо живое, если засечь его дольше минуты.
        <svg
          data-moon-svg=""
          className="moon-drift absolute right-[14%] top-[11%] h-auto w-[clamp(2.6rem,7vw,4rem)] transition-opacity duration-[1200ms] motion-reduce:transition-none"
          viewBox="0 0 20 20"
          style={{ opacity: sky.stars }}
        >
          <defs>
            <mask id="moon-mask">
              <rect x="0" y="0" width="20" height="20" fill="black" />
              <circle cx="10" cy="10" r="6" fill="white" />
              {/* Тёмный круг съезжает по диску: положение задаёт и фазу,
                  и сторону освещения — одна цифра вместо восьми картинок. */}
              {/* до монтирования фазу ставит скрипт первого кадра (--moon-dx, сдвиг в единицах рисунка) */}
              <circle
                data-moon-shade=""
                cx={mounted ? 10 + maskShift * 6 : 10}
                cy="10"
                r="6"
                fill="black"
              />
            </mask>
          </defs>
          {/* Гало — свет вокруг диска, а не свечение UI-элемента */}
          <circle
            cx="10"
            cy="10"
            r="9"
            fill="oklch(0.92 0.03 210 / 0.05)"
            style={{ filter: "blur(1.2px)" }}
          />
          <g mask="url(#moon-mask)">
            <circle cx="10" cy="10" r="6" fill="oklch(0.93 0.02 205 / 0.5)" />
          </g>
        </svg>
      )}

      {ridge && <Ridge part="live" count={ridgeCount} grownIndex={grownIndex} smoke={smoke} />}

      {/* Низ сцены — одной картинкой (will-change): ближний холм и размытый очаг не движутся, но стоят поверх живой гряды.
          Без общего слоя размытие очага пересчитывалось бы на каждом кадре */}
      <div className="absolute inset-x-0 bottom-0 h-[max(38vh,32rem)] overflow-hidden will-change-transform">
        {/* Ближний холм — поверх ориентиров: их подножия уходят за него. */}
        <svg
          className="absolute inset-x-0 bottom-0 h-[38vh] w-full"
          viewBox="0 0 100 30"
          preserveAspectRatio="none"
        >
          <path
            d="M0 22 Q 25 16 50 19 T 100 18 L 100 30 L 0 30 Z"
            fill="oklch(0.185 0.02 138)"
          />
        </svg>

        {/* ОЧАГ. Центр поднят на 150px от низа — над перекрывающими панелями:
            тёплый свет реально виден за нижними пузырями ленты. «Сидим рядом у
            огня»: это же свечение объясняет тёплую подсветку .chat-bubble-cat.
            Днём приглушается (hearth 0.48): костёр в полдень — не то, что
            двигает сцену, в этот час работает небо.
            .app-hearth разгорается, когда напарник печатает или только что
            ответил (body[data-companion-speaking]) — принцип контингентности,
            на котором стоит вся сцена, доведённый до её главного источника
            света: самое заметное движение фона привязано к событию, а не к
            таймеру, и потому не приедается. */}
        <div
          data-hearth=""
          className="app-hearth absolute bottom-[150px] left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full blur-3xl transition-opacity duration-[1200ms] motion-reduce:transition-none"
          style={{
            width: "clamp(20rem, 60vw, 36rem)",
            height: "clamp(12rem, 32vw, 19rem)",
            opacity: sky.hearth,
            background:
              "radial-gradient(ellipse at center, oklch(0.72 0.17 55 / 0.2) 0%, oklch(0.72 0.17 55 / 0.07) 45%, transparent 70%)",
          }}
        />
      </div>

      {/* #19 · СУЩЕСТВО У КОСТРА. Раньше напарник существовал только как
          аватар в шапке — «интерфейсный элемент». Теперь он физически сидит
          в сцене, спиной, чуть левее очага: тот, с кем ты рядом смотришь на
          огонь. Силуэт, без черт лица — домысленное присутствие сильнее
          прорисованного, и это не второй «персонаж» в конкуренции с маскотом.
          Дышит только грудная клетка (7s).
          Позиция и плотность выверены в браузере: на 168px композер срезал
          силуэт до одних ушей, на 124px — накрывал целиком. На 214px фигура
          читается, но лента скроллит текст мимо неё — столкновения с
          репликами неизбежны на узком экране. Поэтому opacity-50: существо
          обязано проигрывать тексту. Оно атмосфера, а не объект поверх
          контента — на полной плотности почти чёрный силуэт читался
          «дыркой» рядом со временем реплики. */}
      {/* Три слоя одного рисунка (ореол, дышащий корпус, хвост) в одной обёртке: дышит отдельный <svg>, а не <g> внутри
          общего — анимацию узла внутри SVG браузер считает и перерисовывает на процессоре каждый кадр (на Мире и в
          Фокусе ~16 % процессора в покое при CPU ×6), а целый <svg> видеокарта двигает сама. opacity-50 — на обёртке, как
          было на общем <svg>: слои складываются в одну картинку и только потом становятся полупрозрачными (14.11). */}
      <div className="absolute bottom-[214px] left-[5%] w-[clamp(2.2rem,6vw,2.9rem)] opacity-50">
        <svg className="block h-auto w-full" viewBox="0 0 40 44" aria-hidden="true">
          {/* Ореол от очага: край силуэта, обращённый к огню, ловит тепло */}
          <ellipse
            cx="26"
            cy="30"
            rx="13"
            ry="16"
            fill="oklch(0.72 0.17 55 / 0.07)"
            style={{ filter: "blur(3px)" }}
          />
        </svg>
        <svg className="creature-breathe absolute inset-0 h-full w-full" viewBox="0 0 40 44" aria-hidden="true">
          {/* Корпус сидящей фигуры — каплевидный, чуть наклонён к огню */}
          <path
            d="M20 43 C 9 43 7 33 9.5 25 C 11.5 18.5 15 16 20 16 C 25 16 28.5 18.5 30.5 25 C 33 33 31 43 20 43 Z"
            fill="oklch(0.145 0.015 145)"
          />
          {/* Голова */}
          <circle cx="20" cy="11" r="7.2" fill="oklch(0.145 0.015 145)" />
          {/* Ушки — узнаваемая силуэтная примета кота */}
          <path d="M14.4 6.2 L 13.2 0.6 L 18.2 4.2 Z" fill="oklch(0.145 0.015 145)" />
          <path d="M25.6 6.2 L 26.8 0.6 L 21.8 4.2 Z" fill="oklch(0.145 0.015 145)" />
          {/* Контровой свет по кромке со стороны огня — читается объём */}
          <path
            d="M30.5 25 C 33 33 31 43 20 43 C 27 41.5 29.5 33.5 27.6 26 Z"
            fill="oklch(0.72 0.17 55 / 0.3)"
          />
          <path
            d="M20 3.8 A 7.2 7.2 0 0 1 27.2 11 A 7.2 7.2 0 0 1 25.4 15.6 C 26.6 13.2 26.4 8 23.4 5.4 Z"
            fill="oklch(0.72 0.17 55 / 0.26)"
          />
        </svg>
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 40 44" aria-hidden="true">
          {/* Хвост обёрнут вокруг — не дышит вместе с корпусом, он лежит */}
          <path
            d="M11 41.5 C 4.5 41 2.5 36.5 5.5 33.5"
            stroke="oklch(0.145 0.015 145)"
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </div>
      </>
      )}
    </div>
  );
}

/** Полоса гряды: рисунок 400×80, вписанный в 104vw × 13vh по нижнему краю и по центру */
const RIDGE_VIEW: Box = [0, 0, 400, 80];
const RIDGE_BOX = "absolute bottom-[16vh] left-1/2 aspect-[5] w-[min(104vw,65vh)] -translate-x-1/2";
/** труба домика на полосе гряды; три завитка дыма: радиус и задержка */
const CHIMNEY = { x: 266, y: 25 };
const SMOKE = [[2.1, 0], [1.7, 2], [1.3, 4]] as const;

/** Ориентиры на горизонте: `still` — неподвижные рисунки одним SVG, `live` — качающееся и горящее, каждое своим слоем */
function Ridge({ part, count, grownIndex, smoke }: { part: "still" | "live"; count: number; grownIndex: number | null; smoke: boolean }) {
  // новый ориентир прорастает целиком, вместе со своими живыми деталями; вырос — встаёт как все
  const [grown, setGrown] = useState<number | null>(null);
  const growing = grownIndex !== null && grownIndex < count && grown !== grownIndex ? grownIndex : -1;
  const place = (i: number) => {
    const p = RIDGE[i], a = landmarkAnchors[i];
    return `translate(${p.x} ${p.y}) scale(${p.s}) translate(${-a.x} ${-a.y})`;
  };
  if (part === "still")
    return (
      <svg data-lm-svg="" className={RIDGE_BOX} viewBox="0 0 400 80" style={RIDGE_TINT}>
        {Array.from({ length: count }, (_, i) =>
          landmarkParts[i].still && i !== growing ? (
            <g key={i} data-lm-i={i} transform={place(i)}>
              {landmarkParts[i].still}
            </g>
          ) : null,
        )}
      </svg>
    );
  return (
    <div data-lm-svg="" className={RIDGE_BOX} style={RIDGE_TINT}>
      {Array.from({ length: count }, (_, i) =>
        i === growing
          ? null
          : landmarkParts[i].live.map((piece) => {
              const p = RIDGE[i], a = landmarkAnchors[i], [x, y, w, h] = piece.box;
              return <LivePiece key={piece.key} data-lm-i={i} part={piece} view={RIDGE_VIEW} at={[p.x + p.s * (x - a.x), p.y + p.s * (y - a.y), p.s * w, p.s * h]} />;
            }),
      )}
      {growing >= 0 && (
        // island-grow анимирует CSS transform: на одном узле с SVG-атрибутом transform (место на гряде) браузер отдаёт
        // приоритет анимации и молча теряет translate — отсюда два вложенных <g>
        <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 400 80">
          <g transform={place(growing)}>
            <g className="island-grow island-new-element" onAnimationEnd={(e) => e.animationName === "island-new-pulse" && setGrown(growing)}>
              {landmarkNodes[growing]}
            </g>
          </g>
        </svg>
      )}
      {/* ЖИВОЙ МИР · дым из трубы — только если домик (RIDGE[3]) уже заработан: дым без дома был бы недиегетичен. Три
          завитка с разной задержкой на одном 6с цикле — органичное, не метрономное поднятие, как настоящий дым */}
      {smoke && (
        <div data-lm-smoke="" className="absolute" style={{ left: `${CHIMNEY.x / 4}%`, top: `${CHIMNEY.y / 0.8}%`, width: "1%", opacity: 0.55 }}>
          {SMOKE.map(([r, delay]) => (
            <svg key={delay} className="chimney-smoke absolute overflow-visible" viewBox="-2.1 -2.1 4.2 4.2" style={{ left: "-52.5%", top: "-52.5%", width: "105%", animationDelay: `${delay}s` }}>
              <circle r={r} fill="rgb(74 73 72)" />
            </svg>
          ))}
        </div>
      )}
    </div>
  );
}
