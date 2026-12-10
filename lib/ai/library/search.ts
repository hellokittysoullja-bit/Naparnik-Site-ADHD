import { dataBlock } from '../context'
import { forMatching } from '../guards/normalize'
import type { Book, Passage } from './types'

/**
 * Поиск по книгам кота — BM25 по основам слов (Robertson, Zaragoza 2009; тот же поиск по словам, что половина
 * гибридного поиска памяти OpenClaw). Без модели и без сети: индекс строится в памяти сервера один раз на экземпляр,
 * запрос — доли миллисекунды. Поиск по смыслу (эмбеддинги) добавляется вторым слагаемым, когда книг станет так много,
 * что слов перестанет хватать (research/32-harness-level/README.md).
 *
 * Принцип «книга не идёт в промпт»: в ход попадают 1–3 лучших отрывка и только если реплика правда о том же
 * (порог ниже). «Привет» и «ок» не получают ничего — ни одного лишнего токена.
 */

// Лёгкий стеммер для русского: снимаем одно окончание из списка (длинные первыми), основа не короче 4 букв.
// Не словарь, а правило: «прокрастинация», «прокрастинации», «прокрастинацию» → одна основа
const ENDINGS = [
  'иями', 'ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ией', 'иях', 'ах', 'ях', 'ов', 'ев', 'ей', 'ам', 'ям', 'ом',
  'ем', 'ой', 'ий', 'ый', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'ть', 'ться', 'тся', 'ешь', 'ет', 'ют', 'ут', 'ит',
  'ат', 'ят', 'ем', 'им', 'ла', 'ло', 'ли', 'ия', 'ие', 'ию', 'ии', 'а', 'я', 'о', 'е', 'у', 'ю', 'ы', 'и', 'ь', 'й',
].sort((a, b) => b.length - a.length)

// После окончания основа режется до 7 букв (усечение — обычный приём поиска по русскому тексту): «откладываю» и
// «откладывание», «прокрастинирую» и «прокрастинация» сходятся, хотя окончания и суффиксы у них разные
const STEM_MAX = 7

export function stem(word: string): string {
  if (word.length <= 4) return word
  let w = word
  // возвратное «-ся/-сь» снимается отдельно: «отвлекаюсь» → «отвлекаю» → «отвлека»
  if (/(ся|сь)$/.test(w) && w.length - 2 >= 4) w = w.slice(0, -2)
  for (const e of ENDINGS) {
    if (w.endsWith(e) && w.length - e.length >= 4) {
      w = w.slice(0, -e.length)
      break
    }
  }
  return w.slice(0, STEM_MAX)
}

// Служебные и пустые слова: по ним книги не ищутся
const STOP = new Set(
  'это этот эта эти того этом что как так там тут где кто его она они оно мне меня мой моя мою мои тебя тебе твой для без под над при про или если когда чтобы тоже ещё еще уже было был была были будет есть очень просто только надо нужно можно себя свой свою своих все всех вот вон нет даже потом сейчас тогда здесь который которая которые которых может могу хочу хочет делать сделать сказать знаю знать слушай давай ладно спасибо привет пока всем всего чем чего очень много мало тоже также либо него неё нее ним ними нам вам вас нас них почему зачем потому поэтому дела дело делу делом делах дел ничего нечего ничто никто сегодня завтра вчера хотя опять снова лучше хуже хорошо плохо больше меньше сколько работа работе работу'.split(' '),
)

export function terms(text: string): string[] {
  return (forMatching(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem)
}

type Index = {
  docs: { book: Book; chunk: number; len: number; tf: Map<string, number> }[]
  df: Map<string, number>
  avg: number
}

const cache = new WeakMap<readonly Book[], Index>()

function indexOf(books: readonly Book[]): Index {
  const hit = cache.get(books)
  if (hit) return hit
  const docs: Index['docs'] = []
  const df = new Map<string, number>()
  for (const book of books) {
    book.chunks.forEach((text, chunk) => {
      const t = terms(text)
      const tf = new Map<string, number>()
      for (const w of t) tf.set(w, (tf.get(w) ?? 0) + 1)
      for (const w of tf.keys()) df.set(w, (df.get(w) ?? 0) + 1)
      docs.push({ book, chunk, len: t.length, tf })
    })
  }
  const avg = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length)
  const idx = { docs, df, avg }
  cache.set(books, idx)
  return idx
}

export const LIBRARY_LIMIT = 3
const K1 = 1.2
const B = 0.75

/**
 * Лучшие отрывки к реплике. Отрывок проходит, только если в нём есть хотя бы два разных слова запроса (или одно, если
 * из слов запроса в книгах встречается только одно и оно редкое): одно частое совпадение — не «о том же».
 */
export function searchLibrary(books: readonly Book[], query: string, limit = LIBRARY_LIMIT): Passage[] {
  if (books.length === 0) return []
  const q = [...new Set(terms(query))]
  if (q.length === 0) return []
  const { docs, df, avg } = indexOf(books)
  const n = docs.length
  const idf = new Map(q.map((w) => [w, Math.log(1 + (n - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5))]))
  // два содержательных слова запроса — нужны оба разных совпадения; одно — только если отрывок о нём (ниже).
  // Слова, которых нет в книгах, НЕ выкидываются из счёта: «мама опять звонила» не должна найти абзац по одному «опять»
  // (ревью 09.12: так 26 % обычных реплик получали по 1200 знаков чужих отрывков)
  if (!q.some((w) => df.has(w))) return []
  const need = q.length === 1 ? 1 : 2
  const out: Passage[] = []
  for (const d of docs) {
    let score = 0
    let matched = 0
    for (const w of q) {
      const f = d.tf.get(w)
      if (!f) continue
      matched++
      score += idf.get(w)! * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / avg)))
    }
    if (matched < need) continue
    // одно слово запроса: отрывок о нём (слово в отрывке дважды и чаще) или, в большой библиотеке, слово редкое
    // (в десятой части отрывков и реже; на десятке отрывков «редким» оказывается почти любое слово)
    if (need === 1 && (d.tf.get(q[0]) ?? 0) < 2 && !(n >= 30 && (df.get(q[0]) ?? 0) <= n / 10)) continue
    out.push({ book: d.book, chunk: d.chunk, text: d.book.chunks[d.chunk], score })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Отрывки — блоком данных перед последней репликой человека (как знания): система остаётся одной для всех */
export function renderLibrary(passages: readonly Passage[]): string | undefined {
  if (passages.length === 0) return undefined
  return dataBlock(
    'library',
    { отрывки: passages.map((p) => ({ книга: p.book.author && p.book.author !== '—' ? `${p.book.title}, ${p.book.author}` : p.book.title, текст: p.text })) },
    1000,
  )
}
