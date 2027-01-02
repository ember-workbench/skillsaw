import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { landCommand } from '../../src/commands/land'
import { realExec, type Exec } from '../../src/polish/exec'

const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

interface Pr {
  number: number
  branch: string
  base: string
  state: string
  over?: Record<string, unknown>
}

/**
 * A repo with the stack a, b, c on main and a bare remote. `gh` is a fake that reads the heads of the
 * remote. `merge` does what GitHub does for a squash merge: one new commit on main.
 */
function fixture() {
  const remote = mkdtempSync(join(tmpdir(), 'land-remote-'))
  const root = mkdtempSync(join(tmpdir(), 'land-'))
  git(remote, 'init', '-q', '--bare', '-b', 'main')
  git(root, 'init', '-q', '-b', 'main')
  for (const [k, v] of [
    ['user.email', 'a@example.com'],
    ['user.name', 'A'],
  ])
    git(root, 'config', k!, v!)
  git(root, 'remote', 'add', 'origin', remote)
  const commit = (file: string, text = `${file}\n`) => {
    writeFileSync(join(root, file), text)
    git(root, 'add', file)
    git(root, 'commit', '-qm', `change ${file}`)
  }
  commit('main.txt')
  for (const b of ['a', 'b', 'c']) {
    git(root, 'checkout', '-qb', b)
    commit(`${b}.txt`)
  }
  git(root, 'push', '-q', 'origin', 'main', 'a', 'b', 'c')
  git(root, 'fetch', '-q', 'origin')
  const prs: Pr[] = [
    { number: 1, branch: 'a', base: 'main', state: 'OPEN' },
    { number: 2, branch: 'b', base: 'a', state: 'OPEN' },
    { number: 3, branch: 'c', base: 'b', state: 'OPEN' },
  ]
  const head = (branch: string) => git(remote, 'rev-parse', branch)
  const exec: Exec = (cmd, args, input, env) => {
    if (cmd !== 'gh') return realExec(cmd, args, input, env)
    const ok = (data: unknown) => ({ code: 0, stdout: JSON.stringify(data), stderr: '' })
    if (args[0] === 'stack') return { code: 1, stdout: '', stderr: '' }
    if (args[1] === 'list')
      return ok(
        prs
          .filter(p => p.state === 'OPEN')
          .map(p => ({ number: p.number, headRefName: p.branch, baseRefName: p.base })),
      )
    const p = prs.find(x => String(x.number) === args[2])!
    return ok({
      title: `Change ${p.branch}`,
      state: p.state,
      isDraft: false,
      baseRefName: p.base,
      headRefOid: head(p.branch),
      reviewDecision: '',
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'CLEAN',
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }],
      ...p.over,
    })
  }
  const merge = (n: number) => {
    const p = prs.find(x => x.number === n)!
    git(root, 'checkout', '-q', '--detach', 'origin/main')
    git(root, 'merge', '-q', '--squash', `origin/${p.branch}`)
    git(root, 'commit', '-qm', `Change ${p.branch} (#${n})`)
    git(root, 'push', '-q', 'origin', 'HEAD:main')
    git(root, 'fetch', '-q', 'origin')
    p.state = 'MERGED'
  }
  const run = async (...argv: string[]) => {
    const out: string[] = []
    const io = { cwd: root, out: (l: string) => void out.push(l), err: () => {} }
    await landCommand(exec).run(argv, io)
    return out.join('\n')
  }
  const status = async () => JSON.parse(await run('status', '--json'))
  const verify = (pr: number, over: Record<string, unknown> = {}) => {
    const p = prs.find(x => x.number === pr)!
    writeFileSync(
      join(root, '.git/verdict.json'),
      JSON.stringify({
        pr,
        head: head(p.branch),
        result: 'pass',
        by: 'a verifier',
        independent: true,
        checks: [{ command: 'cat file', result: 'the line is there' }],
        ...over,
      }),
    )
    return run('verdict', '--record', '.git/verdict.json')
  }
  /** Runs the commands of a move: gh changes the base, and git moves the branch. */
  const doMove = (commands: string[]) => {
    for (const c of commands) {
      const edit = /^gh pr edit (\d+) --base (\S+)$/.exec(c)
      if (edit) prs.find(p => p.number === Number(edit[1]))!.base = edit[2]!
      else execFileSync('sh', ['-c', c], { cwd: root, stdio: 'pipe' })
    }
    git(root, 'fetch', '-q', 'origin')
  }
  return { root, prs, run, status, verify, merge, doMove, commit, head }
}

