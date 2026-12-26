import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import type { AppDeps } from '../../src/polish/app'
import { realExec, type Exec } from '../../src/polish/exec'
import type { Ledger } from '../../src/polish/ledger'
import { pageRow } from '../../src/core/index-page'
import { fakeFetch, type Call } from './helpers'

const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()

const LEDGER = '.skillsaw/polish/stack-c/ledger.json'
const PRS = [
  { number: 1, headRefName: 'a', baseRefName: 'main' },
  { number: 2, headRefName: 'b', baseRefName: 'a', title: 'Add the b line' },
  { number: 3, headRefName: 'c', baseRefName: 'b' },
]

/** One commit on the current branch: `text` in `file`. */
function commit(root: string, file: string, text: string) {
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, file), text)
  git(root, 'add', file)
  git(root, 'commit', '-qm', `change ${file}`)
}

/**
 * A repo with the stack a, b, c on main, each pushed to a bare remote. `src/api.ts` has one line of
 * main, one of a and one of b. Each gh call is a fake: there is no `gh stack`, and `gh` gives PRS.
 */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'polish-wave-'))
  const remote = mkdtempSync(join(tmpdir(), 'polish-wave-remote-'))
  git(remote, 'init', '-q', '--bare')
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.email', 'a@example.com')
  git(root, 'config', 'user.name', 'A')
  git(root, 'remote', 'add', 'origin', remote)
  writeFileSync(join(root, '.gitignore'), '.skillsaw/\n')
  git(root, 'add', '.gitignore')
  commit(root, 'src/api.ts', 'main line\n')
  git(root, 'checkout', '-qb', 'a')
  commit(root, 'src/api.ts', 'main line\na line\n')
  git(root, 'checkout', '-qb', 'b')
  commit(root, 'src/api.ts', 'main line\na line\nb line\n')
  git(root, 'checkout', '-qb', 'c')
  commit(root, 'src/page.ts', 'c line\n')
  git(root, 'push', '-q', 'origin', 'main', 'a', 'b', 'c')
  const calls: Call[] = []
  const exec: Exec = (cmd, args, input, env) => {
    if (cmd !== 'gh') return realExec(cmd, args, input, env)
    calls.push({ cmd, args, ...(input === undefined ? {} : { input: JSON.parse(input) }) })
    if (args[0] === 'stack') return { code: 1, stdout: '', stderr: 'no stack' }
    if (args[1] === 'list') return { code: 0, stdout: JSON.stringify(PRS), stderr: '' }
    if (args.includes('.head.sha'))
      return { code: 0, stdout: git(remote, 'rev-parse', 'c'), stderr: '' }
    if (args.includes('repos/acme/widget/issues/3/comments'))
      return {
        code: 0,
        stdout: '{"html_url":"https://github.com/acme/widget/pull/3#c1"}',
        stderr: '',
      }
    return { code: 0, stdout: '', stderr: '' }
  }
  const head = (branch: string) => git(root, 'rev-parse', branch)
  const read = () => JSON.parse(readFileSync(join(root, LEDGER), 'utf8')) as Ledger
  const write = (change: (l: Ledger) => void) => {
    const l = read()
    change(l)
    writeFileSync(join(root, LEDGER), JSON.stringify(l, null, 2))
  }
  return { root, remote, exec, calls, head, read, write }
}

const deps = (): AppDeps => ({
  fetch: fakeFetch().fetch,
  env: {},
  home: mkdtempSync(join(tmpdir(), 'polish-home-')),
  now: () => 1_800_000_000_000,
})

