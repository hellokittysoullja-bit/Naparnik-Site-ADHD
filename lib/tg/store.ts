import type { Half } from '@/lib/half'
import type { Sphere } from '@/lib/onboarding'

export type Tone = 'soft' | 'short' | 'humor'

/**
 * Обещанное напоминание (30.12). Каждое — своя запись: придёт в свой день и час, что бы человек ни делал потом (разбил другое
 * дело, прислал план с сайта, попросил ещё об одном). Раньше бот помнил одно на всех, и второе молча стирало первое.
 */
export type Call = {
  id: number
  task: string
  /** шаг, на который зовём; пусто — «позови меня завтра в 10» без дела */
  step: string
  /** день и время по часам человека; минуты — с точностью будильника: до минуты или до четверти часа (call.ts, toTheMinute) */
  day: string
  hour: number
  minute: number
  /** 1 — каждый день, 7 — каждую неделю; нет — один раз */
  every?: 1 | 7
  /** site — план с сайта (у каждого дела свой), plan — договорились в разговоре, ask — «напомни …» */
  from: 'site' | 'plan' | 'ask'
  made: number
  /** человек поставил паузу: придёт сразу после неё, в тот же час */
  held?: boolean
  /** «завтра не напоминай»: эти дни у повторяющегося пропускаем, остальные в силе */
  skip?: string[]
  /** «каждый день до пятницы»: последний день повторяющегося */
  until?: string
}
/** О чём звать и что про время уже понятно: бот спросил день или час, или человек поправляет только что обещанное */
export type Asking = Pick<Call, 'task' | 'step' | 'from'> & Partial<Pick<Call, 'day' | 'hour' | 'minute' | 'every' | 'until'>> & {
  /** день назван, но непонятно какой («после праздников»): ближайший не годится */
  needDay?: boolean
  /** переносим уже обещанное: номера («в 10 и в 18» — сразу два) */
  was?: number[]
  /** «напомни» → «завтра в 10»: время сказано, а о чём — ещё нет. Словами человека; «перенеси на завтра» — а какое из них */
  when?: string
  /** спросили «на когда перенести?»: «не надо» оставляет всё как было */
  move?: true
}
/** О чём сейчас речь: «напомни через час» и «отмени» без слов о деле — про это. Взялся за другое — тема другая */
export type Topic = {
  task: string
  step: string
  at: number
  /** номера обещаний; разового, которое уже пришло, в списке больше нет */
  calls?: number[]
  /** made — пообещал, called — напомнил, own — позвал сам, в свой час; deal — разбили дело, выбрали шаг */
  how: 'made' | 'called' | 'own' | 'deal'
  /** когда человек ответил: напомнили утром, а «перенеси на завтра» он пишет вечером — это всё ещё про то же */
  heard?: number
}

/**
 * Всё, что бот помнит о человеке: текущее дело и шаг, время напоминаний и служебные отметки. Реплики разговора — только
 * последние и не дольше суток (history ниже): в Redis они лежат отдельным ключом со сроком жизни.
 */
