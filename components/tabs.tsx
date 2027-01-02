'use client'

import { Activity, createContext, useCallback, useContext, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname, useSelectedLayoutSegment } from 'next/navigation'
import { afterCat, whenIdle } from '@/lib/idle'
import { lazyPart } from '@/lib/lazy-part'
import { inTelegram } from '@/lib/tg-webapp'
import { TAB_TITLES, isTab, type Tab } from '@/lib/tab-list'

/**
 * Вкладки переключаются в следующем же кадре (01.01, владелец: «летают даже на слабом телефоне»).
 *
 * Раньше касание только начинало работу: роутер Next снимал прежний экран, собирал новый с нуля и лишь потом показывал — 0,2–0,5 с
 * на слабом телефоне, и даже подсветка в меню ждала вместе с ним. Теперь соседние вкладки собраны заранее, пока человек ничего не
 * делает: React держит их невидимыми (`Activity`), в стороне от страницы (портал в элемент вне документа), их эффекты не запущены —
 * ни таймеров, ни кота, ни звука. Касание вставляет готовый экран и меняет адрес.
 *
 * Чего это не меняет:
 *  - каждый заход по-прежнему новый экран: ушёл с вкладки — прежний выбрасывается, на его место собирается свежий;
 *  - заготовка — это то, что показал бы экран, открытый сейчас. Поэтому у неё есть отпечаток (память, час, размер окна): что-то
 *    изменилось — показываем собранное заново, а заготовку в простое заменяем;
 *  - адреса, «назад», обновление страницы и ссылки — обычные. Код вкладки ещё не приехал — обычный переход Next.
 */
const SCREENS: Record<Tab, ReturnType<typeof lazyPart>> = {
  '/app': lazyPart(() => import('@/components/home-camp').then((m) => m.HomeCamp)),
  '/app/session': lazyPart(() => import('@/components/tab-focus').then((m) => m.FocusTab)),
  '/app/deals': lazyPart(() => import('@/components/tab-deals').then((m) => m.DealsTab)),
  '/app/world': lazyPart(() => import('@/components/tab-world').then((m) => m.WorldTab)),
  '/app/chat': lazyPart(() => import('@/components/tab-chat').then((m) => m.ChatTab)),
}
const TABS = Object.keys(SCREENS) as Tab[]
/** Вкладки — соседи любому экрану. Переписка открывается только с Дома, а в Telegram её нет: там кот живёт в самом чате */
const near = (to: Tab, from: string) => to !== '/app/chat' || (from === '/app' && !inTelegram())
/** память затихла — можно собирать заготовки заново */
const QUIET_MS = 900
/** длинное (переписка, архив) целиком не сверяем: о каждой записи туда и так говорит событие naparnik:memory */
const LONG = 20_000

/** От чего зависит, как откроется экран: память и черновики, день и час, размер окна */
function print(): string {
  const now = new Date()
  let all = `${now.toDateString()} ${now.getHours()} ${window.innerWidth}×${window.innerHeight}`
  for (const store of ['localStorage', 'sessionStorage'] as const) {
    try {
      const box = window[store]
      for (let i = 0; i < box.length; i++) {
        const key = box.key(i) as string
        const value = box.getItem(key) ?? ''
        all += `\n${key}=${value.length > LONG ? value.length : value}`
      }
    } catch {
      /* хранилище закрыто — экраны тоже ничего из него не прочтут */
    }
  }
  return all
}

/** slot: номер заготовки, которая сейчас на экране; null — страницу показывает сам Next */
type Visit = { path: string; slot: number | null }
type Slot = { id: number; path: Tab; print: string }
/** awaits: адрес, который уже показан, а роутер о нём ещё не сообщил */
type State = { address: string; visit: Visit; awaits: string | null; slots: Slot[] }

const Shown = createContext<{ path: string | null; go: (to: string) => boolean }>({ path: null, go: () => false })
const Stage = createContext<{ visit: Visit; slots: Slot[] } | null>(null)

/** Адрес экрана, который правда на экране: при касании вкладки он меняется раньше, чем об этом узнаёт роутер */
export function useShownPath(): string {
  const path = usePathname()
  return useContext(Shown).path ?? path
}
/** Открыть вкладку сразу. false — пусть ведёт обычная ссылка: код ещё едет или мы уже здесь */
export const useTab = () => useContext(Shown).go

/** Ссылка на вкладку изнутри экрана: те же правила, что у меню */
export function TabLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, 'href' | 'onNavigate'> & { href: Tab }) {
  const go = useTab()
  return <Link href={href} onNavigate={(e) => void (go(href) && e.preventDefault())} {...rest} />
}

let made = 0
/** роутеру хватает, чтобы догнать адрес и на слабом телефоне */
const CALM_MS = 700
/** Открыть адрес, о котором сообщил не наш щелчок: своей страницей Next или вкладкой, собранной на месте (номер 0) */
const opened = (s: State, to: string, page: string): State => ({
  ...s,
  visit: { path: to, slot: isTab(to) && page !== to ? 0 : null },
  slots: s.slots.filter((x) => x.path !== s.visit.path && x.path !== to),
})

