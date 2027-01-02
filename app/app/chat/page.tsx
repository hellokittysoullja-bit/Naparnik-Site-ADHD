import type { Metadata } from "next";
import { ChatTab } from "@/components/tab-chat";
import { TAB_TITLES } from "@/lib/tab-list";

export const metadata: Metadata = {
  title: TAB_TITLES["/app/chat"],
  description: "Напарник пишет первым: план, первый шаг, старт.",
};

export default function ChatPage() {
  return <ChatTab />;
}