export type TgUser = {
  id: number
  createdAt: number
  src?: string
  sphere?: Sphere
  task?: string
  steps?: string[]
  stepIdx?: number
  /** Своё приглашение «раз в день»: час по местному времени (9–21) или null — «не надо» */
  hour?: number | null
  /** и минуты */
  minute?: number
  /** час выбрал сам человек («раз в день»); нет — он остался от плана и меняется вместе с ним */
  picked?: boolean
  /** Смещение от UTC в минутах; по умолчанию Москва */
  tz: number
  tone?: Tone
  /**
   * Чего бот ждёт текстом: time — «сколько у тебя сейчас», hour — час или день напоминания, fix — только что пообещал и ждёт
   * разве что «нет, лучше в 12», remind — о чём напомнить, task — дело после «🐾 Разбить задачу»
   */
  awaiting?: 'time' | 'hour' | 'fix' | 'remind' | 'move' | 'task' | null
  /** бот спросил «Помыть что?»: ответ «посуду» — вторая половина этого дела */
  half?: Half
  /** о каком напоминании речь; нет — о ежедневном часе */
  asking?: Asking
  /** обещанные напоминания */
  promised?: Call[]
  /** номер последнего из них: «✕» под старым списком не уберёт чужое */
  lastCall?: number
  /** про часовой пояс уже сказано: второй раз не повторяем */
  zoned?: boolean
  /** когда бот позовёт сам, в выбранный час (мс): своё приглашение не путается с обещанными */
  next?: number
  topic?: Topic
  /** нижняя кнопка «🐾 Разбить задачу» уже показана (клавиатура остаётся в чате, пока её не уберут) */
  menu?: boolean
  /** Напоминаний подряд без ответа — по нему бот пишет реже */
  ignored: number
  lastActive: number
  lastSent?: number
  pausedUntil?: number
  stopped?: boolean
  /** Попрощался после 3 недель тишины — до первого сообщения человека больше не пишет */
  quiet?: boolean
  variant: number
  clicks?: number
  /** план с сайта или из разговора с котом: о нём напоминание */
  plan?: { task: string; firstStep: string; startTime?: string }
  /** не звать раньше этого дня (ГГГГ-ММ-ДД по часам человека): план на завтра не зовёт сегодня (№2) */
  callFrom?: string
  /** отпечаток устройства, с которым связан чат (lib/tg/link.ts): сайт присылает план по своему жетону */
  device?: string
  /** привязка ждёт «Да, связать» в боте: чат уже знаком с ботом, молча переписывать его план и устройство нельзя */
  pendingLink?: { payload: LinkPayload; at: number }
  /**
   * последние реплики разговора с котом: чтобы кот понимал «да, давай» и «а другой шаг?». Не память о человеке:
   * не больше HISTORY_MAX реплик и не старше HISTORY_TTL_MS, потом стираются при следующем сообщении
   */
  history?: { who: 'user' | 'cat'; text: string; at: number }[]
}

/** пока человек не сказал, сколько у него сейчас, — московское время */
export const MSK = 180
/** каким бот видит человека, о котором ещё ничего не знает */
export const newUser = (id: number, now: number): TgUser => ({ id, createdAt: now, tz: MSK, ignored: 0, lastActive: now, variant: 0 })

/** Что сайт передал боту при привязке (живёт LINK_TTL_S секунд, читается один раз) */
export type LinkPayload = { device: string; task?: string; firstStep?: string; startTime?: string; forDate?: string; tz?: number }

export const HISTORY_MAX = 12
export const HISTORY_TTL_MS = 24 * 3_600_000
export const LINK_TTL_S = 15 * 60

/** о чём зовём мы, а не другой сервер */
export type Claimed = { calls: Call[]; own: boolean }

export interface Store {
  getUser(id: number): Promise<TgUser | null>
  saveUser(u: TgUser): Promise<void>
  /** стереть всё о человеке: запись, расписание, связь с устройством */
  deleteUser(u: TgUser): Promise<void>
  /** Поставить следующее напоминание (мс UTC) или снять, если null */
  schedule(id: number, at: number | null): Promise<void>
  /** Кому пора написать */
  due(now: number, limit: number): Promise<number[]>
  countSource(tag: string): Promise<void>
  /** одноразовый код привязки сайта к чату */
  putLink(code: string, payload: LinkPayload): Promise<void>
  /** прочитать и стереть код: второй раз тем же кодом привязаться нельзя */
  takeLink(code: string): Promise<LinkPayload | null>
  /** устройство → чат (null — отвязать) */
  bindDevice(device: string, chatId: number | null): Promise<void>
  chatOfDevice(device: string): Promise<number | null>
  /** апдейт Telegram с этим номером уже приходил (повторная доставка): true — второй раз не обрабатывать */
  seen(updateId: number): Promise<boolean>
  /**
   * Замок на чат: сообщения одного человека обрабатываются по очереди, а не наперегонки (два быстрых сообщения
   * читали одну запись и второе затирало первое). Токен — чтобы снять только свой замок; срок — чтобы упавший
   * обработчик не запер чат навсегда. null — замок занят.
   */
  lock(id: number, ttlMs: number): Promise<string | null>
  unlock(id: number, token: string): Promise<void>
  /**
   * Дождаться, пока записанное ляжет в постоянную память. Своя память (lib/tg/notebook.ts) отвечает сразу, а в канал пишет
   * следом; там, где порядок важен (вычеркнули — и только потом написали человеку), этого надо дождаться. Упало — не легло.
   */
  flush?(): Promise<void>
  /**
   * Сейчас напишем этому человеку об этих обещаниях (own — и своё приглашение): записать, что они вычеркнуты, и узнать, о чём из
   * этого в ту же секунду не зовёт другой сервер. Не записалось — исключение: тогда и писать нельзя. Нет метода — чат заперт на
   * все серверы (lock), и зовём обо всём
   */
  claim?(id: number, calls: Call[], own: boolean): Promise<Claimed>
  /** написали. Не отметились — значит, сервер умер на полуслове, и due вернёт эти обещания в список */
  called?(id: number): Promise<void>
}

