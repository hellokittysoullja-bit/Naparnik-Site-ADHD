import { find, type Found } from './find'
import { takeCard, themeReply } from './reply'
import { plain, words } from './text'
import { shelfOfAll, themeOf, type Talk } from './thread'
import type { Reply } from './types'

/**
 * Догадка вслух (31.12). Когда карточка подошла только наполовину, «не понял» честно, но бесполезно: чаще всего тема
 * угадана верно (замер на свежих репликах — research/39-cat-brain/README.md). Кот называет её и отвечает, а если тем
 * две — спрашивает, какая ближе, и помнит, о чём была фраза.
 */
const ABOUT: Readonly<Record<string, readonly [string, RegExp]>> = {
  sdvg: ['СДВГ', /сдвг|диагноз/u],
  nachat: ['то, как начать', /нача|начн|старт|присту|сесть|дело|делать|отклад/u],
  sily: ['усталость', /устал|сил|выгор|отдых/u],
  son: ['сон', /^сон$|сон[ае]?(?!\p{L})|спать|сплю|режим/u],
  tel: ['телефон', /телефон|соцсет|экран|лент/u],
  fok: ['внимание', /вниман|фокус|отвлек|сосредоточ/u],
  vremya: ['время', /врем|опазд|успева/u],
  zab: ['память', /памят|забыва/u],
  plan: ['план дня', /план|распис/u],
  tech: ['приёмы для дел', /при[её]м|техник|метод/u],
  priv: ['привычки', /привыч/u],
  mot: ['желание и смысл', /мотив|желан|смысл|хоч/u],
  trev: ['тревогу', /тревог|страх|страшно|боюсь|волн/u],
  zlost: ['злость', /злост|злюсь|бес[ия]|раздраж/u],
  vina: ['вину', /вин[аыу]|стыд/u],
  neud: ['неудачу', /неуда|провал|не\s+вышло/u],
  odin: ['одиночество', /одино|один|груст|тоск/u],
  pohv: ['похвалу', /похвал|хорош/u],
  bliz: ['близких', /близк|родн|семь|мам|муж|жен|друз/u],
  uch: ['учёбу', /уч[её]б|учи|экзам|школ|урок/u],
  dom: ['работу из дома', /дома|удал[её]н|работ/u],
  rab: ['работу', /работ|начальн/u],
  telo: ['тело и еду', /тел[оа]|еда|еду|спорт|спин|голов/u],
  den: ['деньги', /ден(?:ег|ьг)/u],
  byt: ['дом и быт', /быт|дом|уборк/u],
}

/** Две разные темы от самых похожих карточек: если первая промахнулась, чаще всего права вторая */
function themes(found: readonly Found[]): string[] {
  const out: string[] = []
  for (const f of found.slice(0, 8)) {
    const t = themeOf(f.card)
    if (t && ABOUT[t] && !out.includes(t)) out.push(t)
  }
  return out
}

/** Понято наполовину: назвать догадку и ответить, или спросить, какая из двух тем ближе */
export function halfHeard(k: Talk, found: readonly Found[], vote: { theme: string; share: number } | null): Reply | null {
  const top = found[0]
  if (!top || top.score < 0.4 || top.mass < 1) return null
  const first = themeOf(top.card)
  if (!first) return top.card.part === 'chat' && top.score >= 0.48 && top.score - (found[1]?.score ?? 0) >= 0.06 ? takeCard(k, top.card) : null
  if (!ABOUT[first]) return null
  // тему называем, только если её слово прозвучало: «мне нужна справка» — не «про СДВГ или про похвалу?»
  const p = plain(k.said)
  if (ABOUT[first][1].test(p) && vote?.theme === first && top.score >= 0.45 && (vote.share >= 0.35 || top.score - (found[1]?.score ?? 0) >= 0.1)) {
    // догадка кнопки «Начинаю» не даёт: сначала пусть человек скажет, что угадано верно
    const r = { ...takeCard(k, top.card), startStep: undefined, minutes: undefined }
    const name = ABOUT[first][0]
    return { ...r, text: `${k.pick('half', [`Похоже, это про ${name}.`, `Если верно слышу, это про ${name}.`, `Кажется, это про ${name}.`])} ${r.text}` }
  }
  const [a, b] = themes(found)
  if (!a || !b || !(ABOUT[a][1].test(p) || ABOUT[b][1].test(p))) return null
  k.t.guess = { said: k.said, themes: [a, b] }
  return { text: k.pick('guess', [`Не до конца *понял*. Это больше про ${ABOUT[a][0]} или про ${ABOUT[b][0]}?`, `Боюсь *промахнуться*. Это скорее про ${ABOUT[a][0]} или про ${ABOUT[b][0]}?`]), kind: 'unknown', key: 'guess' }
}

