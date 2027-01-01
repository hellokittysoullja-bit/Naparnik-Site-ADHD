import { plain } from './text'
import { lazy } from '@/lib/quick'

/**
 * «Который час в Токио», «в Москве 15:00, а в Лондоне?», «какая разница с Нью-Йорком» (01.01). Пояса знает сам телефон
 * (Intl), сеть не нужна; переводы часов он тоже учитывает. Город называем словами человека: «в токио» → «В Токио».
 */
const CITIES: readonly [words: string, zone: string][] = [
  ['калининград', 'Europe/Kaliningrad'],
  ['москв|мск|питер|петербург|спб|казан|нижн\\p{L}+\\s+новгород|воронеж|ростов|краснодар|сочи|волгоград|ярославл|тул[аеуы]|мурманск|крым|симферопол', 'Europe/Moscow'],
  ['самар|тольятти|ижевск', 'Europe/Samara'],
  ['саратов', 'Europe/Saratov'],
  ['астрахан', 'Europe/Astrakhan'],
  ['ульяновск', 'Europe/Ulyanovsk'],
  ['екатеринбург|екб|перм|уф[аеуы]|челябинск|тюмен|оренбург|сургут|магнитогорск', 'Asia/Yekaterinburg'],
  ['омск', 'Asia/Omsk'],
  ['новосибирск|нск', 'Asia/Novosibirsk'],
  ['томск', 'Asia/Tomsk'],
  ['барнаул|алта', 'Asia/Barnaul'],
  ['кемеров|новокузнецк', 'Asia/Novokuznetsk'],
  ['красноярск|норильск|абакан', 'Asia/Krasnoyarsk'],
  ['иркутск|улан-удэ|братск', 'Asia/Irkutsk'],
  ['чит[аеуы]', 'Asia/Chita'],
  ['якутск|благовещенск', 'Asia/Yakutsk'],
  ['владивосток|хабаровск', 'Asia/Vladivostok'],
  ['сахалин|южно-сахалинск', 'Asia/Sakhalin'],
  ['магадан', 'Asia/Magadan'],
  ['камчатк|петропавловск', 'Asia/Kamchatka'],
  ['минск|беларус', 'Europe/Minsk'],
  ['киев|одесс|львов|харьков|украин', 'Europe/Kiev'],
  ['кишин[её]в|молдов', 'Europe/Chisinau'],
  ['риг[аеуи]|латви', 'Europe/Riga'],
  ['вильнюс|литв', 'Europe/Vilnius'],
  ['таллин|эстони', 'Europe/Tallinn'],
  ['варшав|краков|польш', 'Europe/Warsaw'],
  ['праг|чехи', 'Europe/Prague'],
  ['берлин|мюнхен|гамбург|германи', 'Europe/Berlin'],
  ['париж|франци', 'Europe/Paris'],
  ['лондон|англи|британи', 'Europe/London'],
  ['рим[аеу]?|милан|венеци|итали', 'Europe/Rome'],
  ['мадрид|барселон|испани', 'Europe/Madrid'],
  ['лиссабон|португали', 'Europe/Lisbon'],
  ['амстердам|голланди|нидерланд', 'Europe/Amsterdam'],
  ['вен[аеуы]|австри', 'Europe/Vienna'],
  ['белград|серби|черногори', 'Europe/Belgrade'],
  ['афин|греци', 'Europe/Athens'],
  ['лимассол|кипр', 'Asia/Nicosia'],
  ['хельсинки|финлянди', 'Europe/Helsinki'],
  ['стокгольм|швеци', 'Europe/Stockholm'],
  ['осло|норвеги', 'Europe/Oslo'],
  ['стамбул|анталь?[ияе]|анкар|турци', 'Europe/Istanbul'],
  ['тбилиси|батуми|грузи', 'Asia/Tbilisi'],
  ['ереван|армени', 'Asia/Yerevan'],
  ['баку|азербайджан', 'Asia/Baku'],
  ['ташкент|самарканд|узбекистан', 'Asia/Tashkent'],
  ['алмат|алма-ат|астан|казахстан|шымкент', 'Asia/Almaty'],
  ['бишкек|киргизи|кыргызстан', 'Asia/Bishkek'],
  ['душанбе|таджикистан', 'Asia/Dushanbe'],
  ['дуба[йяеи]|эмират|оаэ|абу-даби', 'Asia/Dubai'],
  ['тель-авив|иерусалим|хайф|израил', 'Asia/Jerusalem'],
  ['каир|хургад|шарм|египет|египт', 'Africa/Cairo'],
  ['дели|мумба[йи]|гоа|инди[яюи]', 'Asia/Kolkata'],
  ['бангкок|пхукет|патта[йяие]|таиланд|тайланд|тай', 'Asia/Bangkok'],
  ['вьетнам|нячанг|хано[йе]|хошимин', 'Asia/Ho_Chi_Minh'],
  ['бали', 'Asia/Makassar'],
  ['сингапур', 'Asia/Singapore'],
  ['пекин|шанха[йе]|гонконг|кита[йе]', 'Asia/Shanghai'],
  ['сеул|коре[яею]', 'Asia/Seoul'],
  ['токио|осак|япони', 'Asia/Tokyo'],
  ['сидне[йе]|мельбурн', 'Australia/Sydney'],
  ['нью-?\\s?йорк|вашингтон|бостон|майами|торонто', 'America/New_York'],
  ['чикаго', 'America/Chicago'],
  ['лос-?\\s?анджелес|сан-?\\s?франциско|калифорни|сиэтл|лас-?\\s?вегас|ванкувер', 'America/Los_Angeles'],
  ['мехико|мексик', 'America/Mexico_City'],
  ['буэнос-айрес|аргентин', 'America/Argentina/Buenos_Aires'],
  ['рио|сан-паулу|бразили', 'America/Sao_Paulo'],
]
const PLACE = CITIES.map(([w, zone]) => [lazy(`(?<!\\p{L})(?:(?:во?|на|со?|между|и)\\s+)?((?:${w})\\p{L}{0,4})(?!\\p{L})`, 'gu'), zone] as const)

