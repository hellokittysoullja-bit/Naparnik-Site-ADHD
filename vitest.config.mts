import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
    // Прогоны по всей базе (8 тысяч дел, 15 тысяч синонимов) — чистый счёт на несколько секунд. Обычные 5 секунд решала бы
    // скорость машины, а не код; зависший тест всё равно упадёт
    testTimeout: 30_000,
  },
})
