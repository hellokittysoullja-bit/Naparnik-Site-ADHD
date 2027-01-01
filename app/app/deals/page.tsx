import type { Metadata } from "next";
import { DealsTab } from "@/components/tab-deals";
import { TAB_TITLES } from "@/lib/tab-list";

export const metadata: Metadata = { title: TAB_TITLES["/app/deals"] };

export default function DealsPage() {
  return <DealsTab />;
}
