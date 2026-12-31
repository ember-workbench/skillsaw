import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hints } from '../../src/quality/hints'
import { measure } from '../../src/quality/measure'
import { realRun, type Run } from '../../src/quality/run'
import { fakeRun, pyRepo, repoOf, write } from './helpers'

// An app in a subfolder has its own `node_modules`. The repo root has none.
function appRepo(version = 'v9.31.0') {
  const root = pyRepo()
  const app = join(root, 'frontend')
  const eslint = join(app, 'node_modules/.bin/eslint')
  write(root, '.gitignore', 'node_modules\n')
  write(root, 'frontend/node_modules/.bin/eslint', '')
  write(root, 'frontend/app/a.ts', "import { b } from './b'\nexport const a = b\n")
  write(root, 'frontend/app/b.ts', 'export const b = 1\n')
  const lint = JSON.stringify([
    {
      filePath: join(app, 'app/a.ts'),
      messages: [{ ruleId: 'no-else-return', message: 'Else.', line: 1, endLine: 1 }],
    },
  ])
  const calls: { cmd: string; args: string[]; cwd?: string }[] = []
  const run: Run = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts?.cwd })
    if (cmd === 'git' || cmd === 'tar') return realRun(cmd, args, opts)
    // The global ESLint is present, but it cannot load the plugins of the app.
    if (cmd === 'eslint') return { code: 2, stdout: args.includes('--version') ? 'v3' : 'Oops!' }
    if (cmd === eslint && args[0] === '--version') return { code: 0, stdout: `${version}\n` }
    if (cmd === eslint)
      return {
        code: 0,
        stdout: args.includes('--print-config') ? '{"rules":{"no-else-return":[1]}}' : lint,
      }
    return null
  }
  return { root, app, eslint, run, calls }
}

describe('a tool in the folder of an app', () => {
  const r = appRepo()
  const m = measure(r.root, { base: 'main', run: r.run })
  const file = (path: string) => m.files.find(f => f.path === path)!

  it('runs the linter of the app, in the folder of the app', () => {
    const call = r.calls.find(c => c.cmd === r.eslint && !c.args.includes('--print-config'))!
    expect(call.cwd).toBe(r.app)
    expect(call.args.slice(-2)).toEqual(['app/a.ts', 'app/b.ts'])
    expect(file('frontend/app/a.ts').lint).toEqual({ 'CQ-BRANCH': 0, 'CQ-SIMP': 1 })
    expect(m.violations.map(v => [v.file, v.measured, v.skillsawRule ?? false])).toEqual([
      ['frontend/app/a.ts', 'no-else-return', false],
    ])
  })

  it('measures the coupling with no tool', () => {
    expect(file('frontend/app/a.ts').head).toMatchObject({ ce: 1, ca: 0 })
    expect(file('frontend/app/b.ts').head).toMatchObject({ ce: 0, ca: 1 })
  })

  it('gives the version of the linter of the app, and not of the global one', () => {
    expect(m.tools).toEqual([{ tool: 'eslint', dir: 'frontend', version: '9.31.0' }])
  })

  it('gives null for a version that is not readable', () => {
    const other = appRepo('unknown')
    expect(measure(other.root, { base: 'main', run: other.run }).tools).toEqual([
      { tool: 'eslint', dir: 'frontend', version: null },
    ])
  })

  it('gives no warning', () => {
    expect(m.warnings).toEqual([])
    expect(m.notMeasured.filter(n => n.language === 'typescript').map(n => n.tool)).toEqual([
      'lizard',
    ])
  })

  it('gives the linter hints of the app after an edit', async () => {
    expect(await hints(r.root, ['frontend/app/a.ts'], r.run)).toContain(
      'frontend/app/a.ts:1 CQ-SIMP no-else-return Else.',
    )
  })
})

describe('the versions of the tools of a measurement', () => {
  it('has each folder where one command runs: two crates can have two toolchains', () => {
    const crate = (v: string) => ({ [`${v}/Cargo.toml`]: '[package]\n', [`${v}/src/a.rs`]: 'x\n' })
    const root = repoOf({ 'README.md': 'x\n' }, { ...crate('p'), ...crate('q') })
    const run: Run = (cmd, args, opts) => {
      if (cmd === 'git' || cmd === 'tar') return realRun(cmd, args, opts)
      if (cmd !== 'cargo') return null
      const version = opts?.cwd === join(root, 'p') ? 'clippy 0.1.70' : 'clippy 0.1.90'
      return { code: 0, stdout: args.includes('--version') ? version : '' }
    }
    expect(measure(root, { base: 'main', run }).tools).toEqual([
      { tool: 'clippy', dir: 'p', version: '0.1.70' },
      { tool: 'clippy', dir: 'q', version: '0.1.90' },
    ])
  })

  it('has no tool when the change has no file to measure', () => {
    const root = repoOf({ 'a.md': 'x\n' }, { 'a.md': 'y\n' })
    expect(measure(root, { base: 'main', run: fakeRun(root) }).tools).toEqual([])
  })

  it('has no version from a command that fails', () => {
    const { root, run } = appRepo()
    const fails: Run = (cmd, args, opts) =>
      args[0] === '--version' ? { code: 2, stdout: 'Error 1.2' } : run(cmd, args, opts)
    expect(measure(root, { base: 'main', run: fails }).tools).toEqual([
      { tool: 'eslint', dir: 'frontend', version: null },
    ])
  })
})
