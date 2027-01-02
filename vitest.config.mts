import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
    // Прогоны по всей базе (8 тысяч дел, 15 тысяч синонимов) — чистый счёт на несколько секунд. Обычные 5 секунд решала бы
    // скорость машины, а не код; зависший тест всё равно упадёт. 02.01: одна и та же проверка шла на GitHub то 30 секунд, то 63, —
    // поэтому запас втрое. Скорость самой базы меряют отдельные тесты («скорость» в compose.test.ts, robust.test.ts)
    testTimeout: 90_000,
  },
})
