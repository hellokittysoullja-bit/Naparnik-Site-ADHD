import { daysTo } from '@/lib/plan-when'
import { BUSY } from '@/lib/remind-ask'
import { onlyTime, readWhen, runsIn, SPAN } from '@/lib/when'

/**
 * «Отложи на час», «перенеси врача на пятницу», «ещё 10 минут», «не сейчас»: то же напоминание, но в другое время (30.12).
 * Так чаще всего и отвечают на пришедшее напоминание, а бот говорил «Понял» и больше не напоминал: человек ждал зова,
 * которого не будет. Здесь — только слова; какое из напоминаний и куда, решает lib/tg/bot.ts.
 */
export type Move = {
  /** какое напоминание, словами человека («врача»); null — то, о котором шла речь */
  what: string | null
  /** «с пятницы на субботу», «завтрашнее»: по какому времени его узнать; пусто — не сказано */
  from: string
  /** новое время словами; пусто — не названо */
  when: string
  /** «сдвинь на час», «ещё 15 минут», «отложи на неделю» — на сколько минут; меньше нуля — раньше */
  shift: number | null
  /** от чего считать сдвиг: «на час позже» — от времени напоминания, «ещё полчаса» — от сейчас */
  since: 'call' | 'now'
  /** время не названо, но и не «отмена»: later — «позже», «попозже»; busy — «потом», «не сейчас», «занят»; skip — «не сегодня» */
  vague: 'later' | 'busy' | 'skip' | null
  /** сказано прямо: «перенеси», «отложи». Без этого «завтра» — ответ на напоминание, а само по себе — просто слово */
  told: boolean
}

