/**
 * Сцены идущей сессии (владелец 26.12: «сделай день при фокусе, свою сцену и ещё 5 вариантов в стиле фото»; образец — Cat on
 * Chair: сцена и есть экран, кот сидит на своём месте). Рисунки — public/scene/day, мелки и гуашь, кота на них НЕТ:
 * кот всюду один, кукла из эталона, он садится поверх. `night` — экран с кольцом, по умолчанию: его фоны
 * чередуются сами (lib/ring-bg.ts),
 * `calm` — «Без фона»: ровная бумага, ничего не движется (components/focus-calm.tsx).
 *
 * seat — где у кота лапы: доли ширины и высоты рисунка (941×1672). top/bottom — цвет краёв: им красится шапка Telegram
 * и фон, пока рисунок едет по сети. ink — подписи прямо на рисунке внизу: тёмные или светлые.
 */
export type FocusSceneKey = 'glade' | 'rain' | 'roof' | 'cloud' | 'train' | 'snow' | 'calm' | 'night'
export type AirKind = 'fluff' | 'rain' | 'dust' | 'snow'

export type DayScene = {
  key: Exclude<FocusSceneKey, 'night' | 'calm'>
  name: string
  seat: { x: number; y: number }
  /** то же место на широком рисунке для компьютера (16:9) */
  wideSeat: { x: number; y: number }
  top: string
  bottom: string
  ink: 'dark' | 'light'
  air: AirKind
}

export const DAY_SCENES: readonly DayScene[] = [
  { key: 'glade', name: 'Поляна', seat: { x: 0.506, y: 0.622 }, wideSeat: { x: 0.5, y: 0.635 }, top: '#72c7f5', bottom: '#cbd448', ink: 'dark', air: 'fluff' },
  { key: 'rain', name: 'Дождь за окном', seat: { x: 0.485, y: 0.672 }, wideSeat: { x: 0.497, y: 0.685 }, top: '#b05c44', bottom: '#f4a336', ink: 'dark', air: 'rain' },
  { key: 'roof', name: 'Крыши', seat: { x: 0.5, y: 0.685 }, wideSeat: { x: 0.498, y: 0.72 }, top: '#fca17a', bottom: '#f6d9ba', ink: 'dark', air: 'fluff' },
  { key: 'cloud', name: 'На облаке', seat: { x: 0.475, y: 0.69 }, wideSeat: { x: 0.5, y: 0.68 }, top: '#67dfcd', bottom: '#fdecc8', ink: 'dark', air: 'fluff' },
  { key: 'train', name: 'Купе', seat: { x: 0.497, y: 0.69 }, wideSeat: { x: 0.493, y: 0.745 }, top: '#1f3d1a', bottom: '#7a1b22', ink: 'light', air: 'dust' },
  { key: 'snow', name: 'Снежное утро', seat: { x: 0.485, y: 0.675 }, wideSeat: { x: 0.498, y: 0.69 }, top: '#fdccde', bottom: '#f6e6f9', ink: 'dark', air: 'snow' },
]

export const FOCUS_SCENE_KEY = 'naparnik:focusScene'
export const DEFAULT_SCENE: FocusSceneKey = 'night'

export const dayScene = (key: FocusSceneKey): DayScene | null => DAY_SCENES.find((s) => s.key === key) ?? null
export const sceneSrc = (key: DayScene['key'], size: '' | 'mini' | 'wide' = '') => `/scene/day/${key}${size && `-${size}`}.webp`

/** широкий рисунок — для компьютера и планшета набок */
export const WIDE = '(min-width: 700px) and (min-aspect-ratio: 1/1)'

/** гирлянда «Снежного утра» (владелец 28.12): нарисована кодом, design/scene/ring/draw.py */
export const GARLAND = '/scene/day/garland.webp'

/** выбранная сцена; чужое или битое значение — сцена по умолчанию */
export function readFocusScene(): FocusSceneKey {
  try {
    const v = typeof window === 'undefined' ? null : localStorage.getItem(FOCUS_SCENE_KEY)
    if (v === 'night' || v === 'calm' || DAY_SCENES.some((s) => s.key === v)) return v as FocusSceneKey
  } catch {
    /* хранилище закрыто */
  }
  return DEFAULT_SCENE
}

export function saveFocusScene(key: FocusSceneKey): void {
  try {
    localStorage.setItem(FOCUS_SCENE_KEY, key)
  } catch {
    /* приватный режим */
  }
}
