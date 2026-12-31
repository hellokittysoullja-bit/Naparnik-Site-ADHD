import { PageAfter } from "@/components/page-after";
import { PageFrame } from "@/components/page-frame";
import "./globals.css";

export { metadata, viewport } from "@/lib/site-meta";

// Все шрифты — свои (public/fonts, app/fonts.css, генератор design/fonts/build.py): Manrope и Caveat — статические
// начертания по весам и алфавитам плюс вшитые в CSS подмножества под символы первого экрана; JetBrains Mono — файлы
// Google Fonts (до 14.11 шёл через next/font) с цифрами и знаками в отдельном маленьком файле. Без preload: нужен ниже
// первого экрана лендинга, на /app подгружается, когда дошло до текста.

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <PageFrame after={<PageAfter />}>{children}</PageFrame>;
}
