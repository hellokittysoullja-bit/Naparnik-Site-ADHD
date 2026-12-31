import type { Metadata } from "next";
import { DealsScreen } from "@/components/deals-screen";
import { Moving } from "@/components/moving";

export const metadata: Metadata = { title: "Дела — Напарник" };

export default function DealsPage() {
  return (
    <Moving>
      <DealsScreen />
    </Moving>
  );
}