const re = (s: string, flags = 'iu') => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, flags)
/** «поменяй тон» — не об этом, а «поменяй время», «поменяй на 12» — об этом */
const TIME_NEXT = '(?=\\s+(?:(?:мне|его|пожалуйста|плиз)\\s+)?(?:время|час|день|напомина|на\\s))'
const VERB = re(
  `(?:отлож(?:и|им)|перенес(?:и|[её]м|[её]шь)|перенос(?:и|им)|сдвин(?:ь|ем|ешь)|сдвигай|передвин(?:ь|ем)|подвин(?:ь|ем)|перестав(?:ь|им)|перекин(?:ь|ем)|переназначь|перезапиши)(?:те|-ка)?|(?:поменя(?:й|ем)|изменим?|сменим?|исправь|заменим?)(?:те|-ка)?${TIME_NEXT}`,
)
/** «перенести встречу», «надо перенести встречу» — дело самого человека; просьба — «можно перенести врача?» или «перенести на завтра» */
const COULD = re(`(?:отложить|перенести|(?:с|пере|по)двинуть|переставить|перекинуть|переназначить|(?:поменять|изменить|сменить|исправить)${TIME_NEXT})`)
const HEY = /^[\s,]*(?:(?:а|ну|и|кот(?:ик|я|е)?|напарник|слушай|эй|привет|пожалуйста|плиз)(?!\p{L})[\s,]*)+/iu
const MAY = /^(?:можно|можешь|можете|сможешь|мог(?:ла|ли)?\s+бы|давай(?:те)?|прошу|попрошу)(?!\p{L})\s*/iu
const DAYS = /(?<!\p{L})(?:д(?:н|е)|сут|нед|мес)/iu
/** «на час», «ещё 10 минут», «полчасика позже», «на неделю». «На два часа дня» — это время на часах; «минутку» — просто «подожди» */
const SHIFT = re(`(?:(ещ[её]|дай(?:те)?(?:\\s+(?:мне|ещ[её]))*|подожди(?:те)?(?:\\s+ещ[её])?|погоди(?:\\s+ещ[её])?|обожди|буквально|хотя\\s+бы|на)\\s+)?(${SPAN})(?:\\s+(позже|попозже|позднее|впер[её]д|раньше|пораньше|ещ[её]))?(?!\\s+(?:дня|ночи|утра|вечера|назад))`, 'giu')
const LATER = '(?:(?:чуть|немного|чуток|давай|лучше)[\\s-]+)*(?:позже|попозже|позднее|попозднее)'
const SKIP = '(?:давай\\s+)?не\\s+сегодня|не\\s+в\\s+этот\\s+раз|(?:как-нибудь\\s+|давай\\s+)?в\\s+(?:другой|следующий)\\s+раз|сегодня\\s+(?:уже\\s+|точно\\s+)?(?:не\\s+(?:могу|получится|выйдет|буду|успею|смогу)|никак|без\\s+меня|пропущу|пропускаю|пропустим|пас)'
const VAGUE: [NonNullable<Move['vague']>, RegExp][] = [['skip', re(SKIP)], ['busy', re(`потом|${BUSY}`)], ['later', re(LATER)]]
/** слова вокруг: если кроме них ничего нет, речь о том самом напоминании */
const AROUND = re(
  'в\\s+(?:это|то)\\s+же\\s+время|то,\\s+что|котор(?:ое|ые)|как\\s+(?:сегодня|обычно|всегда)|а|и|ну|да|нет|не|ой|ага|угу|ок(?:ей)?|ладно|хорошо|давай(?:те)?|лучше|можно|может|можешь|пусть|тогда|пожалуйста|плиз|пж|спасибо|мне|меня|его|е[её]|их|это|эт[уо]|вс[её]|напомни|время|час|день|сдела(?:ю|ем)|займусь|начну|вернусь|приступлю|смогу|буду|будет|удобн\\p{L}*|хочу|бы|же|вот|пока|только|щас|сейчас|сегодня|я|ты|до|на|к|с|чуть|немного|ещ[её]|раз|кот(?:ик)?|наверное?|думаю|примерно|где-то|хотя|как-нибудь|другое|потом|позже|попозже|минут(?:ку|очку)|сек(?:унду|ундочку)?|напоминани\\p{L}*',
  'giu',
)
/** «завтрашнее», «вечернее»: какое из напоминаний, а не на когда */
const WHICH = /(?<!\p{L})(завтра|сегодня|утр|днев|вечер)(?:шн|енн|н)\p{L}{2}(?!\p{L})/iu
const WHICH_WHEN: Record<string, string> = { завтра: 'завтра', сегодня: 'сегодня', утр: 'утром', днев: 'днём', вечер: 'вечером' }
/** «с 10 на 12», «с десяти утра на два часа дня», «то, что в 10, на 12»: первое — прежнее время, второе — новое */
const FROM_TO = /(?<!\p{L})(?:с|со|(?:то,?\s+что|котор(?:ое|ую|ый))(?:\s+во?)?)\s+((?:(?!\sсо?\s).){1,24}?)[\s,]+((?:на|к|до)\s+.{1,24}?)(?=[\s.!?]*$)/iu
const timeOnly = (s: string) => onlyTime(s) || onlyTime(s.replace(/^\S+\s+/, ''))
const letters = (s: string) => s.match(/[\p{L}\d]/gu)?.length ?? 0
const without = (t: string, parts: { from: number; to: number }[]) => parts.reduce((s, p) => s.slice(0, p.from) + ' '.repeat(p.to - p.from) + s.slice(p.to), t)
const ANYTIME = new Date(0)
const DAY = 24 * 60

