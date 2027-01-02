import { defineConfig } from 'vitest/config'
import { alias, unit } from './vitest.config'

// Stryker runs the tests one time for each change that it makes. A browser test is too slow for that.
export default defineConfig({ resolve: { alias }, test: unit })
