import { Notebook } from './notebook'
import { openStore } from './open'
import { botToken } from './telegram'

/**
 * Может ли бот написать человеку первым (29.12, №165): есть токен, память о том, кого и когда звать, и часы, которые его
 * разбудят. Память — Upstash или свой канал (open.ts), часы — QStash или свой будильник, который за последние сутки правда звонил.
 * Нет чего-то одного — напоминание не придёт, и обещать его нельзя нигде: сайт не показывает «Напоминать в Telegram», а бот
 * прямо говорит, что первым пока не пишет.
 */
/** команды, за которыми пока ничего не стоит: звать нечем — нет «Когда звать»; без постоянной памяти тон забудется к вечеру */
export const idleCommands = (calls: boolean, keeps: boolean): readonly string[] => [...(calls ? [] : ['remind', 'pause', 'stop', 'time']), ...(keeps ? [] : ['tone'])]

export async function canCall(): Promise<boolean> {
  if (botToken() === null) return false
  try {
    const { store, persistent } = await openStore()
    if (!persistent) return false
    return store instanceof Notebook ? await store.clockWorks() : Boolean(process.env.QSTASH_TOKEN && process.env.QSTASH_CURRENT_SIGNING_KEY)
  } catch (e) {
    // своя память не отвечает прямо сейчас: не обещаем
    console.error('[tg] память', e instanceof Error ? e.message : e)
    return false
  }
}