/** Ответ на «это про сон или про усталость?» */
/** кот спросил «дело, вопрос или просто выговориться?»: ответ одним словом ведёт дальше, а не по кругу */
const ASKED = /просто рассказать или с этим надо|помочь делом, ответить на вопрос или/u
const ONE_WORD: readonly [RegExp, string][] = [
  [/(?<!\p{L})(?:выговор\p{L}*|поболта\p{L}*|поговор\p{L}*|болта\p{L}*|пожаловаться|поныть|рассказать|рассказ\p{L}*|рядом|побыть|побудь|просто|треть\p{L}*|ничего|никак\p{L}*)(?!\p{L})/u, 'Тогда *слушаю*. Можно без порядка и без запятых, а советовать буду, только если попросишь.'],
  [/(?<!\p{L})(?:вопрос\p{L}*|спросить|спрошу|узнать|ответить|втор\p{L}*)(?!\p{L})/u, 'Спрашивай. Лучше *одной строкой*, так я пойму вернее.'],
  [/(?<!\p{L})(?:дел[оа]|начать|сделать|помочь|помоги|задач\p{L}*|перв\p{L}*)(?!\p{L})/u, 'Хорошо, *дело*. Назови его в трёх словах, хоть криво, и я найду самый маленький вход.'],
]

export function guessed(k: Talk): Reply | null {
  if (ASKED.test(k.t.lastCat) && words(k.p).length <= 3) {
    const row = ONE_WORD.find(([re]) => re.test(k.p))
    if (row) return { text: row[1], kind: 'chat', key: 'guess' }
  }
  const asked = k.t.guess
  k.t.guess = null
  // «Похоже, это про сон» — «нет»: промах признаём и слушаем заново, а не «нет так нет»
  if (/^(?:Похоже|Если верно слышу|Кажется), это про /u.test(k.t.lastCat) && /^(?:нет|неа|не\s+(?:про\s+(?:это|то)|то|совсем|угадал|верно|об\s+этом)|мимо)(?:\s+(?:не\s+)?(?:про\s+)?(?:это|то|другое|совсем|мимо|угадал))*$/u.test(k.p)) {
    k.t.card = k.t.theme = null
    return { text: k.pick('half-no', ['Понял, *мимо*. Тогда скажи по-другому: что сейчас мешает сильнее всего?', 'Ага, *не туда*. Расскажи, что случилось, хоть одной строкой.']), kind: 'unknown', key: 'guess' }
  }
  if (!asked || words(k.p).length > 5) return null
  const p = plain(k.said)
  const [a, b] = asked.themes
  const theme = /(?<!\p{L})(?:втор\p{L}*|2)(?!\p{L})/u.test(p)
    ? b
    : /(?<!\p{L})(?:перв\p{L}*|1|оба|обе|вс[её]\s+(?:сразу|вместе)|и\s+то\s+и\s+(?:то|друг\p{L}*)|да|ага|угу)(?!\p{L})/u.test(p)
      ? a
      : asked.themes.find((t) => ABOUT[t][1].test(p))
  if (!theme) return null
  // карточка этой темы по прежней фразе: человек уже всё сказал, повторять его не просим
  const best = find(shelfOfAll().all, asked.said, (c) => themeOf(c) === theme)[0]
  if (best && best.score >= 0.3) return takeCard(k, best.card)
  return themeReply(k, theme)
}
