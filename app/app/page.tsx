import type { Metadata } from "next";
import { HomeCamp } from "@/components/home-camp";
import { preloadCatPoster, preloadDoll, preloadFonts } from "@/lib/font-preload";
import { TAB_TITLES } from "@/lib/tab-list";

export const metadata: Metadata = {
  title: TAB_TITLES["/app"],
  description: "Твой шаг на сейчас и кот у костра.",
};

export default function AppHomePage() {
  preloadFonts("manrope-700-cyr", "manrope-800-cyr"); // шаг и строка над кнопкой набраны жирным
  preloadCatPoster(true); // кот — самый крупный элемент Дома
  preloadDoll(); // и сразу оживает: слои качаются вместе с кодом, а не после него
  return <HomeCamp />;
}
