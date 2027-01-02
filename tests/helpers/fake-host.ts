import { vi } from 'vitest'
import { FakeTelegram } from './fake-telegram'

/**
 * Подставной хостинг: очередь Vercel по HTTP, какой её видит настоящая библиотека @vercel/queue, и живой сайт по своему адресу. Вместе
 * с подставным Telegram проходит весь путь целиком: от страницы подключения до напоминания в назначенную минуту.
 */
export const SITE = 'https://naparnik.test'
type Route = (req: Request) => Promise<Response> | Response
type Letter = { id: number; at: number; dies: number; body: string; tries: number }

export class FakeHost {
  tg = new FakeTelegram()
  letters: Letter[] = []
  /** всё, что хостинг когда-либо видел в письмах */
  posted: string[] = []
  /** очередь отказывает: код и слова */
  refuses: { status: number; error: string } | null = null
  /** живой сайт не отвечает на звонок */
  siteDown = false
  /** чем закончилась каждая доставка и сколько раз письмо звонило живому сайту */
  delivered: { status: number; tries: number }[] = []
  rang = 0
  redis = new Map<string, string>()
  due = new Map<string, number>()
  /** что запрос оставил доделать после ответа (after из next/server) */
  private jobs = new Set<Promise<unknown>>()
  private keys = new Set<string>()
  private next = 1
  private delivering?: Promise<void>

  constructor(private routes: { bell: Route; tick: Route }) {}

  after = (work: unknown) => {
    const job = Promise.resolve(typeof work === 'function' ? (work as () => unknown)() : work).then(
      () => {},
      () => {},
    )
    this.jobs.add(job)
    void job.then(() => this.jobs.delete(job))
  }

  fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.host === 'api.telegram.org') return this.tg.fetch(input, init)
    if (url.host.endsWith('.vercel-queue.com')) return this.queue(url, init)
    if (url.host === 'redis.test') return Response.json({ result: this.command(JSON.parse(String(init.body)) as string[]) })
    if (url.origin === SITE && url.pathname === '/api/tg/tick') {
      this.rang++
      return this.siteDown ? new Response('challenge', { status: 403 }) : this.routes.tick(new Request(url, init))
    }
    throw new Error(`неожиданный запрос: ${url.host}${url.pathname}`)
  }) as typeof globalThis.fetch

  private queue(url: URL, init: RequestInit): Response {
    const h = new Headers(init.headers)
    if (!/^Bearer \S+$/.test(h.get('authorization') ?? '') || !h.get('vqs-deployment-id')) return Response.json({ error: 'unauthorized' }, { status: 401 })
    if (this.refuses) return Response.json({ error: this.refuses.error }, { status: this.refuses.status })
    const [topic, ...rest] = url.pathname.replace('/api/v3/topic/', '').split('/').map(decodeURIComponent)
    if (topic !== 'tg-bell') return Response.json({ error: `чужая тема ${topic}` }, { status: 400 })
    if (init.method === 'POST' && !rest.length) {
      const [delay, keep] = [Number(h.get('vqs-delay-seconds') ?? 0), Number(h.get('vqs-retention-seconds') ?? 86_400)]
      if (!(keep >= 60 && keep <= 7 * 86_400 && delay >= 0 && delay <= keep)) return Response.json({ error: `не тот срок: ${delay} и ${keep}` }, { status: 400 })
      const [key, now] = [h.get('vqs-idempotency-key'), Date.now()]
      const body = Buffer.from(init.body as Uint8Array).toString()
      this.posted.push(`${key} ${body}`)
      if (!key || !this.keys.has(key)) this.letters.push({ id: this.next, at: now + delay * 1000, dies: now + keep * 1000, body, tries: 0 })
      if (key) this.keys.add(key)
      return Response.json({ messageId: String(this.next++) }, { status: 201 })
    }
    const letter = this.letters.find((l) => `lease-${l.id}` === rest[3])
    if (!letter) return Response.json({ error: 'not found' }, { status: 404 })
    if (init.method === 'DELETE') this.letters = this.letters.filter((l) => l !== letter)
    else letter.at = Date.now() + (JSON.parse(String(init.body)) as { visibilityTimeoutSeconds: number }).visibilityTimeoutSeconds * 1000
    return init.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({})
  }

  /** отдать сайту письма, чей час настал: по одному (maxConcurrency), а неподтверждённое — снова */
  private async deliver() {
    this.letters = this.letters.filter((l) => l.dies > Date.now())
    for (const l of this.letters.filter((l) => l.at <= Date.now()).sort((a, b) => a.at - b.at)) {
      l.tries++
      l.at = Date.now() + 90_000
      const iso = (t: number) => new Date(t).toISOString()
      const headers = {
        'content-type': 'application/json',
        'ce-type': 'com.vercel.queue.v2beta',
        'ce-vqsqueuename': 'tg-bell',
        'ce-vqsconsumergroup': 'app_Sapi_Stg_Sbell_Sroute_Dts',
        'ce-vqsmessageid': String(l.id),
        'ce-vqsreceipthandle': `lease-${l.id}`,
        'ce-vqsdeliverycount': String(l.tries),
        'ce-vqscreatedat': iso(l.at),
        'ce-vqsexpiresat': iso(l.dies),
        'ce-vqsvisibilitydeadline': iso(l.at),
        'ce-vqsregion': 'iad1',
      }
      const res = await this.routes.bell(new Request(`${SITE}/api/tg/bell`, { method: 'POST', headers, body: l.body }))
      this.delivered.push({ status: res.status, tries: l.tries })
    }
  }

  private command([cmd, key, ...rest]: (string | number)[]): unknown {
    const k = String(key)
    switch (cmd) {
      case 'GET':
        return this.redis.get(k) ?? null
      case 'MGET':
        return [k, ...rest.map(String)].map((x) => this.redis.get(x) ?? null)
      case 'SET':
        if (rest.includes('NX') && this.redis.has(k)) return null
        this.redis.set(k, String(rest[0]))
        return 'OK'
      case 'DEL':
        return [k, ...rest.map(String)].filter((x) => this.redis.delete(x)).length
      case 'EXPIRE':
        return 1
      case 'ZADD':
        return void this.due.set(String(rest[1]), Number(rest[0]))
      case 'ZREM':
        return this.due.delete(String(rest[0])) ? 1 : 0
      default:
        throw new Error(`подставная база не умеет ${cmd}`)
    }
  }

  /** время идёт: очередь раздаёт письма, сайт доделывает начатое. Когда делать нечего, сразу переходим к следующему письму */
  async live(ms: number) {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      const next = this.delivering || this.jobs.size ? Date.now() + 50 : Math.max(Date.now() + 50, Math.min(end, ...this.letters.map((l) => l.at)))
      await vi.advanceTimersByTimeAsync(Math.min(next, end) - Date.now())
      if (this.letters.some((l) => l.at <= Date.now())) this.delivering ??= this.deliver().finally(() => (this.delivering = undefined))
    }
  }
  /** дождаться ответа, пока время идёт */
  async wait<T>(work: Promise<T> | T): Promise<T> {
    let done = false
    const end = () => void (done = true)
    const p = Promise.resolve(work)
    p.then(end, end)
    for (let i = 0; !done && i < 3000; i++) await this.live(50)
    return p
  }
  /** и всего, что запрос оставил доделать после ответа */
  async quiet() {
    for (let i = 0; (this.jobs.size || this.delivering) && i < 3000; i++) await this.live(50)
  }
}
