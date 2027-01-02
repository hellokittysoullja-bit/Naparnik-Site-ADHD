import { tgCall, tgFile, type TgResult } from './telegram'

/**
 * Закрытый канал владельца, в котором лежит память бота: что в нём закреплено и как поменять закреплённый файл. Здесь только
 * Telegram; что лежит в файле и как не потерять ни одной правки, решает lib/tg/notebook.ts.
 *
 * Почему закреплённое сообщение: читать историю канала бот не умеет, а последнее закреплённое Telegram отдаёт одним вопросом
 * (getChat). Файл меняется внутри того же сообщения (editMessageMedia): у своих сообщений бота срока на правку нет, и канал не
 * обрастает тысячей файлов.
 */
export type Look =
  | { kind: 'file'; message: number; file: string; tag: string }
  /** закреплено что-то без файла: слова владельца */
  | { kind: 'other'; message: number }
  | { kind: 'none' }
  /** бота сюда не пускают или канал не годится: само не пройдёт */
  | { kind: 'closed'; why: string }
  /** Telegram не ответил: пройдёт */
  | { kind: 'down'; why: string }

/** gone — такого сообщения больше нет (или его нельзя менять); wait — Telegram просит подождать столько секунд */
export type Put = { ok: true; message: number; file: string; tag: string } | { ok: false; why: string; gone?: boolean; wait?: number }

export interface Drawer {
  look(): Promise<Look>
  fetch(file: string): Promise<Buffer | null>
  edit(message: number, file: Buffer, caption: string): Promise<Put>
  send(file: Buffer, caption: string): Promise<Put>
  /** false — сообщения больше нет; сбой связи — исключение */
  pin(message: number): Promise<boolean>
  unpin(message: number): Promise<void>
  /** убрать своё старое сообщение */
  remove(message: number): Promise<void>
}

type Doc = { file_id: string; file_unique_id: string }
type Message = { message_id: number; document?: Doc }
type Chat = { type: string; username?: string; pinned_message?: Message }

const FILE_NAME = 'pamyat-naparnika.npk'
const GONE = /message to (?:edit|pin|unpin|delete) not found|message_id_invalid|message can't be edited|message is not found/i

const put = (r: TgResult<Message>): Put => {
  if (r.ok && r.result.document) return { ok: true, message: r.result.message_id, file: r.result.document.file_id, tag: r.result.document.file_unique_id }
  if (r.ok) return { ok: false, why: 'Telegram не вернул файл' }
  return { ok: false, why: `${r.code} ${r.description}`, ...(GONE.test(r.description) ? { gone: true } : {}), ...(r.retryAfter ? { wait: r.retryAfter } : {}) }
}

export function telegramDrawer(chat: number, fetchImpl: typeof fetch = fetch): Drawer {
  const call = <T>(method: string, body: Record<string, unknown> | FormData, tries?: number) => tgCall<T>(method, body, fetchImpl, tries)
  const form = (fields: Record<string, string>, name: string, file: Buffer) => {
    const f = new FormData()
    f.set('chat_id', String(chat))
    for (const [k, v] of Object.entries(fields)) f.set(k, v)
    f.set(name, new Blob([new Uint8Array(file)], { type: 'application/octet-stream' }), FILE_NAME)
    return f
  }
  return {
    async look() {
      const r = await call<Chat>('getChat', { chat_id: chat })
      if (!r.ok) return { kind: r.code === 400 || r.code === 403 ? 'closed' : 'down', why: `${r.code} ${r.description}` }
      // память людей, пусть и зашифрованная, не для подписчиков: у открытого канала есть имя
      if (r.result.type !== 'channel' || r.result.username) return { kind: 'closed', why: 'public' }
      const m = r.result.pinned_message
      if (!m) return { kind: 'none' }
      return m.document ? { kind: 'file', message: m.message_id, file: m.document.file_id, tag: m.document.file_unique_id } : { kind: 'other', message: m.message_id }
    },
    fetch: (file) => tgFile(file, fetchImpl),
    // запись повторяет тетрадь, а не этот вызов: перед каждой попыткой она читает канал заново
    edit: async (message, file, caption) =>
      put(await call<Message>('editMessageMedia', form({ message_id: String(message), media: JSON.stringify({ type: 'document', media: 'attach://file', caption, disable_content_type_detection: true }) }, 'file', file), 1)),
    send: async (file, caption) => put(await call<Message>('sendDocument', form({ caption, disable_notification: 'true', disable_content_type_detection: 'true' }, 'document', file), 1)),
    async pin(message) {
      const r = await call('pinChatMessage', { chat_id: chat, message_id: message, disable_notification: true })
      if (!r.ok && !GONE.test(r.description)) throw new Error(`не закрепить: ${r.code} ${r.description}`)
      return r.ok
    },
    async unpin(message) {
      const r = await call('unpinChatMessage', { chat_id: chat, message_id: message })
      if (!r.ok && !GONE.test(r.description)) throw new Error(`не открепить: ${r.code} ${r.description}`)
    },
    async remove(message) {
      await call('deleteMessage', { chat_id: chat, message_id: message }, 1)
    },
  }
}
