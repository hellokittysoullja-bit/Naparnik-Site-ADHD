import { getStore } from './store'
import { botToken } from './telegram'

/**
 * Может ли бот написать человеку первым (29.12, №165): есть токен, память о том, кого и когда звать (Upstash Redis), и
 * расписание, которое его разбудит (QStash с ключом подписи). Нет чего-то одного — напоминание не придёт, и обещать его нельзя
 * нигде: сайт не показывает «Напоминать в Telegram», а бот прямо говорит, что первым пока не пишет.
 */
/** команды, за которыми пока ничего не стоит: звать нечем — нет «Когда звать»; без постоянной памяти тон забудется к вечеру */
export const idleCommands = (calls: boolean, keeps: boolean): readonly string[] => [...(calls ? [] : ['remind', 'pause', 'stop', 'time']), ...(keeps ? [] : ['tone'])]

export const canCall = (): boolean =>
  botToken() !== null && getStore().persistent && Boolean(process.env.QSTASH_TOKEN && process.env.QSTASH_CURRENT_SIGNING_KEY)
