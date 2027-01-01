import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { measure } from '../../src/quality/measure'
import { table } from '../../src/quality/table'
import { fakeRun, pyRepo, write } from './helpers'

describe('measure', () => {
  const root = pyRepo()
  const run = fakeRun(root)
  const m = measure(root, { base: 'main', run })

  it('measures the changed files of a language that it knows, and lists the others', () => {
    expect(m.files.map(f => f.path)).toEqual(['sample.py'])
    expect(m.skipped).toEqual(['README.md'])
    expect(m.branch).toBe('feature/tangle')
  })

  it('gives the file at the base and at the head', () => {
    const f = m.files[0]!
    expect(f.base).toMatchObject({ loc: 7, functions: 2, cc: 2, param: 2 })
    expect(f.head).toMatchObject({ loc: 21, functions: 2, cc: 12, floc: 18, param: 6, nest: 5 })
    expect(f.health).toEqual({ before: 100, after: 46 })
    expect(f.direction).toBe('DOWN')
  })

  it('scores each function of the changed product files, with a direction', () => {
    expect(m.score).toEqual({ before: 100, after: 46, delta: -54, direction: 'DOWN' })
  })

  it('reports a limit only when the changed code breaks it or makes it worse', () => {
    expect(m.violations.map(v => `${v.id} ${v.file}:${v.line} ${v.measured}`)).toEqual([
      'CQ-CC sample.py:8 CC 12 > 10',
      'CQ-PARAM sample.py:8 parameters 6 > 5',
      'CQ-SIMP sample.py:24 RET505',
    ])
  })

  it('counts the linter findings on changed lines for each metric', () => {
    expect(m.files[0]!.lint).toEqual({ 'CQ-BRANCH': 0, 'CQ-SIMP': 1 })
  })

  it('gives the coupling of the changed modules at the base and at the head', () => {
    expect(m.coupling!.nodes.find(n => n.id === 'sample.py')).toEqual({
      id: 'sample.py',
      changed: true,
      ce: { before: 0, after: 1 },
      ca: { before: 0, after: 0 },
      instability: { before: 0, after: 1 },
    })
    expect(m.coupling!.edges).toEqual([{ from: 'sample.py', to: 'helper.py', state: 'added' }])
  })

  it('gives each file name to a tool as one argument', () => {
    const lizard = run.calls.find(c => c[0] === 'lizard' && c.includes('sample.py'))!
    expect(lizard).toContain('-ENS')
  })

  it('prints a table', () => {
    const text = table(m).join('\n')
    expect(text).toContain('Health: 100 → 46 (DOWN)')
    expect(text).toContain('sample.py')
    expect(text).toContain('CQ-CC')
  })

  it('finds the base when none is given', () => {
    expect(measure(root, { run }).base).toBe('main')
  })

  it('refuses a base that starts with a dash', () => {
    expect(() => measure(root, { base: '--upload-pack=x', run })).toThrow(UsageError)
  })

  it('refuses a base that git does not know', () => {
    expect(() => measure(root, { base: 'nope', run })).toThrow(/nope/)
  })
})

describe('measure with a tool that is absent', () => {
  it('says "not measured" for the linter and the coupling, and does not fail', () => {
    const root = pyRepo()
    const m = measure(root, { base: 'main', run: fakeRun(root, ['lizard', 'pipx']) })
    expect(m.files[0]!.lint).toBeNull()
    expect(m.coupling).toBeNull()
    expect(m.score.after).toBe(46)
    expect(m.notMeasured).toEqual([
      {
        language: 'python',
        tool: 'ruff',
        metrics: ['CQ-BRANCH', 'CQ-SIMP', 'CQ-COUP'],
        install: 'pipx install ruff',
      },
    ])
  })

  it('gives no score with no lizard, and does not fail', () => {
    const root = pyRepo()
    const m = measure(root, { base: 'main', run: fakeRun(root, []) })
    expect(m.score).toEqual({ before: null, after: null, delta: null, direction: 'SAME' })
    expect(m.files[0]!.head.cc).toBeNull()
    expect(m.notMeasured.map(n => n.tool)).toEqual(['lizard', 'ruff'])
  })
})

describe('measure with thresholds of the team', () => {
  it('uses the values in .skillsaw/config.json', () => {
    const root = pyRepo()
    write(
      root,
      '.skillsaw/config.json',
      JSON.stringify({ quality: { thresholds: { cc: 12, param: 6 } } }),
    )
    const m = measure(root, { base: 'main', run: fakeRun(root) })
    expect(m.violations.map(v => v.id)).toEqual(['CQ-SIMP'])
  })
})

describe('a test file', () => {
  it('is measured but is not in the score and breaks no limit', () => {
    const root = pyRepo()
    const run = fakeRun(root)
    const moved: typeof run = Object.assign(
      (cmd: string, args: string[], opts?: Parameters<typeof run>[2]) => {
        const r = run(cmd, args, opts)
        return r && cmd !== 'git' && cmd !== 'tar'
          ? { ...r, stdout: r.stdout.replaceAll('sample.py', 'test_sample.py') }
          : r
      },
      { calls: run.calls },
    )
    write(root, 'test_sample.py', 'def test_a():\n    assert True\n')
    const m = measure(root, { base: 'main', run: moved })
    const f = m.files.find(x => x.path === 'test_sample.py')!
    expect(f.test).toBe(true)
    expect(m.violations.filter(v => v.file === 'test_sample.py')).toEqual([])
    expect(m.score.after).toBeNull()
  })
})

describe('a file that the linter cannot parse', () => {
  it('has no linter count, and the other files keep theirs', () => {
    const root = pyRepo()
    write(root, 'a.ts', 'export const a = 1\n')
    write(root, 'b.ts', 'export const b = 1\n')
    const inner = fakeRun(root, ['eslint'])
    const run: typeof inner = Object.assign(
      (cmd: string, args: string[], opts?: Parameters<typeof inner>[2]) => {
        if (cmd !== 'eslint' || args.includes('--version')) return inner(cmd, args, opts)
        const messages = [{ ruleId: null, fatal: true, message: 'Parsing error', line: 1 }]
        return {
          code: 2,
          stdout: JSON.stringify([
            { filePath: 'a.ts', messages },
            { filePath: 'b.ts', messages: [] },
          ]),
        }
      },
      { calls: inner.calls },
    )
    const m = measure(root, { base: 'main', run })
    expect(m.files.find(f => f.path === 'a.ts')!.lint).toBeNull()
    expect(m.files.find(f => f.path === 'b.ts')!.lint).toEqual({ 'CQ-BRANCH': 0, 'CQ-SIMP': 0 })
    expect(m.notMeasured.find(n => n.tool === 'eslint')).toMatchObject({
      why: 'eslint did not parse 1 file(s)',
    })
  })
})
