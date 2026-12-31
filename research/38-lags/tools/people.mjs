// Память человека, который пользуется «Напарником» полгода, и список экранов: на пустой памяти лагов не видно.
export const DAY_SCENES = ['glade', 'rain', 'roof', 'cloud', 'train', 'snow', 'calm']

/** Выполняется в браузере: kind — 'new' (первый визит), 'old' (полгода), 'run' (идёт сессия) или фон сессии */
export const seed = `(kind) => {
  if (localStorage.getItem('seeded')) return
  localStorage.setItem('seeded', '1')
  const scenes = ${JSON.stringify(DAY_SCENES)}
  const now = Date.now(), day = 864e5
  const set = (k, v) => localStorage.setItem('naparnik:' + k, typeof v === 'string' ? v : JSON.stringify(v))
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i))
  const words = ['Купить продукты', 'Сдать курсовую', 'Помыть посуду', 'Позвонить маме', 'Разобрать шкаф', 'Записаться к врачу', 'Ответить на письма', 'Оплатить счета', 'Погладить бельё', 'Сделать презентацию', 'Починить кран', 'Собрать чемодан']
  const step = (i) => ['Открыть нужное', 'Найти список', 'Сделать первый кусок', 'Проверить', 'Отметить готовое', 'Убрать за собой'][i % 6] + ' ' + (((i / 6) | 0) || '')
  set('cookies', '1')
  if (kind === 'new') return
  const ago = (i, n) => new Date(now - (n - i) * day * 0.55).toISOString()
  set('starts', list(320, (i) => ({ id: 's' + i, date: ago(i, 320).slice(0, 10), startedAt: ago(i, 320), label: words[i % 12], fromPlan: i % 3 === 0, minutes: [5, 15, 25][i % 3], ...(i % 4 ? { finished: true, doneMinutes: 12 } : {}) })))
  const pool = [['pine', 'Сосна', 'common'], ['bush', 'Куст', 'common'], ['stone', 'Валун', 'common'], ['flowers', 'Цветы', 'common'], ['reeds', 'Камыш', 'common'], ['bird', 'Птица', 'common'], ['mushrooms', 'Грибы', 'uncommon'], ['cat', 'Кот', 'uncommon'], ['hammock', 'Гамак', 'uncommon'], ['boat', 'Лодка', 'uncommon'], ['firefly', 'Светлячки', 'uncommon'], ['bench', 'Скамейка', 'uncommon'], ['whale', 'Кит', 'rare'], ['aurora', 'Северное сияние', 'rare'], ['shooting-star', 'Падающая звезда', 'rare'], ['lighthouse', 'Маяк', 'rare']]
  set('finds', list(310, (i) => {
    const r = (i * 7919) % 100
    const [key, name, rarity] = r < 6 ? pool[12 + (i % 4)] : r < 30 ? pool[6 + (i % 6)] : pool[i % 6]
    return { key, name, rarity, seed: (i * 104729 + 12345) % 100000, date: ago(i, 310).slice(0, 10), startId: 's' + (i + 10) }
  }))
  set('deals', list(90, (i) => ({ id: 'd' + i, title: words[i % 12] + (i > 11 ? ' ' + i : ''), createdAt: now - i * day, steps: list(4 + (i % 5), (j) => ({ text: step(j), minutes: 5 + j, ...(i > 30 || j < i % 4 ? { done: true } : {}) })) })))
  set('chat', list(80, (i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: i % 2 ? 'Понял. Давай тогда начнём с самого маленького: открой файл и просто посмотри на него. Больше ничего пока не нужно.' : 'что-то не могу собраться и начать ' + i }] })))
  set('thoughts', list(20, (i) => ({ id: 't' + i, text: 'мысль номер ' + i, at: now - i * day })))
  set('cards', list(30, (i) => ({ id: 'c' + i, at: now - i * day, win: 'разобрал стол', next: 'ящик', insight: 'утром легче' })))
  set('onboarding', { stuck: 'study', how: 'week', block: 'phone', goal: 'calm', at: now })
  if (kind === 'run' || scenes.includes(kind)) set('activeSession', { startedAt: now - 60000, minutes: 25, task: step(1), startId: 's319', deal: 'd1' })
  if (scenes.includes(kind)) set('focusScene', kind)
}`

export const SCREENS = {
  лендинг: ['/', 'new'],
  дом: ['/app', 'old'],
  фокус: ['/app/session', 'old'],
  сессия: ['/app/session', 'run'],
  поляна: ['/app/session', 'glade'],
  дождь: ['/app/session', 'rain'],
  снег: ['/app/session', 'snow'],
  бумага: ['/app/session', 'calm'],
  дела: ['/app/deals', 'old'],
  мир: ['/app/world', 'old'],
  переписка: ['/app/chat', 'old'],
  немогу: ['/app/stuck', 'old'],
  знакомство: ['/app/start', 'new'],
  тест: ['/sdvg-test', 'new'],
}
export const pick = (names) => (names === 'все' ? Object.keys(SCREENS) : names.split(','))
