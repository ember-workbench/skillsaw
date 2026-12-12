import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { polishCommand } from '../../src/commands/polish'
import { fakeExec, type Call } from './helpers'

const pr = (number: number, headRefName: string, baseRefName: string) => ({
  number,
  headRefName,
  baseRefName,
})

/** gh with no `gh stack`, a current branch `b`, and the open pull requests `prs`. */
const chain = (prs: object[], current = 'b') =>
  fakeExec((c: Call) => {
    if (c.args[0] === 'stack') return { code: 1, stderr: 'not part of a stack' }
    if (c.args.includes('--show-current')) return { stdout: `${current}\n` }
    if (c.args[0] === 'pr' && c.args[1] === 'list') return { stdout: JSON.stringify(prs) }
    return undefined
  })

async function run(argv: string[], exec: ReturnType<typeof fakeExec>['exec']) {
  const out: string[] = []
  const io = { cwd: '/repo', out: (l: string) => out.push(l), err: (l: string) => out.push(l) }
  const code = await polishCommand(exec).run(argv, io)
  return { code, out: out.join('\n') }
}

describe('polish stack', () => {
  it('lists the stack of `gh stack view --json` bottom up, with no merged branch', async () => {
    const view = {
      trunk: 'main',
      currentBranch: 'b',
      branches: [
        { name: 'a', isMerged: true, pr: { number: 1, state: 'MERGED' } },
        { name: 'b', isMerged: false, pr: { number: 2, state: 'OPEN' } },
        { name: 'c', isMerged: false },
      ],
    }
    const g = fakeExec(c => (c.args[0] === 'stack' ? { stdout: JSON.stringify(view) } : undefined))
    const r = await run(['stack'], g.exec)
    expect(r.code).toBe(0)
    expect(r.out).toBe('1. #2 b on main\n2. (no pull request) c on b')
    expect(g.calls.map(c => c.args)).toEqual([['stack', 'view', '--json']])
  })

  it('follows the base branches of the open pull requests when there is no gh stack', async () => {
    const g = chain([pr(3, 'c', 'b'), pr(4, 'other', 'main'), pr(1, 'a', 'main'), pr(2, 'b', 'a')])
    const r = await run(['stack', '--repo', 'acme/widget'], g.exec)
    expect(r.out).toBe('1. #1 a on main\n2. #2 b on a\n3. #3 c on b')
    expect(g.calls.find(c => c.args[1] === 'list')!.args).toEqual([
      'pr',
      'list',
      '--state',
      'open',
      '--limit',
      '1000',
      '--json',
      'number,headRefName,baseRefName,title',
      '--repo',
      'acme/widget',
    ])
  })

  it('refuses a stack with two pull requests on one branch, and a branch with no pull request', async () => {
    const fork = chain([pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(5, 'd', 'b')])
    await expect(run(['stack'], fork.exec)).rejects.toThrow(
      /2 pull requests are on b \(#3, #5\): the stack has a fork/,
    )
    const none = chain([pr(1, 'a', 'main')], 'zz')
    await expect(run(['stack'], none.exec)).rejects.toThrow(UsageError)
    await expect(run(['stack'], none.exec)).rejects.toThrow(
      /the branch zz has no open pull request/,
    )
  })

  it('stops at a loop of base branches', async () => {
    const loop = chain([pr(1, 'a', 'b'), pr(2, 'b', 'a')])
    await expect(run(['stack'], loop.exec)).rejects.toThrow(/the base branches make a loop at/)
  })

  it('starts at the pull request of --pr or at --branch, with a different current branch', async () => {
    const prs = [pr(3, 'c', 'b'), pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(9, 'zz', 'main')]
    const byPr = await run(['stack', '--pr', '2'], chain(prs, 'zz').exec)
    expect(byPr.out).toBe('1. #1 a on main\n2. #2 b on a\n3. #3 c on b')
    const byBranch = await run(['stack', '--branch', 'a'], chain(prs, 'zz').exec)
    expect(byBranch.out).toBe(byPr.out)
    await expect(run(['stack', '--pr', '8'], chain(prs).exec)).rejects.toThrow(
      /pull request 8 is not open/,
    )
    await expect(run(['stack', '--pr', '2', '--branch', 'a'], chain(prs).exec)).rejects.toThrow(
      /give only one of --pr and --branch/,
    )
  })

  it('names the top of each arm of a fork, and follows the arm of --top', async () => {
    const prs = [
      pr(1, 'a', 'main'),
      pr(2, 'b', 'a'),
      pr(3, 'c', 'b'),
      pr(4, 'd', 'c'),
      pr(5, 'e', 'b'),
    ]
    await expect(run(['stack', '--pr', '1'], chain(prs).exec)).rejects.toThrow(
      /2 pull requests are on b \(#3, #5\): the stack has a fork\. Give --top with the top branch of one arm: d, e/,
    )
    const arm = await run(['stack', '--pr', '1', '--top', 'e'], chain(prs).exec)
    expect(arm.out).toBe('1. #1 a on main\n2. #2 b on a\n3. #5 e on b')
    await expect(run(['stack', '--pr', '4', '--top', 'e'], chain(prs).exec)).rejects.toThrow(
      /the branch d is not below the top e/,
    )
    await expect(run(['stack', '--top', 'nope'], chain(prs).exec)).rejects.toThrow(
      /the branch nope has no open pull request/,
    )
  })

  it('prints the stack as JSON with --json', async () => {
    const g = chain([pr(1, 'a', 'main'), pr(2, 'b', 'a')])
    const r = await run(['stack', '--json'], g.exec)
    expect(JSON.parse(r.out)).toEqual([
      { number: 1, head: 'a', base: 'main' },
      { number: 2, head: 'b', base: 'a' },
    ])
  })
})
