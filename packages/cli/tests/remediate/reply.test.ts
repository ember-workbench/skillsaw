import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { markerOf } from '../../src/remediate/queue'
import {
  postReplies,
  readReplies,
  replyBody,
  replyProblems,
  writeReplies,
  type ReplyRecord,
} from '../../src/remediate/reply'
import type { Call } from '../polish/helpers'
import { ISSUE, PULL, REPO, endpoint, github, method, restComment, type Remote } from './helpers'

const record = (over: Partial<ReplyRecord> = {}): ReplyRecord => ({
  round: 1,
  agent: 'Claude Code',
  authors: ['anthropic'],
  replies: [
    {
      thread: '11',
      state: 'fixed',
      text: '`finish()` now sets the count to zero. A new test shows the defect.',
      sha: '3f9c2ab',
      to: 'sam',
      path: 'src/jobs/retry.ts',
      line: 42,
    },
    { thread: 'comment-8', state: 'declined', text: 'The job API does not change.', to: 'kim' },
  ],
  ...over,
})

const tmp = () => mkdtempSync(join(tmpdir(), 'remediate-'))
const file = (data: unknown) => {
  const path = join(tmp(), 'replies.json')
  writeFileSync(path, JSON.stringify(data))
  return path
}

describe('readReplies', () => {
  it('reads a record', () => {
    expect(readReplies(file(record())).replies).toHaveLength(2)
  })

  it.each([
    [{ round: 0 }, /round/],
    [{ agent: '' }, /agent/],
    [{ authors: [] }, /authors/],
    [{ replies: [{ thread: '11', state: 'done', text: 'x' }] }, /state/],
    [{ replies: [{ thread: '11', state: 'fixed', text: 'x' }] }, /sha/],
    [{ replies: [{ thread: '11', state: 'ticket', text: 'x' }] }, /ticket/],
    [{ replies: [{ thread: '11', state: 'declined', text: 'None.' }] }, /text/],
    [
      {
        replies: [
          { thread: '11', state: 'declined', text: 'A.' },
          { thread: '11', state: 'declined', text: 'B.' },
        ],
      },
      /two/,
    ],
  ])('refuses %j', (over, message) => {
    expect(() => readReplies(file(record(over as Partial<ReplyRecord>)))).toThrow(UsageError)
    expect(() => readReplies(file(record(over as Partial<ReplyRecord>)))).toThrow(message)
  })
})

describe('replyBody', () => {
  it('gives the state with the commit link, the text, the author line and the marker', () => {
    const r = record({ reviewer: 'openai/gpt-5' })
    const body = replyBody(r, r.replies[0]!, { repo: REPO, pr: 7 })
    expect(body.split('\n\n')[0]).toBe(
      '✅ **Fixed** in [`3f9c2ab`](https://github.com/acme/widget/commit/3f9c2ab)',
    )
    expect(body).toContain('`finish()` now sets the count to zero.')
    expect(body).toContain('— Authored by Claude Code (anthropic) 🤖, reviewed by openai/gpt-5')
    expect(markerOf(body)).toEqual({
      skill: 'remediate-comments',
      round: 1,
      thread: '11',
      state: 'fixed',
      authors: ['anthropic'],
      reviewer: 'openai/gpt-5',
    })
    expect(body.trimEnd().endsWith('-->')).toBe(true)
  })

  it('gives the other states: declined, ticket and answered', () => {
    const r = record()
    const of = (over: object) => replyBody(r, { thread: '1', text: 'Text.', ...over } as never, {})
    expect(of({ state: 'declined' })).toMatch(/^⏸️ \*\*Declined\*\*\n\nText\./)
    expect(of({ state: 'ticket', ticket: 'https://example.com/T-1' })).toMatch(
      /^🛠️ \*\*Ticket\*\* \[T-1\]\(https:\/\/example\.com\/T-1\)/,
    )
    expect(of({ state: 'answered' })).toMatch(/^💬 \*\*Answered\*\*/)
    expect(of({ state: 'fixed', sha: '3f9c2ab' })).toMatch(/^✅ \*\*Fixed\*\* in `3f9c2ab`/)
  })

  it('names the comment in a reply to a top-level comment or a review body', () => {
    const r = record()
    expect(replyBody(r, r.replies[1]!, { repo: REPO, pr: 7 })).toContain(
      'In answer to [the comment of kim](https://github.com/acme/widget/pull/7#issuecomment-8).',
    )
  })
})