async function run(argv: string[], f: { root: string; exec: Exec }) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: f.root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await polishCommand(f.exec, deps()).run(['stack', ...argv], io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

/** A fixture with a ledger and the saved heads of round 1. */
async function inRound1() {
  const f = fixture()
  await run(['init', '--rounds', '3'], f)
  await run(['save'], f)
  return f
}

/** The fix of round 1 in `a`, then the restack of b and c as `status` gives it. */
async function fixAndRestack(f: Awaited<ReturnType<typeof inRound1>>) {
  git(f.root, 'checkout', '-q', 'a')
  commit(f.root, 'src/a.ts', 'a fix\n')
  const status = await run(['status'], f)
  for (const line of status.out.split('\n').filter(l => l.startsWith('Restack: ')))
    git(f.root, ...line.slice('Restack: git '.length).split(' '))
  return status
}

describe('polish stack init', () => {
  it('writes the ledger of the stack of the current branch, and does not change a ledger that is there', async () => {
    const f = fixture()
    const r = await run(['init', '--rounds', '3'], f)
    expect(r.out).toBe(`Ledger: ${LEDGER}\n1. #1 a on main\n2. #2 b on a\n3. #3 c on b`)
    expect(f.read()).toMatchObject({ version: 1, trunk: 'main', round: 0, rounds: 3, waves: [] })
    expect(f.read().branches[1]).toEqual({ branch: 'b', base: 'a', pr: 2, title: 'Add the b line' })
    f.write(l => (l.rounds = 4))
    const again = await run(['init'], f)
    expect(again.out).toBe(`Ledger: ${LEDGER} (it is there already, and it did not change)`)
    expect(f.read().rounds).toBe(4)
  })

  it('refuses a stack with a branch that is not in the local repo', async () => {
    const f = fixture()
    git(f.root, 'checkout', '-q', 'c')
    git(f.root, 'branch', '-qD', 'a')
    await expect(run(['init'], f)).rejects.toThrow(/the branch a is not in the local repo/)
  })
})

describe('polish stack check', () => {
  it('prints the problems of the ledger in the form of each check', async () => {
    const f = fixture()
    await run(['init'], f)
    expect(await run(['check'], f)).toMatchObject({ code: 0, out: `${LEDGER}: ok` })
    f.write(l => (l.branches[1]!.base = 'main'))
    const bad = await run(['check', '--ledger', LEDGER], f)
    expect(bad.code).toBe(1)
    expect(bad.out).toBe(
      `${LEDGER}: 1 problem\n  - branches 2 (b): "base" must be the branch below it, a`,
    )
  })

  it('needs --ledger when the current branch is in no ledger', async () => {
    const f = fixture()
    await expect(run(['check'], f)).rejects.toThrow(
      /no ledger has the branch c: run `polish stack init`, or give --ledger/,
    )
  })
})

describe('polish stack save and restore', () => {
  it('saves the head of each branch as the start of the next round', async () => {
    const f = await inRound1()
    expect(f.read().round).toBe(1)
    expect(f.read().waves).toEqual([
      { round: 1, start: { a: f.head('a'), b: f.head('b'), c: f.head('c') } },
    ])
  })

  it('refuses a working tree with a change, and a round above the limit', async () => {
    const f = fixture()
    await run(['init', '--rounds', '1'], f)
    writeFileSync(join(f.root, 'src/page.ts'), 'not committed\n')
    await expect(run(['save'], f)).rejects.toThrow(/the working tree has changes/)
    git(f.root, 'checkout', '-q', '--', 'src/page.ts')
    await run(['save'], f)
    await expect(run(['save'], f)).rejects.toThrow(/round 1 is the round limit/)
  })

  it('saves the heads for the report pass with --finish, and keeps the round', async () => {
    const f = await inRound1()
    const r = await run(['save', '--finish'], f)
    expect(r.out).toMatch(/^Saved the heads of 3 branches for the report pass\./)
    expect(f.read().round).toBe(1)
    expect(f.read().waves.at(-1)).toMatchObject({ round: 1, finish: true })
  })

  it('puts each branch back to its saved head, also in a rebase that stopped', async () => {
    const f = await inRound1()
    const start = { a: f.head('a'), b: f.head('b'), c: f.head('c') }
    git(f.root, 'checkout', '-q', 'a')
    commit(f.root, 'src/api.ts', 'main line\na line, changed\n')
    const fixed = f.head('a')
    // The rebase of b stops: a and b changed the same lines.
    expect(() => git(f.root, 'rebase', '--onto', 'a', start.a, 'b')).toThrow()
    writeFileSync(join(f.root, 'src/api.ts'), 'not committed\n')
    const r = await run(['restore'], f)
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      [
        `a: ${fixed.slice(0, 9)} -> ${start.a.slice(0, 9)}`,
        'b: no change',
        'c: no change',
        'Each branch is at its head of the start of round 1.',
      ].join('\n'),
    )
    expect({ a: f.head('a'), b: f.head('b'), c: f.head('c') }).toEqual(start)
    expect(git(f.root, 'status', '--porcelain', '--untracked-files=no')).toBe('')
    expect(existsSync(join(f.root, '.git/rebase-merge'))).toBe(false)
    // The stack report shows the restore of the round.
    expect(f.read().waves.at(-1)).toMatchObject({ round: 1, restored: true })
  })

  it('refuses a restore with no saved heads', async () => {
    const f = fixture()
    await run(['init'], f)
    await expect(run(['restore'], f)).rejects.toThrow(/the ledger has no saved heads/)
  })
})