describe('land', () => {
  it('lands a stack: each verdict stays after the move of its branch', async () => {
    const f = fixture()
    expect(await f.run('start')).toContain('Lands on main, method squash.')
    expect(await f.status()).toMatchObject({ action: 'verify', pr: 1 })
    for (const n of [1, 2, 3]) await f.verify(n)

    for (const n of [1, 2, 3]) {
      let s = await f.status()
      if (n > 1) {
        expect(s).toMatchObject({ action: 'move', pr: n })
        f.doMove(s.commands)
        s = await f.status()
      }
      expect(s, `#${n}`).toMatchObject({ action: 'merge', pr: n })
      expect(s.commands[0]).toContain(`gh pr merge ${n} --squash --match-head-commit`)
      f.merge(n)
    }
    expect((await f.status()).action).toBe('done')
    // Each change is one commit on main, and the trunk has each file.
    expect(git(f.root, 'log', '--format=%s', 'origin/main').split('\n')).toEqual([
      'Change c (#3)',
      'Change b (#2)',
      'Change a (#1)',
      'change main.txt',
    ])
  })

  it('asks for a new verdict after a commit on a verified branch', async () => {
    const f = fixture()
    await f.run('start')
    await f.verify(1)
    expect((await f.status()).action).toBe('merge')
    git(f.root, 'checkout', '-q', 'a')
    f.commit('a.txt', 'a different line\n')
    git(f.root, 'push', '-q', 'origin', 'a')
    git(f.root, 'fetch', '-q', 'origin')
    const s = await f.status()
    expect(s.action).toBe('verify')
    expect(s.rows[0].reasons[0]).toMatch(/change is different/)
  })

  it('does not change a local branch in a move', async () => {
    const f = fixture()
    await f.run('start')
    f.merge(1)
    git(f.root, 'checkout', '-q', 'b')
    f.commit('local.txt')
    const local = git(f.root, 'rev-parse', 'b')
    f.doMove((await f.status()).commands)
    expect(git(f.root, 'rev-parse', 'b')).toBe(local)
  })

  it('refuses a pull request that merged into the branch below', async () => {
    const f = fixture()
    await f.run('start')
    f.prs[1]!.state = 'MERGED'
    await expect(f.status()).rejects.toThrow(/#2 merged into a, and not into main/)
  })

  it('prints the state as text', async () => {
    const f = fixture()
    await f.run('start')
    await f.verify(1)
    f.prs[1]!.over = { isDraft: true }
    const out = await f.run('status')
    expect(out).toContain('1. #1 a  ready')
    expect(out).toContain('2. #2 b  blocked: it is a draft')
    expect(out).toMatch(/Next: merge #1\nRun: gh pr merge 1 /)
  })

  it('keeps an open landing, and refuses a stack that is not restacked', async () => {
    const f = fixture()
    await f.run('start')
    await f.verify(1)
    expect(await f.run('start')).toContain('is open already')
    expect((await f.status()).action).toBe('merge')
    await f.run('start', '--restart', '--method', 'merge', '--no-checks')
    expect((await f.status()).action).toBe('verify')
    git(f.root, 'checkout', '-q', 'a')
    f.commit('new.txt')
    git(f.root, 'push', '-q', 'origin', 'a')
    git(f.root, 'fetch', '-q', 'origin')
    await expect(f.run('start', '--restart')).rejects.toThrow(/b is not on the head of a/)
    await expect(f.run('start', '--method', 'fast')).rejects.toThrow(/squash, merge, rebase/)
  })

  it('continues a landing in a new session, after a merge and a move', async () => {
    const f = fixture()
    await f.run('start')
    for (const n of [1, 2, 3]) await f.verify(n)
    f.merge(1)
    f.doMove((await f.status()).commands)
    // c is not on the new head of b now. This is correct in a landing that is open.
    expect(await f.run('start', '--pr', '2')).toContain('is open already')
    expect(await f.status()).toMatchObject({ action: 'merge', pr: 2 })
  })

  it('replaces a landing that is done, and refuses to replace one that is open', async () => {
    const f = fixture()
    f.prs.splice(1)
    await f.run('start', '--pr', '1')
    f.prs.push({ number: 4, branch: 'c', base: 'main', state: 'OPEN' })
    await expect(f.run('start', '--pr', '4')).rejects.toThrow(/a landing of #1 is open/)
    f.merge(1)
    expect(await f.run('start', '--pr', '4')).toContain('1. #4 c')
  })

  it('writes the run in the git folder only', async () => {
    const f = fixture()
    await f.run('start')
    expect(existsSync(join(f.root, '.git/skillsaw/land.json'))).toBe(true)
    expect(git(f.root, 'status', '--porcelain')).toBe('')
  })

  it('reads the method of the config', async () => {
    const f = fixture()
    mkdirSync(join(f.root, '.skillsaw'))
    writeFileSync(join(f.root, '.skillsaw/config.json'), '{"land":{"method":"rebase"}}')
    expect(await f.run('start')).toContain('method rebase')
  })

  it('refuses a verdict that is not complete', async () => {
    const f = fixture()
    await f.run('start')
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ result: 'ok' }, /"result" must be pass or fail/],
      [{ head: 'abc' }, /"head" must be the full SHA/],
      [{ checks: [] }, /"checks" must be a list/],
      [{ independent: undefined }, /"independent" must be true or false/],
      [{ by: '' }, /"by" must name/],
      [{ head: 'f'.repeat(40) }, /is not in the local repo/],
    ]
    for (const [over, why] of cases) await expect(f.verify(1, over)).rejects.toThrow(why)
  })

  it('needs an open landing and a known action', async () => {
    const f = fixture()
    await expect(f.run('status')).rejects.toThrow(/run `land start`/)
    await expect(f.run('merge')).rejects.toThrow(/use `land start`/)
  })
})
