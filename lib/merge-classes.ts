/**
 * Поздний класс отменяет ранний о том же самом: у кнопки высота h-8, а экран просит h-14 — остаётся h-14. Раньше это делал
 * tailwind-merge: он знает все классы на свете и ехал на каждый экран (8 КБ сжатыми, 31.12). Нам хватает десятка групп; что
 * ответ тот же самый на каждой кнопке и плашке продукта, проверяет tests/unit/merge-classes.test.ts — он и подскажет, если
 * понадобится новая группа.
 */
const GROUPS: [RegExp, ...string[]][] = [
  // что за класс, его группа и группы, которые он отменяет вместе со своей
  [/^size-/, 'size', 'w', 'h'],
  [/^h-/, 'h'],
  [/^w-/, 'w'],
  [/^min-h-/, 'min-h'],
  [/^min-w-/, 'min-w'],
  [/^max-w-/, 'max-w'],
  [/^px-/, 'px', 'pl', 'pr'],
  [/^py-/, 'py', 'pt', 'pb'],
  [/^p([lrtb])-/, 'p'],
  [/^m([lrtb])-/, 'm'],
  [/^gap-/, 'gap'],
  [/^rounded(-|$)/, 'rounded'],
  [/^font-(medium|semibold|bold|extrabold)$/, 'font-weight'],
  [/^text-(xs|sm|base|lg|xl|\[[\d.]+(px|rem)\])$/, 'text-size', 'leading'],
  [/^text-(balance|pretty|nowrap|wrap)$/, 'text-wrap'],
  [/^text-/, 'text-color'],
  [/^leading-/, 'leading'],
  [/^whitespace-/, 'whitespace'],
  [/^items-/, 'items'],
  [/^justify-/, 'justify'],
  [/^self-/, 'self'],
  [/^shrink(-|$)/, 'shrink'],
  [/^flex-(row|col|wrap|nowrap)$/, 'flex-way'],
  [/^flex-/, 'flex', 'shrink'],
  [/^(inline-)?(flex|grid|block)$|^hidden$/, 'display'],
  [/^bg-clip-/, 'bg-clip'],
  [/^bg-/, 'bg'],
  [/^border(-\d)?$/, 'border-width'],
  [/^border-/, 'border-color'],
  [/^opacity-/, 'opacity'],
  [/^transition(-|$)/, 'transition'],
  [/^ring(-\d+)?$/, 'ring-width'],
  [/^ring-/, 'ring-color'],
]

/** «hover:», «[&_svg]:» и другие условия — отдельно от самого класса: h-8 и hover:h-8 друг другу не мешают */
function parts(cls: string): [string, string] {
  let depth = 0
  for (let i = cls.length - 1; i > 0; i--) {
    const c = cls[i]
    if (c === ']' || c === ')') depth++
    else if (c === '[' || c === '(') depth--
    else if (c === ':' && !depth) return [cls.slice(0, i + 1), cls.slice(i + 1)]
  }
  return ['', cls]
}

const known = new Map<string, string>()
export function mergeClasses(all: string): string {
  let out = known.get(all)
  if (out !== undefined) return out
  const taken = new Set<string>(), keep: string[] = []
  for (const cls of all.split(/\s+/).filter(Boolean).reverse()) {
    const [when, name] = parts(cls), strong = name.startsWith('!') || name.endsWith('!')
    const group = GROUPS.find(([is]) => is.test(name.replace(/^!|!$/, '')))
    if (group) {
      const side = group[1] === 'p' || group[1] === 'm' ? name.replace(/^!/, '')[1] : '', id = `${when}${strong ? '!' : ''}`
      if (taken.has(id + group[1] + side)) continue
      for (const g of group.slice(1) as string[]) taken.add(id + g + (g === group[1] ? side : ''))
    }
    keep.push(cls)
  }
  out = keep.reverse().join(' ')
  known.set(all, out)
  return out
}
