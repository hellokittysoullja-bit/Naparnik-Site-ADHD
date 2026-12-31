// Из чего состоит код страницы: node weight.mjs <порт> <путь> [сколько строк]
//
// Нужна сборка с картами исходников (productionBrowserSourceMaps: true) и запуск из папки, где лежит её .next. Вес — сжатый, делится
// между файлами пропорционально. «Библиотеку убрал» — правда только после этой проверки: сборщик любит тянуть её другим путём.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'

const [, , port = '3000', path = '/app/chat', top = '40'] = process.argv
const { SourceMapConsumer } = createRequire(createRequire(import.meta.url).resolve('postcss/package.json'))('source-map-js')
const CHUNKS = '.next/static/chunks/'

const html = await (await fetch(`http://localhost:${port}${path}`)).text()
const files = [...new Set([...html.matchAll(/\/_next\/static\/chunks\/([\w.~-]+\.js)/g)].map((m) => m[1]))]
const weight = new Map()
const add = (name, bytes) => weight.set(name, (weight.get(name) ?? 0) + bytes)
const nameOf = (source) => {
  const file = String(source ?? '(обёртка сборщика)').replace(/^turbopack:\/\/\/\[project\]\//, '')
  return /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1] ?? file
}
let total = 0
for (const file of files) {
  const code = readFileSync(CHUNKS + file, 'utf8')
  const bytes = gzipSync(code).length
  total += bytes
  const map = CHUNKS + (/sourceMappingURL=(\S+)\s*$/.exec(code)?.[1] ?? '—')
  if (!existsSync(map)) {
    add(`(без карты) ${file}`, bytes)
    continue
  }
  const lines = code.split('\n')
  let from = null
  new SourceMapConsumer(JSON.parse(readFileSync(map, 'utf8'))).eachMapping((m) => {
    if (from) {
      const end = from.generatedLine === m.generatedLine ? m.generatedColumn : lines[from.generatedLine - 1].length
      add(nameOf(from.source), (Math.max(0, end - from.generatedColumn) * bytes) / code.length)
    }
    from = m
  }, null, SourceMapConsumer.GENERATED_ORDER)
}
console.log(`${path}: ${files.length} файлов, ${(total / 1024).toFixed(1)} КБ сжатыми`)
for (const [name, bytes] of [...weight].sort((a, b) => b[1] - a[1]).slice(0, +top)) console.log((bytes / 1024).toFixed(1).padStart(7), name)
