import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hints } from '../../src/quality/hints'
import { measure } from '../../src/quality/measure'
import { realRun, type Run } from '../../src/quality/run'
import { table } from '../../src/quality/table'
import { repoOf } from './helpers'

type Files = Record<string, string>
type Answer = (args: string[], cwd: string) => { code: number; stdout: string } | null

/** Runs git and tar for real. Each other tool is absent, or gives the answer of the test. */
function runWith(tools: Record<string, Answer>) {
  const calls: { cmd: string; args: string[]; cwd: string }[] = []
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git' || cmd === 'tar') return realRun(cmd, args, opts)
    if (!tools[cmd]) return null
    if (cmd === 'gocognit' && args[0] === '-h') return { code: 2, stdout: '' }
    if (args.some(a => /^--?version$/.test(a))) return { code: 0, stdout: '' }
    calls.push({ cmd, args, cwd: opts!.cwd! })
    return tools[cmd]!(args, opts!.cwd!)
  }
  return Object.assign(run, { calls })
}

const pkg = (name: string, ...imports: string[]) =>
  `package ${name}\n\n${imports.map(i => `import _ "${i}"\n`).join('')}\nfunc F() int { return 1 }\n`

/** A module with a `store` package that 10 packages import, and a `util` package. */
function service(dir: string): Files {
  const importers = Array.from({ length: 10 }, (_, i) => [
    join(dir, `a${i}/a.go`),
    pkg(`a${i}`, 'example.com/svc/store'),
  ])
  return {
    [join(dir, 'go.mod')]: 'module example.com/svc\n',
    [join(dir, 'store/s.go')]: pkg('store'),
    [join(dir, 'util/u.go')]: pkg('util'),
    ...Object.fromEntries(importers),
  }
}
const finding = (code: string, file: string, line: number) =>
  JSON.stringify({ code, location: { file, line }, end: { file, line }, message: code }) + '\n'

describe('the coupling of Go', () => {
  for (const dir of ['.', 'svc']) {
    it(`needs no Go toolchain, with the go.mod in \`${dir}\``, () => {
      const file = join(dir, 'store/s.go')
      const root = repoOf(service(dir), { [file]: pkg('store', 'example.com/svc/util') })
      const m = measure(root, { base: 'main', run: runWith({}) })
      expect(m.files[0]!.base).toMatchObject({ ce: 0, ca: 10, instability: 0 })
      expect(m.files[0]!.head).toMatchObject({ ce: 1, ca: 10, instability: 0.09 })
      expect(m.violations.map(v => `${v.id} ${v.file} ${v.measured}`)).toEqual([
        `CQ-COUP ${file} instability +0.09 > +0.05`,
      ])
      expect(m.coupling!.edges).toContainEqual({
        from: join(dir, 'store'),
        to: join(dir, 'util'),
        state: 'added',
      })
      expect(m.notMeasured.flatMap(n => n.metrics)).not.toContain('CQ-COUP')
    })
  }

  it('gives one violation for a package, also when only a new file has the import', () => {
    const root = repoOf(service('.'), {
      'store/t.go': pkg('store', 'example.com/svc/util').replace('F()', 'T()'),
      'store/u.go': 'package store\n',
    })
    const m = measure(root, { base: 'main', run: runWith({}) })
    expect(m.violations.map(v => `${v.id} ${v.file}`)).toEqual(['CQ-COUP store/t.go'])
  })

  it('says that a file with no go.mod is not in the graph', () => {
    const root = repoOf({ 'README.md': '' }, { 'tools/x.go': pkg('tools') })
    const m = measure(root, { base: 'main', run: runWith({}) })
    const miss = m.notMeasured.find(n => n.metrics.includes('CQ-COUP'))!
    expect(miss.why).toContain('no import graph has tools/x.go')
    expect(miss.why).toContain('go.mod')
    expect(table(m).join('\n')).toContain('Not measured (go): CQ-COUP.')
  })
})

