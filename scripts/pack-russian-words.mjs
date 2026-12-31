// Русский словарь одной строкой ASCII (31.12): слова по алфавиту, у каждого — сколько букв оно берёт у прежнего, свои буквы и номер
// набора флагов. Блоками по 16 слов: нужное находится двоичным поиском прямо в строке, без списка на 140 тысяч слов в памяти.
// Читает lib/ai/agents/russian-words.ts
const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюя'
const ASC = 'abcdefghijklmnopqrstuvwxyz{|}~_='
const encode = (w) => w.replace(/[а-я]/g, (c) => ASC[CYR.indexOf(c)])
/** знаки набора: первые 22 — частые наборы одним знаком, остальные 8 начинают номер из двух знаков */
const CLASS = '0123456789#$%&()*+,./:;<>?[]^'
const digit = (v) => String.fromCharCode(v < 57 ? v + 35 : v + 36)
const BLOCK = 16

/** слово → его флаги */
export function packDictionary(words) {
  const count = new Map()
  for (const f of words.values()) count.set(f, (count.get(f) ?? 0) + 1)
  const classes = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([f]) => f)
  const place = new Map(classes.map((f, i) => [f, i]))
  const mark = (f) => {
    const i = place.get(f)
    return i < 22 ? CLASS[i] : CLASS[22 + Math.floor((i - 22) / 91)] + digit((i - 22) % 91)
  }
  let prev = ''
  const data = [...words]
    .map(([w, f]) => [encode(w), f])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([w, f], i) => {
      const head = i % BLOCK === 0
      if (head) prev = ''
      let n = 0
      while (n < 25 && n < prev.length && n < w.length && prev[n] === w[n]) n++
      prev = w
      return (head ? '!' : '') + String.fromCharCode(65 + n) + w.slice(n) + mark(f)
    })
    .join('')
  return { data, classes: classes.join(' ') }
}
