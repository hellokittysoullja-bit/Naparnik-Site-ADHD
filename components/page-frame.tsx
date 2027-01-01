import type { ReactNode } from "react";
import { BACK_BOOT } from "@/lib/back-boot";
import { FRESH_BOOT } from "@/lib/fresh-boot";
import { tgBootScript } from "@/lib/tg-webapp-boot";

/**
 * Каркас страницы: один на весь сайт (app/layout.tsx) и на экран 404 (app/global-not-found.tsx), который Next рисует мимо
 * layout. `after` — то, что стоит после метки первого кадра.
 */
export function PageFrame({ children, after }: Readonly<{ children: ReactNode; after: ReactNode }>) {
  // preload шрифтов здесь нет намеренно: первый экран лендинга рисуется вшитыми в CSS подмножествами, а четыре
  // файла Manrope в preload (48 КБ) отнимали полосу у самого CSS на slow 3G (первая отрисовка 3,2 → 6,2 с).
  // Остальной текст лендинга ниже сгиба подтянет файлы по мере надобности; экраны /app предзагружают
  // своё в app/app/layout.tsx.
  return (
    <html
      lang="ru"
      // Плавный скролл к якорям («Как это работает») задан через CSS
      // (app/globals.css, под prefers-reduced-motion). Next.js предупреждает,
      // что без явного opt-in его роутер может конфликтовать с CSS-плавностью
      // при переходах между страницами — data-атрибут снимает конфликт, сам
      // scroll-behavior по-прежнему приходит из CSS и уважает reduced-motion.
      data-scroll-behavior="smooth"
      className="bg-background"
    >
      {/* eslint-disable-next-line @next/next/no-head-element -- это каркас корневого layout, просто в своём файле */}
      <head>
        {/* мини-апп в Telegram (lib/tg-webapp-boot.ts): самым первым, до любой отрисовки; вне Telegram — ничего. Слушатель
            «назад» (lib/back-boot.ts) — раньше роутера, сторож пропавших файлов (lib/fresh-boot.ts) — раньше самих файлов:
            поэтому тоже здесь */}
        <script dangerouslySetInnerHTML={{ __html: `${tgBootScript()};${BACK_BOOT};${FRESH_BOOT}` }} />
        {/* Первый кадр — только целиком разобранной страницей (16.11, покадровый аудит): HTML приходит и разбирается
            порциями, и браузер рисовал кадр, когда разобрана только часть — пустой фон, фон без экрана, половина
            карточек. Эта строка просит не рисовать, пока не разобрана метка #first-frame в самом конце содержимого (до
            служебных скриптов). Дольше разбора страницы ожидание не длится: когда разбор закончен, запрет снят. Chrome и
            Edge это понимают; Safari и Firefox пропускают строку и ведут себя как раньше (Safari и так не рисует
            «почти пустую» страницу). */}
        <link rel="expect" href="#first-frame" {...{ blocking: "render" }} />
      </head>
      <body className="antialiased font-sans">
        {children}
        <span id="first-frame" hidden />
        {after}
      </body>
    </html>
  );
}
