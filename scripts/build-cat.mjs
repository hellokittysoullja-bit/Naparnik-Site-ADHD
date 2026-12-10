#!/usr/bin/env node
/**
 * Характер и знания кота — из обычных текстовых файлов (content/cat/) в код обвязки.
 *
 *   content/cat/persona.md           → lib/ai/prompt/persona.generated.ts   (ярус 1 промпта, одинаков у всех)
 *   content/cat/knowledge/*.md       → lib/ai/knowledge/cards.generated.ts  (карточки, 1–2 на ход по сигналам)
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
  return { errors, cards, books, files: { [OUT_CARDS]: cardsTs, [OUT_PERSONA]: personaTs, [OUT_LIBRARY]: libraryTs } }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { errors, cards, books, files } = buildCat()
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
    `content/cat: персона, карточек ${cards.length} (включено ${on}, ждут ${cards.length - on}), книг ${books.length} (включено ${lib.length}, отрывков ${lib.reduce((n, b) => n + b.chunks.length, 0)})${stale && !check ? ', код обновлён' : ''}`,
  )
}
