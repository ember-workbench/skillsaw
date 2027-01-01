// The problems that a real run found on 2026-12-02: a base score that changed with the head, a
// measurement that ran while other tools wrote files, and one linter finding for each level of
// one ternary chain.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { measure } from '../../src/quality/measure'
import { mergeHits } from '../../src/quality/measure-lint'
import type { Run } from '../../src/quality/run'
import { table } from '../../src/quality/table'
import { BASE_PY, fakeRun, pyRepo, write } from './helpers'

type Opts = Parameters<Run>[2]
type Row = [name: string, first: number, last: number, cc: number, file: string]

/** The text of `lizard -ENS` for the given functions. */
function lizardText(rows: Row[]): string {
  const files = [...new Set(rows.map(r => r[4]))]
  return [
    '  NLOC    CCN   token  PARAM  length   NS   location',
    ...rows.map(
      ([name, first, last, cc, file]) =>
        `  ${last - first + 1}  ${cc}  10  1  ${last - first + 1}  0 ${name}@${first}-${last}@${file}`,
    ),
    `${files.length} file analyzed.`,
    '==============',
    'NLOC    Avg.NLOC  AvgCCN  Avg.token  function_cnt    file',
    '--------------',
    ...files.map(f => `     12       3.0     1.5       16.0         2     ${f}`),
    '',
  ].join('\n')
}

/** `fakeRun`, with a different answer for some calls. `undefined` from `over`: the usual answer. */
function withRun(
  root: string,
  present: string[],
  over: (cmd: string, args: string[], opts: Opts) => ReturnType<Run> | undefined,
) {
  const inner = fakeRun(root, present)
  const calls: string[][] = []
  const run: Run = (cmd, args, opts) => {
    calls.push([cmd, ...args])
    const r = cmd === 'git' || cmd === 'tar' ? undefined : over(cmd, args, opts)
    return r === undefined ? inner(cmd, args, opts) : r
  }
  return Object.assign(run, { calls })
}

describe('the score at the base', () => {
  // At the base, `simple` is healthy and `tangled` has a complexity of 30.
  const BASE = lizardText([
    ['simple', 4, 5, 1, 'sample.py'],
    ['tangled', 8, 11, 30, 'sample.py'],
  ])
  const HEAD = lizardText([
    ['simple', 4, 5, 1, 'sample.py'],
    ['tangled', 8, 11, 4, 'sample.py'],
  ])
  const scoreOf = (text: string) => {
    const root = pyRepo()
    write(root, 'sample.py', text)
    const run = withRun(root, ['lizard'], (cmd, args, opts) =>
      cmd === 'lizard' && !args.includes('--version')
        ? { code: 0, stdout: opts?.cwd === root ? HEAD : BASE }
        : undefined,
    )
    return measure(root, { base: 'main', run }).score
  }

  it('is the same number for one base and one set of changed files, for each head', () => {
    const oneFunction = scoreOf(BASE_PY.replace('helper(a) + 1', 'helper(a) + 2'))
    const twoFunctions = scoreOf(
      BASE_PY.replace('helper(a) + 1', 'helper(a) + 2').replace('return "a"', 'return "A"'),
    )
    // 2 lines at 100 and 4 lines at 0: each function of the changed file, at the base.
    expect(oneFunction.before).toBe(33)
    expect(twoFunctions.before).toBe(33)
    expect(oneFunction.after).toBe(twoFunctions.after)
    expect(oneFunction.direction).toBe('UP')
    expect(twoFunctions.direction).toBe('UP')
  })
})

describe('a new file', () => {
  it('has the direction NEW: there is no score before', () => {
    const root = pyRepo()
    write(root, 'sample.go', 'package main\n')
    const m = measure(root, { base: 'main', run: fakeRun(root, ['lizard']) })
    const f = m.files.find(x => x.path === 'sample.go')!
    expect(f.added).toBe(true)
    expect(f.health).toEqual({ before: null, after: 46 })
    expect(f.direction).toBe('NEW')
    expect(table(m).find(l => l.startsWith('sample.go'))).toMatch(/^sample\.go\s+NEW\s+46\s/)
  })
})

describe('a measurement while another tool writes files', () => {
  const root = pyRepo()
  write(root, 'tmp/gone.py', 'def gone():\n    return 1\n')
  const run = withRun(root, ['lizard', 'ruff'], cmd => {
    if (cmd === 'lizard') rmSync(join(root, 'tmp'), { recursive: true, force: true })
    return undefined
  })
  const m = measure(root, { base: 'main', run })

  it('does not measure a file that went away, and says so', () => {
    expect(m.files.map(f => f.path)).toEqual(['sample.py'])
    expect(m.warnings).toHaveLength(1)
    expect(m.warnings[0]).toMatch(/^The work tree changed while the measurement ran/)
    expect(m.warnings[0]).toContain('tmp/gone.py')
  })

  it('does not give the linter a file that is not there', () => {
    const lint = run.calls.find(c => c[0] === 'ruff' && c[1] === 'check')!
    expect(lint).toContain('sample.py')
    expect(lint).not.toContain('tmp/gone.py')
  })

  it('puts the warning in the table', () => {
    expect(table(m).some(l => l.startsWith('Warning: The work tree changed'))).toBe(true)
  })

  it('has no warning for a quiet work tree', () => {
    const quiet = pyRepo()
    expect(measure(quiet, { base: 'main', run: fakeRun(quiet) }).warnings).toEqual([])
  })
})

