// Each mutation tool of `quality mutate`, with a report that the real tool wrote for the same small
// project. mutate-tools.test.ts runs the real tools.
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mutationLines } from '../../src/quality/mutation/lines'
import { mutate } from '../../src/quality/mutation/mutate'
import { realRun, type Run } from '../../src/quality/run'
import { fixture, repoOf, write } from './helpers'

type Files = Record<string, string>
interface Call {
  cmd: string
  args: string[]
  cwd: string
}
/** What a tool does for a call: its exit code and output. `null`: the tool is absent. */
type Tool = (call: Call) => { code: number; stdout?: string } | null

function runIn(base: Files, head: Files, tool: Tool) {
  const root = repoOf(base, head)
  const calls: Call[] = []
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    const call = { cmd, args, cwd: opts!.cwd! }
    calls.push(call)
    const made = tool(call)
    return made && { stdout: '', ...made }
  }
  return { root, calls, result: () => mutate(root, run, { base: 'main' }) }
}
const after = (args: string[], name: string) => args[args.indexOf(name) + 1]!
const recorded = (name: string) => fixture(`mutation/${name}`)
/** The last call, which is the run. The calls before it look for the tool. */
const last = (calls: Call[]) => calls.at(-1)!

const body = (m: ReturnType<typeof mutate>) => mutationLines(m).slice(1, -2)
const survivors = (file: string, line: number, change: string, none: number) => [
  '',
  'The tests run these lines, and no test failed:',
  `  ${file}:${line}  ${change}`,
  '',
  'No test in the same package runs these lines:',
  `  ${file}: ${none}`,
]

