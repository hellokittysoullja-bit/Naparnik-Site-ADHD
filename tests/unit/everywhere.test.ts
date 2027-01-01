import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Сторож правил, которые обязаны стоять ВЕЗДЕ (29.12). «Проверка стоит на каждом поле» было написано в CLAUDE.md, а правка
 * дела, имя кота и тест СДВГ её пропускали. Поэтому места ищет сам тест: новое поле, слой или загрузка роняет его, пока их
 * не внесли в список с ответом «чем проверяется» и не написали сценарий в e2e.
 */
const root = join(__dirname, '../..')
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
const src = (f: string) => readFileSync(join(root, f), 'utf8')
/** без комментариев: правило ищем в коде, а не в рассказе о нём */
const code = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
const screens = [...walk('components'), ...walk('app').filter((f) => !f.startsWith('app/api/'))]
// база в телефоне — не экран: отдельный поток, который отвечает вместо сервера (tests/unit/pocket-base.test.ts)
const client = [...screens, ...walk('hooks'), ...walk('lib').filter((f) => !/^lib\/(?:(?:ai|tg|vault)\/|pocket-base\.worker)/.test(f))]
const having = (files: string[], rule: RegExp) => files.filter((f) => rule.test(code(f))).sort()

/** кто кого тянет за собой: пути от экрана до каждого файла */
const file = (from: string, to: string) => {
  const base = to.startsWith('@/') ? to.slice(2) : to.startsWith('.') ? join(from, '..', to) : ''
  return base && ['', '.ts', '.tsx', '/index.ts'].map((x) => base + x).find((p) => /\.tsx?$/.test(p) && existsSync(join(root, p)))
}
/** что файл тянет сразу: import и export … from; типы и import() не в счёт */
const next = (f: string) => [...code(f).matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => file(f, m[1])).filter((p): p is string => Boolean(p))
const reach = (from: string[]) => {
  const way = new Map(from.map((f) => [f, f]))
  for (const [f, path] of way) for (const to of next(f)) if (!way.has(to)) way.set(to, `${path} → ${to}`)
  return way
}

/** поля со своими словами: ползунки, время, файлы и галочки словами не бывают */
const FIELD = /<(?:input|textarea)(?=[\s>])(?:(?!\/>|<\/textarea>)[\s\S])*?(?:\/>|<\/textarea>)/g
const written = screens.filter((f) => (code(f).match(FIELD) ?? []).some((m) => !/type="(?:range|time|date|file|checkbox|radio|hidden)"/.test(m))).sort()