describe('the linters of Go', () => {
  const change = { 'svc/store/s.go': 'package store\n\nfunc F() int {\n\treturn 2\n}\n' }
  const file = 'svc/store/s.go'
  const measured = (tools: Record<string, Answer>, head: Files = change) => {
    const root = repoOf(service('svc'), head)
    const run = runWith(tools)
    return { m: measure(root, { base: 'main', run }), run, root }
  }
  const tangled: Answer = args => ({
    code: 1,
    stdout: JSON.stringify([
      { FuncName: 'F', Complexity: 31, Pos: { Filename: args.at(-1), Line: 3 } },
    ]),
  })

  it('run in the folder of the nearest go.mod, and each gives its metric', () => {
    const { m, run, root } = measured({
      staticcheck: (_, cwd) => ({ code: 1, stdout: finding('S1008', join(cwd, 'store/s.go'), 4) }),
      gocognit: tangled,
    })
    expect(run.calls.find(c => c.cmd === 'staticcheck')!.cwd).toBe(join(root, 'svc'))
    expect(m.files[0]!.lint).toEqual({ 'CQ-SIMP': 1, 'CQ-BRANCH': 1 })
    expect(m.violations.map(v => `${v.id} ${v.file}:${v.line} ${v.measured}`)).toEqual([
      `CQ-SIMP ${file}:4 S1008`,
      `CQ-BRANCH ${file}:3 gocognit`,
    ])
  })

  it('that fail with no finding are "not measured", not 0 findings', () => {
    const { m } = measured({ staticcheck: () => ({ code: 1, stdout: '' }), gocognit: tangled })
    expect(m.files[0]!.lint).toEqual({ 'CQ-BRANCH': 1 })
    expect(m.notMeasured.find(n => n.tool === 'staticcheck')!.why).toBe(
      'the output of staticcheck was not readable',
    )
  })

  it('give no count for a module that does not compile', () => {
    const { m } = measured({
      staticcheck: (_, cwd) => ({ code: 1, stdout: finding('compile', join(cwd, 'a1/a.go'), 1) }),
      gocognit: () => ({ code: 0, stdout: 'null\n' }),
    })
    expect(m.files[0]!.lint).toEqual({ 'CQ-BRANCH': 0 })
    expect(m.notMeasured.find(n => n.tool === 'staticcheck')).toMatchObject({
      metrics: ['CQ-SIMP'],
      why: 'staticcheck found code that does not compile',
    })
  })

  it('name the files with no go.mod above them', () => {
    const { m } = measured(
      { staticcheck: () => ({ code: 0, stdout: '' }), gocognit: tangled },
      { ...change, 'tools/x.go': pkg('tools') },
    )
    expect(m.files.find(f => f.path === file)!.lint).toMatchObject({ 'CQ-SIMP': 0 })
    expect(m.notMeasured.find(n => n.tool === 'staticcheck')!.why).toBe(
      'no go.mod is above tools/x.go',
    )
  })

  it('give a hint after an edit: gocognit reads one file, staticcheck the full module', async () => {
    const root = repoOf(service('svc'), change)
    const run = runWith({ gocognit: tangled, staticcheck: () => ({ code: 0, stdout: '' }) })
    expect(await hints(root, [file], run)).toContain(`${file}:3 CQ-BRANCH gocognit`)
    expect(run.calls.map(c => c.cmd)).not.toContain('staticcheck')
  })
})

describe('smart contracts', () => {
  it('have the coupling of Solidity, and a note that no linter runs', () => {
    const root = repoOf(
      { 'src/Vault.sol': 'contract Vault {}\n', 'src/Math.sol': 'library Math {}\n' },
      { 'src/Vault.sol': 'import "./Math.sol";\ncontract Vault {}\n' },
    )
    const m = measure(root, { base: 'main', run: runWith({}) })
    expect(m.files[0]).toMatchObject({ path: 'src/Vault.sol', language: 'solidity' })
    expect(m.files[0]!.head).toMatchObject({ ce: 1, ca: 0 })
    expect(m.notMeasured.map(n => n.tool)).toEqual(['lizard'])
  })

  it('run Clippy at the root of the workspace of a Solana program', () => {
    const cargo = '[package]\nname = "vault"\n'
    const root = repoOf(
      {
        'chain/Cargo.toml': '[workspace]\nmembers = ["programs/*"]\n',
        'chain/programs/vault/Cargo.toml': cargo,
        'chain/programs/vault/src/lib.rs': 'mod state;\n',
        'chain/programs/vault/src/state.rs': '',
      },
      { 'chain/programs/vault/src/lib.rs': 'mod state;\nuse state::Vault;\n' },
    )
    const run = runWith({ cargo: () => ({ code: 0, stdout: '' }) })
    const m = measure(root, { base: 'main', run })
    expect(run.calls.map(c => c.cwd)).toEqual([join(root, 'chain')])
    expect(m.files[0]!.lint).toEqual({ 'CQ-BRANCH': 0, 'CQ-SIMP': 0 })
    expect(m.files[0]!.head).toMatchObject({ ce: 1, ca: 0 })
  })

  it('name a smart contract language that no tool reads', () => {
    const root = repoOf({ 'README.md': '' }, { 'a/pool.vy': '', 'b/coin.move': '' })
    expect(measure(root, { base: 'main', run: runWith({}) }).noTool).toEqual([
      'a/pool.vy',
      'b/coin.move',
    ])
  })
})