describe('mutmut, for Python', () => {
  const AGE = recorded('age.py')
  const meta = 'mutants/src/app/age.py.meta'
  const DIFF =
    '# x: survived\n--- a\n+++ b\n@@ -1 +1 @@\n-    return age >= 18\n+    return age > 18\n'
  const tool =
    (root: () => string, code = 0, text = recorded('mutmut.meta')): Tool =>
    ({ args }) => {
      if (args[0] === 'run') write(root(), `api/${meta}`, text)
      return { code: args[0] === 'run' ? code : 0, stdout: args[0] === 'show' ? DIFF : '' }
    }
  const base = { 'api/pyproject.toml': '', 'api/src/app/age.py': '\n' }

  it('runs in the folder of the project, and shows the code before and after', () => {
    const r = runIn(base, { 'api/src/app/age.py': AGE, 'api/tests/test_age.py': 'x\n' }, c =>
      tool(() => r.root)(c),
    )
    const m = r.result()
    const call = r.calls.find(c => c.args[0] === 'run')!
    expect(call.cwd).toBe(join(r.root, 'api'))
    expect(call.args).toEqual(['run', 'src.app.age.x*', 'app.age.x*', 'age.x*'])
    const at = (line: number) => m.survivors.filter(s => s.line === line)
    expect(at(2).map(s => [s.tested, s.from, s.to])).toEqual([
      [true, '    return age >= 18', '    return age > 18'],
      [true, '    return age >= 18', '    return age > 18'],
    ])
    expect(at(6).map(s => [s.tested, s.from])).toEqual([
      [false, 'n * 2'],
      [false, '2'],
    ])
    expect(m.counts).toEqual({ seen: 4, survived: 3, noCoverage: 2 })
  })

  it('accepts a failed run only when no file has a change to make', () => {
    const none = '{"exit_code_by_key":{},"source_span_by_key":{}}'
    const head = { 'api/src/app/age.py': AGE }
    const empty = runIn(base, head, c => tool(() => empty.root, 1, none)(c))
    expect(empty.result()).toMatchObject({ files: ['api/src/app/age.py'], survivors: [] })
    const red = runIn(base, head, c => tool(() => red.root, 1)(c))
    expect(() => red.result()).toThrow(
      'mutmut gave no report that skillsaw can read. Run it in api',
    )
  })

  // mutmut runs the tests in `mutants/`, one folder below the project. Then `../../spec` is a
  // different folder, and the test stops before mutmut makes a change.
  it('runs again in a copy of the folder tree when a test reads a file of the repo', () => {
    const shared = { 'spec/v.json': '[18]', 'py/lib/pyproject.toml': '', 'py/lib/src/age.py': '\n' }
    const reads: string[] = []
    const r = runIn(
      shared,
      { 'py/lib/src/age.py': AGE, 'py/other/a.txt': 'x' },
      ({ args, cwd }) => {
        if (args[0] === 'show') return { code: 0, stdout: DIFF }
        if (args[0] !== 'run') return { code: 0 }
        // As mutmut: the tests start in the real path of the folder `mutants`.
        if (!existsSync(join(cwd, 'mutants'))) write(cwd, 'mutants/pyproject.toml', '')
        const tests = join(realpathSync(join(cwd, 'mutants')), 'tests')
        if (!existsSync(join(tests, '../../../spec/v.json'))) return { code: 1 }
        reads.push(readFileSync(join(cwd, 'src/age.py'), 'utf8'))
        expect(existsSync(join(tests, '../../other/a.txt'))).toBe(true)
        write(cwd, 'mutants/src/age.py.meta', recorded('mutmut.meta'))
        return { code: 0 }
      },
    )
    const m = r.result()
    expect(reads).toEqual([AGE])
    expect(m.counts).toEqual({ seen: 4, survived: 3, noCoverage: 2 })
    expect(m.survivors[0]).toMatchObject({ file: 'py/lib/src/age.py', to: '    return age > 18' })
    // The copy is in a temporary folder, and the files of the repo stay.
    const again = last(r.calls)
    expect(again.cwd.startsWith(r.root)).toBe(false)
    expect(existsSync(again.cwd)).toBe(false)
    expect(readFileSync(join(r.root, 'spec/v.json'), 'utf8')).toBe('[18]')
    expect(readFileSync(join(r.root, 'py/lib/src/age.py'), 'utf8')).toBe(AGE)
  })

  it('gives the cause of the second run, which the command in the repo does not show', () => {
    const r = runIn(base, { 'api/src/app/age.py': AGE }, ({ args, cwd }) => {
      const test = cwd.startsWith(r.root)
        ? 'a.py - FileNotFoundError: v.json'
        : 'b.py - assert 1 == 2'
      return { code: args[0] === 'run' ? 1 : 0, stdout: `====\nFAILED tests/${test}\n!!!!\n` }
    })
    expect(() => r.result()).toThrow(
      /: mutmut gave no report .* read\. The cause: FAILED tests\/b\.py - assert 1 == 2$/,
    )
  })

  it('names a file that the config of mutmut leaves out', () => {
    const head = { 'api/src/app/age.py': AGE, 'api/tools/a.py': 'x\n' }
    const r = runIn(base, head, c => tool(() => r.root)(c))
    expect(r.result()).toMatchObject({
      files: ['api/src/app/age.py'],
      notChecked: [{ files: ['api/tools/a.py'], failed: false }],
    })
  })
})