type Rule = { care: RegExp; draft: RegExp }
const FIELDS: Record<string, Rule> = {
  'components/home-camp.tsx': { care: /if \(trouble\(\)\) return/, draft: /saveDraft\("home"/ },
  'components/focus-session.tsx': { care: /trouble\(/, draft: /saveDraft\('focus'[\s\S]*saveDraft\('thought'/ },
  // мысль на дневном фоне: и беду, и черновик ведёт focus-session (saveThought, setThought)
  'components/focus-day.tsx': { care: /onSave\(\)/, draft: /onChange\(e\.target\.value\)/ },
  'components/dump-box.tsx': { care: /found\.care/, draft: /saveDraft\("dump"/ },
  'components/deal-editor.tsx': { care: /if \(trouble\(\)\) return/, draft: /saveDraft\(keyOf\(deal\)/ },
  // название дела ждёт в черновике; слова про страх — нет: под тем полем написано, что они не сохраняются
  'components/stuck-wizard.tsx': { care: /trouble\(word\)/, draft: /saveDraft\(DRAFT/ },
  'components/onboarding/first-run.tsx': { care: /trouble\(/, draft: /saveDraft\(DEAL_DRAFT[\s\S]*saveDraft\(STEP_DRAFT/ },
  // переписка: на беду отвечают companion-chat (careOf) и сервер
  'components/chat-composer.tsx': { care: /onSend|onSubmit/, draft: /saveDraft\(DRAFT/ },
  'components/cat-name.tsx': { care: /careOf\(name\)/, draft: /saveDraft\('name'/ },
  // свой шаг из теста проверяет Фокус, куда он ведёт
  'components/sdvg/sdvg-test.tsx': { care: /careOf\(name\)/, draft: /saveDraft\(NAME_DRAFT[\s\S]*saveDraft\(STEP_DRAFT/ },
  // «Когда …»: слова сразу ложатся в план на завтра и после обновления берутся из него
  'components/sdvg/after-session.tsx': { care: /careOf\(cue\)/, draft: /setItem\(PLAN_KEY/ },
}
describe('каждое поле, где пишут свои слова', () => {
  it('известно этому списку', () => expect(written).toEqual(Object.keys(FIELDS).sort()))
  it('ведёт беду к помощи', () => expect(Object.keys(FIELDS).filter((f) => !FIELDS[f].care.test(code(f)))).toEqual([]))
  it('не теряет набранное', () => expect(Object.keys(FIELDS).filter((f) => !FIELDS[f].draft.test(code(f)))).toEqual([]))
})

describe('каждый слой поверх экрана закрывается по «Назад», а не уводит с экрана', () => {
  // лист, меню, подложка «нажми мимо»; рисованные фоны (pointer-events-none) слоями не считаются
  const layers = screens.filter((f) => /\srole="(?:dialog|menu)"/.test(code(f)) || [...code(f).matchAll(/className=(?:"|\{`)([^"`]*fixed inset-0[^"`]*)/g)].some((m) => !m[1].includes('pointer-events-none')))
  it('слои находятся', () => expect(layers).toContain('components/ui/sheet.tsx'))
  it('и каждый зовёт useBackClose', () => expect(layers.filter((f) => !/useBackClose\(/.test(code(f)))).toEqual([]))
})

describe('одно правило — одно место в коде', () => {
  it('кусок экрана, который грузится позже, без сети не роняет экран: только lazyPart и lazyCode', () => {
    expect(having(client, /next\/dynamic|React\.lazy\(/)).toEqual([])
    const bare = client.flatMap((f) => code(f).split('\n').filter((l) => /(?<![\w.])import\(/.test(l) && !/typeof import|lazyPart|lazyCode/.test(l)).map((l) => `${f}: ${l.trim()}`))
    // три загрузки без сети просто не случаются: мост Telegram, копия в сейф и простой план (его берёт askBreak с запасом)
    expect(bare.map((l) => l.split(':')[0]).sort()).toEqual(['components/memory-vault.tsx', 'components/tg-webapp.tsx', 'lib/simple-plan-load.ts'])
  })
  it('правила понимания слов не едут в первой загрузке экрана: их берут через lib/words.ts и lazyCode', () => {
    // правила растут с каждым найденным случаем: в общем пакете каждый новый открывал бы Фокус и «Дела» позже
    const HEAVY = ['care', 'care-rules', 'dump', 'lines', 'hangs', 'has-deal', 'remind-ask', 'scripted-companion', 'urgent', 'verb-plans', 'simple-plan', 'talk', 'words-full', 'ai/guards/said', 'ai/guards/life', 'ai/guards/mend', 'ai/guards/input'].map((f) => `lib/${f}.ts`)
    // переписка сама решает, что коту можно запомнить (lib/ai/memory/write-guard.ts), и проверка ввода ей нужна сразу
    const chat = (f: string) => /companion-chat|chat-row|home-screen|tab-chat|app\/chat/.test(f)
    const rest = reach(screens.filter((f) => !chat(f)))
    const talk = reach(screens.filter(chat))
    expect(rest.size).toBeGreaterThan(150)
    expect(HEAVY.filter((f) => !existsSync(join(root, f)))).toEqual([])
    expect(HEAVY.filter((f) => rest.has(f)).map((f) => rest.get(f))).toEqual([])
    expect(HEAVY.filter((f) => talk.has(f) && !f.startsWith('lib/ai/guards/')).map((f) => talk.get(f))).toEqual([])
    // память, фон и меню — на каждой странице, даже на лендинге и в документах: правил дела там нет
    const everywhere = reach(['components/app-backdrop.tsx', 'components/app-nav.tsx', 'components/app-scroll.tsx', 'components/mascot-doll.tsx', 'components/ui/button.tsx'])
    expect(['break-task', 'deals', 'when'].map((f) => everywhere.get(`lib/${f}.ts`)).filter(Boolean)).toEqual([])
  })
  it('анимации экранов — облегчённые (components/moving.tsx), и страница с ними стоит внутри <Moving>: без него они замерли бы на первом кадре', () => {
    // полный motion нужен только лендингу: там реплика перелетает из ответа
    expect(having(client, /import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s*['"]motion\/react['"]/)).toEqual(['components/landing/hero.tsx'])
    const pages = walk('app').filter((f) => f.endsWith('page.tsx'))
    const moving = pages.filter((p) => [...reach([p]).keys()].some((f) => /import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s*['"]@\/components\/moving['"]/.test(code(f))))
    expect(moving.length).toBeGreaterThan(5)
    // экран вкладки собран в components/tab-*.tsx: он один и для страницы, и для заготовки (components/tabs.tsx)
    const wrapped = (p: string) => /<Moving>/.test(code(p) + [...code(p).matchAll(/from ['"]@\/(components\/tab-[\w-]+)['"]/g)].map((m) => code(`${m[1]}.tsx`)).join(''))
    expect(moving.filter((p) => !wrapped(p))).toEqual([])
  })
  it('библиотека нейросети и схемы (zod) остаются на сервере: на телефон едут свой клиент переписки и свои проверки', () => {
    // 57 КБ на экран переписки (31.12): разговор ведёт lib/chat-client.ts, вызовы инструментов читает lib/ai/tools/device.ts
    const phone = reach(client)
    expect(phone.size).toBeGreaterThan(200)
    expect([...phone].filter(([f]) => /^import\s+(?!type\b)(?:[^'"`;]*?\sfrom\s+)?['"](?:ai|zod|@ai-sdk\/[\w-]+)(?:\/[^'"]*)?['"]/m.test(code(f))).map(([, path]) => path)).toEqual([])
  })
  it('разбить дело просит только askBreak: у него срок ответа, помощь в беде и простой план без сети', () => {
    expect(having(client, /['"`]\/api\/breakdown['"`]/)).toEqual(['lib/break-client.ts'])
  })
  it('экран ждёт сервер только со сроком (lib/post.ts): голый fetch висит минутами, когда сеть есть, но молчит', () => {
    // не ждут ответа: отметка визита и «я дома» (lib/memory.ts), файлы впрок (lib/offline-files.ts), страницы впрок и проверка новой
    // версии (lib/kept-pages.ts), повтор страницы, у которой пропал файл (lib/fresh-boot.ts); файлы кота — статика, пока их нет, стоит
    // постер; у сейфа свой срок
    expect(having(client, /(?<![\w.])fetch\(/)).toEqual(['components/mascot-doll.tsx', 'components/visit-beacon.tsx', 'lib/fresh-boot.ts', 'lib/kept-pages.ts', 'lib/memory.ts', 'lib/offline-files.ts', 'lib/post.ts', 'lib/rig/renderer.ts', 'lib/vault-sync.ts'])
    expect(code('lib/memory.ts').match(/(?<![\w.])fetch\(/g)).toHaveLength(1)
    expect(code('lib/vault-sync.ts')).toMatch(/AbortSignal\.timeout/)
  })
  it('дела пишет только lib/deals.ts; копия и облако Telegram переносят память целиком', () => {
    expect(having(client, /naparnik:deals/)).toEqual(['lib/backup.ts', 'lib/deals.ts', 'lib/tg-cloud.ts'])
  })
  it('пообещать «напомню», «напишу», «пришлю» может только тот, кто спросил, умеет ли бот писать', () => {
    // «Напомню, когда вернёшься» — правда и без бота: план встретит человека на экране
    const promise = /['"`»>](?:[^'"`\n]*[\s*(])?(?:напомню|напишу|пришлю)(?!\p{L}|,\s*когда\s+вернёшься)/iu
    const places = [...client, 'lib/tg/bot.ts'].filter((f) => promise.test(code(f)) && !/verb-plans|breakdown-/.test(f)).sort()
    expect(places.length).toBeGreaterThan(1)
    expect(places.filter((f) => !/botCalls\(|canCall|\.calls\b|state\.active \?/.test(code(f)))).toEqual([])
  })
})

describe('слова для человека подходят любому человеку, а не только мужчине', () => {
  // кнопки «Сделал», «Начал, но не закончил», «Готов начать» утвердил владелец (29.12): это слова самого человека, без «ты»
  const said = [...screens, ...readdirSync(join(root, 'content')).filter((f) => /\.(?:ts|json)$/.test(f)).map((f) => join('content', f)), ...['stuck-steps', 'scripted-companion', 'onboarding', 'sdvg', 'midway', 'tg/bot'].map((f) => `lib/${f}.ts`)]
  const male = /(?<!\p{L})(?:ты(?:\s+\p{L}+){0,2}\s+\p{L}*(?:[аеёиоуыя]л|лся|[её]кся|[её]гся)(?![\p{L}(])|(?:можно|проверить|поставить|сделать)\s+(?:\p{L}+\s+)?самому(?!\p{L}))/giu
  const found = (f: string) => [...code(f).matchAll(male)].map((m) => `${f}: ${m[0]}`)
  it('правило находит то, что ищет', () => {
    const hits = (t: string) => [...t.matchAll(male)].length
    for (const t of ['Ты начал. Дальше сам', 'ты тогда взялся за дело', 'какими ты их оставил', 'можно проверить самому', 'Ты сам ответил: «да»']) expect(hits(t), t).toBe(1)
    for (const t of ['Ты начал(а). Это самое трудное', 'Рад тебя видеть', 'ты и начинаешь', 'Разломал на 8 шагов']) expect(hits(t), t).toBe(0)
  })
  it('ни на экранах, ни в ответах кота, ни в боте', () => expect(said.flatMap(found)).toEqual([]))
})
