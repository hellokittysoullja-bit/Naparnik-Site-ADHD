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

/** Поля карточки: ключ в файле → смысл. Других ключей нет: опечатка в ключе — ошибка, а не тихий пропуск */
const KEYS = ['id', 'название', 'сила', 'статус', 'сигналы']
/** включена — кот её получает; черновик — лежит и ждёт решения владельца; выключена — снята, но не удалена */
const STATUS = { включена: true, черновик: false, выключена: false }

// ~100 токенов на карточку; в ход идёт не больше двух (lib/ai/knowledge/select.ts KNOWLEDGE_LIMIT)
const TEXT_MIN = 30
const TEXT_MAX = 400
const TITLE_MAX = 60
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
  const persona = parsePersona(fs.readFileSync(path.join(root, 'content/cat/persona.md'), 'utf8'))
  errors.push(...persona.errors)

  const cardsTs =
    HEADER +
    "import type { KnowledgeCardFile } from './types'\n\n" +
    `export const CARDS: readonly KnowledgeCardFile[] = ${JSON.stringify(cards, null, 2)}\n`
  const personaTs = HEADER + `export const PERSONA = ${JSON.stringify(persona.text)}\n`
  return { errors, cards, files: { [OUT_CARDS]: cardsTs, [OUT_PERSONA]: personaTs } }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { errors, cards, files } = buildCat()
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
  console.log(`content/cat: персона, карточек ${cards.length} (включено ${on}, ждут ${cards.length - on})${stale && !check ? ', код обновлён' : ''}`)
}