describe('henitai, for Ruby', () => {
  const base = {
    'rb/Gemfile': '',
    'rb/.henitai.yml': 'integration:\n  name: minitest\nreports_dir: mine',
    'rb/lib/age.rb': '\n',
  }
  const head = { 'rb/lib/age.rb': recorded('age.rb') }
  const tool =
    (code: number): Tool =>
    ({ args }) => {
      if (args.includes('run'))
        write(
          after(args, '--config').replace(/\/[^/]+$/, ''),
          'mutation-report.json',
          recorded('henitai.json'),
        )
      return { code }
    }

  it('uses the config of the repo, and puts the report in a new folder', () => {
    let config = ''
    const r = runIn(base, head, c => {
      if (c.args.includes('run')) config = readFileSync(after(c.args, '--config'), 'utf8')
      return tool(c.args.includes('run') ? 1 : 0)(c)
    })
    const lines = body(r.result())
    expect(last(r.calls)).toMatchObject({ cmd: 'bundle', cwd: join(r.root, 'rb') })
    expect(last(r.calls).args.slice(0, 4)).toEqual(['exec', 'henitai', 'run', '--since'])
    expect(config).toMatch(/^integration:\n {2}name: minitest\nreports_dir: mine\n/)
    expect(config).toMatch(/\nincludes: \["lib"\]\nreporters: \["json"\]\nreports_dir: "\/.+"\n$/)
    expect(lines).toEqual(survivors('rb/lib/age.rb', 3, 'age >= 18 → age > 18', 7))
  })

  it('stops for an error of henitai, also when a report is there', () => {
    const r = runIn(base, head, c => tool(c.args.includes('run') ? 2 : 0)(c))
    expect(() => r.result()).toThrow('Run it in rb to see the cause: bundle exec henitai run')
  })
})

describe('gremlins, for Go', () => {
  const base = { 'go/go.mod': '', 'go/age.go': '\n' }
  const head = { 'go/age.go': recorded('age.go'), 'go/age_test.go': 'x\n' }

  it('reads the lines and the code, also below the score limit of the repo', () => {
    const r = runIn(base, head, ({ args }) => {
      if (args[0] !== 'unleash') return { code: 0 }
      write('/', after(args, '-o'), recorded('gremlins.json'))
      return { code: 10 }
    })
    expect(body(r.result())).toEqual(
      survivors('go/age.go', 4, 'return age >= 18 → return age > 18', 8),
    )
    expect(last(r.calls).args.slice(0, 2)).toEqual(['unleash', '--diff'])
  })

  // With a failed test, the real gremlins ends with an error and writes no report.
  it('stops when there is no report', () => {
    const r = runIn(base, head, () => ({ code: 0 }))
    expect(() => r.result()).toThrow('gremlins gave no report that skillsaw can read')
  })
})

describe('cargo-mutants, for Rust', () => {
  const file = 'rs/crates/app/src/lib.rs'
  const base = { 'rs/Cargo.toml': '', 'rs/crates/app/Cargo.toml': '', [file]: '\n' }
  const head = { [file]: recorded('lib.rs') }
  const tool =
    (code: number, files: Files): Tool =>
    ({ args }) => {
      if (args.includes('-o'))
        for (const [name, text] of Object.entries(files))
          write(after(args, '-o'), `mutants.out/${name}`, text)
      return { code }
    }

  it('finds the file in a report with paths from the root of the workspace', () => {
    const files = { 'outcomes.json': recorded('cargo-mutants.json') }
    const r = runIn(base, head, c => tool(c.args.includes('-o') ? 2 : 0, files)(c))
    const m = r.result()
    expect(last(r.calls)).toMatchObject({ cmd: 'cargo', cwd: join(r.root, 'rs/crates/app') })
    expect(last(r.calls).args.slice(0, 3)).toEqual(['mutants', '-f', '**/src/lib.rs'])
    expect(m.counts).toEqual({ seen: 3, survived: 4, noCoverage: 0 })
    expect(m.survivors.map(s => `${s.line} ${s.from} ${s.to}`)).toEqual([
      '5 n * 2 0',
      '5 n * 2 1',
      '5 * +',
      '5 * /',
    ])
  })

  it('tells a file with nothing to change from a failed test', () => {
    const none = runIn(base, head, c => tool(0, { 'mutants.json': '[]' })(c))
    expect(none.result()).toMatchObject({ files: [file], survivors: [] })
    const red = { 'outcomes.json': '{"outcomes":[{"scenario":"Baseline","summary":"Failure"}]}' }
    const r = runIn(base, head, c => tool(c.args.includes('-o') ? 4 : 0, red)(c))
    expect(() => r.result()).toThrow(
      /: cargo-mutants gave no report .* to see the cause: cargo mutants -f '\*\*\/src\/lib\.rs'$/,
    )
  })

  const span = { start: { line: 5, column: 1 }, end: { line: 5, column: 4 } }
  const outcome = (summary: string, name: string) => ({
    summary,
    scenario: { Mutant: { file: name, genre: 'FnValue', span, replacement: '0' } },
  })

  it('counts a change whose tests do not end as seen, and leaves out a file that did not change', () => {
    const outcomes = [
      outcome('Timeout', 'crates/app/src/lib.rs'),
      outcome('MissedMutant', 'crates/other/src/main.rs'),
    ]
    const files = { 'outcomes.json': JSON.stringify({ outcomes }) }
    const r = runIn(base, head, c => tool(c.args.includes('-o') ? 3 : 0, files)(c))
    expect(r.result()).toMatchObject({
      counts: { seen: 1, survived: 0, noCoverage: 0 },
      survivors: [],
    })
  })

  // cargo-mutants writes the list of the changes first, and the results of the tests at the end.
  it('stops for a run that has changes and no result of a test', () => {
    const files = { 'mutants.json': '[{"file":"src/lib.rs"}]' }
    const r = runIn(base, head, c => tool(0, files)(c))
    expect(() => r.result()).toThrow('cargo-mutants gave no report that skillsaw can read')
  })
})