const KEY = (id: number) => `tg:u:${id}`
const HIST = (id: number) => `tg:h:${id}`
const DUE = 'tg:due'
/** запись без единого обращения живёт полгода и стирается сама: «пока вы пользуетесь ботом» */
export const USER_TTL_S = 180 * 86_400

/** реплики моложе суток; срок ключа — до конца суток самой старой из них: ни одна не переживёт 24 часа */
export function freshHistory(u: TgUser, now: number) {
  const fresh = (u.history ?? []).filter((h) => now - h.at < HISTORY_TTL_MS).slice(-HISTORY_MAX)
  const ttlS = fresh.length ? Math.max(1, Math.ceil((fresh[0].at + HISTORY_TTL_MS - now) / 1000)) : 0
  return { fresh, ttlS }
}

/**
 * Upstash Redis через REST (без SDK): Vercel сам прописывает KV_REST_API_URL/KV_REST_API_TOKEN, когда владелец
 * подключает Upstash в разделе Storage; старые названия UPSTASH_REDIS_REST_* тоже понимаем.
 */
export class RedisStore implements Store {
  constructor(
    private url: string,
    private token: string,
  ) {}

  private async cmd<T>(...args: (string | number)[]): Promise<T | null> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: JSON.stringify(args),
    })
    const json = (await res.json()) as { result?: T; error?: string }
    if (json.error) throw new Error(`redis: ${json.error}`)
    return json.result ?? null
  }

  async getUser(id: number) {
    const [raw, hist] = (await this.cmd<(string | null)[]>('MGET', KEY(id), HIST(id))) ?? []
    if (!raw) return null
    const u = JSON.parse(raw) as TgUser
    const history = hist ? (JSON.parse(hist) as NonNullable<TgUser['history']>).filter((h) => Date.now() - h.at < HISTORY_TTL_MS) : []
    return history.length ? { ...u, history } : u
  }
  async saveUser(u: TgUser) {
    const rest: TgUser = { ...u, history: undefined }
    const { fresh, ttlS } = freshHistory(u, Date.now())
    await this.cmd('SET', KEY(u.id), JSON.stringify(rest), 'EX', USER_TTL_S)
    if (fresh.length) await this.cmd('SET', HIST(u.id), JSON.stringify(fresh), 'EX', ttlS)
    else await this.cmd('DEL', HIST(u.id))
    if (u.device) await this.cmd('EXPIRE', `tg:dev:${u.device}`, USER_TTL_S)
  }
  async deleteUser(u: TgUser) {
    await this.cmd('DEL', KEY(u.id), HIST(u.id))
    await this.cmd('ZREM', DUE, String(u.id))
    // связь устройства стираем, только если она ведёт на этот чат: устройство могли привязать к другому чату
    if (u.device && (await this.chatOfDevice(u.device)) === u.id) await this.cmd('DEL', `tg:dev:${u.device}`)
  }
  async schedule(id: number, at: number | null) {
    if (at === null) await this.cmd('ZREM', DUE, String(id))
    else await this.cmd('ZADD', DUE, at, String(id))
  }
  async due(now: number, limit: number) {
    const ids = await this.cmd<string[]>('ZRANGEBYSCORE', DUE, '-inf', now, 'LIMIT', 0, limit)
    return (ids ?? []).map(Number)
  }
  async countSource(tag: string) {
    await this.cmd('HINCRBY', 'tg:src', tag, 1)
  }
  async putLink(code: string, payload: LinkPayload) {
    await this.cmd('SET', `tg:link:${code}`, JSON.stringify(payload), 'EX', LINK_TTL_S)
  }
  async takeLink(code: string) {
    const raw = await this.cmd<string>('GETDEL', `tg:link:${code}`)
    return raw ? (JSON.parse(raw) as LinkPayload) : null
  }
  async bindDevice(device: string, chatId: number | null) {
    if (chatId === null) await this.cmd('DEL', `tg:dev:${device}`)
    else await this.cmd('SET', `tg:dev:${device}`, String(chatId), 'EX', USER_TTL_S)
  }
  async chatOfDevice(device: string) {
    const raw = await this.cmd<string>('GET', `tg:dev:${device}`)
    return raw ? Number(raw) : null
  }
  async seen(updateId: number) {
    // SET NX: null — ключ уже был, значит апдейт приходил
    return (await this.cmd<string>('SET', `tg:upd:${updateId}`, '1', 'NX', 'EX', 3600)) === null
  }
  /** сделать один раз за всю жизнь базы: true — первый */
  async once(what: string) {
    return (await this.cmd<string>('SET', `tg:once:${what}`, '1', 'NX')) === 'OK'
  }
  async lock(id: number, ttlMs: number) {
    const token = crypto.randomUUID()
    return (await this.cmd<string>('SET', `tg:lock:${id}`, token, 'NX', 'PX', ttlMs)) === 'OK' ? token : null
  }
  async unlock(id: number, token: string) {
    // снять, только если замок всё ещё наш (свой истёк и его взял другой — не трогаем)
    await this.cmd('EVAL', "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end", 1, `tg:lock:${id}`, token)
  }
}

