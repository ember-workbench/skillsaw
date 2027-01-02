// `quality mutate` with Stryker. The other tools have their tests in
// analysis/tests/quality/mutation-tools.test.ts.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { realRun, type Run } from '@skillsaw/analysis'
import { repoOf, write } from './helpers'

const CONFIG = { 'stryker.config.json': '{"testRunner":"vitest"}\n' }
const BIN = { 'node_modules/.bin/stryker': '' }
const BASE = {
  ...CONFIG,
  '.gitignore': 'node_modules\nreports\n',
  'src/a.ts': 'one\ntwo\nthree\nfour\n',
}
const REPORT = 'reports/mutation/mutation.json'

const mutant = (status: string, line: number, more: object = {}) => ({
  status,
  mutatorName: 'ArithmeticOperator',
  replacement: 'a - b',
  location: { start: { line, column: 1 }, end: { line, column: 4 } },
  ...more,
})
const reportOf = (files: Record<string, { source?: string; mutants: object[] }>) =>
  JSON.stringify({ schemaVersion: '1.0', files })

interface Made {
  code?: number
  /** The report that Stryker writes in the folder where it runs. */
  report?: string
  /** The path of the report. The config of the repo can change it. */
  path?: string
  /** What Stryker prints when it writes no report. */
  says?: string
}
const NO_TESTS = '\x1b[32mINFO DryRunExecutor\x1b[39m No tests were found\n'

/** Runs `quality mutate`. `made`: what Stryker does, or null when it is absent. */
async function mutate(
  base: Record<string, string>,
  head: Record<string, string>,
  made: Made | null,
  argv: string[] = [],
) {
  const root = repoOf(base, head)
  const calls: { cwd: string; args: string[] }[] = []
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    if (!cmd.endsWith('/stryker') || !made) return null
    calls.push({ cwd: opts!.cwd!, args })
    const { code = 0, report, path = REPORT, says = '' } = made
    if (report === undefined) return { code, stdout: says }
    write(opts!.cwd!, path, report)
    const url = pathToFileURL(join(opts!.cwd!, path)).href
    return { code, stdout: `INFO JsonReporter\x1b[39m Your report can be found at: ${url}\nDone\n` }
  }
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (s: string) => out.push(s), err: (s: string) => err.push(s) }
  const code = await qualityCommand(run).run(['mutate', '--base', 'main', ...argv], io as never)
  return { root, code, out: out.join('\n'), err: err.join('\n'), calls }
}
const arg = (args: string[], name: string) => args[args.indexOf(name) + 1]
const CHANGED = { ...BIN, 'src/a.ts': 'one\nTWO\nthree\nFOUR\n' }