describe('Stryker.NET, for C#', () => {
  const base = { 'cs/App.slnx': '', 'cs/App/Age.cs': '\n' }
  const head = { 'cs/App/Age.cs': recorded('Age.cs'), 'cs/App.Tests/AgeTests.cs': 'x\n' }
  const tool =
    (root: () => string): Tool =>
    ({ args }) => {
      const text = recorded('stryker-net.json').replaceAll('/repo/', `${root()}/cs/`)
      if (args.includes('-O')) write(after(args, '-O'), 'reports/mutation-report.json', text)
      return { code: args.includes('-O') ? 1 : 0 }
    }

  it('starts from the solution, and reads the full paths of the report', () => {
    const r = runIn(base, head, c => tool(() => r.root)(c))
    expect(body(r.result())).toEqual(survivors('cs/App/Age.cs', 7, 'age >= 18 → age > 18', 12))
    const { cmd, args } = last(r.calls)
    expect([cmd, ...args].slice(0, 6)).toEqual([
      'dotnet',
      'stryker',
      '-s',
      'App.slnx',
      '-m',
      '**/App/Age.cs',
    ])
  })

  it('lets the config of Stryker.NET name the project', () => {
    const r = runIn({ ...base, 'cs/stryker-config.json': '{}' }, head, c => tool(() => r.root)(c))
    r.result()
    expect(last(r.calls).args).not.toContain('-s')
  })
})

