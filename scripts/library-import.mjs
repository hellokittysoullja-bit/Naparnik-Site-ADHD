#!/usr/bin/env node
/**
 * Положить книгу коту: PDF, EPUB, DOCX, FB2, TXT или MD → content/cat/library/<имя>.md со статусом «черновик».
 *
 *   node scripts/library-import.mjs путь/к/книге.pdf --title "Название" --author "Автор" [--name slug]
 *
 * Нужны pdftotext (poppler-utils) для PDF и pandoc для EPUB/DOCX/FB2 — только на машине, где книгу кладут: в код
 * попадает уже готовый текст. Потом: открыть файл, убрать мусор (оглавление, колонтитулы, сноски), поставить
 * «статус: включена» и запустить `node scripts/build-cat.mjs`.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(`--${k}`)
  return i >= 0 ? args[i + 1] : undefined
}
const src = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!src || !opt('title')) {
  console.error('node scripts/library-import.mjs <файл> --title "Название" [--author "Автор"] [--name slug]')
  process.exit(1)
}
const ext = path.extname(src).toLowerCase()
let text
if (ext === '.pdf') text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', src, '-'], { maxBuffer: 1 << 28 }).toString('utf8')
else if (['.epub', '.docx', '.fb2', '.odt', '.html'].includes(ext))
  text = execFileSync('pandoc', [src, '-t', 'plain', '--wrap=none'], { maxBuffer: 1 << 28 }).toString('utf8')
else if (['.txt', '.md'].includes(ext)) text = fs.readFileSync(src, 'utf8')
else {
  console.error(`не знаю формат ${ext}: PDF, EPUB, DOCX, FB2, ODT, HTML, TXT, MD`)
  process.exit(1)
}

// PDF: переносы слов по слогам и строки внутри абзаца склеиваются, номера страниц уходят
text = text
  .replace(/\r\n/g, '\n')
  .replace(/\f/g, '\n\n')
  .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
  .replace(/^[ \t]*\d{1,4}[ \t]*$/gm, '')
  .replace(/([^\n])\n(?=[^\n])/g, '$1 ')
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

// имя файла — только латиница, цифры и дефис: «--name ../../x» не уведёт файл из папки библиотеки
const oneLine = (v) => (v ?? '').replace(/[\r\n]+/g, ' ').trim()
const name =
  (opt('name') ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') ||
  path
    .basename(src, ext)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') ||
  `book-${Date.now()}`
const out = path.join(ROOT, 'content/cat/library', `${name}.md`)
if (fs.existsSync(out) && !process.argv.includes('--force')) {
  // книга уже лежит (может, уже вычищена и включена) — молча не затираем
  console.error(`${path.relative(ROOT, out)} уже есть. Другое имя — --name, заменить — --force`)
  process.exit(1)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, `---\nназвание: ${oneLine(opt('title'))}\nавтор: ${oneLine(opt('author')) || '—'}\nстатус: черновик\n---\n${text}\n`)
console.log(`${path.relative(ROOT, out)}: ${text.length} знаков. Проверь текст, поставь «статус: включена», запусти node scripts/build-cat.mjs`)
