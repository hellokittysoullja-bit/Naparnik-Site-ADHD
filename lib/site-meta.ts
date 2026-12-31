import type { Metadata, Viewport } from "next";
import { SITE_URL } from "@/lib/site";

/** Общие метаданные сайта: их берут и корневой layout, и экран 404 (app/global-not-found.tsx), который Next рисует мимо него */
export const metadata: Metadata = {
  // адрес сайта для абсолютных ссылок превью (og:image); прежний ai-rc-one — старый домен
  // (CANONICAL_HOST в Vercel переводит его на свой домен — lib/site.ts)
  metadataBase: new URL(SITE_URL),
  // Подтверждение прав в Яндекс Вебмастере и Google Search Console: код из их кабинета — в переменные Vercel
  // YANDEX_VERIFICATION и GOOGLE_SITE_VERIFICATION, затем Redeploy. Пусто — строки нет.
  verification: {
    ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
    ...(process.env.YANDEX_VERIFICATION ? { yandex: process.env.YANDEX_VERIFICATION } : {}),
  },
  title: "Напарник — сдвинем твоё дело за 2 минуты",
  description:
    "Напарник сидит рядом, пока ты начинаешь, и растит остров из твоих стартов. Бесплатно, без регистрации, без стриков и стыда.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Напарник",
  },
  openGraph: {
    title: "Напарник — сдвинем твоё дело за 2 минуты",
    description:
      "Сидит рядом, пока ты начинаешь, и растит остров из твоих стартов. Бесплатно, без карты и регистрации.",
    type: "website",
    locale: "ru_RU",
    siteName: "Напарник",
  },
  // только тип карточки: заголовок и описание задаёт каждая публичная страница (lib/seo.ts), иначе превью в X у теста
  // и «Помогает» показывало заголовок лендинга; без своих X берёт og:title
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#1a1d17",
};
