#!/usr/bin/env node
/**
 * Характер и знания кота — из обычных текстовых файлов (content/cat/) в код обвязки.
 *
 *   content/cat/persona.md           → lib/ai/prompt/persona.generated.ts   (ярус 1 промпта, одинаков у всех)
 *   content/cat/knowledge/*.md       → lib/ai/knowledge/cards.generated.ts  (карточки, 1–2 на ход по сигналам)
 *   content/cat/answers/*.md         → lib/brain/answers.generated.ts       (готовые ответы: кот без нейросети и без сети)
 *   content/cat/facts/*.md           → lib/brain/facts.generated.ts         (справочник: одна строка — один факт)
 *   content/cat/vnutri/*.md          → lib/brain/inside.generated.ts        (что спрашивают посреди дела, по видам дел)
 *
 * Зачем так (research/32-harness-level/README.md): у зрелых обвязок (Hermes SKILL.md, OpenClaw SOUL.md, pi AGENTS.md)
 * характер и знания агента — файлы, которые человек правит сам, а не строки в коде. Здесь то же, но с проверкой:
 * сборщик падает со списком ВСЕХ ошибок (урок 20.11: шаг, который что-то отбрасывает, падает с перечнем, а не молчит).
 *
 * Запуск: `node scripts/build-cat.mjs` (сам идёт в prebuild и в `pnpm check`). `--check` — только проверить, что
 * сгенерированные файлы совпадают с текстами (тест tests/unit/cat-content.test.ts зовёт buildCat напрямую).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const OUT_CARDS = 'lib/ai/knowledge/cards.generated.ts'
export const OUT_PERSONA = 'lib/ai/prompt/persona.generated.ts'
export const OUT_LIBRARY = 'lib/ai/library/books.generated.ts'
export const OUT_ANSWERS = 'lib/brain/answers.generated.ts'
export const OUT_FACTS = 'lib/brain/facts.generated.ts'
export const OUT_INSIDE = 'lib/brain/inside.generated.ts'

/**
 * Готовые ответы кота (content/cat/answers/*.md, 31.12): «спрашивают» — живые формулировки через «|», «ответ» — реплика
 * (несколько строк «ответ» — варианты), «почему / другое / дальше» — на следующий вопрос, «шаг» — кнопка «Начинаю».
 * «ключи» — точный поиск (lib/brain/keys.ts): какие слова обязаны быть во фразе и какой это вопрос; «рядом» — слова,
 * которые могут стоять рядом и смысла не меняют. Источник остаётся в тексте: коту он не нужен, человеку, который правит, нужен.
 */
const ANSWER_KEYS = { спрашивают: 'ask', ответ: 'say', почему: 'why', другое: 'other', дальше: 'next', шаг: 'step', 'к делу': 'about', слова: 'must', ключи: 'keys', рядом: 'near', 'в боте': 'bot', 'в телеграме': 'tg', источник: 'src' }
const ANSWER_MAX = 330
/** «раздел: приложение» в шапке файла: коту важно, про что полка (lib/brain/think.ts) */
const ANSWER_PARTS = { приложение: 'app', разговор: 'chat', знания: 'fact', 'внутри дела': 'aside', тема: 'theme' }
const STEP_WORDS = 9
/** что можно написать в ключах до двоеточия: тип вопроса и «про кого» */
const KEY_MARKS = new Set('кто что где куда откуда когда сколько почему как какой можно если ты я ты-меня я-тебя себя любой точка вопрос 1 2 3 4'.split(' '))
/** ошибки в строке ключей: незнакомая пометка до двоеточия, пустая группа, забытый «+» */
function keyProblems(value) {
  const out = []
  for (const one of value.split(';').map((x) => x.trim()).filter(Boolean)) {
    const cut = one.indexOf(':')
    for (const m of cut < 0 ? [] : one.slice(0, cut).trim().split(/[\s|]+/)) if (!KEY_MARKS.has(m.replace('!', '')) && !/^(?:[1-9]|1\d)$/.test(m)) out.push(`в ключах «${one}» непонятно «${m}» до двоеточия`)
    for (const g of one.slice(cut + 1).split('+')) {
      const items = g.trim().replace(/^-/, '').split('|').map((x) => x.trim())
      if (items.some((x) => !x)) out.push(`в ключах «${one}» пустое слово`)
      if (items.some((x) => /\s/.test(x))) out.push(`в ключах «${one}» два слова без «+»: «${items.find((x) => /\s/.test(x))}»`)
      if (items.some((x) => /\*./.test(x) || (x.endsWith('*') && x.length < 4))) out.push(`в ключах «${one}» звёздочка ставится в конце слова из трёх букв и длиннее`)
    }
  }
  return out
}