describe('a tool that is present, with output that is not readable', () => {
  const root = pyRepo()
  const run = withRun(root, ['lizard', 'ruff'], (cmd, args) =>
    cmd === 'ruff' && args[0] === 'check' ? { code: 2, stdout: 'Error: no such file' } : undefined,
  )
  const m = measure(root, { base: 'main', run })

  it('says that the output was not readable, and gives no install command', () => {
    const miss = m.notMeasured.find(n => n.tool === 'ruff')!
    expect(miss).toEqual({
      language: 'python',
      tool: 'ruff',
      metrics: ['CQ-BRANCH', 'CQ-SIMP'],
      why: 'the output of ruff was not readable',
    })
    expect(table(m).join('\n')).not.toContain('Install:')
  })

  it('runs the tool one more time before it gives up', () => {
    expect(run.calls.filter(c => c[0] === 'ruff' && c[1] === 'check')).toHaveLength(2)
  })

  it('gives a warning in the JSON and the table', () => {
    const line =
      'The output of ruff was not readable: CQ-BRANCH, CQ-SIMP are not measured (python).'
    expect(JSON.parse(JSON.stringify(m)).warnings).toEqual([line])
    expect(table(m)).toContain(`Warning: ${line}`)
  })

  it('does the same for the dependency tool', () => {
    const other = pyRepo()
    const bad = withRun(other, ['lizard', 'ruff'], (cmd, args) =>
      cmd === 'ruff' && args[0] === 'analyze' ? { code: 0, stdout: 'not a graph' } : undefined,
    )
    const miss = measure(other, { base: 'main', run: bad }).notMeasured
    expect(miss).toEqual([
      {
        language: 'python',
        tool: 'ruff',
        metrics: ['CQ-COUP'],
        why: 'the output of ruff was not readable',
      },
    ])
  })
})

describe('mergeHits', () => {
  const hit = (rule: string, line: number, end: number) => ({
    file: 'a.ts',
    line,
    end,
    rule,
    message: `${rule} at ${line}`,
  })

  it('makes one finding of the findings of one rule on lines that overlap', () => {
    const merged = mergeHits([
      hit('no-nested-ternary', 12, 20),
      hit('no-nested-ternary', 10, 20),
      hit('no-else-return', 12, 14),
      hit('no-nested-ternary', 14, 18),
      hit('no-nested-ternary', 30, 30),
    ])
    expect(merged.map(h => `${h.rule} ${h.line}-${h.end}`)).toEqual([
      'no-nested-ternary 10-20',
      'no-else-return 12-14',
      'no-nested-ternary 30-30',
    ])
    expect(merged[0]!.message).toBe(
      'no-nested-ternary at 10 (3 findings of this rule in one statement)',
    )
    expect(merged[2]!.message).toBe('no-nested-ternary at 30')
  })

  it('keeps the findings of two files apart', () => {
    expect(
      mergeHits([hit('r', 1, 5), { ...hit('r', 2, 4), file: 'b.ts' }]).map(h => h.file),
    ).toEqual(['a.ts', 'b.ts'])
  })
})

describe('a linter rule that the config of the repo does not have', () => {
  const eslintOut = JSON.stringify([
    {
      filePath: 'a.ts',
      messages: [
        { ruleId: 'no-nested-ternary', message: 'Nested.', line: 1, endLine: 4 },
        { ruleId: 'no-nested-ternary', message: 'Nested.', line: 2, endLine: 4 },
        { ruleId: 'no-nested-ternary', message: 'Nested.', line: 3, endLine: 4 },
        { ruleId: 'no-else-return', message: 'Else.', line: 6, endLine: 6 },
      ],
    },
  ])
  const measured = (config: string) => {
    const root = pyRepo()
    write(root, 'a.ts', 'export const a =\n  1\n    ? 2\n    : 3\n\nexport const b = 1\n')
    const run = withRun(root, ['eslint'], (cmd, args) => {
      if (cmd !== 'eslint' || args.includes('--version')) return undefined
      return { code: 0, stdout: args.includes('--print-config') ? config : eslintOut }
    })
    return { m: measure(root, { base: 'main', run }) }
  }
  const { m } = measured('{"rules":{"no-else-return":[1],"no-nested-ternary":[0]}}')

  it('gives one finding for one ternary chain, and marks the rule as a rule of skillsaw', () => {
    expect(m.violations.map(v => [v.line, v.measured, v.skillsawRule ?? false])).toEqual([
      [1, 'no-nested-ternary', true],
      [6, 'no-else-return', false],
    ])
    expect(m.files.find(f => f.path === 'a.ts')!.lint).toEqual({ 'CQ-BRANCH': 0, 'CQ-SIMP': 2 })
  })

  it('says so in the table', () => {
    expect(table(m)).toContain(
      '  CQ-SIMP a.ts:1 no-nested-ternary (a skillsaw rule that the repo config does not set)',
    )
  })

  it('keeps Important when the config of the repo is not readable', () => {
    expect(measured('Oops').m.violations.some(v => v.skillsawRule)).toBe(false)
  })
})