/** Просьба передвинуть напоминание или ответ на него. null — человек говорит о другом */
export function moveIn(text: string): Move | null {
  const t = text.trim()
  if (!t || t.length > 160) return null
  const order = VERB.exec(t)
  const verb = order ?? COULD.exec(t)
  const told = verb !== null

  // сдвиг ищем раньше времени: «отложи на 2 часа» — не «в два часа»
  let shift: number | null = null
  let since: Move['since'] = 'now'
  let span: { from: number; to: number } | null = null
  for (const m of t.matchAll(SHIFT)) {
    // «часа на два», «минут на 20» — те же «на два часа» и «на 20 минут»
    const w = readWhen(`через ${m[2].replace(/\s+на\s+/iu, ' ')}`, ANYTIME)
    const minutes = w.inMinutes ?? (w.day ? daysTo(w.day, ANYTIME) * DAY : null)
    if (minutes === null || /(?<!\p{L})(?:через|спустя|за|в|к|каждые?|каждый)\s+$/iu.test(t.slice(0, m.index))) continue
    // «ещё час», «час позже», «на час» после «отложи»; просто «полчаса» — только если больше ничего не сказано
    const bare = !m[3] && (!m[1] || /^на$/i.test(m[1]))
    // «на следующую неделю» — это день, а не «на неделю»
    if (DAYS.test(m[2]) && !m[3] && (bare && !told ? true : !m[1] && !/\s+на\s+/i.test(m[2]))) continue
    // «перенеси на 18 часов» — в шесть вечера, а «отложи на 12 часов» — на столько
    if (order && m[1] && !m[3] && /\s+часов$/i.test(m[2]) && minutes >= 300 && minutes < 1440 && /^пере(?!двин|дви)/i.test(order[0])) continue
    if (bare && !told && letters(without(t, [{ from: m.index, to: m.index + m[0].length }]).replace(AROUND, ' ')) > 0) continue
    shift = /раньше/i.test(m[3] ?? '') ? -minutes : minutes
    if (told || /(?:позже|позднее|пер[её]д|раньше)$/i.test(m[3] ?? '')) since = 'call'
    span = { from: m.index, to: m.index + m[0].length }
    break
  }
  const seen = without(t, [...(verb ? [{ from: verb.index, to: verb.index + verb[0].length }] : []), ...(span ? [span] : [])])
  let vague: Move['vague'] = null
  let rest = seen
  for (const [kind, rule] of VAGUE) {
    const m = rule.exec(rest)
    if (!m) continue
    vague ??= kind
    rest = without(rest, [{ from: m.index, to: m.index + m[0].length }])
  }
  const which = told ? WHICH.exec(rest) : null
  if (which) rest = without(rest, [{ from: which.index, to: which.index + which[0].length }])
  let from = which ? WHICH_WHEN[which[1].toLowerCase()] : ''
  let when = ''
  const both = told ? FROM_TO.exec(rest) : null
  if (both && onlyTime(`в ${both[1]}`) && timeOnly(both[2])) {
    [from, when] = [`в ${both[1]}`, both[2]]
    rest = without(rest, [{ from: both.index, to: both.index + both[0].length }])
  } else {
    const runs = runsIn(rest)
    when = runs.map((r) => rest.slice(r.from, r.to)).join(' ')
    rest = without(rest, runs)
    // «сдвинь то, что в 10, на час»: время тут — которое из них
    if (told && span) [from, when] = [from || when, '']
  }
  if (!told && (shift === null ? !vague && !when : when)) return null
  const about = letters(rest.replace(AROUND, ' ')) > 1 ? rest.replace(/\s+/g, ' ').replace(/^[\s,.:;!?—–-]+|[\s,.:;!?—–-]+$/g, '') : ''
  // «потом расскажу», «в 15 встреча» — разговор. Чужие слова рядом допускаем только при прямом «перенеси»
  if (about && !told) return null
  if (about && ((!order && !MAY.test(t.replace(HEY, ''))) || about.split(' ').length > 8)) return null
  const what = about.replace(HEY, '').replace(MAY, '').replace(/^(?:(?:мне|это|то|мо[её]|эту?|пожалуйста|плиз)\s+)*(?:напоминани\p{L}*\s*)?(?:(?:про|об?о?|насч[её]т)\s+)?/iu, '')
  return { what: what || null, from, when, shift, since, vague: when || shift !== null ? null : vague, told }
}
