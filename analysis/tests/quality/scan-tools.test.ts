// Runs the real scanners. The CI job `scanners` installs them and sets the variable. With no
// variable the tests do not run, so a machine with no scanner needs nothing.
import { describe, expect, it } from 'vitest'
import { realRun } from '../../src/quality/run'
import { scan } from '../../src/quality/scan'
import { repoOf } from './helpers'

const SAFE = `on: push
permissions: {}
jobs:
  a:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
`
const UNSAFE = `${SAFE}      - uses: actions/checkout@v7
      - run: echo "\${{ github.event.issue.title }}"
`
const found = (files: Record<string, string>) =>
  scan(repoOf(files, {}), realRun).checks.flatMap(c =>
    c.findings.map(f => `${f.severity} ${f.file}:${f.line} ${f.rule}`),
  )

describe.runIf(process.env.SKILLSAW_SCANNERS)('the real zizmor', { timeout: 120_000 }, () => {
  it('finds a step with no commit, and an injection', () => {
    const out = found({ '.github/workflows/ci.yml': UNSAFE })
    expect(out).toContain('high .github/workflows/ci.yml:8 zizmor/unpinned-uses')
    expect(out).toContain('high .github/workflows/ci.yml:9 zizmor/template-injection')
  })

  it('finds nothing in a safe workflow', () => {
    expect(found({ '.github/workflows/ci.yml': SAFE })).toEqual([])
  })

  it('does not pass when it cannot read one of the workflows', () => {
    const files = { '.github/workflows/a.yml': SAFE, '.github/workflows/b.yml': 'on: [push\n x: {' }
    expect(() => found(files)).toThrow('zizmor gave no report')
  })
})
