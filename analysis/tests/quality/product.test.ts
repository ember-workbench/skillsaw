import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { hints } from '../../src/quality/hints'
import { rustGraph } from '../../src/quality/imports-rust'
import { solidityGraph } from '../../src/quality/imports-solidity'
import { measure } from '../../src/quality/measure'
import { testCheck } from '../../src/quality/product'
import type { Run } from '../../src/quality/run'
import { BASE_PY, fakeRun, fixture, repoOf, treeOf } from './helpers'

const CONFIG = '.skillsaw/config.json'
const product = (...folders: string[]) => JSON.stringify({ quality: { product: folders } })

describe('testCheck', () => {
  const root = treeOf({ 'cli/src/tests/run.ts': '', 'cli/src/e2e/read.ts': '' })

  it('uses only the path below a product folder', () => {
    const isTest = testCheck(root, { product: ['cli/src/tests', './cli/src/e2e/'] })
    for (const path of ['cli/src/tests/run.ts', 'cli/src/e2e/read.ts'])
      expect(isTest(path), path).toBe(false)
    for (const path of [
      'cli/src/tests/run.test.ts',
      'cli/src/tests/spec/a.ts',
      'cli/tests/run.ts',
      'cli/src/tests-old/test/a.ts',
    ])
      expect(isTest(path), path).toBe(true)
  })

  it('keeps the usual names with no config', () => {
    expect(testCheck(root, undefined)('cli/src/tests/run.ts')).toBe(true)
    expect(testCheck(root, {})('cli/src/run.ts')).toBe(false)
  })

  it('refuses a value that is not a list of folders in the repo', () => {
    for (const bad of ['cli', [3], [''], ['.'], ['../x'], ['/cli'], ['cli/../..']])
      expect(() => testCheck(root, { product: bad }), JSON.stringify(bad)).toThrow(UsageError)
    expect(() => testCheck(root, { product: ['cli/old'] })).toThrow(/cli\/old is not a folder/)
  })
})

describe('quality.product', () => {
  const FILE = 'src/tests/sample.py'
  const repo = (config: string) =>
    repoOf({ [FILE]: BASE_PY, [CONFIG]: config }, { [FILE]: fixture('src/sample.py') })
  /** `fakeRun`, with the findings of sample.py given for `FILE`. */
  const runFor =
    (root: string): Run =>
    (cmd, args, opts) => {
      const r = fakeRun(root)(cmd, args, opts)
      return r && cmd !== 'git' ? { ...r, stdout: r.stdout.replaceAll('sample.py', FILE) } : r
    }

  it('puts the code of the folder in the score and the limits', () => {
    const root = repo(product('src/tests'))
    const m = measure(root, { base: 'main', run: runFor(root) })
    expect(m.files.map(f => [f.path, f.test])).toEqual([[FILE, false]])
    expect(m.score).toMatchObject({ before: 100, after: 46 })
    expect(m.violations.map(v => v.id)).toEqual(['CQ-CC', 'CQ-PARAM', 'CQ-SIMP'])
  })

  it('leaves the folder out of the score with no config', () => {
    const root = repo('{}')
    const m = measure(root, { base: 'main', run: runFor(root) })
    expect(m.files.map(f => [f.path, f.test])).toEqual([[FILE, true]])
    expect(m.files[0]!.lint).toEqual({ 'CQ-BRANCH': 0, 'CQ-SIMP': 0 })
    expect(m.violations).toEqual([])
  })

  it('gives the hints of a file in the folder', async () => {
    const on = repo(product('src/tests'))
    expect(await hints(on, [FILE], runFor(on))).toContain(`${FILE}:8 CQ-CC tangled`)
    const off = repo('{}')
    expect(await hints(off, [FILE], runFor(off))).toBe('')
  })

  it('puts the Rust and Solidity files of the folder in the import graph', () => {
    const root = treeOf({
      'Cargo.toml': '[package]\nname = "a"\n',
      'src/lib.rs': 'mod e2e;\n',
      'src/e2e/mod.rs': 'pub fn a() {}\n',
      'src/e2e/A.sol': 'contract A {}\n',
    })
    const check = testCheck(root, { product: ['src/e2e'] })
    expect(Object.keys(rustGraph(root, check).deps)).toContain('src/e2e/mod.rs')
    expect(Object.keys(rustGraph(root).deps)).not.toContain('src/e2e/mod.rs')
    expect(Object.keys(solidityGraph(root, check).deps)).toEqual(['src/e2e/A.sol'])
    expect(Object.keys(solidityGraph(root).deps)).toEqual([])
  })
})
