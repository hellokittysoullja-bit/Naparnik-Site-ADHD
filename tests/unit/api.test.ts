import { describe, expect, it } from 'vitest'
import { POST as companion } from '@/app/api/companion/route'
import { POST as breakdown } from '@/app/api/breakdown/route'
import { POST as voice } from '@/app/api/session-voice/route'
import { POST as compile } from '@/app/api/compile/route'
import { POST as estimate } from '@/app/api/estimate/route'
import { breakable, startOf, TASK_MAX } from '@/lib/break-task'
import { cutDump } from '@/lib/dump'

let ip = 0
/** у каждого запроса свой IP, чтобы тесты не упирались в лимит друг друга */
function post(body: string, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': `10.0.0.${++ip}`, ...headers },
    body,
  })
}

describe('API: вход проверяется до вызова модели', () => {
  it('битый JSON → 400 без тела', async () => {
    const res = await companion(post('{bad'))
    expect(res.status).toBe(400)
    expect(await res.text()).toBe('')
  })

  it('чужая форма тела → 400', async () => {
    expect((await companion(post('{"messages":"x"}'))).status).toBe(400)
    expect((await companion(post('{"messages":[],"memory":{}}'))).status).toBe(400)
  })

  it('file-часть (сервер скачал бы чужой URL) выбрасывается — без текста запрос пуст → 400', async () => {
    const body = JSON.stringify({
      messages: [{ id: '1', role: 'user', parts: [{ type: 'file', mediaType: 'image/png', url: 'http://127.0.0.1:9/x.png' }] }],
    })
    expect((await companion(post(body))).status).toBe(400)
  })

  it('тело больше потолка → 413', async () => {
    expect((await breakdown(post(JSON.stringify({ task: 'а'.repeat(40_000) })))).status).toBe(413)
  })

  it('запрос с чужого сайта → 403', async () => {
    const res = await breakdown(post('{"task":"убрать стол"}', { 'sec-fetch-site': 'cross-site' }))
    expect(res.status).toBe(403)
  })

  it('moment вне списка (в т.ч. __proto__) → 400', async () => {
    expect((await voice(post('{"moment":"__proto__","task":"x"}'))).status).toBe(400)
  })

  it('лимит запросов с одного IP → 429 с Retry-After', async () => {
    const req = () => post('{"task":"ab"}', { 'x-real-ip': '10.9.9.9' }) // невалидно (min 3) — модель не зовётся
    const codes: number[] = []
    for (let i = 0; i < 12; i++) codes.push((await breakdown(req())).status)
    expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true)
    const last = await breakdown(req())
    expect(last.status).toBe(429)
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('Safari < 16.4 без Sec-Fetch-Site: чужой Origin → 403, свой проходит дальше', async () => {
    const evil = await breakdown(post('{"task":"ab"}', { origin: 'https://evil.example' }))
    expect(evil.status).toBe(403)
    expect((await breakdown(post('{"task":"ab"}', { origin: 'null' }))).status).toBe(403)
    // свой адрес — дальше, до проверки тела (task короче 3 → 400, модель не зовётся)
    expect((await breakdown(post('{"task":"ab"}', { origin: 'http://localhost' }))).status).toBe(400)
  })

  it('не JSON (text/plain — «простой» запрос чужой формы) → 415 без тела', async () => {
    for (const route of [breakdown, voice, companion]) {
      const res = await route(post('{"task":"убрать стол"}', { 'content-type': 'text/plain' }))
      expect(res.status).toBe(415)
      expect(await res.text()).toBe('')
    }
  })

  it('бесконечное тело без Content-Length обрывается на потолке, а не читается в память целиком', async () => {
    const chunk = new Uint8Array(64 * 1024).fill(32)
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(chunk) })
    const req = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '10.8.8.8' },
      body: endless,
      duplex: 'half',
    } as RequestInit)
    const res = await Promise.race([
      companion(req),
      new Promise<Response>((r) => setTimeout(() => r(new Response(null, { status: 599 })), 3000)),
    ])
    expect(res.status).toBe(413)
  })
})

/**
 * Сервер не отказывает человеку (29.12, №67, 164): база и помощь бесплатны и не упираются в лимит обращений к модели, длинные
 * слова обрезаются, а не отклоняются, без ключей и денег на модель разбивка всё равно отвечает планом
 */
