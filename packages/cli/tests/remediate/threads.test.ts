import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { replyMarker } from '../../src/remediate/queue'
import { fetchQueue, fileQueue } from '../../src/remediate/threads'
import { REPO, github, node, restComment, type Remote } from './helpers'

const queue = (r: Remote, from: 'people' | 'bots' | 'all' = 'all') =>
  fetchQueue(github(r).exec, { repo: REPO, pr: 7, from })

const ASK = 'Please reset the count after a success.'
const MARK = replyMarker({ round: 1, thread: '11', state: 'fixed', authors: ['anthropic'] })

describe('fetchQueue with GraphQL', () => {
  it('gives one item for an open thread of a person, with its place and its comments', () => {
    const q = queue({ nodes: [node('T1', [[11, 'sam', ASK]])] })
    expect(q).toMatchObject({ pr: 7, repo: REPO, source: 'graphql', author: 'ana', base: 'main' })
    expect(q.head).toBe('a'.repeat(40))
    expect(q.threads).toHaveLength(1)
    expect(q.threads[0]).toMatchObject({
      id: '11',
      type: 'thread',
      from: 'person',
      author: 'sam',
      path: 'src/jobs/retry.ts',
      line: 42,
      resolved: false,
      outdated: false,
      node: 'T1',
    })
    expect(q.threads[0]!.comments[0]).toMatchObject({ id: 11, author: 'sam', body: ASK })
  })

  it('removes a resolved thread and counts it', () => {
    const q = queue({ nodes: [node('T1', [[11, 'sam', ASK]], { isResolved: true })] })
    expect(q.threads).toEqual([])
    expect(q.skipped.resolved).toBe(1)
  })

  it('keeps an outdated thread, with the mark', () => {
    const q = queue({ nodes: [node('T1', [[11, 'sam', ASK]], { isOutdated: true, line: null })] })
    expect(q.threads[0]).toMatchObject({ outdated: true })
    expect(q.threads[0]!.line).toBeUndefined()
  })

  it('names a bot, and --from selects people or bots', () => {
    const nodes = [
      node('T1', [[11, 'sam', ASK]]),
      node('T2', [[12, 'lint-bot[bot]', 'Unused import.']]),
    ]
    expect(queue({ nodes }).threads.map(t => t.from)).toEqual(['person', 'bot'])
    const people = queue({ nodes }, 'people')
    expect(people.threads.map(t => t.id)).toEqual(['11'])
    expect(people.skipped.filtered).toBe(1)
    expect(queue({ nodes }, 'bots').threads.map(t => t.id)).toEqual(['12'])
  })

  it('removes a thread whose last comment is a reply of this skill', () => {
    const answered = node('T1', [
      [11, 'sam', ASK],
      [12, 'ana', `Fixed.\n\n${MARK}`],
    ])
    const again = node('T2', [
      [21, 'sam', ASK],
      [22, 'ana', `Fixed.\n\n${MARK}`],
      [23, 'sam', 'The count is still wrong.'],
    ])
    const q = queue({ nodes: [answered, again] })
    expect(q.threads.map(t => t.id)).toEqual(['21'])
    expect(q.skipped.answered).toBe(1)
  })

  it('puts a thread back in the queue when the reviewer writes after the reply', () => {
    const own = replyMarker({ round: 1, thread: '21', state: 'fixed', authors: ['anthropic'] })
    const q = queue({
      nodes: [
        node('T2', [
          [21, 'sam', ASK],
          [22, 'ana', `Fixed.\n\n${own}`],
          [23, 'sam', 'The count is still wrong.'],
        ]),
      ],
    })
    expect(q.threads.map(t => t.id)).toEqual(['21'])
  })

  it('does not trust the marker of a person with no write access', () => {
    const top = replyMarker({ round: 1, thread: 'comment-8', state: 'answered', authors: ['x'] })
    const q = queue({
      nodes: [
        node('T1', [
          [11, 'sam', ASK],
          [12, 'eve', `Done.\n\n${MARK}`],
        ]),
        node('T3', [
          [31, 'sam', ASK],
          [32, 'kim', `Done.\n\n${MARK}`, 'MEMBER'],
        ]),
      ],
      issue: [
        { id: 8, user: { login: 'kim', type: 'User' }, body: 'Does this change the job API?' },
        { id: 9, user: { login: 'eve', type: 'User' }, author_association: 'NONE', body: top },
      ],
    })
    expect(q.threads.map(t => t.id)).toEqual(['11', 'comment-8', 'comment-9'])
    expect(q.threads[0]!.comments[1]).toMatchObject({ author: 'eve', association: 'NONE' })
    expect(q.skipped.answered).toBe(1)
  })

  it('reads each page of the threads', () => {
    const nodes = [1, 2, 3, 4, 5].map(n => node(`T${n}`, [[n, 'sam', ASK]]))
    const q = queue({ nodes, pageSize: 2 })
    expect(q.threads.map(t => t.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(q.warnings).toEqual([])
  })

  it('removes a thread whose last comment is a reply of the author of the pull request', () => {
    const q = queue({
      nodes: [
        node('T1', [
          [11, 'sam', ASK],
          [12, 'ana', 'The count resets in `finish()`.'],
        ]),
      ],
    })
    expect(q.threads).toEqual([])
    expect(q.skipped.answered).toBe(1)
  })

  it('keeps a polish finding only when its state is open', () => {
    const finding =
      '🟡 **Nit** · 🔍 Code review · finding 2 of 2 · round 1 · level medium\n\nNo test.'
    const nodes = [
      node('T1', [
        [11, 'skillsaw-review[bot]', finding],
        [12, 'skillsaw-review[bot]', '**State** ⏸️ Not fixed: Below the level.'],
      ]),
      node('T2', [
        [21, 'skillsaw-review[bot]', finding],
        [22, 'skillsaw-review[bot]', '**State** ✅ Fixed in `3f9c2ab`\n\n**Remediation** A test.'],
      ]),
      node('T3', [
        [31, 'ana', `🪚 skillsaw review\n\n${finding}`],
        [32, 'ana', '🪚 skillsaw review\n\n**State** 🤝 Accepted: One branch for each state.'],
      ]),
    ]
    const q = queue({ nodes })
    expect(q.threads.map(t => [t.id, t.from])).toEqual([['11', 'polish']])
    expect(q.skipped.closed).toBe(2)
  })

  it('adds the review bodies and the top-level comments of other people', () => {
    const q = queue({
      nodes: [],
      reviews: [
        {
          id: 5,
          user: { login: 'sam', type: 'User' },
          state: 'CHANGES_REQUESTED',
          body: 'Add a test for the limit.',
          html_url: 'u5',
        },
        { id: 6, user: { login: 'sam', type: 'User' }, state: 'COMMENTED', body: '' },
        {
          id: 7,
          user: { login: 'ana', type: 'User' },
          state: 'COMMENTED',
          body: '<!-- skillsaw:polish {"round":1} -->\n\nRound 1',
        },
      ],
      issue: [
        {
          id: 8,
          user: { login: 'kim', type: 'User' },
          body: 'Does this change the job API?',
          html_url: 'u8',
        },
        { id: 9, user: { login: 'ana', type: 'User' }, body: 'A note of the author.' },
      ],
    })
    expect(q.threads.map(t => [t.id, t.type, t.author])).toEqual([
      ['review-5', 'review', 'sam'],
      ['comment-8', 'comment', 'kim'],
    ])
  })

  it('removes a top-level comment that a reply of this skill names', () => {
    const mark = replyMarker({
      round: 1,
      thread: 'comment-8',
      state: 'answered',
      authors: ['anthropic'],
    })
    const q = queue({
      nodes: [],
      issue: [
        { id: 8, user: { login: 'kim', type: 'User' }, body: 'Does this change the job API?' },
        { id: 9, user: { login: 'ana', type: 'User' }, body: `No.\n\n${mark}` },
      ],
    })
    expect(q.threads).toEqual([])
    expect(q.skipped.answered).toBe(1)
  })
})

describe('fetchQueue with no GraphQL', () => {
  it('makes the threads from the REST comments, with an unknown resolved state and a warning', () => {
    const q = queue({
      comments: [
        restComment(11, 'sam', ASK),
        restComment(13, 'sam', 'Also here.', { path: 'README.md', line: null }),
        restComment(12, 'kim', 'I agree.', { in_reply_to_id: 11 }),
      ],
    })
    expect(q.source).toBe('rest')
    expect(q.threads.map(t => [t.id, t.resolved, t.outdated, t.comments.length])).toEqual([
      ['11', null, false, 2],
      ['13', null, true, 1],
    ])
    expect(q.warnings.join(' ')).toMatch(/GraphQL/)
  })

  it('reads the review format of an earlier version of polish', () => {
    const q = queue({
      comments: [
        restComment(11, 'ana', '**Code review** · Nit\n\nNo test.'),
        restComment(12, 'ana', 'None.\n\nNot fixed: below the level', { in_reply_to_id: 11 }),
        restComment(21, 'ana', '**Simplify** · Important\n\nA copy.'),
        restComment(22, 'ana', 'One function now.\n\nFixed in [`ac445c8`](u)', {
          in_reply_to_id: 21,
        }),
      ],
    })
    expect(q.threads.map(t => [t.id, t.from])).toEqual([['11', 'polish']])
  })

  it('refuses a pull request that gh cannot read', () => {
    const g = github({
      over: c =>
        c.args.includes('repos/acme/widget/pulls/7') ? { code: 1, stderr: 'HTTP 404' } : undefined,
    })
    expect(() => fetchQueue(g.exec, { repo: REPO, pr: 7, from: 'all' })).toThrow(UsageError)
  })
})

describe('fileQueue', () => {
  const file = (data: unknown) => {
    const path = join(mkdtempSync(join(tmpdir(), 'remediate-')), 'comments.json')
    writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data))
    return path
  }

  it('reads the comments of a file as the same queue', () => {
    const q = fileQueue(
      file({
        author: 'ana',
        comments: [
          { id: '1', author: 'sam', path: 'src/a.ts', line: 4, body: ASK },
          { id: '2', author: 'lint', bot: true, body: 'Unused import.' },
          { id: '3', author: 'sam', body: 'Done already.', resolved: true },
          {
            id: '4',
            author: 'sam',
            body: ASK,
            replies: [{ author: 'ana', body: 'It resets now.' }],
          },
        ],
      }),
      'all',
    )
    expect(q.source).toBe('file')
    expect(q.threads.map(t => [t.id, t.type, t.from])).toEqual([
      ['1', 'thread', 'person'],
      ['2', 'comment', 'bot'],
    ])
    expect(q.skipped).toMatchObject({ resolved: 1, answered: 1 })
  })

  it('refuses a file that is not in the format', () => {
    expect(() => fileQueue(file('{'), 'all')).toThrow(UsageError)
    expect(() => fileQueue(file({ comments: [{ id: '1', author: 'sam' }] }), 'all')).toThrow(/body/)
    expect(() =>
      fileQueue(
        file({
          comments: [
            { id: '1', author: 'a', body: 'x' },
            { id: '1', author: 'b', body: 'y' },
          ],
        }),
        'all',
      ),
    ).toThrow(/two times/)
  })
})
