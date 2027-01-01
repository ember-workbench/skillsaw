import { defineConfig } from 'vitest/config'

// A margin for a busy machine: the tests run git.
export default defineConfig({
  test: { name: 'analysis', include: ['tests/**/*.test.ts'], testTimeout: 20000 },
})
