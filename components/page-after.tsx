"use client";

import { SiteAnalytics } from "@/components/analytics";
import { CookieNotice } from "@/components/cookie-notice";
import { MemoryVault } from "@/components/memory-vault";
import { TgWebApp } from "@/components/tg-webapp";
import { VisitBeacon } from "@/components/visit-beacon";

/** Служебное на каждой странице: стоит в самом конце, после метки первого кадра */
export function PageAfter() {
  return (
    <>
      <VisitBeacon />
      {/* плашка есть в HTML с первого кадра; кому не нужна — прячет встроенный скрипт до отрисовки (cookie-notice.tsx) */}
      <CookieNotice />
      <TgWebApp />
      <MemoryVault />
      {process.env.NODE_ENV === "production" && <SiteAnalytics />}
    </>
  );
}