const MIN = 60_000
/** на сколько минут часы там впереди Гринвича в этот день */
function ahead(zone: string, at: number): number {
  const p: Record<string, number> = {}
  for (const { type, value } of new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(at))) p[type] = Number(value)
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at) / MIN)
}
const clock = (min: number) => `${Math.floor((((min % 1440) + 1440) % 1440) / 60)}:${String((((min % 60) + 60) % 60)).padStart(2, '0')}`
const cap = (s: string) => s.replace(/(^|[\s-])(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase()).replace(/^(?:Мск|Спб|Екб|Нск|Оаэ)$/u, (x) => x.toUpperCase())
const hours = (min: number) => {
  const h = Math.abs(min) / 60
  const n = Number.isInteger(h) ? String(h) : String(h).replace('.', ',')
  return `${n} ${!Number.isInteger(h) || (h > 1 && h < 5) || (h > 21 && h < 25) ? 'часа' : h === 1 || h === 21 ? 'час' : 'часов'}`
}

const TIME = /который\s+час|(?:сколько|скок[оа]?)(?:\s+(?:сейчас|щас|там|у\s+них))*(?:\s+врем\p{L}+|\s*$)|врем\p{L}*\s+(?:сейчас\s+|там\s+)*(?:сколько|какое)|какое\s+(?:сейчас\s+|там\s+)*время|сколько\s+на\s+часах|(?:сколько|скок[оа]?)\s+(?:сейчас|щас|будет)(?!\p{L}|\s+(?:стоит|град|лет|люд|насел|ехать|лететь))/u
const GAP = /разниц\p{L}*.{0,24}(?:врем|час|пояс)|(?:врем|час)\p{L}*.{0,24}разниц|на\s+сколько\s+час|разниц\p{L}*\s+(?:с|между)/u
/** «15:00», «15 00», «9 утра», «полдень» */
const AT = /(?<!\d)([01]?\d|2[0-3])(?:\s*[:.]\s*|\s+|-)?([0-5]\d)?(?:\s*час\p{L}*)?(?:\s*(утра|дня|вечера|ночи))?(?!\d)/u

/** Который час в другом городе; null — спросили не об этом */
export function elsewhere(said: string, { now, tz }: { now: number; tz: number }): string | null {
  const t = plain(said).replace(/[?!.…]+\s*$/u, '').trim()
  const gap = GAP.test(t)
  if (!gap && !TIME.test(t)) return null
  const found: { name: string; zone: string; i: number; at: string }[] = []
  for (const [r, zone] of PLACE) {
    r.lastIndex = 0
    for (let m = r.exec(t); m; m = r.exec(t)) found.push({ name: cap(m[1]), zone, i: m.index, at: m[0] })
  }
  found.sort((a, b) => a.i - b.i)
  if (!found.length || found.length > 2) return null
  const [a, b] = found
  if (gap) {
    const d = ahead((b ?? a).zone, now) - (b ? ahead(a.zone, now) : tz)
    if (!d) return 'Разницы *нет*, часы идут одинаково.'
    return b ? `*${hours(d)}*: во втором городе ${d > 0 ? 'больше' : 'меньше'}.` : `*${hours(d)}*: там ${d > 0 ? 'позже' : 'раньше'}, чем у тебя.`
  }
  const where = (x: { at: string; name: string }) => (/^(?:во?|на)\s/u.test(x.at) ? `${/^на\s/u.test(x.at) ? 'На' : 'В'} ${x.name}` : x.name)
  const said1 = b ? AT.exec(t.slice(a.i + a.at.length, b.i)) ?? AT.exec(t.slice(0, a.i)) : null
  if (b && said1) {
    let h = Number(said1[1])
    if (/дня|вечера/u.test(said1[3] ?? '') && h < 12) h += 12
    if (said1[3] === 'ночи' && h === 12) h = 0
    const from = h * 60 + Number(said1[2] ?? 0)
    const there = from + ahead(b.zone, now) - ahead(a.zone, now)
    return `${where(b)} будет *${clock(there)}*${there >= 1440 ? ', уже следующий день' : there < 0 ? ', ещё предыдущий день' : ''}.`
  }
  const it = b ?? a
  const here = now / MIN + tz
  const there = now / MIN + ahead(it.zone, now)
  const day = Math.floor(there / 1440) - Math.floor(here / 1440)
  return `${where(it)} сейчас *${clock(Math.floor(there))}*${day > 0 ? ', там уже завтра' : day < 0 ? ', там ещё вчера' : ''}.`
}
