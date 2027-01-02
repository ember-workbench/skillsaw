import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'

// The product: a small program that keeps notes. Each break of it below is a real defect.
const PRODUCT = `import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
const [action, ...rest] = process.argv.slice(2)
if (action === 'new') {
  mkdirSync('notes/2027-01-02', { recursive: true })
  writeFileSync('notes/2027-01-02/' + rest[0] + '.md', '# ' + rest.slice(1).join(' ') + '\\n')
  console.log('made ' + rest[0])
} else if (action === 'list') {
  console.log(existsSync('list.txt') ? readFileSync('list.txt', 'utf8') : 'no note')
} else if (action === 'stdin') {
  console.log('got ' + readFileSync(0, 'utf8'))
} else if (action === 'env') {
  console.log(JSON.stringify(process.env))
} else if (action === 'home') {
  appendFileSync(homedir() + '/.notes', 'x')
} else if (action === 'hang') {
  setTimeout(() => {}, 60_000)
} else {
  console.error('error: no action "' + action + '"')
  process.exit(2)
}
`

let root: string
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}
const config = (live: unknown) => put('.skillsaw/config.json', JSON.stringify({ live }))
const PROGRAMS = { notes: 'node {root}/bin/notes.mjs' }

const feature = (body: string, path = 'live/notes.feature') =>
  put(path, `Feature: Notes\n\n  Scenario: The scenario\n${body.replace(/^/gm, '    ')}\n`)

async function live(...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await main(['live', ...argv], io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

/** The one result of a run of one scenario. */
async function result(body: string) {
  feature(body)
  const { out } = await live('verify', '--json')
  const { scenarios } = JSON.parse(out) as {
    scenarios: { status: string; problems: string[]; output?: string }[]
  }
  expect(scenarios).toHaveLength(1)
  return scenarios[0]!
}
const PASSED = { status: 'passed', problems: [] }

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'live repo-'))
  execFileSync('git', ['init', '-q', root])
  put('bin/notes.mjs', PRODUCT)
  config({ programs: PROGRAMS })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const GOOD = `When I run \`notes new hold "Hold quota"\`
Then the exit code is 0
And the output contains "made hold"
And the file "notes/*/hold.md" contains "# Hold quota"
And only these files changed:
  | notes/*/hold.md |`

