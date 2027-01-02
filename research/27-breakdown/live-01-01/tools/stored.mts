/**
 * Настоящие минуты → минуты для базы. Приложение сжимает руки готового плана (calibratePlan: время ≈ 0,94 × сумма^0,93), а
 * ожидание — нет, и что из этого что, решает оно само (wait-steps.ts). Раньше deals.py угадывал ожидание по первому слову
 * шага: «закрыть окна на сутки» становились двумя сутками, «под прессом неделю» — двумя неделями (02.01).
 * Вход — [{ steps, mins }], выход — [[минуты базы]]. Зовёт его deals.py
 */
import { readFileSync } from 'node:fs'
import { keepsTime, nice, squeeze } from '@/lib/ai/agents/step-time'

/** разных значений в базе помещается 91 (один знак на шаг, scripts/build-base.entry.ts): сетка общая для всех дел */
const SCALE = [
  ...Array.from({ length: 15 }, (_, i) => i + 1), 17, 20, 22, 25, 28, 30, 33, 35, 38, 40, 42, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 105, 120, 135, 150, 165, 180, 210, 240, 270, 300, 330, 360, 420, 480, 540,
  600, 720, 960, 1200, 1440, 2160, 2880, 4320, 5760, 7200, 10080, 14400, 20160, 30240, 43200, 57600, 86400, 129600, 172800, 259200,
]
const near = (m: number, shown: (x: number) => number) =>
  SCALE.reduce((b, x) => {
    const d = Math.abs(shown(x) - m) - Math.abs(shown(b) - m)
    return d < 0 || (d === 0 && Math.abs(x - m) < Math.abs(b - m)) ? x : b
  })

const plans: { steps: string[]; mins: number[] }[] = JSON.parse(readFileSync(0, 'utf8'))
const out = plans.map(({ steps, mins }) => {
  let stored = [...mins]
  // сжатие зависит от суммы, а сумма — от того, что записано: за несколько заходов сходится
  for (let k = 0; k < 6; k++) {
    const f = squeeze(steps, stored)
    const next = mins.map((m, i) => near(m, keepsTime(steps[i], m) ? (x) => x : (x) => Math.max(1, nice(x * f))))
    if (next.every((m, i) => m === stored[i])) break
    stored = next
  }
  return stored
})
process.stdout.write(JSON.stringify(out))
