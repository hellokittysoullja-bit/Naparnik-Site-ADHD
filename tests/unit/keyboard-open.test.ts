import { describe, expect, it } from 'vitest'
import { keyboardOpen } from '@/lib/keyboard-open'

describe('клавиатура сжала окно (13.12)', () => {
  it('открыта только при фокусе в поле и окне ниже обычного больше чем на 120 px', () => {
    expect(keyboardOpen(516, 852, true)).toBe(true)
    expect(keyboardOpen(516, 852, false)).toBe(false)
    // панель адреса браузера и прочие мелкие сдвиги — не клавиатура
    expect(keyboardOpen(780, 852, true)).toBe(false)
    expect(keyboardOpen(852, 852, true)).toBe(false)
  })
})
