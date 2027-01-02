import { soonest } from './call'
import type { Notebook } from './notebook'
import type { RedisStore } from './store'

/**
 * Подключили Upstash поверх своей памяти: люди, их обещания и связи с сайтом переезжают из канала один раз (/api/tg/setup).
 * Кто за это время уже написал боту и завёлся заново, того старой записью не затираем. null — переезд уже был.
 */
export async function moveIn(to: RedisStore, from: Notebook): Promise<number | null> {
  const all = await from.everything()
  if (!(await to.once('moved'))) return null
  let people = 0
  for (const { u, at } of Object.values(all.users)) {
    if (await to.getUser(u.id)) continue
    await to.saveUser(u)
    await to.schedule(u.id, at ?? soonest(u))
    people++
  }
  for (const [device, [chat]] of Object.entries(all.devices)) if ((await to.chatOfDevice(device)) === null) await to.bindDevice(device, chat)
  return people
}
