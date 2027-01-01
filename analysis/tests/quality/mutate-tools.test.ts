// Runs the real Stryker. The CI job `scanners` sets the variable: a run takes some seconds.
import { symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mutate } from '../../src/quality/mutate'
import { realRun } from '../../src/quality/run'
import { repoOf } from './helpers'

const modules = join(import.meta.dirname, '../../node_modules')
const BASE = {
  'package.json': '{"type":"module"}\n',
  '.gitignore': 'node_modules\nreports\n.stryker-tmp\n',
  'stryker.config.json': '{"testRunner":"vitest","plugins":["@stryker-mutator/vitest-runner"]}\n',
  'src/a.ts': 'export const old = (n: number) => n * 2\n',
}
const ADULT = `${BASE['src/a.ts']}export const isAdult = (age: number) => age >= 18\n`
const testOf = (...checks: string[]) => `import { expect, it } from 'vitest'
import { isAdult } from '../src/a'
it('knows an adult', () => {
${checks.map(c => `  ${c}\n`).join('')}})
`
function survivors(test: string | undefined) {
  const head = { 'src/a.ts': ADULT, ...(test ? { 'tests/a.test.ts': test } : {}) }
  const root = repoOf(BASE, head)
  symlinkSync(modules, join(root, 'node_modules'))
  return mutate(root, realRun, { base: 'main' })
}

describe.runIf(process.env.SKILLSAW_SCANNERS)('the real Stryker', { timeout: 120_000 }, () => {
  it('finds a test that proves nothing', () => {
    const m = survivors(testOf('expect(isAdult(30)).toBe(isAdult(30))'))
    expect(m.survivors.map(s => `${s.file}:${s.line} ${s.to}`)).toContain('src/a.ts:2 age > 18')
    // The line of the base did not change, so it is not in the result.
    expect(m.survivors.every(s => s.line === 2)).toBe(true)
  })

  it('finds nothing when the test checks the limit on each side', () => {
    const m = survivors(testOf('expect(isAdult(18)).toBe(true)', 'expect(isAdult(17)).toBe(false)'))
    expect(m.survivors).toEqual([])
    expect(m.counts.seen).toBeGreaterThan(2)
  })

  it('names a changed file that no test reads', () => {
    expect(survivors(undefined)).toMatchObject({ untested: ['src/a.ts'], survivors: [] })
  })
})
