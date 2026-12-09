import { NextResponse } from 'next/server'
import { z } from 'zod'
import { fail, handle, rateLimit, readJsonBody, sameOrigin } from '@/lib/api-guard'
import { VAULT_COOKIE, VAULT_TTL_S, VaultError, isVaultId, newVaultId, type VaultStore } from './store'

/**
 * Сейф памяти (lib/vault/store.ts). GET — отпечатки ключей (что лежит), GET ?all=1 — сами значения (возврат на
 * пустое устройство), POST { set, del } — сверка. Хозяин — только cookie сейфа (`__Host-nmem`), которую ставит этот маршрут: ID из
 * тела или адреса не читается никогда. Выключен (нет NEXT_PUBLIC_MEMORY_VAULT=on, Redis или секрета) — 404, клиент молчит.
 */

const Body = z.object({
  set: z.record(z.string(), z.string()).default({}),
  del: z.array(z.string()).max(200).default([]),
})

function vaultId(req: Request): string | undefined {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === VAULT_COOKIE) {
      const v = part.slice(i + 1).trim()
      return isVaultId(v) ? v : undefined
    }
  }
  return undefined
}

const noStore = { 'Cache-Control': 'no-store' }

export function vaultRoutes(getStore: () => VaultStore | null) {
  const GET = handle(async (req) => {
    sameOrigin(req)
    rateLimit(req, 'vault-get', 60)
    const vault = getStore()
    if (!vault) return fail(404)
    const id = vaultId(req)
    const all = new URL(req.url).searchParams.get('all') === '1'
    if (!id) return NextResponse.json(all ? { v: {}, broken: 0 } : { k: {} }, { headers: noStore })
    if (!all) return NextResponse.json({ k: await vault.prints(id) }, { headers: noStore })
    const { values, broken } = await vault.values(id)
    return NextResponse.json({ v: values, broken }, { headers: noStore })
  })

  const POST = handle(async (req) => {
    sameOrigin(req)
    rateLimit(req, 'vault-put', 60)
    const vault = getStore()
    if (!vault) return fail(404)
    const parsed = Body.safeParse(await readJsonBody(req, 1_200_000))
    if (!parsed.success) return fail(400)
    const known = vaultId(req)
    // новый сейф — только с настоящей памятью и не чаще 20 в час с одного посетителя: иначе скрипт без cookie плодил бы
    // сейфы по 4 МБ и забивал хранилище
    if (!known) {
      if (Object.keys(parsed.data.set).length === 0) return new NextResponse(null, { status: 204, headers: noStore })
      rateLimit(req, 'vault-new', 20, 3_600_000)
    }
    const id = known ?? newVaultId()
    try {
      // проверка потолков и запись — атомарно в хранилище (Lua в Redis): параллельные запросы их не обходят
      await vault.write(id, parsed.data.set, parsed.data.del)
    } catch (e) {
      if (e instanceof VaultError) return fail(e.status)
      throw e
    }
    const res = new NextResponse(null, { status: 204, headers: noStore })
    // продлевается при каждой записи: пока человек возвращается хоть раз в 400 дней, сейф живёт
    res.cookies.set({
      name: VAULT_COOKIE,
      value: id,
      maxAge: VAULT_TTL_S,
      // __Host- требует path=/ и запрещает Domain: соседний поддомен не подсунет свою cookie
      path: '/',
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
    })
    return res
  })
  return { GET, POST }
}