describe('live verify', () => {
  it('runs the real program in an empty folder, and does not touch the repo', async () => {
    feature(GOOD)
    const before = execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall'])
    const { code, out } = await live('verify')
    expect(out).toContain('passed  live/notes.feature:3  The scenario')
    expect(out).toContain('1 scenario: 1 passed')
    expect(out).not.toContain('warning')
    expect(code).toBe(0)
    expect(existsSync(join(root, 'notes'))).toBe(false)
    expect(execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall'])).toEqual(before)
  })

  it('finds a product that says it did the work and did not', async () => {
    put('bin/notes.mjs', `console.log('made hold')`)
    const r = await result(GOOD)
    expect(r.status).toBe('failed')
    expect(r.problems).toEqual(['line 7: no file is at "notes/*/hold.md"; no file changed'])
    expect(r.output).toContain('made hold')
  })

  it('finds a file that the product must not change', async () => {
    put(
      'bin/notes.mjs',
      PRODUCT.replace(`console.log('made `, `writeFileSync('extra', ''), console.log('made `),
    )
    expect((await result(GOOD)).problems).toEqual(['line 8: these files also changed: extra'])
  })

  it('only warns at first, and blocks with the one setting', async () => {
    feature('When I run `notes bad`\nThen the exit code is 0\nAnd no file changed')
    const soft = await live('verify')
    expect(soft.code).toBe(0)
    expect(soft.out).toContain('failed  live/notes.feature:3  The scenario')
    expect(soft.out).toContain('line 5: the exit code is 2, and not 0')
    expect(soft.out).toContain('error: no action "bad"')
    expect(soft.out).toMatch(/warning: .*"block": true/)
    config({ programs: PROGRAMS, block: true })
    const hard = await live('verify')
    expect(hard.code).toBe(1)
    expect(hard.out).not.toContain('warning')
  })

  it('warns when there is no scenario, because nothing was checked', async () => {
    expect(await live('verify')).toMatchObject({
      code: 0,
      out: expect.stringContaining('no scenario in live/') as string,
    })
    config({ programs: PROGRAMS, block: true })
    expect((await live('verify')).code).toBe(1)
  })

  it('builds the product first, and runs no scenario on an old build', async () => {
    feature(GOOD)
    config({
      programs: { notes: 'node {root}/dist/notes.mjs' },
      build: 'mkdir -p dist && cp bin/notes.mjs dist/',
    })
    expect((await live('verify')).out).toContain('1 passed')
    config({ programs: PROGRAMS, build: 'echo broken types; exit 3', block: true })
    const { code, out } = await live('verify')
    expect(code).toBe(1)
    expect(out).toContain('the build failed with exit code 3')
    expect(out).toContain('broken types')
    expect(out).not.toContain('passed')
  })

  it('runs only the feature files of the arguments', async () => {
    feature(GOOD)
    feature(GOOD, 'live/other/more.feature')
    expect((await live('verify')).out).toContain('2 scenarios: 2 passed')
    const { out } = await live('verify', 'live/other/more.feature')
    expect(out).toContain('1 scenario: 1 passed')
    expect(await live('verify', 'live/none.feature')).toMatchObject({ code: 2 })
  })

  it('shows a planned scenario, and does not run it', async () => {
    put('live/a.feature', 'Feature: F\n  @planned\n  Scenario: Later\n    When I run `notes fly`\n')
    const { code, out } = await live('verify')
    expect(out).toContain('planned  live/a.feature:3  Later')
    expect(out).toContain('1 scenario: 0 passed, 1 planned')
    expect(code).toBe(0)
  })

  it('reports a feature file that it cannot read', async () => {
    config({ programs: PROGRAMS, block: true })
    put('live/a.feature', 'Feature: F\n  Scenario: S\n    Wen I run `notes list`\n    Given x\n')
    const { code, out } = await live('verify')
    expect(out).toContain('live/a.feature: line 3: cannot read')
    expect(code).toBe(1)
  })

  it('removes its folders, also after a failure', async () => {
    const own = mkdtempSync(join(tmpdir(), 'live-tmp-'))
    const old = process.env.TMPDIR
    process.env.TMPDIR = own
    try {
      await result('When I run `notes bad`\nThen the exit code is 0\nAnd no file changed')
      expect(execFileSync('ls', ['-A', own], { encoding: 'utf8' })).toBe('')
    } finally {
      if (old === undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = old
      rmSync(own, { recursive: true, force: true })
    }
  })
})

describe('a scenario that proves nothing', () => {
  it.each([
    ['no run', 'Given a git repository\nThen no file changed', 'it has no `I run` step'],
    [
      'a run of git only',
      'When I run `git --version`\nThen the exit code is 0\nAnd no file changed',
      'it runs no program of live.programs',
    ],
    [
      'no result',
      'When I run `notes list`\nThen no file changed',
      'it checks no result: add `the exit code is 0`',
    ],
    [
      'no effect',
      'When I run `notes list`\nThen the exit code is 0',
      'it checks no effect: add a step for a file, or `no file changed`',
    ],
    [
      'a step that is not there',
      'When I run `notes list`\nThen it looks right',
      'line 5: no step has the text "it looks right"',
    ],
  ])('fails with %s', async (_, body, problem) => {
    const r = await result(body)
    expect(r.status).toBe('failed')
    expect(r.problems).toContain(problem)
  })

  it('fails when each file step was true before the run', async () => {
    const r = await result(`Given a file "list.txt" with:
  """
  one
  """
When I run \`notes list\`
Then the exit code is 0
And the file "list.txt" contains "one"`)
    expect(r.problems).toEqual([
      'each file step was true before the first run, so the run proves nothing',
    ])
  })

  it('fails when a file that must not exist was never there', async () => {
    const r = await result(
      'When I run `notes list`\nThen the exit code is 0\nAnd the file "notes/a.md" does not exist',
    )
    expect(r.problems).toEqual([
      'each file step was true before the first run, so the run proves nothing',
    ])
  })

  it('passes when one file step was true before, and a different one was not', async () => {
    expect(
      await result(`Given a file "list.txt" with:
  """
  one
  """
When I run \`notes new a b\`
Then the exit code is 0
And the file "list.txt" contains "one"
And the file "notes/*/a.md" exists`),
    ).toMatchObject(PASSED)
  })
})

describe('the steps', () => {
  it('gives the program its input, a copy of a folder and the work of an earlier run', async () => {
    put('fixtures/one/list.txt', 'from the fixture')
    expect(
      await result(`Given a git repository
And a copy of "fixtures/one"
And I ran \`git add list.txt\`
And I ran \`git commit -m "first one"\`
And I ran \`notes new a b\`
When I run \`notes list\`
Then the exit code is 0
And the output contains "from the fixture"
And no file changed
When I run \`git log --format=%s\`
Then the output contains "first one"
When I run \`notes stdin\` with the input:
  """
  typed
  """
Then the output contains:
  """
  got typed
  """
And the output does not contain "fixture"
And the error output does not contain "error"`),
    ).toMatchObject(PASSED)
  })

  it.each([
    [
      'a setup command that fails',
      'Given I ran `notes bad`\n',
      'line 4: the exit code is 2, and not 0',
    ],
    [
      'a copy of a folder that is not there',
      'Given a copy of "no/such"\n',
      'line 4: the repo has no folder "no/such"',
    ],
    [
      'a copy from outside the repo',
      'Given a copy of "../.."\n',
      'line 4: "../.." is not a path in the folder',
    ],
    [
      'a file outside the folder',
      'Given a file "../x" with:\n  """\n  x\n  """\n',
      'line 4: "../x" is not a path in the folder',
    ],
  ])('stops at %s', async (_, given, problem) => {
    const r = await result(
      `${given}When I run \`notes list\`\nThen the exit code is 0\nAnd no file changed`,
    )
    expect(r.problems).toEqual([problem])
  })

  it.each([
    ['the output contains "xyz"', 'the output does not contain "xyz"'],
    ['the output does not contain "made"', 'the output contains "made"'],
    ['the error output contains "made"', 'the error output does not contain "made"'],
    [
      'the file "notes/*/a.md" does not exist',
      'a file is at "notes/*/a.md": notes/2027-01-02/a.md',
    ],
    ['the file "notes/*/a.md" does not contain "b"', 'the file "notes/*/a.md" contains "b"'],
    [
      'the file "no.md" does not contain "b"',
      'no file is at "no.md"; these files changed: notes/2027-01-02/a.md',
    ],
    ['no file changed', 'these files changed: notes/2027-01-02/a.md'],
  ])('fails for `%s`', async (step, problem) => {
    const r = await result(`When I run \`notes new a b\`
Then the exit code is 0
And ${step}
And the file "notes/*/a.md" exists`)
    expect(r.problems).toEqual([`line 6: ${problem}`])
  })

  it.each([
    ['the output contains:', 'line 6: the step needs a text below it'],
    ['only these files changed:', 'line 6: the step needs a table below it'],
  ])('refuses `%s` with nothing below it', async (step, problem) => {
    const r = await result(
      `When I run \`notes list\`\nThen the exit code is 0\nAnd ${step}\nAnd no file changed`,
    )
    expect(r.problems).toEqual([problem])
  })

  it('reports a file of the list that did not change', async () => {
    const r = await result(`When I run \`notes list\`
Then the exit code is 0
And only these files changed:
  | a.md |`)
    expect(r.problems).toEqual(['line 6: these files did not change: a.md'])
  })

  it('has no shell, and says so', async () => {
    for (const word of ['$HOME', '>out', '2>&1', '&&', 'x;'])
      expect(
        (
          await result(
            `When I run \`notes list ${word}\`\nThen the exit code is 0\nAnd no file changed`,
          )
        ).problems[0],
      ).toContain(`no shell runs the command, so "${word}"`)
    const r = await result(
      'When I run `notes list | wc -l`\nThen the exit code is 0\nAnd no file changed',
    )
    expect(r.problems).toEqual([
      'line 4: no shell runs the command, so "|" has no function: put it in quotes',
    ])
    expect(
      (
        await result(
          'When I run `notes new a "x | y"`\nThen the exit code is 0\nAnd the file "notes/*/a.md" contains "x | y"',
        )
      ).status,
    ).toBe('passed')
  })

  it('runs only git and the programs of the config', async () => {
    const r = await result('When I run `rm -rf x`\nThen the exit code is 0\nAnd no file changed')
    expect(r.problems).toContain('line 4: "rm" is not a program of live.programs: use git or notes')
  })
})

describe('a command that cannot end or start', () => {
  it('reports an error of the file system', async () => {
    const r = await result(`Given a file "a/b" with:
  """
  """
And a file "a" with:
  """
  """
When I run \`notes list\`
Then the exit code is 0
And no file changed`)
    expect(r.problems[0]).toMatch(/^line 7: EISDIR/)
  })

  it('stops at the time limit', async () => {
    config({ programs: PROGRAMS, timeout: 1 })
    const r = await result(
      'Given I ran `notes new a b`\nWhen I run `notes hang`\nThen the exit code is 0\nAnd no file changed',
    )
    expect(r.problems).toEqual(['line 5: `notes hang` did not end in 1 s (live.timeout)'])
    expect(r.output).toBeUndefined()
  })

  it('reports a program that is not there', async () => {
    config({ programs: { notes: '{root}/no-such-program' } })
    const r = await result('When I run `notes list`\nThen the exit code is 0\nAnd no file changed')
    expect(r.problems[0]).toMatch(/^line 4: `notes list` did not run: .*ENOENT/)
  })
})

describe('the environment of the product', () => {
  it('has its own home, and no variable of the person', async () => {
    process.env.LIVE_SECRET = 's3cret'
    process.env.LIVE_OK = 'permitted'
    try {
      const body = `Given the variable "NOTES_MODE" is "fast"
When I run \`notes env\`
Then the exit code is 0
And the output contains "NOTES_MODE"
And the output does not contain "s3cret"
And no file changed`
      expect(await result(body)).toMatchObject(PASSED)
      config({ programs: PROGRAMS, env: ['LIVE_OK'] })
      expect(await result(body.replace('"NOTES_MODE"\n', '"permitted"\n'))).toMatchObject(PASSED)
      config({ programs: PROGRAMS, env: ['LIVE_NONE'] })
      expect(await live('verify')).toMatchObject({
        code: 2,
        err: expect.stringContaining('LIVE_NONE') as string,
      })
    } finally {
      delete process.env.LIVE_SECRET
      delete process.env.LIVE_OK
    }
  })

  it('shows a change in the home folder', async () => {
    const r = await result('When I run `notes home`\nThen the exit code is 0\nAnd no file changed')
    expect(r.problems).toEqual(['line 6: these files changed: ~/.notes'])
    expect(
      await result(
        'When I run `notes home`\nThen the exit code is 0\nAnd the file "~/.notes" contains "x"',
      ),
    ).toMatchObject(PASSED)
  })
})

describe('the config', () => {
  it.each([
    [undefined, 'live.programs'],
    [{ programs: {} }, 'live.programs'],
    [{ programs: { git: 'x' } }, 'git'],
    [{ programs: { a: '' } }, 'live.programs.a'],
    [{ programs: PROGRAMS, block: 'yes' }, 'live.block'],
    [{ programs: PROGRAMS, features: '../x' }, 'live.features'],
    [{ programs: PROGRAMS, env: ['A=b'] }, 'live.env'],
    [{ programs: PROGRAMS, blok: true }, 'live.blok'],
  ])('refuses %j', async (value, word) => {
    config(value)
    const { code, err } = await live('verify')
    expect(code).toBe(2)
    expect(err).toContain(word)
  })

  it('gives each step in the help', async () => {
    const { out } = await live('--help')
    for (const text of ['a git repository', 'I run `<command>`', 'no file changed'])
      expect(out).toContain(text)
    expect(await live('run')).toMatchObject({ code: 2 })
  })

  it('has scenarios for skillsaw itself', () => {
    const own = join(import.meta.dirname, '../../../..')
    const raw = JSON.parse(readFileSync(join(own, '.skillsaw/config.json'), 'utf8')) as {
      live?: unknown
    }
    expect(raw.live).toBeDefined()
    expect(existsSync(join(own, 'live'))).toBe(true)
  })
})