describe('PIT, for Java and Kotlin', () => {
  const java = 'j/src/main/java/app/Age.java'
  const kotlin = 'k/core/src/main/kotlin/app/Age.kt'

  it('runs in Maven with the classes of the changed files', () => {
    const r = runIn(
      { 'j/pom.xml': '', 'j/mvnw': '', [java]: '\n' },
      { [java]: recorded('Age.java'), 'j/src/test/java/app/AgeTest.java': 'x\n' },
      ({ args }) => {
        const dir = args.find(a => a.startsWith('-DreportsDirectory='))!.split('=')[1]!
        write(dir, 'mutations.xml', recorded('pit-java.xml'))
        return { code: 0 }
      },
    )
    const change = 'return age >= 18; → changed conditional boundary'
    expect(body(r.result())).toEqual(survivors(java, 5, change, 9))
    expect(last(r.calls).cmd).toBe(join(r.root, 'j/mvnw'))
    expect(last(r.calls).args).toContain('-DtargetClasses=app.Age*')
  })

  it('runs in Gradle, and gives the plugin the classes and the new folder', () => {
    let script = ''
    const r = runIn(
      { 'k/gradlew': '', 'k/core/build.gradle.kts': '', [kotlin]: '\n' },
      { [kotlin]: recorded('Age.kt') },
      ({ args }) => {
        script = readFileSync(after(args, '-I'), 'utf8')
        write(join(after(args, '-I'), '..'), '_core/mutations.xml', recorded('pit-kotlin.xml'))
        return { code: 0 }
      },
    )
    const change = 'fun isAdult(age: Int): Boolean = age >= 18 → changed conditional boundary'
    expect(body(r.result())).toEqual(survivors(kotlin, 4, change, 6))
    expect(last(r.calls)).toMatchObject({
      cmd: join(r.root, 'k/gradlew'),
      cwd: join(r.root, 'k/core'),
    })
    const given = Buffer.from(/'([\w+/=]{20,})'/.exec(script)![1]!, 'base64').toString()
    expect(JSON.parse(given)).toMatchObject({ classes: ['app.*'] })
  })

  it('stops when PIT writes no report', () => {
    const r = runIn({ 'pom.xml': '', 'A.java': '\n' }, { 'A.java': 'x\n' }, ({ args }) => ({
      code: args[0] === '--version' ? 0 : 1,
    }))
    expect(() => r.result()).toThrow("mutationCoverage '-DtargetClasses=A*'")
  })
})

describe('forge, for Solidity', () => {
  // forge prints it in one line.
  const FORGE = JSON.stringify(JSON.parse(recorded('forge.json')))
  const base = { 'sol/foundry.toml': '', 'sol/src/Counter.sol': '\n' }
  const head = { 'sol/src/Counter.sol': recorded('Counter.sol'), 'sol/test/C.t.sol': 'x\n' }

  it('reads the JSON of the output, and says what the count has', () => {
    const r = runIn(base, head, () => ({ code: 0, stdout: `Compiling\n${FORGE}` }))
    const m = r.result()
    expect(last(r.calls).args).toEqual(['test', '--mutate', 'src/Counter.sol', '--json'])
    expect(m.counts).toEqual({ seen: 6, survived: 1, noCoverage: 0 })
    expect(m.survivors[0]).toMatchObject({
      ...{ line: 12, from: 'number++', to: '++number', mutator: 'forge' },
    })
    expect(mutationLines(m).join('\n')).toContain('Notes:\n  forge does not give the line')
  })

  it('counts a change whose tests do not end as seen, and leaves out a file that did not change', () => {
    const change = { line: 1, original: 'a', mutant: 'b' }
    const report = {
      summary: { killed: 3, timed_out: 2 },
      survived_mutants: { 'src/Counter.sol': [change], 'src/Other.sol': [change] },
    }
    const r = runIn(base, head, () => ({ code: 0, stdout: JSON.stringify(report) }))
    const m = r.result()
    expect(m.counts).toEqual({ seen: 5, survived: 1, noCoverage: 0 })
    expect(m.survivors.map(s => s.file)).toEqual(['sol/src/Counter.sol'])
  })

  it.each([
    ['fails', { code: 1, stdout: FORGE }],
    ['is too old', { code: 0, stdout: 'error: unexpected argument' }],
    ['gives no list of changes', { code: 0, stdout: '{"summary":{"killed":1,"timed_out":0}}' }],
  ])('stops when forge %s', (_, made) => {
    const r = runIn(base, head, ({ args }) => (args[0] === '--version' ? { code: 0 } : made))
    expect(() => r.result()).toThrow('forge gave no report that skillsaw can read')
  })
})

