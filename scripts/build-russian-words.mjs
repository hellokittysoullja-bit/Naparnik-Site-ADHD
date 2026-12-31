// Собирает lib/ai/agents/russian-words-data.ts из словаря Hunspell А. И. Лебедева (npm dictionary-ru, лицензия BSD, текст —
// в самом файле данных): основы слов и правила окончаний. По нему поиск дел отличает настоящее слово от опечатки.
// Запуск: npm pack dictionary-ru && tar xzf dictionary-ru-*.tgz && node scripts/build-russian-words.mjs ./package
import fs from 'node:fs'
import { packDictionary } from './pack-russian-words.mjs'

const dir = process.argv[2]
const e = (s) => s.replace(/ё/g, 'е')
const aff = fs.readFileSync(`${dir}/index.aff`, 'utf8').split('\n')
const dic = fs.readFileSync(`${dir}/index.dic`, 'utf8').split('\n').slice(1)

// SFX флаг отрезать добавить условие → «флаг добавить отрезать условие»; «ё» и «е» — одна буква, как во всём поиске
const rules = new Set()
for (const l of aff) {
  const m = l.match(/^SFX\s+(\S)\s+([а-яё0]+)\s+([а-яё0]+)\s+(\S+)/)
  if (m) rules.add([m[1], m[3] === '0' ? '' : e(m[3]), m[2] === '0' ? '' : e(m[2]), m[4] === '.' ? '' : e(m[4])].join(' '))
}

const words = new Map()
for (const l of dic) {
  const [w, flags = ''] = l.trim().split('/')
  // аббревиатуры (ЧПУ) и односложные обрывки не нужны; имена (Катя) — такие же настоящие слова
  if (!/^[А-ЯЁа-яё][а-яё-]*$/.test(w) || w.length < 3) continue
  const k = e(w.toLowerCase())
  words.set(k, [...new Set([...(words.get(k) ?? ''), ...flags])].sort().join(''))
}
const { data, classes } = packDictionary(words)
const license = fs.readFileSync(`${dir}/license`, 'utf8').trim().split('\n').map((l) => ` * ${l.replace(/^\* /, '')}`.trimEnd()).join('\n')
fs.writeFileSync('lib/ai/agents/russian-words-data.ts', `// СГЕНЕРИРОВАНО scripts/build-russian-words.mjs из npm dictionary-ru — руками не править. Изменённая версия словаря:
// «ё» заменена на «е», убраны аббревиатуры, основы и правила окончаний переложены в компактный вид (lib/ai/agents/russian-words.ts)
/*
${license}
 */
/** правила окончаний: «флаг добавить отрезать условие» через «|» */
export const RU_RULES = ${JSON.stringify([...rules].join('|'))}
/** наборы флагов: номер набора стоит у каждого слова, частые — первыми */
export const RU_CLASSES = ${JSON.stringify(classes)}
/** слова по алфавиту блоками по 16; как лежат — russian-words.ts */
export const RU_WORDS: string = ${JSON.stringify(data)}
`)
console.log({ words: words.size, rules: rules.size })
