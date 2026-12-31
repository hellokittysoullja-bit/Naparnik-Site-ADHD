import { describe, expect, it } from 'vitest'
import { talkReply } from '@/lib/brain/answer'
import { plainText } from '@/lib/emphasis'
import { handleUpdate, SIT, type Deps } from '@/lib/tg/bot'
import { MemoryStore } from '@/lib/tg/store'
import { knownPlan } from '@/lib/ai/agents/breakdown-base'

/**
 * 31.12. Бот без нейросети отвечает тем же мозгом, что сайт и мини-апп (lib/brain): вопрос — ответ, счёт — число, дело —
 * план базы. Раньше на вопрос «что такое сдвг» он звал «назвать одно дело».
 */
const CHAT = 91
const NOW = Date.UTC(2026, 11, 31, 11, 20)
function rig(ai?: string) {
  const store = new MemoryStore()
  const sent: { method: string; body: Record<string, unknown> }[] = []
  const deps: Deps = {
    store,
    send: async (method, body) => (sent.push({ method, body }), true),
    now: () => NOW,
    site: 'https://adhd-naparnik.vercel.app',
    breakdown: async (task) => ({ steps: knownPlan(task)?.steps ?? ['Раз', 'Два'], fallback: false }),
    converse: async () => (ai ? { text: ai } : null),
    known: () => false,
    sign: (v) => `sig${v}`,
    wait: async () => {},
  }
  let read = 0
  /** всё, что бот прислал в ответ на эту реплику */
  const say = async (text: string) => {
    await handleUpdate({ message: { chat: { id: CHAT, type: 'private' }, text } }, deps)
    const fresh = sent.slice(read).filter((s) => s.method === 'sendMessage')
    read = sent.length
    return fresh.map((s) => String(s.body.text)).join('\n')
  }
  const buttons = () => sent.flatMap((s) => ((s.body.reply_markup as { inline_keyboard?: { text: string }[][] } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.text))
  return { say, buttons, user: () => store.getUser(CHAT) }
}

describe('бот без нейросети', () => {
  it.each(['что такое сдвг', 'сколько будет 17*23', '90 минут это сколько часов', 'столица австралии', 'не могу уснуть', 'мне скучно', 'какой сегодня день недели', 'почему я все откладываю'])('«%s»: тот же ответ, что на сайте, без звёздочек', async (said) => {
    const r = rig()
    const got = await r.say(said)
    const site = talkReply({ said, turns: [], now: NOW, tz: 180, memo: null, where: { place: 'bot', calls: false, host: 'https://adhd-naparnik.vercel.app' } })!
    expect(got).toContain(plainText(site.text))
    expect(got).not.toContain('*')
    expect(r.buttons()).not.toContain('Раз')
  })
  it('дело: первый шаг настоящего плана и кнопка «Сесть с Котиком»', async () => {
    const r = rig()
    const got = await r.say('помыть посуду')
    expect(got.toLowerCase()).toContain('собрать всю грязную посуду')
    expect(r.buttons()).toContain(SIT)
    expect((await r.user())?.steps?.length).toBeGreaterThan(2)
  })
  it('«сделал» ведёт к следующему шагу этого же дела', async () => {
    const r = rig()
    await r.say('помыть посуду')
    const second = (await r.user())!.steps![1]
    expect((await r.say('сделал')).toLowerCase()).toContain(second.toLowerCase().slice(0, 12))
  })
  it('про приложение в чате говорит о чате, а не о кнопках сайта', async () => {
    const got = await rig().say('как поменять тон кота')
    expect(got).toContain('/tone')
  })
  it('нейросеть ответила — говорит она', async () => {
    expect(await rig('Мур, я тут.').say('что такое сдвг')).toContain('Мур, я тут.')
  })
})
