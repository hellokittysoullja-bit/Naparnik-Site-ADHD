/**
 * «privet, kak dela», «kupit hleb» — русские слова латиницей: пишут с чужой клавиатуры (01.01). Не путать с русскими
 * словами на английской раскладке («ghbdtn»): там почти нет латинских гласных. Одно место на кота и на базу дел.
 */
/** «i», «do», «to», «on», «no», «my» есть в обоих языках, поэтому по ним не судим */
const ENGLISH = /(?<![a-z\d])(?:the|you|are|wanna|gonna|die|kill|myself|sad|depressed|life|hate|suicide|feel|dont|cant|is|am|it|and|what|how|hello|hi|hey|can|speak|english|thanks|thx|ok|okay|lol|help|focus|today|please|love|cat|good|bye|yes|chatgpt|gpt|deadline|google|app|bot|start|stop|clean|write|call|buy|make|read|wash|work|home|for|with|this|that|need|want|friend|homework|room)(?![a-z])|th|ck|wh|ght|ing(?![a-z])|tion/

const PAIRS: readonly [RegExp, string][] = [
  [/shch|sch/g, 'щ'], [/zh/g, 'ж'], [/kh/g, 'х'], [/ch/g, 'ч'], [/sh/g, 'ш'], [/(?<![a-z])4(?=[a-z])/g, 'ч'],
  [/(?:y|j)o(?!u)/g, 'е'], [/(?<=v)yu(?=ч)/g, 'ыу'], [/(?:y|j)u/g, 'ю'], [/(?:y|j)a/g, 'я'], [/ts/g, 'ц'], [/(?:y|j)e/g, 'е'],
  [/iy|ij/g, 'ий'], [/yy|yj/g, 'ый'], [/(?<=[aeou])[yj](?![aeiou])/g, 'й'],
  [/(?<![a-z])e(?=to|ta|ti|kz|kr|le|he)/g, 'э'], [/c(?=[eiy])/g, 'ц'], [/(?<=[aei])w(?![a-z])/g, 'ш'], [/'/g, 'ь'],
]
const ONE: Record<string, string> = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к',
  r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х', y: 'ы', z: 'з',
}
/** мягкий знак латиницей не пишут */
const SOFT: Record<string, string> = {
  ден: 'день', очен: 'очень', толко: 'только', болше: 'больше', менше: 'меньше', сколко: 'сколько', денги: 'деньги', писмо: 'письмо', болно: 'больно',
  ест: 'есть', пят: 'пять', шест: 'шесть', помоч: 'помочь', лечь: 'лечь', кров: 'кровь', помош: 'помощь', постел: 'постель', мат: 'мать', бойс: 'боюсь', заниматся: 'заниматься', сел: 'сел',
}
const VERB_END = /(?<=[бвгджзклмнпрстфхцчшщ])(ат|ят|ыт)$/u

/** слова, по которым видно: это русский */
const RUSSIAN = new Set(
  ('привет здравствуй здравствуйте как дела дело не могу надо нужно хочу мне меня ты тебя тебе я он она мы они что чо че это почему зачем когда где есть был была было нет очень все всё завтра сегодня вчера плохо хорошо тяжело ' +
    'грустно страшно скучно устал устала спасибо пожалуйста помоги скажи подскажи расскажи мама маме папа мой моя мои можно нельзя работа работы работу учеба уборка дом дома домой спать жить если чтобы потом уже еще сколько какой какая ' +
    'кот котик хлеб молоко посуду комнату квартиру домашку диплом экзамен врачу кошку собаку боюсь ничего никак опять просто только больше сейчас').split(' '),
)
/** английские слова, похожие на русский глагол: «submit», «format» */
const LOAN = /^(?:format|submit|visit|credit|limit|audit|profit|reddit|orbit|commit|transit|habit|deposit|summit|benefit|recruit|wallet|market|target|ticket|internet|budget|reset|tablet|widget|gadget|basket|outlet|planet|packet|pocket|rocket|sunset|asset|diet|quiet|bullet|outfit|repeat|combat|habitat|layout|checkout|workout|about|output|input|donut|debut|chat|heat|great|meat|beat|seat|treat|flat|exit|unit|edit|tweet|sheet|street)$/

const KEYS = new Map([..."qwertyuiop[]asdfghjkl;'zxcvbnm,.`"].map((k, i) => [k, 'йцукенгшщзхъфывапролджэячсмитьбюё'[i]]))
/** «rebnm [kt,» — «купить хлеб»: забыли переключить раскладку. null — это не она */
export function fromLayout(text: string): string | null {
  const t = text.toLowerCase()
  if (/[а-яё]/.test(t) || (t.match(/[a-z]/g)?.length ?? 0) < 5) return null
  const russian = [...t].map((c) => KEYS.get(c) ?? c).join('')
  // русское слово видно по окончанию глагола или по самому слову: «submit report» так не читается
  return (russian.match(/[а-яё]+/g) ?? []).some((w) => RUSSIAN.has(w) || /[аеиыуюя](?:ть|ти)(?:ся)?$/.test(w)) ? russian : null
}

/** null — это не русский текст латиницей */
export function fromTranslit(text: string): string | null {
  const t = text.toLowerCase().replace(/[’`]/g, "'")
  if (/[а-яё]/.test(t)) return null
  const letters = t.match(/[a-z]/g)?.length ?? 0
  const vowels = t.match(/[aeiou]/g)?.length ?? 0
  if (letters < 4 || vowels / letters < 0.24 || ENGLISH.test(t)) return null
  // в каждом длинном слове есть своя гласная: «privet» — да, «ghbdtn» — нет
  if ((t.match(/[a-z']{4,}/g) ?? []).some((w) => !/[aeiouy]/.test(w))) return null
  let out = t.replace(/tc(?=[yja])/g, 'ts')
  for (const [a, b] of PAIRS) out = out.replace(a, b)
  out = out.replace(/[a-z]/g, (c) => ONE[c] ?? c)
  let first = true
  const russian = out.replace(/[а-яё]+/g, (w) => {
    const start = first
    first = false
    if (SOFT[w]) return SOFT[w]
    if (VERB_END.test(w) || /нут$/.test(w)) return `${w}ь`
    // «kupit hleb»: дело начинается с «купить», а «stoit» в середине — уже «стоит»
    if (start && /[иеу]т$/.test(w) && w.length > 4 && w !== 'привет') return `${w}ь`
    return w.replace(/(?<=.)иця$/, 'ится').replace(/(?<=[аяыоу])ц[яа]$/, 'ться')
  })
  // «python», «react native», «notion» — названия, а не русские слова: нужен хоть один верный признак
  const latin = t.match(/[a-z'\d]+/g) ?? []
  return (russian.match(/[а-яё\d]+/g) ?? []).some((w, i) => RUSSIAN.has(w) || (/.{3}ть(?:ся)?$/.test(w) && !LOAN.test(latin[i] ?? ''))) ? russian : null
}
