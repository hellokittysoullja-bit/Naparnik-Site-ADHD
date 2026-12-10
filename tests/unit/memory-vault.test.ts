import { describe, expect, it } from 'vitest'
import { mergeFrom, plan, shouldRestoreFrom, union } from '@/lib/vault-sync'
import { vaultRoutes } from '@/lib/vault/routes'
import { MemoryVault, VAULT_MAX, VaultError, checkWrite, open, seal, vaultPrint } from '@/lib/vault/store'

const SECRET = 'x'.repeat(40)

function req(method: 'GET' | 'POST', body?: unknown, cookie?: string, all = false) {
  const headers: Record<string, string> = {}
  if (cookie) headers.cookie = cookie
  if (body !== undefined) headers['content-type'] = 'application/json'
  return new Request(`http://localhost/api/vault${all ? '?all=1' : ''}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

describe('сейф памяти: сервер', () => {
  it('шифрует: без секрета значение не прочитать, чужой ключ сейфа тоже не подходит', () => {
    const sealed = seal(SECRET, 'a'.repeat(32), 'naparnik:facts', 'пишу диплом про сон')
    expect(sealed).not.toContain('диплом')
    expect(open(SECRET, 'a'.repeat(32), 'naparnik:facts', sealed)).toBe('пишу диплом про сон')
    expect(open(SECRET, 'b'.repeat(32), 'naparnik:facts', sealed)).toBeNull()
    expect(open('y'.repeat(40), 'a'.repeat(32), 'naparnik:facts', sealed)).toBeNull()
  })

  it('значение нельзя переложить под другое имя, а укороченную метку подлинности сейф не принимает', () => {
    const id = 'a'.repeat(32)
    const sealed = seal(SECRET, id, 'naparnik:facts', '["x"]')
    expect(open(SECRET, id, 'naparnik:plan', sealed)).toBeNull()
    const raw = Buffer.from(sealed.slice(3), 'base64')
    // метка в 4 байта вместо 16 (Node без authTagLength принял бы её)
    const short = `v1.${Buffer.concat([raw.subarray(0, 12), raw.subarray(12, 16), raw.subarray(28)]).toString('base64')}`
    expect(open(SECRET, id, 'naparnik:facts', short)).toBeNull()
  })

  it('пишет только ключи naparnik:* и держит потолок размера', () => {
    expect(() => checkWrite({}, { 'other:key': '1' }, [])).toThrow(VaultError)
    expect(() => checkWrite({}, { 'naparnik:x': 'a'.repeat(600_001) }, [])).toThrow(VaultError)
    const full = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`naparnik:k${i}`, vaultPrint('a'.repeat(VAULT_MAX / 9))]))
    expect(() => checkWrite(full, { 'naparnik:more': 'a'.repeat(1000) }, [])).toThrow(VaultError)
    expect(() => checkWrite({}, { 'naparnik:facts': '[]' }, [])).not.toThrow()
  })

  it('выключен — 404, клиент молчит', async () => {
    const { GET, POST } = vaultRoutes(() => null)
    expect((await GET(req('GET'))).status).toBe(404)
    expect((await POST(req('POST', { set: {} }))).status).toBe(404)
  })

  it('первая запись даёт cookie хозяина; по ней сейф отдаёт отпечатки и значения; без неё — пусто', async () => {
    const store = new MemoryVault()
    const { GET, POST } = vaultRoutes(() => store)
    const put = await POST(req('POST', { set: { 'naparnik:facts': '["пишет диплом"]' } }))
    expect(put.status).toBe(204)
    const set = put.headers.get('set-cookie')!
    expect(set).toMatch(/nmem=[A-Za-z0-9_-]{32}/)
    expect(set).toMatch(/HttpOnly/i)
    const cookie = set.split(';')[0]
    const prints = (await (await GET(req('GET', undefined, cookie))).json()) as { k: Record<string, string> }
    expect(prints.k['naparnik:facts']).toBe(vaultPrint('["пишет диплом"]'))
    expect(set).toMatch(/Path=\//)
    const all = (await (await GET(req('GET', undefined, cookie, true))).json()) as { v: Record<string, string> }
    expect(all.v['naparnik:facts']).toBe('["пишет диплом"]')
    expect(await (await GET(req('GET'))).json()).toEqual({ k: {} })
    // «Забудь всё»: ключа нет на устройстве — сверка удаляет его и в сейфе
    await POST(req('POST', { del: ['naparnik:facts'] }, cookie))
    expect(await (await GET(req('GET', undefined, cookie, true))).json()).toEqual({ v: {}, broken: 0 })
  })

  it('ID сейфа из тела или адреса не принимается — только cookie', async () => {
    const store = new MemoryVault()
    const { POST } = vaultRoutes(() => store)
    const r = await POST(req('POST', { set: { 'naparnik:x': '1' }, id: 'a'.repeat(32) }, 'nmem=bad'))
    expect(r.headers.get('set-cookie')).not.toContain('a'.repeat(32))
  })
})

describe('сейф памяти: устройство', () => {
  it('шлёт только изменённое, удаляет пропавшее', () => {
    const remote = { 'naparnik:a': vaultPrint('1'), 'naparnik:gone': vaultPrint('x') }
    const p = plan({ 'naparnik:a': '1', 'naparnik:b': '2' }, remote)
    expect(p.batches).toEqual([{ 'naparnik:b': '2' }])
    expect(p.del).toEqual(['naparnik:gone'])
  })

  it('большая память уходит пачками', () => {
    const big = { 'naparnik:chatArchive': 'а'.repeat(500_000), 'naparnik:chat': 'б'.repeat(500_000) }
    expect(plan(big, {}).batches).toHaveLength(2)
  })

  it('несверенное устройство (Safari стёр память и метку) НЕ удаляет ничего в сейфе', () => {
    const remote = { 'naparnik:facts': vaultPrint('["пишет диплом"]'), 'naparnik:chatArchive': vaultPrint('[]') }
    // человек успел пройти знакомство заново — у него свой ключ, но факты и архив в сейфе должны уцелеть
    expect(plan({ 'naparnik:onboarding': '{}' }, remote, false).del).toEqual([])
    expect(plan({ 'naparnik:onboarding': '{}' }, remote, true).del.sort()).toEqual(['naparnik:chatArchive', 'naparnik:facts'])
  })

  it('слияние возвращает то, чего нет на устройстве; возврат не целиком — не трогаем ничего', () => {
    const remote = { 'naparnik:facts': 'p1', 'naparnik:starts': 'p2' }
    const back = { v: { 'naparnik:facts': '["x"]', 'naparnik:starts': '[1]' }, broken: 0 }
    // список, записанный на стёртом устройстве до возврата, дополняется накопленным в сейфе, а не затирает его
    expect(mergeFrom({ 'naparnik:starts': '[2]' }, remote, back)).toEqual({ 'naparnik:facts': '["x"]', 'naparnik:starts': '[1,2]' })
    // не расшифровалось (сменили секрет) — ничего
    expect(mergeFrom({}, remote, { ...back, broken: 1 })).toBeNull()
    // пришло не всё, что лежит в сейфе
    expect(mergeFrom({}, remote, { v: { 'naparnik:facts': '["x"]' }, broken: 0 })).toBeNull()
  })

  it('возвращает память, только когда устройство пустое, а в сейфе человек жил', () => {
    const remote = { 'naparnik:starts': 'p' }
    expect(shouldRestoreFrom({}, remote)).toBe(true)
    expect(shouldRestoreFrom({ 'naparnik:theme': 'x' }, remote)).toBe(true)
    expect(shouldRestoreFrom({ 'naparnik:starts': '[]' }, remote)).toBe(false)
    expect(shouldRestoreFrom({}, {})).toBe(false)
  })
})

describe('сейф памяти: размер', () => {
  it('худший архив переписки (1000 реплик по 400 знаков) после сжатия и шифрования — меньше 1 МБ на запрос', () => {
    const line = (i: number) => ({ id: `m${i}`, role: i % 2 ? 'cat' : 'user', text: `реплика ${i}: ${'не могу сесть за курсовую, давай самый маленький шаг '.repeat(8)}`.slice(0, 400), at: '2026-12-09T10:00:00.000Z' })
    const archive = JSON.stringify(Array.from({ length: 1000 }, (_, i) => line(i)))
    const sealed = seal(SECRET, 'a'.repeat(32), 'naparnik:chatArchive', archive)
    expect(sealed.length).toBeLessThan(1_000_000)
    expect(open(SECRET, 'a'.repeat(32), 'naparnik:chatArchive', sealed)).toBe(archive)
  })
})

describe('сейф памяти: защита хранилища', () => {
  it('пустая запись без cookie не заводит сейф', async () => {
    const { POST } = vaultRoutes(() => new MemoryVault())
    const r = await POST(req('POST', { set: {}, del: ['naparnik:x'] }))
    expect(r.status).toBe(204)
    expect(r.headers.get('set-cookie')).toBeNull()
  })
  it('скрипт без cookie не плодит сейфы без счёта', async () => {
    const { POST } = vaultRoutes(() => new MemoryVault())
    const statuses: number[] = []
    for (let i = 0; i < 25; i++) {
      const r = new Request('http://localhost/api/vault', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
        body: JSON.stringify({ set: { 'naparnik:x': String(i) } }),
      })
      statuses.push((await POST(r)).status)
    }
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0)
  })
})

describe('ревью 09.12: сейф не теряет накопленное и не долбит сервер', () => {
  it('старты по id: старые из сейфа + новые с устройства, одинаковый id — версия устройства', () => {
    const vault = JSON.stringify([{ id: 'a', m: 1 }, { id: 'b', m: 2 }])
    const device = JSON.stringify([{ id: 'b', m: 9 }, { id: 'c', m: 3 }])
    expect(JSON.parse(union(vault, device)!)).toEqual([{ id: 'a', m: 1 }, { id: 'b', m: 9 }, { id: 'c', m: 3 }])
    // не списки (настройки) — решает устройство
    expect(union('{"a":1}', '{"a":2}')).toBeNull()
    expect(union('[1]', '[1]')).toBe('[1]')
  })

  it('«забудь всё» до возврата: факты и навыки из сейфа не воскресают, записи «забудь» складываются', () => {
    const remote = { 'naparnik:facts': 'p1', 'naparnik:skills': 'p2', 'naparnik:forgotten': 'p3' }
    const back = { v: { 'naparnik:facts': '[{"id":"f1","text":"боится врачей"}]', 'naparnik:skills': '[{"id":"s1"}]', 'naparnik:forgotten': '[{"id":"a","words":["врач"]}]' }, broken: 0 }
    const local = { 'naparnik:facts': '[]', 'naparnik:skills': '[]', 'naparnik:forgotten': '[{"id":"b","words":null}]' }
    expect(mergeFrom(local, remote, back)).toEqual({ 'naparnik:forgotten': '[{"id":"a","words":["врач"]},{"id":"b","words":null}]' })
  })

  it('значение, которое сервер не примет, не шлётся; отклонённое не шлётся, пока не изменится', () => {
    const huge = 'я'.repeat(590_000) // меньше потолка в знаках, но 1,18 МБ в UTF-8 — тело больше, чем примет сервер
    expect(plan({ 'naparnik:chatArchive': huge }, {}).batches).toEqual([])
    const refused = new Map([['naparnik:facts', vaultPrint('["x"]')]])
    expect(plan({ 'naparnik:facts': '["x"]' }, {}, true, refused).batches).toEqual([])
    expect(plan({ 'naparnik:facts': '["y"]' }, {}, true, refused).batches).toEqual([{ 'naparnik:facts': '["y"]' }])
  })
})