/**
 * Книги кота (content/cat/library/*.md): шапка + текст книги. Книга режется на отрывки по абзацам (~700 знаков), в
 * ход идут 1–3 отрывка, найденные поиском по реплике (lib/ai/library/search.ts), — вся книга в промпт не идёт никогда.
 */
const BOOK_KEYS = ['название', 'автор', 'статус']
const CHUNK_TARGET = 700
const CHUNK_MAX = 1000

/** Поля карточки: ключ в файле → смысл. Других ключей нет: опечатка в ключе — ошибка, а не тихий пропуск */
const KEYS = ['id', 'название', 'сила', 'статус', 'сигналы']
/** включена — кот её получает; черновик — лежит и ждёт решения владельца; выключена — снята, но не удалена */
const STATUS = { включена: true, черновик: false, выключена: false }

// ~100 токенов на карточку; в ход идёт не больше двух (lib/ai/knowledge/select.ts KNOWLEDGE_LIMIT)
const TEXT_MIN = 30
const TEXT_MAX = 400
const TITLE_MAX = 60
const FUNCTION_WORDS = new Set('чем что как для это все всё еще ещё или при где кто там тут так уже без над под про его она они мне меня тебе себя был была было вот даже надо чего тоже'.split(' '))
const CUE_MIN = 3

const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

