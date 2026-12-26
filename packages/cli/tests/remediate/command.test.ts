import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/cli'
import { UsageError } from '../../src/core/command'
import { remediateCommand } from '../../src/commands/remediate'
import type { AppDeps } from '../../src/polish/app'
import type { Exec } from '../../src/polish/exec'
import type { Queue } from '../../src/remediate/queue'
import { fakeFetch } from '../polish/helpers'
import { ISSUE, PULL, endpoint, github, method, node } from './helpers'

const REPLIES = {
  round: 1,
  agent: 'Claude Code',
  authors: ['anthropic'],
  replies: [
    {
      thread: '11',
      state: 'fixed',
      text: '`finish()` now sets the count to zero.',
      sha: '3f9c2ab',
    },
  ],
}

function repo(files: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'remediate-cmd-'))
  for (const [name, data] of Object.entries(files))
    writeFileSync(join(root, name), JSON.stringify(data))
  return root
}

const noApp = (): AppDeps => ({
  fetch: fakeFetch().fetch,
  env: {},
  home: mkdtempSync(join(tmpdir(), 'remediate-home-')),
  now: () => 1_800_000_000_000,
})

async function run(argv: string[], exec: Exec, root = repo()) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await remediateCommand(exec, noApp()).run(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n'), root }
}

const ASK = 'Please reset the count after a success.'
const open = () => github({ nodes: [node('T1', [[11, 'sam', ASK]])] })

describe('skillsaw remediate', () => {
  it('is a command of the CLI', () => {
    expect(COMMANDS.map(c => c.name)).toContain('remediate')
  })

  it('refuses an unknown action', async () => {
    await expect(run(['fix'], open().exec)).rejects.toThrow(UsageError)
  })
})

describe('remediate threads', () => {
  it('prints the queue as JSON with --json, with the repo of the origin remote', async () => {
    const r = await run(['threads', '--pr', '7', '--json'], open().exec)
    expect(r.code).toBe(0)
    const q = JSON.parse(r.out) as Queue
    expect(q).toMatchObject({ pr: 7, repo: 'acme/widget', source: 'graphql' })
    expect(q.threads.map(t => t.id)).toEqual(['11'])
  })

  it('prints one line for each thread, then the counts', async () => {
    const r = await run(['threads', '--pr', '7'], open().exec)
    expect(r.out).toMatch(
      /^11 {2}person {2}sam {2}src\/jobs\/retry\.ts:42 {2}Please reset the count/m,
    )
    expect(r.out).toMatch(
      /1 thread in the queue\. Not in the queue: 0 resolved, 0 answered, 0 closed polish findings, 0 from a different source\./,
    )
  })

  it('prints each warning on stderr', async () => {
    const r = await run(['threads', '--pr', '7', '--json'], github({}).exec)
    expect(r.err).toMatch(/GraphQL is not available/)
    expect((JSON.parse(r.out) as Queue).source).toBe('rest')
  })

  it('reads a comments file with --from-file, with no gh call', async () => {
    const g = open()
    const root = repo({ 'c.json': { comments: [{ id: 'a', author: 'sam', body: ASK }] } })
    const r = await run(['threads', '--from-file', 'c.json', '--json'], g.exec, root)
    expect((JSON.parse(r.out) as Queue).threads.map(t => t.id)).toEqual(['a'])
    expect(g.calls.filter(c => c.cmd === 'gh')).toEqual([])
  })

  it('needs --pr or --from-file, and a known --from', async () => {
    await expect(run(['threads'], open().exec)).rejects.toThrow(/--pr NUMBER or --from-file FILE/)
    await expect(run(['threads', '--pr', 'x'], open().exec)).rejects.toThrow(/pull request number/)
    await expect(run(['threads', '--pr', '7', '--from', 'ci'], open().exec)).rejects.toThrow(
      /people, bots or all/,
    )
  })
})

describe('remediate reply', () => {
  const posting = () =>
    github({
      over: c =>
        c.cmd === 'gh' && method(c) === 'POST' && endpoint(c) !== 'graphql'
          ? { stdout: '{"html_url":"https://github.com/acme/widget/pull/7#discussion_r12"}' }
          : undefined,
    })

  it('posts the reply of the record in its thread, and says that it posts as the user', async () => {
    const g = posting()
    const r = await run(
      ['reply', '--pr', '7', '--record', 'r.json'],
      g.exec,
      repo({ 'r.json': REPLIES }),
    )
    expect(r.code).toBe(0)
    expect(r.out).toContain('Reply: https://github.com/acme/widget/pull/7#discussion_r12')
    expect(r.err).toMatch(/no GitHub App is set up, so each reply posts as you/)
    expect(g.calls.filter(c => method(c) === 'POST').map(endpoint)).toEqual([
      `${PULL}/comments/11/replies`,
    ])
  })

  it('refuses text that is not STE, with exit code 1, and posts nothing', async () => {
    const g = posting()
    const bad = {
      ...REPLIES,
      replies: [
        {
          ...REPLIES.replies[0],
          text: 'We basically just utilized a really simple approach in order to fix it.',
        },
      ],
    }
    const r = await run(
      ['reply', '--pr', '7', '--record', 'r.json'],
      g.exec,
      repo({ 'r.json': bad }),
    )
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/r\.json: \d+ problems?/)
    expect(g.calls.filter(c => method(c) === 'POST')).toEqual([])
  })

  it('writes the files of the round with --out, with no gh call', async () => {
    const g = posting()
    const root = repo({ 'r.json': REPLIES })
    const r = await run(
      ['reply', '--record', 'r.json', '--out', '.skillsaw/remediate/feat-retry'],
      g.exec,
      root,
    )
    expect(r.code).toBe(0)
    expect(r.out).toContain('.skillsaw/remediate/feat-retry/round-1.md')
    expect(existsSync(join(root, '.skillsaw/remediate/feat-retry/round-1.json'))).toBe(true)
    expect(readFileSync(join(root, '.skillsaw/remediate/feat-retry/round-1.md'), 'utf8')).toContain(
      '**Fixed**',
    )
    expect(g.calls.filter(c => c.cmd === 'gh')).toEqual([])
  })

  it('needs --pr or --out, and refuses --resolve with --out', async () => {
    const root = repo({ 'r.json': REPLIES })
    await expect(run(['reply', '--record', 'r.json'], posting().exec, root)).rejects.toThrow(
      /--pr NUMBER or --out DIR/,
    )
    await expect(
      run(['reply', '--record', 'r.json', '--out', 'o', '--resolve'], posting().exec, root),
    ).rejects.toThrow(/--resolve/)
    await expect(
      run(['reply', '--record', 'r.json', '--out', 'o', '--thread', '11'], posting().exec, root),
    ).rejects.toThrow(/--thread/)
  })

  it('gives exit code 1 and the message when GitHub fails', async () => {
    const g = github({
      over: c =>
        endpoint(c) === `${ISSUE}/comments?per_page=100&page=1`
          ? { code: 1, stderr: 'HTTP 500' }
          : undefined,
    })
    const r = await run(
      ['reply', '--pr', '7', '--record', 'r.json'],
      g.exec,
      repo({ 'r.json': REPLIES }),
    )
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/error: .*HTTP 500/)
  })
})

describe('remediate: the --repo flag', () => {
  it('refuses a value that is not OWNER/NAME, before a gh call', async () => {
    const g = open()
    await expect(
      run(['threads', '--pr', '7', '--repo', 'acme/widget/../../other/repo'], g.exec),
    ).rejects.toThrow(/--repo must be OWNER\/NAME/)
    expect(g.calls).toEqual([])
  })
})
