import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { twMerge } from 'tailwind-merge'
import { describe, expect, it } from 'vitest'
import { buttonVariants } from '@/components/ui/button'
import { mergeClasses } from '@/lib/merge-classes'

/**
 * lib/merge-classes.ts вместо tailwind-merge (31.12): библиотека осталась только здесь, образцом. Ответ обязан совпадать буква
 * в букву на всём, что есть в продукте: каждый вид и размер кнопки с каждой строкой классов, которая стоит у кнопки в коде.
 */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx$/.test(e.name) ? [join(dir, e.name)] : []))
const code = [...files('components'), ...files('app')].map((f) => readFileSync(f, 'utf8'))

const VARIANTS = ['default', 'outline', 'secondary', 'ghost', 'destructive', 'link'] as const
const SIZES = ['default', 'xs', 'sm', 'lg', 'icon', 'icon-xs', 'icon-sm', 'icon-lg'] as const
/** строки классов у <Button …>, у плашек с ответом кота и у кнопок звонка */
const mine = new Set(
  code.flatMap((src) =>
    [...src.matchAll(/<(?:Button|CatAnswer|CallButtons)\b[\s\S]*?(?:\/>|>\s*\n)/g)].flatMap((tag) => [...tag[0].matchAll(/className="([^"]+)"/g)].map((m) => m[1])),
  ),
)

describe('склейка классов: так же, как tailwind-merge, но без него в телефоне', () => {
  it('каждая кнопка продукта, во всех видах и размерах', () => {
    expect(mine.size).toBeGreaterThan(12)
    const bad: string[] = []
    for (const variant of VARIANTS)
      for (const size of SIZES)
        for (const className of ['', ...mine]) {
          const all = buttonVariants({ variant, size, className })
          if (mergeClasses(all) !== twMerge(all)) bad.push(`${variant} ${size} «${className}»`)
        }
    expect(bad).toEqual([])
  })

  it('каждый вызов cn(…) в коде: все его строки вместе и по одной', () => {
    const calls = code.flatMap((src) => [...src.matchAll(/\bcn\(([\s\S]*?)\)\s*[}\n,:;]/g)].map((m) => [...m[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map((s) => s[1] ?? s[2])))
    expect(calls.length).toBeGreaterThan(3)
    for (const strings of calls) for (const all of [strings.join(' '), ...strings, ...[...mine].map((m) => `${strings.join(' ')} ${m}`)]) expect(mergeClasses(all)).toBe(twMerge(all))
  })

  it('что угодно из этих же классов в любом порядке', () => {
    const words = [...new Set([...VARIANTS.flatMap((variant) => SIZES.flatMap((size) => buttonVariants({ variant, size }).split(' '))), ...[...mine].flatMap((m) => m.split(/\s+/))])].filter(Boolean)
    let seed = 7
    const dice = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    for (let i = 0; i < 3000; i++) {
      const all = [...new Set(Array.from({ length: 3 + dice(12) }, () => words[dice(words.length)]))].join(' ')
      expect(mergeClasses(all), all).toBe(twMerge(all))
    }
  })
})
