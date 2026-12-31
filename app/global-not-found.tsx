import { Nowhere, NowhereAfter } from '@/components/nowhere'
import { PageFrame } from '@/components/page-frame'
import { prepaintScript } from '@/lib/app-prepaint'
import './globals.css'

export { metadata, viewport } from '@/lib/site-meta'

/**
 * Экран 404. Это global-not-found, а не not-found (31.12): тот Next кладёт в КАЖДУЮ страницу сайта вместе с его кодом — небо,
 * гряду, скрипт первого кадра; лендинг и тест возили ~25 КБ ради экрана, которого почти никто не видит.
 * Клиентские части — только через components/nowhere.tsx: Next записывает этот файл и в страницы, и компонент, общий у него с
 * корневым layout, потянул бы на каждую из них весь экран 404 (замерено). Каркас берём сами — layout здесь не участвует.
 */
export default function NotFound() {
  return (
    <PageFrame after={<NowhereAfter />}>
      {/* небо и гряда — по часу и памяти с первого кадра, как на экранах /app (lib/app-prepaint.ts); без этого при
          обновлении небо сначала было ночным, а потом менялось на дневное (16.11) */}
      <script dangerouslySetInnerHTML={{ __html: prepaintScript() }} />
      <Nowhere />
    </PageFrame>
  )
}
