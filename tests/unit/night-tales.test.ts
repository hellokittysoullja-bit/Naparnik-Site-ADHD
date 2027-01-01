import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ISLAND_POOL } from '@/lib/island-elements'

/**
 * 01.01, видео «было и стало»: кот сказал «Цветы» *подросла*, а карточка — «Редких находок: 19 из 4». Оба видны только тем, кто
 * пользуется давно: находок сотни, и имя последней бывает любого рода и числа («Грибы», «Кит», «Северное сияние»)
 */
const HOME = readFileSync('components/home-screen.tsx', 'utf8')

it('имя находки в рассказе о ночи стоит при слове «находка»: род у него свой', () => {
  const tales = [...HOME.matchAll(/`([^`]*\$\{lastFindName\}[^`]*)`/g)].map((m) => m[1])
  expect(tales.length).toBeGreaterThan(1)
  expect(ISLAND_POOL.some((e) => /[ыи]$/.test(e.name))).toBe(true)
  for (const tale of tales) expect(tale).toContain('находка «${lastFindName}»')
})
it('редкие находки считаются видами, а не штуками', () => {
  expect(HOME).toMatch(/rareFound: new Set\(finds\.filter\(\(f\) => f\.rarity === "rare"\)\.map\(\(f\) => f\.key\)\)\.size/)
})
