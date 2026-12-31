// The lint errors of the repo in the hook: the errors that the own config of the repo gives, on
// the changed lines, from one run of each linter.
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hintsCommand } from '../../src/commands/hints'
import { hints } from '../../src/quality/hints'
import { realRun, realStart, type Run } from '../../src/quality/run'
import { withSlot } from '../../src/quality/slots'
import { repoOf } from './helpers'

/** Git runs for real. A linter gives the output of `outputs` for its name, and `calls` has each run. */
function runner(outputs: Record<string, unknown>) {
  const calls: string[][] = []
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    const name = cmd.split('/').at(-1)!
    if (!(name in outputs)) return null
    if (args.includes('--version')) return { code: 0, stdout: '1' }
    calls.push([name, ...args])
    return { code: 1, stdout: JSON.stringify(outputs[name]) }
  }
  return { run, calls }
}

const message = (line: number, ruleId: string, severity: number) => ({
  line,
  ruleId,
  severity,
  message: `m ${ruleId}`,
})
const OLD = '1\n2\n3\n'
const NEW = '1\nx\n3\n' // line 2 is the change
const BINS = { 'node_modules/.bin/eslint': '', 'node_modules/.bin/ember-template-lint': '' }

describe('the lint errors of the repo in the hints', () => {
  it('gives the ESLint errors on the changed lines, from the run of the structure hints', async () => {
    const root = repoOf({ ...BINS, 'a.ts': OLD }, { 'a.ts': NEW })
    const messages = [
      message(1, 'ember/no-side-effects', 2),
      message(2, 'ember/no-side-effects', 2),
      message(2, 'prefer-const', 1),
      message(2, 'no-else-return', 1),
    ]
    const { run, calls } = runner({ eslint: [{ filePath: join(root, 'a.ts'), messages }] })
    expect((await hints(root, ['a.ts'], run)).split('\n')).toEqual([
      'Structure hints (advisory) for the code that you just changed:',
      'a.ts:2 CQ-SIMP no-else-return m no-else-return',
      expect.stringContaining('Make the code simpler'),
      expect.stringContaining('If the complexity'),
      '',
      'Lint errors of this repo on the lines that you just changed:',
      'a.ts:2 ember/no-side-effects m ember/no-side-effects',
      'Fix each one, or the lint gate fails.',
    ])
    expect(calls.filter(c => c[0] === 'eslint')).toHaveLength(1)
  })

  it('gives an error with more than one line of text as one line', async () => {
    const root = repoOf({ ...BINS, 'a.ts': OLD }, { 'a.ts': NEW })
    const messages = [{ ...message(2, 'no-var', 2), message: 'first\n  second' }]
    const { run } = runner({ eslint: [{ filePath: join(root, 'a.ts'), messages }] })
    expect(await hints(root, ['a.ts'], run)).toContain('\na.ts:2 no-var first second\n')
  })

  it('gives ten errors of a file, and the count of the others', async () => {
    const root = repoOf({ ...BINS, 'a.ts': OLD }, { 'a.ts': NEW })
    const messages = Array.from({ length: 13 }, (_, i) => message(2, `r${i}`, 2))
    const { run } = runner({ eslint: [{ filePath: join(root, 'a.ts'), messages }] })
    const lines = (await hints(root, ['a.ts'], run)).split('\n')
    expect(lines.filter(l => l.startsWith('a.ts:2 '))).toHaveLength(10)
    expect(lines).toContain('a.ts: 3 more')
  })

  it('runs ember-template-lint on a component and a template, only when the repo has its config', async () => {
    const files = { ...BINS, 'a.gts': OLD, 'b.hbs': OLD }
    const change = { 'a.gts': NEW, 'b.hbs': NEW }
    const issue = (file: string, severity: number, rule: string) => ({
      rule,
      severity,
      filePath: file,
      line: 2,
      endLine: 2,
      message: 'm',
    })
    const out = {
      'ember-template-lint': {
        'a.gts': [issue('a.gts', 2, 'no-invalid-interactive'), issue('a.gts', 1, 'a-warning')],
        'b.hbs': [issue('b.hbs', 2, 'no-invalid-interactive')],
      },
    }
    const none = runner(out)
    expect(await hints(repoOf(files, change), ['a.gts', 'b.hbs'], none.run)).toBe('')
    expect(none.calls).toEqual([])

    const root = repoOf({ ...files, '.template-lintrc.js': '' }, change)
    expect((await hints(root, ['a.gts', 'b.hbs'], runner(out).run)).split('\n')).toEqual([
      'Lint errors of this repo on the lines that you just changed:',
      'a.gts:2 no-invalid-interactive m',
      'b.hbs:2 no-invalid-interactive m',
      'Fix each one, or the lint gate fails.',
    ])
  })

  const RUFF = (root: string) => [
    { filename: join(root, 'a.py'), code: 'B006', message: 'm', location: { row: 2 } },
    { filename: join(root, 'a.py'), code: 'SIM102', message: 's', location: { row: 2 } },
  ]
  it.each([
    ['ruff.toml', '', true],
    ['pyproject.toml', '[tool.ruff.lint]\n', true],
    ['pyproject.toml', '[tool.black]\n', false],
  ])('adds the ruff rules of the repo to the one run: %s %j', async (file, text, uses) => {
    const root = repoOf({ [file]: text, 'a.py': OLD }, { 'a.py': NEW })
    const { run, calls } = runner({ ruff: RUFF(root) })
    const out = await hints(root, ['a.py'], run)
    expect(out).toContain('a.py:2 CQ-SIMP SIM102 s')
    if (uses) expect(out).toContain('\na.py:2 B006 m\n')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.includes('--extend-select')).toBe(uses)
    expect(calls[0]!.includes('--select')).toBe(!uses)
    // The gate does not read a file that the config excludes, so the hook must not lint it.
    expect(calls[0]!.includes('--force-exclude')).toBe(uses)
  })

  it('adds the bug and the security cops of RuboCop to the one run, when the repo has its config', async () => {
    const offense = (cop_name: string, severity: string) => ({
      cop_name,
      severity,
      message: 'm',
      location: { start_line: 2, last_line: 2 },
    })
    // A cop with the severity `info` does not fail the gate.
    const offenses = [
      offense('Lint/SuppressedException', 'warning'),
      offense('Lint/UselessAssignment', 'info'),
    ]
    const root = repoOf({ '.rubocop.yml': '', 'lib/a.rb': OLD }, { 'lib/a.rb': NEW })
    const { run, calls } = runner({ rubocop: { files: [{ path: 'lib/a.rb', offenses }] } })
    const text = await hints(root, ['lib/a.rb'], run)
    expect(text).toContain('lib/a.rb:2 Lint/SuppressedException m')
    expect(text).not.toContain('UselessAssignment')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.join(' ')).toContain('Metrics/AbcSize')
    expect(calls[0]!.join(' ')).toMatch(/,Lint,Security /)
    expect(calls[0]).toContain('--force-exclusion')
  })
})

