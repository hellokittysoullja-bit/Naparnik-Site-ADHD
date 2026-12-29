/**
 * Не гасить экран (Screen Wake Lock): пока идёт сессия, телефон не засыпает, и конец времени видно и слышно (29.12).
 * Браузер снимает запрет сам, когда вкладка скрыта, поэтому на возврате просим снова. Нет поддержки или отказ
 * (режим экономии заряда) — всё работает как раньше. Возвращает «отпустить».
 */
export function keepAwake(): () => void {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return () => {}
  let lock: WakeLockSentinel | null = null
  let over = false
  const ask = async () => {
    if (over || document.hidden || (lock && !lock.released)) return
    try {
      const got = await navigator.wakeLock.request('screen')
      if (over) void got.release().catch(() => {})
      else lock = got
    } catch {
      /* экономия заряда или запрет — экран гаснет по настройкам телефона */
    }
  }
  void ask()
  document.addEventListener('visibilitychange', ask)
  return () => {
    over = true
    document.removeEventListener('visibilitychange', ask)
    void lock?.release().catch(() => {})
  }
}