describe('API: понятная просьба не получает отказа', () => {
  const ask = async (body: unknown, headers: Record<string, string> = {}) => {
    const res = await breakdown(post(JSON.stringify(body), headers))
    return { status: res.status, ...((await res.json().catch(() => ({}))) as { steps?: string[] | null; source?: string; care?: string; unclear?: boolean }) }
  }
  const LONG = 'Собрать документы на визу и ничего не забыть: '.repeat(200)

  it('лимит на модель исчерпан — дела из базы, помощь и опасное дело отвечают как прежде', async () => {
    const same = { 'x-real-ip': '10.8.8.8' }
    // двенадцать негодных запросов с одного адреса: перебором маршрут закрыт
    for (let i = 0; i < 12; i++) await breakdown(post('{"task":"ab"}', same))
    expect((await breakdown(post('{"task":"Собрать дирижабль из спичек"}', same))).status).toBe(429)
    for (let i = 0; i < 12; i++) expect(await ask({ task: 'помыть посуду' }, same)).toMatchObject({ status: 200, source: 'library' })
    expect(await ask({ task: 'не хочу жить' }, same)).toMatchObject({ status: 200, care: 'life', steps: null })
    expect(await ask({ task: 'вызвать скорую' }, same)).toMatchObject({ status: 200, care: '103' })
  })

  it('ключей нет: понятное дело получает простой план, набор букв — просьбу написать словами', async () => {
    expect(await ask({ task: 'Собрать дирижабль из спичек' })).toMatchObject({ status: 200, source: 'simple' })
    expect(await ask({ task: 'фывапролд' })).toMatchObject({ status: 200, steps: null, unclear: true })
  })

  it('«Ещё мельче» у шага длинного дела: дело, шаг и дюжина соседних шагов — и с запасом на память кота', async () => {
    const start = startOf(LONG)
    const facts = Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, category: 'about', text: LONG.slice(0, 160), source: 'stated', status: 'active' }))
    const body = { task: start, more: true, parent: start, siblings: Array.from({ length: 12 }, () => start), memory: { facts } }
    expect(JSON.stringify(body).length).toBeLessThan(32 * 1024)
    const r = await ask(body)
    expect(r.status).toBe(200)
    expect(r.steps?.length).toBeGreaterThan(1)
    // сервер режет сам, если телефон (старая вкладка) прислал слова целиком
    expect((await ask({ task: LONG.slice(0, 5000), parent: LONG.slice(0, 5000) })).status).toBe(200)
  })

  it('странные поля не роняют разбивку: берём дело, остальное отбрасываем', async () => {
    const odd = { parent: 5, siblings: 'x', more: 'да', energy: 'огонь', fineness: null, memory: [1, 2] }
    expect(await ask({ task: 'помыть посуду', ...odd })).toMatchObject({ status: 200, source: 'library' })
  })

  it('«Оценить время»: сто шагов по триста знаков — минуты на каждый', async () => {
    const steps = Array.from({ length: 100 }, (_, i) => `${i} ${LONG}`.slice(0, TASK_MAX))
    const res = await estimate(post(JSON.stringify({ task: LONG, steps })))
    expect(res.status).toBe(200)
    const data = (await res.json()) as { minutes: number[]; total: { work: number } }
    expect(data.minutes).toHaveLength(100)
    expect(data.minutes.every((m) => m > 0)).toBe(true)
    expect(data.total.work).toBeGreaterThan(0)
  })

  it('«Вывали всё»: самый длинный кусок, который шлёт телефон, сервер принимает целиком', async () => {
    const all = Array.from({ length: 300 }, (_, i) => `Позвонить клиенту номер ${1000 + i} 😀`).join('\n')
    const [now, later] = cutDump(all)
    expect(now + later).toBe(all)
    const res = await compile(post(JSON.stringify({ text: now })))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { items: string[] }).items).toHaveLength(now.trim().split('\n').length)
  })

  it('начало длинного дела, которое шлёт телефон, — само понятное дело: сервер его принимает', async () => {
    for (const t of [LONG, `${'а '.repeat(200)}`, `${'😀'.repeat(400)} помыть посуду`]) {
      const start = startOf(t)
      expect(start.length).toBeLessThanOrEqual(TASK_MAX)
      const r = await ask({ task: start })
      expect(r.status, t.slice(0, 20)).toBe(200)
      expect(Boolean(r.steps?.length || r.unclear), t.slice(0, 20)).toBe(true)
      expect(breakable(start), t.slice(0, 20)).toBe(breakable(t.slice(0, TASK_MAX)))
    }
  })
})