describe('polish stack status after a restack', () => {
  const NL = '\n'
  const longFile = (change: Record<number, string> = {}) =>
    Array.from({ length: 40 }, (_, i) => change[i + 1] ?? `line ${i + 1}`).join(NL) + NL
  const lines = async (f: ReturnType<typeof fixture>) =>
    (await run(['status'], f)).out.split(NL).filter(l => /^\d\./.test(l))

  /** Round 1 of a stack where a adds src/long.ts, b changes line 30 of it, and c does not. */
  async function withSharedFile() {
    const f = fixture()
    const { a, b } = { a: f.head('a'), b: f.head('b') }
    git(f.root, 'checkout', '-q', 'a')
    commit(f.root, 'src/long.ts', longFile())
    git(f.root, 'rebase', '-q', '--onto', 'a', a, 'b')
    commit(f.root, 'src/long.ts', longFile({ 30: 'line 30 of b' }))
    git(f.root, 'rebase', '-q', '--onto', 'b', b, 'c')
    await run(['init'], f)
    await run(['save'], f)
    return f
  }

  /** A fix in a, then the restack commands of the status. */
  async function fixLong(f: ReturnType<typeof fixture>, text: string) {
    git(f.root, 'checkout', '-q', 'a')
    commit(f.root, 'src/long.ts', text)
    const status = await run(['status'], f)
    for (const l of status.out.split(NL).filter(x => x.startsWith('Restack: ')))
      git(f.root, ...l.slice('Restack: git '.length).split(' '))
  }

  it('does not review a branch again when only its head is new', async () => {
    const f = await inRound1()
    const old = f.head('c').slice(0, 9)
    await fixAndRestack(f)
    const [a, , c] = await lines(f)
    expect(a).toMatch(/^1\. a #1 on main: changed \(\w+ -> \w+\), 0 open messages, review: yes$/)
    expect(c).toBe(
      `3. c #3 on b: restacked (${old} -> ${f.head('c').slice(0, 9)}), its own diff is the same, 0 open messages, review: no`,
    )
    expect((await run(['status'], f)).out).toContain(
      'Stable: no (1 branch changed, 0 open messages, 0 pending decisions)',
    )
  })

  it('reviews a branch again when a file of its diff changed below it', async () => {
    const f = await withSharedFile()
    await fixLong(f, longFile({ 2: 'line 2, fixed' }))
    const [, b, c] = await lines(f)
    expect(b).toContain('its own diff is the same')
    expect(b).toMatch(/review: yes \(src\/long\.ts changed below\)$/)
    expect(c).toMatch(/review: no$/)
  })

  it('reads a change next to the lines of a branch as a change of the branch', async () => {
    const f = await withSharedFile()
    // Line 27 is in the context of the change of b, so its diff does not read the same.
    await fixLong(f, longFile({ 27: 'line 27, fixed' }))
    const json = JSON.parse((await run(['status', '--json'], f)).out)
    expect(json.branches[1]).toMatchObject({ changed: true, restacked: false, review: true })
  })

  it('sees a change of white space, and of a binary file, in the fix of a restacked branch', async () => {
    for (const [name, before, after] of [
      ['src/a.py', 'if x:\n  y\n', 'if x:\n    y\n'],
      ['src/a.bin', 'a\0b', 'a\0c'],
    ] as const) {
      const f = fixture()
      git(f.root, 'checkout', '-q', 'c')
      commit(f.root, name, before)
      await run(['init'], f)
      await run(['save'], f)
      commit(f.root, name, after)
      const json = JSON.parse((await run(['status', '--json'], f)).out)
      expect(json.branches[2], name).toMatchObject({ changed: true, review: true })
    }
  })

  it('reviews each user of a contract entry that changed in the round', async () => {
    const f = await inRound1()
    f.write(l =>
      l.contracts.push({
        id: 'C-1',
        kind: 'function',
        name: 'load',
        owner: 'a',
        users: ['c'],
        changed: [1],
      }),
    )
    await fixAndRestack(f)
    const [, b, c] = await lines(f)
    expect(b).toMatch(/review: no$/)
    expect(c).toMatch(/review: yes \(C-1 changed\)$/)
  })

  it('prints with the saved heads which loop reviews in the round', async () => {
    const f = fixture()
    await run(['init', '--rounds', '3'], f)
    const reviews = (out: string) =>
      out
        .split(NL)
        .slice(1)
        .map(l => l.replace(/ \w{9}/, ''))
    expect(reviews((await run(['save'], f)).out)).toEqual([
      'a review: yes',
      'b review: yes',
      'c review: yes',
    ])
    await fixAndRestack(f)
    expect(reviews((await run(['save'], f)).out)).toEqual([
      'a review: yes',
      'b review: no',
      'c review: no',
    ])
  })
})

describe('polish stack status', () => {
  it('tells each loop to review in round 0, and gives no push for a stack that is on the remote', async () => {
    const f = fixture()
    await run(['init'], f)
    const r = await run(['status'], f)
    expect(r.out).toBe(
      [
        'Round 0',
        '1. a #1 on main: no saved head, 0 open messages, review: yes',
        '2. b #2 on a: no saved head, 0 open messages, review: yes',
        '3. c #3 on b: no saved head, 0 open messages, review: yes',
        'Stable: no (no round is complete)',
        'Push: nothing to push',
      ].join('\n'),
    )
  })

  it('is stable when a round changes no branch and no message is open', async () => {
    const f = await inRound1()
    const r = await run(['status'], f)
    expect(r.out).toContain('1. a #1 on main: no change, 0 open messages, review: no')
    expect(r.out).toContain('Stable: yes')
    f.write(l =>
      l.messages.push({
        id: 'M-1',
        round: 1,
        type: 'restack',
        from: 'a',
        to: ['c'],
        text: 'The branch has a new head.',
        state: 'open',
      }),
    )
    const open = await run(['status'], f)
    expect(open.out).toContain('2. b #2 on a: no change, 0 open messages, review: no')
    expect(open.out).toContain('3. c #3 on b: no change, 1 open message, review: yes')
    expect(open.out).toContain(
      'Stable: no (0 branches changed, 1 open message, 0 pending decisions)',
    )
  })

  it('gives the restack command of each upper branch after a fix, then the push command', async () => {
    const f = await inRound1()
    const start = { a: f.head('a'), b: f.head('b') }
    const before = await fixAndRestack(f)
    expect(before.out).toContain(`Restack: git rebase --onto a ${start.a} b`)
    expect(before.out).toContain(`Restack: git rebase --onto b ${start.b} c`)
    expect(before.out).toContain('2. b #2 on a: no change, 0 open messages, review: no')
    const after = await run(['status', '--json'], f)
    const json = JSON.parse(after.out)
    expect(json.stable).toBe(false)
    // Only a has a new diff. The restack gave b and c a new head, and their own diffs are the same.
    const flags = (key: string) => json.branches.map((b: Record<string, unknown>) => b[key])
    expect(flags('changed')).toEqual([true, false, false])
    expect(flags('restacked')).toEqual([false, true, true])
    expect(flags('review')).toEqual([true, false, false])
    expect(json.branches.every((b: { restack?: string }) => b.restack === undefined)).toBe(true)
    expect(json.push).toBe(
      'git push --atomic origin a b c --force-with-lease=b --force-with-lease=c',
    )
    // The command is correct: the remote takes it, and then has the three new heads.
    git(f.root, ...json.push.slice('git '.length).split(' '), '--quiet')
    expect(git(f.remote, 'rev-parse', 'c')).toBe(f.head('c'))
    expect((await run(['status'], f)).out).toContain('Push: nothing to push')
  })
})

describe('polish stack owner', () => {
  it('finds the pull request whose commit range last changed the line', async () => {
    const f = await inRound1()
    expect((await run(['owner', 'src/api.ts:2', '--at', 'c'], f)).out).toBe(
      `Owner: a (#1), commit ${git(f.root, 'rev-parse', '--short=9', 'a')}`,
    )
    expect((await run(['owner', 'src/api.ts:3', '--at', 'c'], f)).out).toMatch(/^Owner: b \(#2\)/)
    expect((await run(['owner', 'src/page.ts:1'], f)).out).toMatch(/^Owner: c \(#3\)/)
    expect((await run(['owner', 'src/api.ts:1', '--at', 'b'], f)).out).toMatch(
      /^Owner: main \(not in the stack\), commit [0-9a-f]{9}$/,
    )
  })

  it('reads the line at the saved head of the round, before a later fix', async () => {
    const f = await inRound1()
    git(f.root, 'checkout', '-q', 'c')
    commit(f.root, 'src/api.ts', 'c on top\nmain line\na line\nb line\n')
    expect((await run(['owner', 'src/api.ts:2', '--at', 'c'], f)).out).toMatch(/^Owner: a /)
  })

  it('refuses a bad place', async () => {
    const f = await inRound1()
    await expect(run(['owner', 'src/api.ts'], f)).rejects.toThrow(/give the place as PATH:LINE/)
    await expect(run(['owner', 'src/api.ts:99', '--at', 'c'], f)).rejects.toThrow(
      /cannot find src\/api.ts:99 at c/,
    )
    await expect(run(['owner', 'src/api.ts:1', '--at', 'zz'], f)).rejects.toThrow(
      /zz is not a branch of the stack/,
    )
  })
})

describe('polish stack summary', () => {
  const withMessage = (f: Awaited<ReturnType<typeof inRound1>>) =>
    f.write(l => {
      l.contracts.push({
        id: 'C-1',
        kind: 'exported function',
        name: '`listOrders`',
        owner: 'a',
        users: ['c'],
        changed: [1],
      })
      l.contracts.push({
        id: 'C-2',
        kind: 'route',
        name: '`GET /orders`',
        owner: 'b',
        users: ['c'],
      })
      l.decisions.push({
        id: 'D-1',
        round: 1,
        question: 'Do you approve the fix in `listOrders`?',
        effect: 'The result has a new order. The page of #3 does not change.',
        branches: ['a', 'c'],
        state: 'approved',
      })
      l.messages.push({
        id: 'M-1',
        round: 1,
        type: 'finding',
        from: 'c',
        to: ['a'],
        file: 'src/api.ts',
        line: 2,
        text: 'The list has no stable order.',
        state: 'closed',
        fixedIn: 'a',
        decision: 'D-1',
      })
    })

  it('writes the rounds, the messages, the changed contract entries and the marker', async () => {
    const f = await inRound1()
    withMessage(f)
    await fixAndRestack(f)
    const r = await run(['summary'], f)
    expect(r.code).toBe(0)
    const [marker, , title] = r.out.split('\n')
    const data = JSON.parse(/^<!-- skillsaw:polish-stack (.*) -->$/.exec(marker!)![1]!)
    expect(data).toMatchObject({
      version: 1,
      round: 1,
      rounds: 3,
      trunk: 'main',
      stack: [
        { branch: 'a', base: 'main', pr: 1, head: f.head('a') },
        { branch: 'b', base: 'a', pr: 2, head: f.head('b') },
        { branch: 'c', base: 'b', pr: 3, head: f.head('c') },
      ],
    })
    expect(data.messages[0]).toMatchObject({ id: 'M-1', from: 'c', to: ['a'], fixedIn: 'a' })
    expect(data.contracts.map((c: { id: string }) => c.id)).toEqual(['C-1', 'C-2'])
    expect(data.decisions[0].state).toBe('approved')
    expect(title).toBe('### 🪚 Polish stack · round 1 of 3 · 3 pull requests')
    expect(r.out).toContain('| 1 | #1 | `a` | `main` |')
    expect(r.out).toContain('| 1 | #1, #2, #3 |')
    expect(r.out).toContain(
      '| M-1 | 1 | Finding | #3 | #1 | `src/api.ts:2` The list has no stable order. | ✅ Fixed in #1 |',
    )
    expect(r.out).toContain('| C-1 | exported function | `listOrders` | #1 | #3 | 1 |')
    expect(r.out).not.toContain('| C-2 |')
    expect(r.out).toContain('| D-1 | 1 | Do you approve the fix in `listOrders`? |')
  })

  it('links the stack report after the stack table, and gives it in the marker', async () => {
    const f = await inRound1()
    f.write(l => (l.report = 'https://claude.ai/code/artifact/stack-1'))
    const linked = (await run(['summary'], f)).out
    expect(JSON.parse(/^<!-- skillsaw:polish-stack (.*) -->/.exec(linked)![1]!).report).toBe(
      'https://claude.ai/code/artifact/stack-1',
    )
    expect(linked).toContain(
      '\n\nThe stack report: https://claude.ai/code/artifact/stack-1\n\n#### Rounds',
    )
    f.write(l => (l.report = 'quality/2026-12-10-stack-c'))
    const missing = await run(['summary'], f)
    expect(missing.code).toBe(1)
    expect(missing.out).toContain('docs/quality/2026-12-10-stack-c: "report" names this folder')
    mkdirSync(join(f.root, 'docs/quality/2026-12-10-stack-c'), { recursive: true })
    writeFileSync(join(f.root, 'docs/quality/2026-12-10-stack-c/index.html'), '<h1>x</h1>')
    const keyed = (await run(['summary'], f)).out
    expect(keyed).toContain('"report":"quality/2026-12-10-stack-c"')
    expect(keyed).toContain(
      'The stack report: `docs/quality/2026-12-10-stack-c/index.html`\n\n#### Rounds',
    )
    f.write(l => delete l.report)
    expect((await run(['summary'], f)).out).not.toContain('The stack report')
  })

  it('names the seam review as the sender of its finding', async () => {
    const f = await inRound1()
    withMessage(f)
    f.write(l => (l.messages[0]!.from = 'seam'))
    expect((await run(['summary'], f)).out).toContain('| M-1 | 1 | Finding | Seam review | #1 |')
  })

  it('cannot close the marker early with text of the ledger', async () => {
    const f = await inRound1()
    withMessage(f)
    f.write(l => (l.contracts[0]!.name = '`a --> b`'))
    const marker = (await run(['summary'], f)).out.split('\n')[0]!
    expect(marker.indexOf('-->')).toBe(marker.length - 3)
  })

  it('refuses a ledger with a problem, and writes the text to --out', async () => {
    const f = await inRound1()
    withMessage(f)
    const out = await run(['summary', '--out', '.skillsaw/polish/stack-c/summary-1.md'], f)
    expect(out.out).toBe('Summary: .skillsaw/polish/stack-c/summary-1.md')
    expect(readFileSync(join(f.root, '.skillsaw/polish/stack-c/summary-1.md'), 'utf8')).toMatch(
      /^<!-- skillsaw:polish-stack /,
    )
    f.write(l => (l.messages[0]!.to = ['zz']))
    const bad = await run(['summary'], f)
    expect(bad.code).toBe(1)
    expect(bad.out).toMatch(/ledger\.json: 1 problem/)
  })

  it('posts the summary on the top pull request only when the remote has the local head', async () => {
    const f = await inRound1()
    withMessage(f)
    const posted = await run(['summary', '--post', '--repo', 'acme/widget'], f)
    expect(posted.out).toBe('Summary: https://github.com/acme/widget/pull/3#c1')
    const call = f.calls.find(c => c.args.includes('repos/acme/widget/issues/3/comments'))!
    const body = (call.input as { body: string }).body
    expect(body.split('\n')[0]).toMatch(/^<!-- skillsaw:polish-stack /)
    expect(body).toContain('🪚 skillsaw review\n\n### 🪚 Polish stack')
    await fixAndRestack(f)
    await expect(run(['summary', '--post', '--repo', 'acme/widget'], f)).rejects.toThrow(
      /the head of pull request 3 is not the local head of c\. Push the stack, then post again/,
    )
  })
})

describe('polish stack report', () => {
  const SHA = 'c'.repeat(40)
  /** The round record of round 1 of the branch `b`, with one fixed finding and a page key. */
  const withRecord = (f: Awaited<ReturnType<typeof inRound1>>, report?: string) => {
    mkdirSync(join(f.root, '.skillsaw/polish/b'), { recursive: true })
    writeFileSync(
      join(f.root, '.skillsaw/polish/b/round-1.record.json'),
      JSON.stringify({
        round: 1,
        level: 'medium',
        commit: 'abc1234',
        head: SHA,
        score: { before: 70, after: 82 },
        gates: [],
        reviewer: 'openai/gpt-5.5',
        authors: ['anthropic'],
        ...(report ? { report } : {}),
        findings: [
          {
            pass: 'Code review',
            severity: 'Important',
            file: 'src/api.ts',
            finding: 'The list has no stable order.',
            remediation: 'Sort the list.',
            state: 'fixed',
          },
        ],
      }),
    )
  }
  const html = (f: { root: string }, path: string) => readFileSync(join(f.root, path), 'utf8')

  it('writes one page for the stack to --out, and does not change the ledger', async () => {
    const f = await inRound1()
    withRecord(f, 'https://claude.ai/code/artifact/report-b')
    const before = f.read()
    const r = await run(['report', '--out', 'tmp-report'], f)
    expect(r).toMatchObject({ code: 0, out: 'Stack report: tmp-report/index.html' })
    expect(f.read()).toEqual(before)
    const page = html(f, 'tmp-report/index.html')
    expect(pageRow(join(f.root, 'tmp-report/index.html'), 'x')).toMatchObject({
      title: 'Polish stack: c',
      status: 'Stable',
      state: 'up',
      author: 'A',
      updated: '2027-01-15',
    })
    // The page has its styles in it, and no token of the template stays.
    expect(page).toContain('.ps-stack')
    expect(page).not.toMatch(/__[A-Z_]+__/)
    expect(page).toContain('<h3>Add the b line</h3>')
    expect(page).toContain('1 file, +1 −0')
    expect(page).toContain('70 → 82')
    expect(page).toContain('<a href="https://claude.ai/code/artifact/report-b">')
    expect(page).toContain('<code>openai/gpt-5.5</code>')
    expect(page).toContain('Nothing to push')
    expect(existsSync(join(f.root, 'docs/quality'))).toBe(false)
  })

  it('writes the page into the quality folder, with the index, and records its page key', async () => {
    const f = await inRound1()
    mkdirSync(join(f.root, 'docs/quality/2027-01-15-b'), { recursive: true })
    writeFileSync(join(f.root, 'docs/quality/2027-01-15-b/index.html'), '<h1>x</h1>')
    withRecord(f, 'quality/2027-01-15-b')
    await fixAndRestack(f)
    const r = await run(['report'], f)
    expect(r.out).toBe(
      'Stack report: docs/quality/2027-01-15-stack-c/index.html\nPage key: quality/2027-01-15-stack-c',
    )
    expect(f.read().report).toBe('quality/2027-01-15-stack-c')
    const page = html(f, 'docs/quality/2027-01-15-stack-c/index.html')
    expect(page).toContain('<a href="../2027-01-15-b/index.html">')
    expect(page).toContain('git push --atomic origin a b c')
    expect(html(f, 'docs/quality/index.html')).toContain('2027-01-15-stack-c/index.html')
    const again = await run(['report'], f)
    expect(again.out).toContain('Page key: quality/2027-01-15-stack-c-02')
    expect(f.read().report).toBe('quality/2027-01-15-stack-c-02')
  })

  it('builds the page of a run with no round, no round record and no message', async () => {
    const f = fixture()
    await run(['init'], f)
    const r = await run(['report', '--out', 'tmp-report'], f)
    expect(r.code).toBe(0)
    const page = html(f, 'tmp-report/index.html')
    expect(page).toContain('No round ran.')
    expect(page).toContain('No loop sent a message.')
    expect(page).toContain('The run has no round record.')
  })

  it('records the link of a published page with --link, and refuses a link that is not https', async () => {
    const f = await inRound1()
    const r = await run(['report', '--link', 'https://claude.ai/code/artifact/stack-1'], f)
    expect(r.out).toBe('Stack report: https://claude.ai/code/artifact/stack-1')
    expect(f.read().report).toBe('https://claude.ai/code/artifact/stack-1')
    await expect(run(['report', '--link', 'http://example.com/x'], f)).rejects.toThrow(
      /--link must be an https URL/,
    )
    expect(existsSync(join(f.root, 'docs/quality'))).toBe(false)
  })

  it('refuses a ledger with a problem, and a round record that is not correct', async () => {
    const f = await inRound1()
    mkdirSync(join(f.root, '.skillsaw/polish/a'), { recursive: true })
    writeFileSync(join(f.root, '.skillsaw/polish/a/round-1.record.json'), '{"round":0}')
    await expect(run(['report', '--out', 'tmp-report'], f)).rejects.toThrow(
      /round-1\.record\.json: "round" must be a number, 1 or more/,
    )
    f.write(l => (l.branches[1]!.base = 'main'))
    expect((await run(['report'], f)).code).toBe(1)
  })
})