/** Что запрещено в тексте карточки: кот подражает ей, значит правила его речи (персона) действуют и здесь */
function textProblems(text) {
  const out = []
  if (/[—–]/.test(text) || / - /.test(text)) out.push('тире (у кота их нет никогда, правило владельца 12.11): поставь запятую, точку или двоеточие')
  if (/[a-z]/i.test(text)) out.push('латиница: кот пишет по-русски, а латинские слова он начнёт повторять человеку')
  if (/https?:|www\./i.test(text)) out.push('ссылка')
  if (/\*\*|```|<\/?[a-z]/i.test(text)) out.push('разметка')
  return out
}

function parseCard(file, raw) {
  const errors = []
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw.replace(/\r\n/g, '\n'))
  if (!m) return { errors: [`${file}: нет шапки между строками «---» (образец — content/cat/README.md)`] }
  const head = {}
  for (const line of m[1].split('\n')) {
    if (!line.trim()) continue
    const i = line.indexOf(':')
    const key = i > 0 ? line.slice(0, i).trim() : ''
    if (!KEYS.includes(key)) {
      errors.push(`${file}: непонятная строка шапки «${line.trim()}» (можно: ${KEYS.join(', ')})`)
      continue
    }
    if (key in head) errors.push(`${file}: «${key}» дважды`)
    head[key] = line.slice(i + 1).trim()
  }
  for (const k of KEYS) if (!head[k]) errors.push(`${file}: нет поля «${k}»`)
  const text = m[2].trim().replace(/\s*\n\s*/g, ' ')
  const id = head.id ?? ''
  if (id && !/^[A-Za-z0-9-]{1,20}$/.test(id)) errors.push(`${file}: id «${id}» — только латинские буквы, цифры и дефис (номер приёма из knowledge/techniques.md)`)
  const title = head['название'] ?? ''
  if (title.length > TITLE_MAX) errors.push(`${file}: название длиннее ${TITLE_MAX} знаков`)
  const strength = Number(head['сила'])
  if (head['сила'] && ![1, 2, 3].includes(strength)) errors.push(`${file}: сила — 1, 2 или 3 (●, ●●, ●●●), а не «${head['сила']}»`)
  const status = head['статус'] ?? ''
  if (status && !(status in STATUS)) errors.push(`${file}: статус — ${Object.keys(STATUS).join(', ')}, а не «${status}»`)
  const cues = (head['сигналы'] ?? '').split(',').map(norm).filter(Boolean)
  if (head['сигналы'] && cues.length === 0) errors.push(`${file}: нет ни одного сигнала`)
  for (const c of cues) if (c.replace(/[^\p{L}]/gu, '').length < CUE_MIN) errors.push(`${file}: сигнал «${c}» короче ${CUE_MIN} букв, он совпадёт с чем угодно`)
  // «дольше, чем» в шапке — это ДВА сигнала («дольше» и «чем»): служебное слово ловит «чемодан» и «а ты чем занят?»
  for (const c of cues) if (FUNCTION_WORDS.has(c)) errors.push(`${file}: сигнал «${c}» — служебное слово (запятая внутри фразы режет её на два сигнала)`)
  if (new Set(cues).size !== cues.length) errors.push(`${file}: повтор сигнала`)
  if (text.length < TEXT_MIN) errors.push(`${file}: текст короче ${TEXT_MIN} знаков`)
  if (text.length > TEXT_MAX) errors.push(`${file}: текст ${text.length} знаков, предел ${TEXT_MAX} (каждый знак идёт в промпт; длинное — раздели на две карточки)`)
  for (const p of textProblems(text)) errors.push(`${file}: в тексте ${p}`)
  return { errors, card: { id, title, cues, text, strength, on: STATUS[status] === true, file } }
}

/** Персона — весь файл как есть (без последнего перевода строки): кэш провайдера держится на неизменном префиксе */
function parsePersona(raw) {
  const errors = []
  const text = raw.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  if (text.length < 200) errors.push('persona.md: персона пустая или почти пустая')
  if (/ [—–] /.test(text)) errors.push('persona.md: тире между словами (кот повторяет стиль персоны)')
  return { errors, text }
}

function splitHead(file, raw, keys) {
  const errors = []
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw.replace(/\r\n/g, '\n'))
  if (!m) return { errors: [`${file}: нет шапки между строками «---» (образец — content/cat/README.md)`] }
  const head = {}
  for (const line of m[1].split('\n')) {
    if (!line.trim()) continue
    const i = line.indexOf(':')
    const key = i > 0 ? line.slice(0, i).trim() : ''
    if (!keys.includes(key)) {
      errors.push(`${file}: непонятная строка шапки «${line.trim()}» (можно: ${keys.join(', ')})`)
      continue
    }
    head[key] = line.slice(i + 1).trim()
  }
  for (const k of keys) if (!head[k]) errors.push(`${file}: нет поля «${k}»`)
  return { errors, head, body: m[2] }
}

/** Отрывки: целые абзацы, набранные до ~700 знаков; длинный абзац режется по предложениям */
export function chunkText(body) {
  const paras = body
    .replace(/\u00ad/g, '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0)
  const pieces = []
  for (const p of paras) {
    if (p.length <= CHUNK_MAX) {
      pieces.push(p)
      continue
    }
    let cur = ''
    for (const sent of p.split(/(?<=[.!?…])\s+/)) {
      if (cur && cur.length + sent.length + 1 > CHUNK_TARGET) {
        pieces.push(cur)
        cur = ''
      }
      cur = cur ? `${cur} ${sent}` : sent
      while (cur.length > CHUNK_MAX) {
        pieces.push(cur.slice(0, CHUNK_MAX))
        cur = cur.slice(CHUNK_MAX)
      }
    }
    if (cur) pieces.push(cur)
  }
  const out = []
  let cur = ''
  for (const p of pieces) {
    if (cur && cur.length + p.length + 1 > CHUNK_TARGET) {
      out.push(cur)
      cur = ''
    }
    cur = cur ? `${cur}\n${p}` : p
  }
  if (cur) out.push(cur)
  // заголовок главы без текста — не отрывок
  return out.filter((c) => c.replace(/[^\p{L}]/gu, '').length >= 40)
}

function buildLibrary(root, errors) {
  const dir = path.join(root, 'content/cat/library')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : []
  const books = []
  for (const f of files) {
    const file = `content/cat/library/${f}`
    const r = splitHead(file, fs.readFileSync(path.join(dir, f), 'utf8'), BOOK_KEYS)
    errors.push(...r.errors)
    if (!r.head) continue
    const status = r.head['статус'] ?? ''
    if (status && !(status in STATUS)) errors.push(`${file}: статус — ${Object.keys(STATUS).join(', ')}, а не «${status}»`)
    const chunks = chunkText(r.body ?? '')
    if (chunks.length === 0) errors.push(`${file}: в книге нет текста`)
    books.push({ id: f.replace(/\.md$/, ''), title: r.head['название'] ?? '', author: r.head['автор'] ?? '', on: STATUS[status] === true, chunks })
  }
  return books
}

/** Слова о самом человеке с окончанием рода: «ты устал», «сам», «должен». Кот не знает, как к человеку обращаться */
const GENDER = /(?<!\p{L})(?:ты|сам[а]?)\s+(?:\p{L}+\s+){0,2}?\p{L}{2,}(?:ал|ел|ил|ул|ыл|ял|ёл|ала|ела|ила|ула|ыла|яла|лся|лась)(?!\p{L})|(?<!\p{L})(?:должен|должна|готова?|уверена?|сам(?:а|ой|ому|им|ого)?|обязана?|прав|права|виноват[а]?|рад[а]?|способен|способна)(?!\p{L})/iu
/** «сам» и «готов» бывают и не о человеке: «сам таймер», «чай готов» — такие места помечаются «·» перед словом */
export function voiceProblems(text) {
  // {тест}, {/stop} — места, куда движок подставит адрес или команду бота (lib/brain/app.ts)
  // Telegram — имя, так его пишет весь сайт
  const out = textProblems(text.replace(/\{[^{}]+\}/g, 'слово').replaceAll('Telegram', 'Телеграм'))
  const stars = text.match(/\*[^*\n]+\*/g) ?? []
  if (stars.length < 1 || stars.length > 2) out.push('должно быть одно, изредка два слова в *звёздочках*')
  if ((text.match(/\*/g) ?? []).length % 2) out.push('звёздочка без пары')
  if (text.length > ANSWER_MAX) out.push(`${text.length} знаков, предел ${ANSWER_MAX}: кот пишет коротко`)
  const g = GENDER.exec(text.replace(/·\s*\p{L}+/gu, ''))
  if (g) out.push(`род человека неизвестен, а тут «${g[0].trim()}»`)
  if (/(?<!\p{L})(?:постара(?:йся|ться)|дисциплинированн|соберись|возьми себя в руки)/iu.test(text)) out.push('так кот не говорит никогда («постарайся», «соберись»)')
  return out
}

/** те же слова в другой форме или порядке коту ничего не добавляют: в исходнике пусть лежат, в телефон не едут */
const FILLER = new Set('а ну и же вот да ли бы то вообще просто очень так уже прям прямо кот котик слушай'.split(' '))
function freshAsks(ask) {
  const stems = (q) => [...new Set((q.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).filter((w) => !FILLER.has(w)).map((w) => w.slice(0, 5)))].sort()
  const seen = new Set()
  const fresh = ask.filter((q) => {
    const key = stems(q).join(' ')
    return key === '' || (!seen.has(key) && seen.add(key))
  })
  // «сколько часов сна нужно взрослому» рядом с «сколько часов сна нужно» — одно лишнее слово, а в длинной фразе и одно
  // другое слово (где вопросов больше двух десятков — два): такую кот узнает и по соседней. Правило держит вес файла для телефона (tests/unit/pocket-base.test.ts)
  const sets = fresh.map((q) => new Set(stems(q)))
  const near = (a, b) => {
    const same = [...a].filter((w) => b.has(w)).length
    return (same === a.size && b.size - a.size <= (a.size >= 4 ? 2 : a.size === 3 ? 1 : 0)) || (a.size >= 4 && a.size === b.size && same >= a.size - 1) || (fresh.length > 23 && a.size >= 5 && same >= a.size - 2 && b.size - a.size <= 1)
  }
  const kept = []
  fresh.map((_, i) => i).sort((x, y) => sets[x].size - sets[y].size || x - y).forEach((i) => {
    if (!kept.some((j) => near(sets[j], sets[i]))) kept.push(i)
  })
  // «а», «ну», «слушай» в начале длинной фразы ничего не различают
  const short = (q) => {
    const list = q.split(' ')
    while (list.length > 4 && FILLER.has(list[0])) list.shift()
    return list.join(' ')
  }
  return [...new Set(kept.map((i) => short(fresh[i])))].sort()
}

/** остальные поля карточки; 0 — их нет */
const more = (c) => {
  const rest = Object.entries(c).filter(([key]) => !['id', 'part', 'ask', 'say'].includes(key))
  return rest.length ? JSON.stringify(Object.fromEntries(rest)) : '0'
}

function buildAnswers(root, errors) {
  const dir = path.join(root, 'content/cat/answers')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : []
  const cards = []
  const seen = new Map()
  for (const f of files) {
    const file = `content/cat/answers/${f}`
    const raw = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n')
    const [head, ...parts] = raw.split(/^## /m)
    // «источник обязателен» в шапке файла: темы, где кот говорит о здоровье и науке
    const needSource = /источник обязателен/.test(head)
    const named = /^раздел: *(.+)$/m.exec(head)?.[1].trim()
    const partOf = ANSWER_PARTS[named]
    if (named && !partOf) errors.push(`${file}: раздела «${named}» нет (можно: ${Object.keys(ANSWER_PARTS).join(', ')})`)
    for (const part of parts) {
      const [first, ...lines] = part.split('\n')
      const id = first.trim()
      const at = `${file}: ${id}`
      if (!/^[a-z0-9-]{2,40}$/.test(id)) errors.push(`${at}: имя карточки — латиница, цифры и дефис`)
      const name = partOf === 'theme' ? `тема ${id}` : id
      if (seen.has(name)) errors.push(`${at}: такое имя уже есть в ${seen.get(name)}`)
      seen.set(name, file)
      const card = { id, ...(partOf ? { part: partOf } : {}), ask: [], say: [] }
      let source = ''
      for (const line of lines) {
        const t = line.trim()
        if (!t || t.startsWith('//')) continue
        const i = t.indexOf(':')
        const key = ANSWER_KEYS[i > 0 ? t.slice(0, i).trim() : '']
        const value = t.slice(i + 1).trim()
        if (!key) {
          errors.push(`${at}: непонятная строка «${t.slice(0, 60)}» (можно: ${Object.keys(ANSWER_KEYS).join(', ')})`)
          continue
        }
        if (key === 'src') source = value
        else if (key === 'ask') card.ask.push(...value.split('|').map((x) => x.trim()).filter(Boolean))
        else if (key === 'about' || key === 'must' || key === 'near') card[key] = [...(card[key] ?? []), ...value.split(key === 'near' ? /[,|\s]+/ : /[,|]/).map((x) => x.trim()).filter(Boolean)]
        else if (key === 'keys') {
          for (const p of keyProblems(value)) errors.push(`${at}: ${p}`)
          card.keys = card.keys ? `${card.keys};${value}` : value
        }
        else if (key === 'step') {
          const [step, min] = value.split('|').map((x) => x.trim())
          card.step = step
          card.minutes = Number(min || 5)
          if (!(card.minutes >= 1 && card.minutes <= 60)) errors.push(`${at}: минуты шага — от 1 до 60`)
          if (step.split(/\s+/).length > STEP_WORDS) errors.push(`${at}: шаг длиннее ${STEP_WORDS} слов`)
          for (const p of textProblems(step)) errors.push(`${at}: в шаге ${p}`)
        } else {
          if (value.includes('|')) errors.push(`${at}: в ответе знак «|», он отделяет варианты`)
          for (const p of voiceProblems(value)) errors.push(`${at}: в строке «${t.slice(0, 40)}…» ${p}`)
          const clean = value.replaceAll('·', '')
          if (key === 'say' || key === 'other' || key === 'bot' || key === 'tg') (card[key] ??= []).push(clean)
          else card[key] = clean
        }
      }
      // тема — ответ, когда понятно только, о чём речь: формулировок у неё нет, её узнают по похожим карточкам
      if (card.part !== 'theme' && !card.keys && card.ask.length < 2) errors.push(`${at}: меньше двух формулировок «спрашивают» и нет ключей`)
      if (card.keys) card.keys = card.keys.replace(/\s*([;:+|])\s*/g, '$1').replace(/;+/g, ';').replace(/^;|;$/g, '')
      if (!card.say.length) errors.push(`${at}: нет строки «ответ»`)
      if (needSource && !source) errors.push(`${at}: нет источника (шапка файла его требует)`)
      cards.push(card)
    }
  }
  return cards
}

/** виды фактов: какими словами о них спрашивают, знает lib/brain/facts.ts */
const FACT_KINDS = ['ключи', 'где', 'места', 'автор', 'режиссёр', 'роль', 'художник', 'изобрёл', 'человек', 'когда', 'жизнь', 'слово', 'синоним', 'антоним', 'ударение', 'пишется', 'готовка', 'валюта', 'язык']
const FACT_LISTS = new Set(['места', 'автор', 'режиссёр', 'художник'])
const FACT_MAX = 240

/**
 * Справочник: «вид: где» (и, если надо, «рядом: гора, вулкан») действует на строки ниже, дальше «Килиманджаро =
 * Танзания, восток Африки». У вида «ключи» слева сами ключи. Одно название в одном виде — один раз
 */
function buildFacts(root, errors) {
  const dir = path.join(root, 'content/cat/facts')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : []
  const out = []
  const seen = new Map()
  for (const f of files) {
    const file = `content/cat/facts/${f}`
    let kind = ''
    let near = ''
    let told = true
    for (const [n, raw] of fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').split('\n').entries()) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || line.startsWith('//')) continue
      const at = `${file}:${n + 1}`
      const mark = /^(вид|рядом): *(.*)$/.exec(line)
      if (mark) {
        if (mark[1] === 'вид') {
          kind = mark[2].trim()
          near = ''
          if (!FACT_KINDS.includes(kind)) errors.push(`${at}: вида «${kind}» нет (можно: ${FACT_KINDS.join(', ')})`)
        } else near = mark[2].trim()
        told = false
        continue
      }
      const i = line.indexOf('=')
      if (i < 1 || !line.slice(i + 1).trim()) {
        errors.push(`${at}: нет «=» между вопросом и ответом`)
        continue
      }
      if (!kind) errors.push(`${at}: до первой строки нет «вид: …»`)
      const left = line.slice(0, i).trim()
      const right = line.slice(i + 1).trim()
      if (kind === 'ключи') for (const p of keyProblems(left)) errors.push(`${at}: ${p}`)
      for (const name of (FACT_LISTS.has(kind) ? right.split(';') : left.split('/')).map((x) => `${kind} ${x.trim().toLowerCase()}`)) {
        if (seen.has(name)) errors.push(`${at}: «${name}» уже есть в ${seen.get(name)}`)
        seen.set(name, at)
      }
      if (!FACT_LISTS.has(kind)) {
        const spoken = right.includes('*') ? right : right.replace(/^([^,.;:(!?]+)/u, '*$1*')
        for (const p of voiceProblems(spoken)) errors.push(`${at}: в ответе ${p}`)
        if (right.length > FACT_MAX) errors.push(`${at}: ${right.length} знаков, предел ${FACT_MAX}`)
      }
      if (!told) {
        out.push(near ? `${kind}|${near}` : kind)
        told = true
      }
      out.push(`${left}=${right.replaceAll('·', '')}`)
    }
  }
  return out
}

/** о чём спрашивают посреди дела: до пробела в строке «@…» (lib/brain/inside.ts) */
const SLOTS = new Set('нужен можно какой что нет как провал мешает где когда сколько долго стоит зачем кто любой'.split(' '))

/**
 * Внутри дела: «## посуда», «слова:» — по ним узнаётся вид дела, «не знаю:» — честный ответ, когда ничего не подошло,
 * дальше строки «@какой|нужен губк* + стар* = ответ»: о чём вопрос, какие слова обязаны быть, что сказать
 */
function buildInside(root, errors) {
  const dir = path.join(root, 'content/cat/vnutri')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : []
  const out = []
  const seen = new Set()
  let groups = 0
  for (const f of files) {
    const file = `content/cat/vnutri/${f}`
    let has = null
    // «после fever» узнаётся не по словам, а по тому, что случилось минуту назад
    const close = () => has && !has.has('слова') && !has.name.startsWith('после ') && errors.push(`${file}: у «${has.name}» нет строки «слова:»`)
    for (const [n, raw] of fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').split('\n').entries()) {
      const line = raw.trim()
      const at = `${file}:${n + 1}`
      if (line.startsWith('## ')) {
        close()
        const name = line.slice(3).trim()
        if (seen.has(name)) errors.push(`${at}: «${name}» уже есть`)
        seen.add(name)
        has = Object.assign(new Set(), { name })
        groups++
        out.push(`#${name}`)
        continue
      }
      if (!line || line.startsWith('#') || line.startsWith('//')) continue
      if (!has) {
        errors.push(`${at}: строка до первого «## вид дела»`)
        continue
      }
      const mark = /^(слова|рядом|темы|дело|не знаю): *(.*)$/.exec(line)
      if (mark) {
        has.add(mark[1])
        if (mark[1] === 'не знаю') for (const p of voiceProblems(mark[2])) errors.push(`${at}: в ответе ${p}`)
        else if (mark[1] !== 'темы' && mark[1] !== 'дело') for (const p of keyProblems(mark[2])) errors.push(`${at}: ${p}`)
        out.push(`${{ слова: 'w', рядом: 'n', темы: 't', дело: 'd', 'не знаю': '?' }[mark[1]]}${mark[2].trim().replaceAll('·', '')}`)
        continue
      }
      const m = /^@(\S+)\s*([^=]*)=\s*(.+)$/.exec(line)
      if (!m) {
        errors.push(`${at}: нужна строка «@вопрос слова = ответ»`)
        continue
      }
      for (const s of m[1].split('|')) if (!SLOTS.has(s)) errors.push(`${at}: вопроса «${s}» нет (можно: ${[...SLOTS].join(', ')})`)
      if (m[2].trim()) for (const p of keyProblems(m[2])) errors.push(`${at}: ${p}`)
      for (const p of voiceProblems(m[3])) errors.push(`${at}: в ответе ${p}`)
      out.push(`@${m[1]} ${m[2].trim().replace(/\s*([+|])\s*/g, '$1')}=${m[3].trim().replaceAll('·', '')}`)
    }
    close()
  }
  return { lines: out, groups, rows: out.filter((x) => x.startsWith('@')).length }
}

