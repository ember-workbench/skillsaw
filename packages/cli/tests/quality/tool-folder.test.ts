import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hints } from '../../src/quality/hints'
import { measure } from '../../src/quality/measure'
import { realRun, type Run } from '../../src/quality/run'
import { pyRepo, write } from './helpers'

// An app in a subfolder has its own `node_modules`. The repo root has none.
function appRepo() {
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
