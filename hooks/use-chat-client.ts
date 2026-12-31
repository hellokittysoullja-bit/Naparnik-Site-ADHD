import { useEffect, useLayoutEffect, useState } from 'react'
import type { UIMessage } from 'ai'
import { ChatClient, type ChatOptions } from '@/lib/chat-client'

/** Разговор на экране (lib/chat-client.ts): один на всё время экрана, обработчики — всегда последние */
export function useChatClient({ messages: saved, ...options }: ChatOptions & { messages?: UIMessage[] }) {
  const [chat] = useState(() => new ChatClient(saved))
  useLayoutEffect(() => chat.use(options))
  const [now, setNow] = useState(chat.now)
  useEffect(() => {
    const look = () => setNow(chat.now)
    // между первым кадром и этой строкой разговор мог уйти вперёд
    look()
    return chat.open(look)
  }, [chat])
  const { setMessages, sendMessage, regenerate, addToolOutput, stop } = chat
  return { ...now, setMessages, sendMessage, regenerate, addToolOutput, stop }
}