const HEADER = '// СГЕНЕРИРОВАНО scripts/build-cat.mjs из content/cat/. Руками не править: правь текст и запусти `node scripts/build-cat.mjs`.\n'

export function buildCat(root = ROOT) {
  const dir = path.join(root, 'content/cat/knowledge')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort() : []
  const errors = []
  const cards = []
  for (const f of files) {
    const r = parseCard(`content/cat/knowledge/${f}`, fs.readFileSync(path.join(dir, f), 'utf8'))
    errors.push(...r.errors)
    if (r.card) cards.push(r.card)
  }
  const seen = new Map()
  for (const c of cards) {
    if (seen.has(c.id)) errors.push(`${c.file}: id ${c.id} уже есть в ${seen.get(c.id)}`)
    else seen.set(c.id, c.file)
  }
  const books = buildLibrary(root, errors)
  const answers = buildAnswers(root, errors)
  const facts = buildFacts(root, errors)
  const inside = buildInside(root, errors)
  const persona = parsePersona(fs.readFileSync(path.join(root, 'content/cat/persona.md'), 'utf8'))
  errors.push(...persona.errors)

  const cardsTs =
    HEADER +
    "import type { KnowledgeCardFile } from './types'\n\n" +
    `export const CARDS: readonly KnowledgeCardFile[] = ${JSON.stringify(cards, null, 2)}\n`
  const personaTs = HEADER + `export const PERSONA = ${JSON.stringify(persona.text)}\n`
  // в код идут только включённые книги: черновик не раздувает сборку и не может попасть коту
  const libraryTs =
    HEADER +
    "import type { Book } from './types'\n\n" +
    `export const BOOKS: readonly Book[] = ${JSON.stringify(
      books.filter((b) => b.on).map(({ id, title, author, chunks }) => ({ id, title, author, chunks })),
      null,
      1,
    )}\n`
  const themes = Object.fromEntries(answers.filter((a) => a.part === 'theme').map((a) => [a.id, a.say]))
  const whys = Object.fromEntries(answers.filter((a) => a.part === 'theme' && a.why).map((a) => [a.id, a.why]))
  // вопросы лежат рядом с вопросами, ответы с ответами: так файл для телефона сжимается на 9 КБ лучше (31.12)
  const plain = answers.filter((a) => a.part !== 'theme')
  // списком, а не одной строкой через «+»: на тысяче слагаемых разбор кода у линтера падал (31.12)
  const column = (name, of) => `const ${name}: readonly string[] = [\n${plain.map((a) => `  ${JSON.stringify(of(a))},\n`).join('')}]\n\n`
  const answersTs =
    HEADER +
    "import type { Card } from './find'\n\n" +
    column('ASK', (a) => freshAsks(a.ask).join('|')) +
    column('SAY', (a) => a.say.join('|')) +
    // название и раздел тоже столбцом: «id:», «part:» на каждой из сотен карточек весили лишнее
    column('ID', (c) => `${c.id}${c.part ? ` ${c.part}` : ''}`) +
    `const MORE: readonly (Partial<Card> | 0)[] = [\n${plain.map((c) => `  ${more(c)},\n`).join('')}]\n\n` +
    `export const ANSWERS: readonly Card[] = MORE.map((more, i) => {\n  const [id, part] = ID[i].split(' ')\n  return { id, ...(part ? { part: part as Card['part'] } : {}), ask: ASK[i] ? ASK[i].split('|') : [], say: SAY[i].split('|'), ...(more || {}) }\n})\n\n` +
    `/** начало названия карточек → что сказать, когда понятна только тема */\nexport const THEMES: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(themes, null, 1)}\n\n` +
    `/** «почему?» к карточке, у которой своего объяснения нет */\nexport const WHY: Readonly<Record<string, string>> = ${JSON.stringify(whys, null, 1)}\n`
  const factsTs = HEADER + `export const FACTS: readonly string[] = [\n${facts.map((x) => `  ${JSON.stringify(x)},\n`).join('')}]\n`
  const insideTs = HEADER + `export const INSIDE: readonly string[] = [\n${inside.lines.map((x) => `  ${JSON.stringify(x)},\n`).join('')}]\n`
  return { errors, cards, books, answers, facts, inside, files: { [OUT_FACTS]: factsTs, [OUT_INSIDE]: insideTs, [OUT_CARDS]: cardsTs, [OUT_PERSONA]: personaTs, [OUT_LIBRARY]: libraryTs, [OUT_ANSWERS]: answersTs } }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { errors, cards, books, answers, facts, inside, files } = buildCat()
  if (errors.length) {
    console.error(`content/cat: ${errors.length} ошибок, ничего не записано:\n- ${errors.join('\n- ')}`)
    process.exit(1)
  }
  const check = process.argv.includes('--check')
  let stale = 0
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(ROOT, rel)
    const old = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : ''
    if (old === body) continue
    stale++
    if (!check) fs.writeFileSync(abs, body)
  }
  if (check && stale) {
    console.error('content/cat изменён, а код нет: запусти `node scripts/build-cat.mjs`')
    process.exit(1)
  }
  const on = cards.filter((c) => c.on).length
  const lib = books.filter((b) => b.on)
  console.log(
    `content/cat: персона, карточек ${cards.length} (включено ${on}, ждут ${cards.length - on}), готовых ответов ${answers.length}, фактов ${facts.length}, внутри дела ${inside.rows} (видов ${inside.groups}), книг ${books.length} (включено ${lib.length}, отрывков ${lib.reduce((n, b) => n + b.chunks.length, 0)})${stale && !check ? ', код обновлён' : ''}`,
  )
}