export function Tabs({ children }: { children: ReactNode }) {
  const address = usePathname()
  const segment = useSelectedLayoutSegment()
  const page = segment ? `/app/${segment}` : '/app'
  const [state, setState] = useState<State>(() => ({ address, visit: { path: address, slot: null }, awaits: null, slots: [] }))
  let s = state
  if (address !== s.address) {
    // адрес догнал касание — экран уже тот; сменил его кто-то другой (ссылка) — показываем, что он просит
    s = address === s.awaits ? { ...s, address, awaits: null } : { ...opened(s, address, page), address, awaits: null }
    setState(s)
  }
  const now = useRef({ ...s, page })
  useLayoutEffect(() => {
    now.current = { ...s, page }
  })

  const go = useCallback((to: string): boolean => {
    if (!isTab(to) || to === now.current.visit.path || !SCREENS[to].ready()) return false
    // не внутри самого касания: иначе React запустил бы эффекты нового экрана (кот, сцена) до того, как показал его
    setTimeout(() => {
      const was = now.current
      if (to === was.visit.path) return
      titles.set(was.visit.path, document.title)
      const fits = print()
      const slot = was.slots.find((x) => x.path === to && x.print === fits) ?? { id: ++made, path: to, print: fits }
      const next: State = { address: was.address, visit: { path: to, slot: slot.id }, awaits: to === was.address ? null : to, slots: [...was.slots.filter((x) => x.path !== to && x.path !== was.visit.path), slot] }
      now.current = { ...next, page: was.page }
      setState(next)
      window.history.pushState(null, '', to)
    })
    return true
  }, [])

  // «Назад» раньше, чем роутер узнал о касании: для него адрес не менялся вовсе, и экран остался бы чужим. Поэтому адрес после «назад»
  // смотрим сами — и ещё раз, когда всё затихло
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      const to = window.location.pathname
      const was = now.current
      // страницу не из меню соберёт роутер: сейчас у него ещё прежняя
      if (to === was.visit.path || !(isTab(to) || to === was.page)) return
      titles.set(was.visit.path, document.title)
      const next: State = { ...opened(was, to, was.page), address: was.address, awaits: to === was.address ? null : to }
      now.current = { ...next, page: was.page }
      setState(next)
    }
    const back = () => {
      look()
      clearTimeout(timer)
      timer = setTimeout(look, CALM_MS)
    }
    window.addEventListener('popstate', back)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('popstate', back)
    }
  }, [])

  // название страницы ставит Next вместе со своей страницей, здесь страница чужая. Бывает, что ставит он его позже нас:
  // обновили Фокус, нажали «назад» — на экране «Дела», а вкладка браузера называлась «Дом» (01.01). Чужое возвращаем;
  // таймер пишет туда, сколько осталось, — его не трогаем (components/focus-session.tsx)
  const { path, slot } = s.visit
  useEffect(() => {
    const title = isTab(path) ? TAB_TITLES[path] : titles.get(path)
    if (!title || (slot === null && !titles.size)) return
    document.title = title
    const seen = new MutationObserver(() => {
      if (document.title !== title && OF_PAGE.test(document.title)) document.title = title
    })
    seen.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => seen.disconnect()
  }, [path, slot])

  // заготовки: когда экран затих, по одной; изменилась память — заново
  useEffect(() => {
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const idle = () => new Promise<void>((done) => whenIdle(done))
    const make = async () => {
      await afterCat()
      for (const tab of TABS) {
        if (tab === now.current.visit.path || !near(tab, now.current.visit.path)) continue
        await idle()
        // меню на экране нет (идёт сессия, знакомство) или на экран не смотрят — собирать не для кого
        if (over || document.visibilityState !== 'visible' || document.body.dataset.focusImmersive !== undefined) return
        if (!(await SCREENS[tab].load())) continue
        const fits = print()
        const was = now.current
        if (over || tab === was.visit.path || was.slots.some((x) => x.path === tab && x.print === fits)) continue
        const slot = { id: ++made, path: tab, print: fits }
        setState((x) => (x.visit.path === tab ? x : { ...x, slots: [...x.slots.filter((y) => y.path !== tab), slot] }))
      }
    }
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void make(), QUIET_MS)
    }
    later()
    window.addEventListener('naparnik:memory', later)
    window.addEventListener('resize', later)
    document.addEventListener('visibilitychange', later)
    return () => {
      over = true
      clearTimeout(timer)
      window.removeEventListener('naparnik:memory', later)
      window.removeEventListener('resize', later)
      document.removeEventListener('visibilitychange', later)
    }
  }, [path])

  const shown = useMemo(() => ({ path, go }), [path, go])
  const { visit, slots } = s
  const stage = useMemo(() => ({ visit, slots }), [visit, slots])
  return (
    <Shown value={shown}>
      <Stage value={stage}>{children}</Stage>
    </Shown>
  )
}
/** названия страниц, с которых уходили: у страниц вне меню своих названий здесь нет */
const titles = new Map<string, string>()
/** так называются страницы (app/app/…/page.tsx) */
const OF_PAGE = / — Напарник$/

/** Место экрана: страница Next или заготовка */
export function TabStage({ children }: { children: ReactNode }) {
  const stage = useContext(Stage)
  const place = useRef<HTMLDivElement>(null)
  if (!stage) return children
  const { visit, slots } = stage
  // «назад» привёл на вкладку, которой у Next сейчас нет: собираем на месте
  const late = visit.slot === 0 ? [{ id: 0, path: visit.path as Tab }] : []
  return (
    <>
      {visit.slot === null && children}
      <div ref={place} className="contents">
        {[...slots, ...late].map((x) => (
          <Ready key={`${x.path} ${x.id}`} path={x.path} active={x.path === visit.path && x.id === visit.slot} place={place} />
        ))}
      </div>
    </>
  )
}

function Ready({ path, active, place }: { path: Tab; active: boolean; place: React.RefObject<HTMLDivElement | null> }) {
  const [host] = useState(() => Object.assign(document.createElement('div'), { className: 'contents' }))
  // вставить экран надо раньше его собственных эффектов: они меряют себя на странице
  useInsertionEffect(() => {
    if (!active) return
    place.current?.append(host)
    return () => host.remove()
  }, [active, host, place])
  const Screen = SCREENS[path]
  return <Activity mode={active ? 'visible' : 'hidden'}>{createPortal(<Screen />, host)}</Activity>
}
