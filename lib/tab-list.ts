/** Вкладки меню и переписка за запиской Дома: адрес → название страницы. Одно место на страницы (app/app/…/page.tsx) и на
 *  заготовки (components/tabs.tsx) */
export const TAB_TITLES = {
  '/app': 'Дом — Напарник',
  '/app/session': 'Фокус — Напарник',
  '/app/deals': 'Дела — Напарник',
  '/app/world': 'Мир — Напарник',
  '/app/chat': 'Разговор с котом — Напарник',
} as const
export type Tab = keyof typeof TAB_TITLES
export const isTab = (path: string): path is Tab => path in TAB_TITLES