describe('a repo with more than one language', () => {
  const base = { 'go.mod': '', 'foundry.toml': '', 'age.go': '\n', 'a.sol': '\n', 'src/a.ts': '\n' }
  const head = { 'age.go': recorded('age.go'), 'a.sol': 'x\n', 'src/a.ts': 'x\n' }
  const go: Tool = ({ args }) => {
    if (args[0] === 'unleash') write('/', after(args, '-o'), recorded('gremlins.json'))
    return { code: 0 }
  }

  it('shows the result of one tool, and the reason for each file with no result', () => {
    const r = runIn(base, head, c => (c.cmd === 'gremlins' ? go(c) : null))
    const m = r.result()
    expect(m.files).toEqual(['age.go'])
    expect(m.notChecked.map(n => [n.files[0], n.why.split('.')[0], n.failed])).toEqual([
      ['src/a.ts', 'No folder above has the config of Stryker', false],
      ['a.sol', 'forge is not here', false],
    ])
  })

  it('tells what to make when no folder above a file has the manifest of its tool', () => {
    const head = { 'a.rs': 'x\n', 'a.sol': 'x\n', 'b.rs.bak': 'x\n', 'b.sol.bak': 'x\n' }
    const r = runIn({ 'a.txt': '' }, head, () => null)
    expect(() => r.result()).toThrow(
      'a.rs: No folder above has the config of cargo-mutants. ' +
        'cargo-mutants runs in the folder of a Cargo.toml\n' +
        'a.sol: No folder above has the config of forge. forge runs in the folder of a foundry.toml',
    )
    const copies = runIn({ 'a.txt': '' }, { 'b.rs.bak': 'x\n', 'b.sol.bak': 'x\n' }, () => null)
    expect(copies.result()).toMatchObject({ files: [], notChecked: [] })
  })

  it('keeps the other results when one tool fails', () => {
    const r = runIn(base, head, c => (c.cmd === 'gremlins' ? go(c) : { code: 1 }))
    // `forge --version` works, and the run fails.
    const version = runIn(base, head, c =>
      c.cmd === 'gremlins' ? go(c) : { code: c.args[0] === '--version' ? 0 : 1 },
    )
    expect(r.result().notChecked.some(n => n.failed)).toBe(false)
    const m = version.result()
    expect(m.files).toEqual(['age.go'])
    expect(m.notChecked.filter(n => n.failed).map(n => n.files)).toEqual([['a.sol']])
  })

  // A run that stops leaves its work folder, and git shows its files when .gitignore has no line.
  it.each([
    ['ts/.stryker-tmp/sandbox-1/src/a.ts'],
    ['ts/reports/mutation/html/a.js'],
    ['py/mutants/src/a.py'],
    ['cs/StrykerOutput/2027-01-01/a.cs'],
    ['rs/mutants.out/a.rs'],
    ['rs/mutants.out.old/a.rs'],
  ])('does not count the work folder of a tool: %s', file => {
    const homes = { 'ts/stryker.config.json': '{}', 'py/pyproject.toml': '' }
    const r = runIn(homes, { [file]: 'x\n' }, () => null)
    expect(r.result()).toMatchObject({ files: [], notChecked: [] })
  })

  it('counts product code in a folder with the same name as a work folder', () => {
    const files = ['src/mutants/a.py', 'api/reports/mutation/create.ts']
    const head = Object.fromEntries(files.map(f => [f, 'x\n']))
    const r = runIn({ 'pyproject.toml': '', 'stryker.config.json': '{}' }, head, () => null)
    expect(() => r.result()).toThrow(/^api\/reports.*\nsrc\/mutants\/a\.py: /)
  })

  it('takes no script of a build and no config of a test tool as product code', () => {
    const files = {
      'conftest.py': 'x\n',
      'setup.py': 'x\n',
      'build.rs': 'x\n',
      'script/D.s.sol': 'x\n',
    }
    const r = runIn({ 'a.txt': '' }, files, () => null)
    expect(r.result()).toMatchObject({ files: [], notChecked: [] })
    expect(r.calls).toEqual([])
  })
})