/** Память без базы: для локальной проверки и тестов. Нет ни Upstash, ни своего канала — бот отвечает, но напоминаний нет. */
export class MemoryStore implements Store {
  users = new Map<number, TgUser>()
  dueAt = new Map<number, number>()
  sources = new Map<string, number>()
  async getUser(id: number) {
    const u = this.users.get(id)
    return u ? structuredClone(u) : null
  }
  async saveUser(u: TgUser) {
    const { fresh } = freshHistory(u, this.now())
    this.users.set(u.id, structuredClone({ ...u, history: fresh.length ? fresh : undefined }))
  }
  async deleteUser(u: TgUser) {
    this.users.delete(u.id)
    this.dueAt.delete(u.id)
    if (u.device && this.devices.get(u.device) === u.id) this.devices.delete(u.device)
  }
  async schedule(id: number, at: number | null) {
    if (at === null) this.dueAt.delete(id)
    else this.dueAt.set(id, at)
  }
  async due(now: number, limit: number) {
    return [...this.dueAt].filter(([, at]) => at <= now).sort((a, b) => a[1] - b[1]).slice(0, limit).map(([id]) => id)
  }
  async countSource(tag: string) {
    this.sources.set(tag, (this.sources.get(tag) ?? 0) + 1)
  }
  links = new Map<string, { payload: LinkPayload; until: number }>()
  devices = new Map<string, number>()
  /** часы для тестов срока кода */
  now: () => number = () => Date.now()
  async putLink(code: string, payload: LinkPayload) {
    this.links.set(code, { payload, until: this.now() + LINK_TTL_S * 1000 })
  }
  async takeLink(code: string) {
    const hit = this.links.get(code)
    this.links.delete(code)
    return hit && hit.until > this.now() ? hit.payload : null
  }
  async bindDevice(device: string, chatId: number | null) {
    if (chatId === null) this.devices.delete(device)
    else this.devices.set(device, chatId)
  }
  async chatOfDevice(device: string) {
    return this.devices.get(device) ?? null
  }
  locks = new Map<number, { token: string; until: number }>()
  async lock(id: number, ttlMs: number) {
    const held = this.locks.get(id)
    if (held && held.until > Date.now()) return null
    const token = crypto.randomUUID()
    this.locks.set(id, { token, until: Date.now() + ttlMs })
    return token
  }
  async unlock(id: number, token: string) {
    if (this.locks.get(id)?.token === token) this.locks.delete(id)
  }
  updates = new Set<number>()
  async seen(updateId: number) {
    if (this.updates.has(updateId)) return true
    this.updates.add(updateId)
    return false
  }
}
