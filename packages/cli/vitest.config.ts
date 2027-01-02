import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// These test files start a real browser, and the video test also runs ffmpeg and a voice engine.
// In parallel they compete for the CPU: on a busy machine the video test then took more than its
// 240 s limit, while alone it takes about 35 s. They run one file at a time in their own project.
const BROWSER = [
  'tests/design-review/page-sync.test.ts',
  'tests/design-review/page-views.test.ts',
  'tests/design-review/page.test.ts',
  'tests/markdown/page.test.ts',
  'tests/one-pager/stepper.test.ts',
  'tests/one-pager/ui-runtime.test.ts',
  'tests/prd/diagram-page.test.ts',
  'tests/quality/report-runtime.test.ts',
  'tests/quality/report-script.test.ts',
  'tests/runtime/base-page.test.ts',
  'tests/runtime/embed.test.ts',
  'tests/runtime/page-scripts.test.ts',
  'tests/share/kinds.test.ts',
  'tests/share/share.test.ts',
  'tests/site/code.test.ts',
  'tests/site/interview-map.test.ts',
  'tests/tree/frame.test.ts',
  'tests/tree/side-tree.test.ts',
  'tests/tree/viewer-edges.test.ts',
  'tests/tree/viewer.test.ts',
  'tests/walkthrough/page-runtime.test.ts',
  'tests/walkthrough/playwright.test.ts',
  'tests/walkthrough/video/commands.test.ts',
  'tests/walkthrough/video/integration.test.ts',
]

// A margin for a busy machine. The PRD and ADR tests write large pages, and the quality tests run
// git: under load, one test can need more than the 5 s default.
const testTimeout = 20000

// The source of the analysis, so that a test never reads an old build of it.
export const alias = {
  '@skillsaw/analysis': fileURLToPath(new URL('../../analysis/src/index.ts', import.meta.url)),
}

export const unit = {
  name: 'unit',
  include: ['tests/**/*.test.ts'],
  exclude: BROWSER,
  testTimeout,
}

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { extends: true, test: unit },
      {
        extends: true,
        test: { name: 'browser', include: BROWSER, fileParallelism: false, testTimeout },
      },
    ],
  },
})