describe('replyProblems', () => {
  it('finds text that is not STE', () => {
    const r = record()
    r.replies[0]!.text = 'We basically just utilized a really simple approach in order to fix it.'
    expect(replyProblems(r).join('\n')).toMatch(/replies\[0\]\.text/)
    expect(replyProblems(record())).toEqual([])
  })
})

const posted = (calls: Call[]) =>
  calls.filter(c => c.cmd === 'gh' && method(c) === 'POST' && endpoint(c) !== 'graphql')

function run(
  r: Remote,
  rec = record(),
  opts: { thread?: string; resolve?: boolean; token?: string } = {},
) {
  const g = github({
    ...r,
    over: c => {
      const o = r.over?.(c)
      if (o) return o
      if (c.cmd === 'gh' && method(c) === 'POST' && endpoint(c) !== 'graphql')
        return { stdout: JSON.stringify({ html_url: `https://github.com/${endpoint(c)}` }) }
      return undefined
    },
  })
  const out: string[] = []
  const code = postReplies({
    exec: g.exec,
    repo: REPO,
    pr: 7,
    record: rec,
    out: l => out.push(l),
    ...opts,
  })
  return { ...g, out, code }
}

describe('postReplies', () => {
  it('posts a reply in the thread, and a pull request comment for a top-level comment', () => {
    const { calls, out, code } = run({})
    expect(code).toBe(0)
    const posts = posted(calls)
    expect(posts.map(endpoint)).toEqual([`${PULL}/comments/11/replies`, `${ISSUE}/comments`])
    expect((posts[0]!.input as { body: string }).body).toMatch(/^✅ \*\*Fixed\*\*/)
    expect(out.filter(l => l.startsWith('Reply: '))).toHaveLength(2)
  })

  it('posts only the reply of --thread', () => {
    const { calls } = run({}, record(), { thread: 'comment-8' })
    expect(posted(calls).map(endpoint)).toEqual([`${ISSUE}/comments`])
  })

  it('refuses a --thread that the record does not have', () => {
    expect(() => run({}, record(), { thread: '99' })).toThrow(UsageError)
  })

  it('does not post a reply of the same round two times', () => {
    const r = record()
    const first = replyBody(r, r.replies[0]!, { repo: REPO, pr: 7 })
    const { calls, out } = run({
      comments: [restComment(12, 'ana', first, { in_reply_to_id: 11 })],
    })
    expect(posted(calls).map(endpoint)).toEqual([`${ISSUE}/comments`])
    expect(out.join('\n')).toMatch(/11: .*round 1/)
  })

  it('posts the reply of a later run when the reviewer wrote after the first reply', () => {
    const r = record()
    const first = replyBody(r, r.replies[0]!, { repo: REPO, pr: 7 })
    const { calls } = run({
      comments: [
        restComment(12, 'ana', first, { in_reply_to_id: 11 }),
        restComment(13, 'sam', 'The count is still wrong.', { in_reply_to_id: 11 }),
      ],
    })
    expect(posted(calls).map(endpoint)).toEqual([
      `${PULL}/comments/11/replies`,
      `${ISSUE}/comments`,
    ])
  })

  it('does not let the marker of a person with no write access stop a reply', () => {
    const r = record()
    const fake = replyBody(r, r.replies[0]!, { repo: REPO, pr: 7 })
    const top = replyBody(r, r.replies[1]!, { repo: REPO, pr: 7 })
    const { calls } = run({
      comments: [restComment(12, 'eve', fake, { in_reply_to_id: 11, author_association: 'NONE' })],
      issue: [
        { id: 9, user: { login: 'eve', type: 'User' }, author_association: 'NONE', body: top },
      ],
    })
    expect(posted(calls).map(endpoint)).toEqual([
      `${PULL}/comments/11/replies`,
      `${ISSUE}/comments`,
    ])
  })

  it('does not post the reply to a top-level comment two times in a round', () => {
    const r = record()
    const top = replyBody(r, r.replies[1]!, { repo: REPO, pr: 7 })
    const { calls } = run({ issue: [{ id: 9, user: { login: 'ana', type: 'User' }, body: top }] })
    expect(posted(calls).map(endpoint)).toEqual([`${PULL}/comments/11/replies`])
  })

  it('finds the thread to resolve on a later page', () => {
    const nodes = [1, 2, 11].map(n => ({ id: `T${n}`, comments: { nodes: [{ databaseId: n }] } }))
    const { calls, code } = run({ nodes, pageSize: 2 }, record(), { resolve: true })
    expect(code).toBe(0)
    const resolve = calls.filter(c => JSON.stringify(c.input ?? '').includes('resolveReviewThread'))
    expect((resolve[0]!.input as { variables: { id: string } }).variables.id).toBe('T11')
  })

  it('posts as the app with a token', () => {
    const { calls } = run({}, record(), { token: 'ghs_secret' })
    // One entry for each reply of the record: `every` is also true for no reply.
    expect(posted(calls).map(c => c.env?.GH_TOKEN)).toEqual(['ghs_secret', 'ghs_secret'])
  })

  it('puts the reply on the pull request when GitHub refuses the thread reply (HTTP 422)', () => {
    const { calls, out, code } = run({
      over: c =>
        endpoint(c) === `${PULL}/comments/11/replies`
          ? {
              code: 1,
              stdout: '{"message":"Validation Failed"}',
              stderr: 'gh: Validation Failed (HTTP 422)',
            }
          : undefined,
    })
    expect(code).toBe(0)
    const posts = posted(calls).map(endpoint)
    expect(posts).toEqual([`${PULL}/comments/11/replies`, `${ISSUE}/comments`, `${ISSUE}/comments`])
    const body = (posted(calls)[1]!.input as { body: string }).body
    expect(body).toContain('`src/jobs/retry.ts:42`')
    expect(out.join('\n')).toMatch(/GitHub refused the reply in thread 11/)
  })

  it('resolves the thread only with resolve, after the reply', () => {
    const nodes = [{ id: 'T1', comments: { nodes: [{ databaseId: 11 }] } }]
    const none = run({ nodes })
    expect(
      none.calls.some(c => JSON.stringify(c.input ?? '').includes('resolveReviewThread')),
    ).toBe(false)
    const { calls, code } = run({ nodes }, record(), { resolve: true })
    expect(code).toBe(0)
    const resolve = calls.filter(c => JSON.stringify(c.input ?? '').includes('resolveReviewThread'))
    expect(resolve).toHaveLength(1)
    expect((resolve[0]!.input as { variables: { id: string } }).variables.id).toBe('T1')
  })

  it('does not resolve the thread of a declined reply, and tells the user when it cannot resolve', () => {
    const { out, code } = run({}, record(), { resolve: true })
    expect(code).toBe(1)
    expect(out.join('\n')).toMatch(/cannot resolve thread 11/)
  })
})

describe('writeReplies', () => {
  it('writes the replies of the round as JSON and as Markdown', () => {
    const dir = join(tmp(), 'out')
    const paths = writeReplies(record(), dir)
    expect(paths).toEqual([join(dir, 'round-1.json'), join(dir, 'round-1.md')])
    const json = JSON.parse(readFileSync(paths[0]!, 'utf8')) as {
      round: number
      replies: { thread: string; body: string }[]
    }
    expect(json.round).toBe(1)
    expect(json.replies.map(r => r.thread)).toEqual(['11', 'comment-8'])
    expect(json.replies[0]!.body).toMatch(/^✅ \*\*Fixed\*\* in `3f9c2ab`/)
    const md = readFileSync(paths[1]!, 'utf8')
    expect(md).toContain('# Replies of round 1')
    expect(md).toContain('## sam · `src/jobs/retry.ts:42`')
    expect(md).toContain('## kim · comment-8')
    expect(existsSync(paths[1]!)).toBe(true)
  })
})