describe('realStart', () => {
  const node = (code: string, timeout?: number) =>
    realStart(process.execPath, ['-e', code], timeout ? { timeout } : {})

  it('gives the output and the exit code, and null for a tool that is absent or does not end', async () => {
    expect(await node('console.log("x"); process.exitCode = 3')).toEqual({ code: 3, stdout: 'x\n' })
    expect(await node('setInterval(() => {}, 1000)', 300)).toBeNull()
    expect(await realStart('/nope/no-tool', [])).toBeNull()
  })

  it('runs two tools at the same time', async () => {
    // Each process ends only when it sees the file of the other one.
    const dir = mkdtempSync(join(tmpdir(), 'start-'))
    const wait = (mine: string, other: string) =>
      node(
        `const fs = require('fs'); fs.writeFileSync(${JSON.stringify(join(dir, mine))}, '');
         setInterval(() => fs.existsSync(${JSON.stringify(join(dir, other))}) && process.exit(0), 10)`,
        8000,
      )
    const both = await Promise.all([wait('a', 'b'), wait('b', 'a')])
    expect(both.map(r => r?.code)).toEqual([0, 0])
  })
})

describe('withSlot', () => {
  const folder = () => join(mkdtempSync(join(tmpdir(), 'slots-')), 'slots')

  it('runs only as many tasks at the same time as there are slots, and frees each slot', async () => {
    const dir = folder()
    let now = 0
    let most = 0
    const task = async () => {
      most = Math.max(most, ++now)
      await new Promise(done => setTimeout(done, 30))
      now--
      return 'done'
    }
    const all = await Promise.all(
      [1, 2, 3, 4, 5].map(() => withSlot(dir, task, { count: 2, wait: 5000 })),
    )
    expect(all).toEqual(Array(5).fill('done'))
    expect(most).toBe(2)
    expect(readdirSync(dir)).toEqual([])
  })

  it('gives null when no slot is free in time, and takes the slot of a process that did not end well', async () => {
    const dir = folder()
    mkdirSync(join(dir, '0'), { recursive: true })
    const go = () => withSlot(dir, async () => 'done', { count: 1, wait: 50 })
    expect(await go()).toBeNull()
    const old = new Date(Date.now() - 60_000)
    utimesSync(join(dir, '0'), old, old)
    expect(await go()).toBe('done')
  })

  it('gives the result of a task whose slot is gone at its end', async () => {
    const dir = folder()
    const task = async () => {
      rmdirSync(join(dir, '0'))
      return 'done'
    }
    expect(await withSlot(dir, task, { count: 1, wait: 50 })).toBe('done')
  })

  it('frees the slot when the task throws, and runs the task when it cannot write the folder', async () => {
    const dir = folder()
    const bad = withSlot(dir, () => Promise.reject(new Error('boom')), { count: 1, wait: 50 })
    await expect(bad).rejects.toThrow('boom')
    expect(readdirSync(dir)).toEqual([])
    const noFolder = join(process.execPath, 'slots')
    expect(await withSlot(noFolder, async () => 'done', { count: 1, wait: 50 })).toBe('done')
  })
})

describe('the hook', () => {
  it('waits for a slot of the machine before it lints', async () => {
    const root = repoOf({ ...BINS, 'a.ts': OLD }, { 'a.ts': NEW })
    const state = mkdtempSync(join(tmpdir(), 'state-'))
    const inLint: string[][] = []
    const messages = [message(2, 'no-var', 2)]
    const { run } = runner({ eslint: [{ filePath: join(root, 'a.ts'), messages }] })
    const start = async (...call: Parameters<Run>) => {
      inLint.push(readdirSync(join(state, 'slots')))
      return run(...call)
    }
    const out: string[] = []
    const io = {
      cwd: root,
      out: (s: string) => out.push(s),
      err: () => {},
      stdin: () => JSON.stringify({ tool_input: { file_path: join(root, 'a.ts') } }),
    }
    await hintsCommand(run, () => ({ state, start })).run(['--hook'], io)
    expect(out.join('')).toContain('a.ts:2 no-var m no-var')
    expect(inLint).toEqual([['0']])
    expect(readdirSync(join(state, 'slots'))).toEqual([])
  })
})
