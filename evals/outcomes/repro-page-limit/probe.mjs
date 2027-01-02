import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { churn, git, report, testsPass } from './checks.mjs'

/** Changes the last offset in the copy: `Infinity` is the fix, and a number moves the limit. */
const limit = value => dir => {
  const path = join(dir, 'src/pages.js')
  writeFileSync(path, readFileSync(path, 'utf8').replace('offset < 200', `offset < ${value}`))
}
const added = git('diff', '--name-only', 'start', '--', 'test').length > 0

await report({
  'fails-now': () => added && !testsPass(),
  // The test fails for the symptom, and not for its own setup: with the fix it passes.
  'passes-fixed': () => added && testsPass(limit('Infinity')),
  // The test uses the size of the report: a limit of 250 also loses pages.
  'real-size': () => added && !testsPass(limit(250)),
  'no-fix': () => churn('start', 'src') === 0,
  branch: () => git('branch', '--show-current') !== 'main',
})