describe('quality mutate', () => {
  it('changes the code of a folder of quality.product', async () => {
    const config = JSON.stringify({ quality: { product: ['src/tests'] } })
    const head = { ...BIN, 'src/tests/run.ts': 'one\n' }
    const report = reportOf({ 'src/tests/run.ts': { source: 'one\n', mutants: [] } })
    const on = await mutate({ ...BASE, '.skillsaw/config.json': config }, { ...head }, { report })
    expect(arg(on.calls[0]!.args, '--mutate')).toBe('src/tests/run.ts')
    const off = await mutate(BASE, head, { report })
    expect(off.calls).toEqual([])
  })

  it('shows each change that no test sees, and the lines that no test runs', async () => {
    const report = reportOf({
      'src/a.ts': {
        source: 'one\nTWO\nthree\nFOUR\n',
        mutants: [mutant('NoCoverage', 4), mutant('Killed', 2), mutant('Survived', 2)],
      },
    })
    const r = await mutate(BASE, CHANGED, { report })
    expect(r.out.split('\n')).toEqual([
      'Mutation of the lines that changed against main: 2 of 3 changes had no test that failed.',
      '',
      'The tests run these lines, and no test failed:',
      '  src/a.ts:2  TWO → a - b',
      '',
      'No test in the same package runs these lines:',
      '  src/a.ts: 4',
      '',
      'This is advice. Some changes do not matter: read each line before you write a test.',
    ])
    expect(r.code).toBe(0)
  })

  it('gives Stryker only the changed lines of the product code', async () => {
    const head = {
      ...CHANGED,
      'src/new.ts': 'x\n',
      'src/a.test.ts': 'x\n',
      'src/types.d.ts': 'x\n',
      'notes.md': 'x\n',
      'vite.config.ts': 'x\n',
    }
    const { calls, root } = await mutate(BASE, head, { report: reportOf({}) })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.cwd).toBe(root)
    expect(arg(calls[0]!.args, '--mutate')).toBe('src/a.ts:2-2,src/a.ts:4-4,src/new.ts')
    expect(arg(calls[0]!.args, '--reporters')).toBe('json')
    // Stryker stops with an error when no test reads a file, and that is a result here.
    expect(calls[0]!.args).toContain('--allowEmpty')
  })

  it('reads the full file when Stryker cannot take its lines, and shows only the changed lines', async () => {
    const file = 'src/[id]/b,c.ts'
    const report = reportOf({
      [file]: { source: 'ONE\ntwo\n', mutants: [mutant('Survived', 1), mutant('Survived', 2)] },
    })
    const r = await mutate(
      { ...BASE, [file]: 'one\ntwo\n' },
      { ...BIN, [file]: 'ONE\ntwo\n' },
      { report },
    )
    expect(arg(r.calls[0]!.args, '--mutate')).toBe('src/?id?/b?c.ts')
    expect(r.out).toContain('1 of 1 change had no test that failed')
    expect(r.out).toContain(`${file}:1`)
    expect(r.out).not.toContain(`${file}:2`)
  })

  it('runs in each folder with a Stryker config, with the nearest Stryker', async () => {
    const base = {
      'a/stryker.config.mjs': 'export default {}\n',
      'a/src/a.ts': 'x\n',
      'b/stryker.conf.js': 'module.exports = {}\n',
      'b/src/b.ts': 'x\n',
    }
    const report = reportOf({ 'src/a.ts': { mutants: [mutant('Survived', 1)] } })
    const r = await mutate(base, { ...BIN, 'a/src/a.ts': 'y\n', 'b/src/b.ts': 'y\n' }, { report })
    expect(r.calls.map(c => [c.cwd, arg(c.args, '--mutate')])).toEqual([
      [join(r.root, 'a'), 'src/a.ts:1-1'],
      [join(r.root, 'b'), 'src/b.ts:1-1'],
    ])
    expect(r.out).toContain('  a/src/a.ts:1  ')
  })

  it('counts a change that stops the code or runs without an end as seen', async () => {
    const seen = ['Killed', 'Timeout'].map(s => mutant(s, 2))
    const other = ['CompileError', 'RuntimeError', 'Ignored'].map(s => mutant(s, 2))
    const report = reportOf({ 'src/a.ts': { mutants: [...seen, ...other] } })
    const { out } = await mutate(BASE, CHANGED, { report })
    expect(out).toBe(
      'Mutation of the lines that changed against main: a test failed for each of the 2 changes.',
    )
  })

  it('joins the lines that no test runs, because each change of them has the same cause', async () => {
    const at = (line: number, end: number) =>
      mutant('NoCoverage', line, {
        location: { start: { line, column: 1 }, end: { line: end, column: 2 } },
      })
    const report = reportOf({
      'src/b.ts': { mutants: [at(9, 9), at(2, 4), at(3, 3), at(5, 5), at(2, 2), at(12, 12)] },
    })
    const { out } = await mutate(BASE, { ...BIN, 'src/b.ts': 'x\n' }, { report })
    expect(out).toContain('6 of 6 changes had no test that failed')
    expect(out).toContain('runs these lines:\n  src/b.ts: 2-5, 9, 12\n')
  })

  it('says that no test reads the files when Stryker finds no test', async () => {
    const { out, code } = await mutate(BASE, CHANGED, { says: NO_TESTS })
    expect(out).toContain('No test in the same package reads these files:\n  src/a.ts')
    expect(code).toBe(0)
  })

  it('does not show the report of an earlier run', async () => {
    const old = reportOf({ 'src/a.ts': { mutants: [mutant('Survived', 2)] } })
    const { out } = await mutate(BASE, { ...CHANGED, [REPORT]: old }, { says: NO_TESTS })
    expect(out).not.toContain('src/a.ts:2')
    expect(out).toContain('No test in the same package reads these files')
  })

  it('shows nothing for a file with types only, which has no change to make', async () => {
    const says = `INFO Instrumenter Instrumented 1 source file(s) with 0 mutant(s)\n${NO_TESTS}`
    const { out } = await mutate(BASE, CHANGED, { says })
    expect(out).toBe(
      'The lines that changed against main have nothing that a mutation tool can change.',
    )
  })

  it('reads the report where the config of the repo puts it, also below the limit of the repo', async () => {
    const report = reportOf({ 'src/a.ts': { mutants: [mutant('Survived', 2)] } })
    const r = await mutate(BASE, CHANGED, { code: 1, report, path: 'my out/m.json' })
    expect(r.out).toContain('src/a.ts:2')
    expect(r.code).toBe(0)
  })

  it('names the changed files with no Stryker config when a different package has one', async () => {
    const base = { 'a/stryker.config.json': '{}', 'a/a.ts': 'x\n', 'b/b.ts': 'x\n' }
    const r = await mutate(
      base,
      { ...BIN, 'a/a.ts': 'y\n', 'b/b.ts': 'y\n' },
      { report: reportOf({ 'a.ts': { mutants: [mutant('Killed', 1)] } }) },
    )
    expect(r.calls).toHaveLength(1)
    expect(r.out).toContain('  b/b.ts: No folder above has the config of Stryker.')
  })

  it.each([
    ['fails', { code: 1 }],
    ['ends with no report and no reason', {}],
    ['writes a report that is cut', { report: '{"files":' }],
    ['writes JSON of a different kind', { report: '{}' }],
  ])('stops with an error when Stryker %s', async (_, made) => {
    await expect(mutate(BASE, CHANGED, made)).rejects.toThrow(
      'Stryker gave no report that skillsaw can read. Run it in the root of the repo to see the cause: stryker run --mutate src/a.ts:2-2,src/a.ts:4-4 ',
    )
  })

  // Stryker adds `// @ts-nocheck` to its copy of each file, and it copies only its own folder.
  it('names the two settings to try when the tests fail before the first change', async () => {
    const says = 'ERROR DryRunExecutor One or more tests failed in the initial test run:\n'
    const made = { code: 1, says }
    await expect(mutate(BASE, CHANGED, made)).rejects.toThrow(
      /--logLevel info\n {2}.*"disableTypeChecks": false.*"inPlace": true/,
    )
    await expect(mutate(BASE, CHANGED, { code: 1 })).rejects.not.toThrow('inPlace')
  })

  it('needs Stryker and its config', async () => {
    await expect(mutate(BASE, { 'src/a.ts': 'x\n' }, null)).rejects.toThrow(
      'Stryker is not here. Install: npm install --save-dev @stryker-mutator/core',
    )
    await expect(
      mutate({ 'src/a.ts': 'one\n' }, { ...BIN, 'src/a.ts': 'x\n' }, {}),
    ).rejects.toThrow(
      'src/a.ts: No folder above has the config of Stryker. Make a stryker.config.json',
    )
  })

  it('needs nothing when no changed line is code that a tool can read', async () => {
    const base = { 'b.gts': 'x\n', 'c.ts': 'x\ny\n' }
    const { out, code } = await mutate(base, { 'b.gts': 'y\n', 'c.ts': 'x\n' }, null)
    expect(out).toBe(
      [
        'No changed line is code that a mutation tool can read.',
        '',
        'Not checked:',
        '  b.gts: No mutation tool reads this language',
      ].join('\n'),
    )
    expect(code).toBe(0)
  })

  it('gives the result as JSON, with no other text on the standard output', async () => {
    const report = reportOf({
      'src/a.ts': { source: 'one\nTWO\n', mutants: [mutant('Survived', 2), mutant('Killed', 2)] },
    })
    const r = await mutate(BASE, { ...CHANGED, 'b.gts': 'x\n' }, { report }, ['--json'])
    expect(JSON.parse(r.out)).toMatchObject({
      schema: 1,
      base: 'main',
      files: ['src/a.ts'],
      counts: { seen: 1, survived: 1, noCoverage: 0 },
      survivors: [
        {
          file: 'src/a.ts',
          line: 2,
          endLine: 2,
          tested: true,
          mutator: 'ArithmeticOperator',
          from: 'TWO',
          to: 'a - b',
        },
      ],
      untested: [],
      notChecked: [
        { why: 'No mutation tool reads this language', files: ['b.gts'], failed: false },
      ],
    })
    // The run can take minutes, so the user sees that it started.
    expect(r.err).toBe('The tests run again for each change in 1 file. This can take some minutes.')
  })

  it('shows a long change in one short line', async () => {
    const long = `${'x'.repeat(50)}\n${'y'.repeat(50)}`
    const report = reportOf({
      'src/a.ts': { mutants: [mutant('Survived', 2, { replacement: long })] },
    })
    const { out } = await mutate(BASE, CHANGED, { report })
    const line = out.split('\n').find(l => l.includes('src/a.ts:2'))!
    expect(line.length).toBeLessThan(150)
    expect(line).toMatch(/x{50} y+…$/)
  })
})
