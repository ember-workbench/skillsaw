import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import { appToken, readApp, readKey, type AppDeps } from '../../src/polish/app'
import { diffLines, unquote } from '../../src/polish/diff'
import type { Exec } from '../../src/polish/exec'
import { changedFiles, missingGuides } from '../../src/polish/guides'
import { reviewGuides } from '@skillsaw/analysis'
import { ledgerProblems, newLedger } from '../../src/polish/ledger'
import { postReview } from '../../src/polish/post'
import { readRecord, recordBlocks, type RoundRecord } from '../../src/polish/record'
import { buildPlan } from '../../src/polish/review'
import { roundSection } from '../../src/polish/round-section'
import { DIFF, HEAD, KEY, fakeExec, fakeFetch, fullRecord, record, type Call } from './helpers'
import { ladderRepo, reportPage, seedLadders, treeJson } from './ladder-fixture'
import { ledger } from './stack-fixture'

const temp = () => mkdtempSync(join(tmpdir(), 'polish-edges-'))

describe('the paths of a diff', () => {
  it('decodes each escape of git, and keeps a character that git does not escape', () => {
    expect(unquote('a\\"b\\\\c\\td\\ne')).toBe('a"b\\c\td\ne')
    expect(unquote('\\303\\251')).toBe('é')
    expect(unquote('é\u{1F4A1}\\"')).toBe('é\u{1F4A1}"')
    expect(unquote('\\a\\b\\v\\f\\r')).toBe('\u0007\b\v\f\r')
    expect(unquote('x\\')).toBe('x\u0000')
  })
})

describe('the lines and the guides of a diff', () => {
  it('adds the lines of a file that is there two times, and leaves out a file with no hunk', () => {
    const part = (path: string, hunk: string) => `--- a/${path}\n+++ b/${path}\n${hunk}`
    const text = [
      part('a.ts', '@@ -1 +1 @@\n-x\n+y\n'),
      part('b.ts', ''),
      part('a.ts', '@@ -5,0 +6,2 @@ f\n+p\n+q\n'),
      '+++ /dev/null\n@@ -1 +0,0 @@\n-x\n',
    ].join('')
    expect([...diffLines(text)].map(([f, l]) => [f, [...l]])).toEqual([['a.ts', [1, 6, 7]]])
    expect(diffLines('')).toEqual(new Map())
  })

  it('finds the guides above the changed files, the root first', () => {
    const root = temp()
    for (const dir of ['a/b', 'b', 'c/REVIEW.md']) mkdirSync(join(root, dir), { recursive: true })
    for (const file of ['Review.MD', 'b/REVIEW.md', 'a/REVIEW.md', 'a/b/review.md', 'a/x.md'])
      writeFileSync(join(root, file), 'x')
    const files = ['./a/b/x.ts', 'b/x.ts', 'c/x.ts', 'gone/x.ts']
    const guides = ['Review.MD', 'a/REVIEW.md', 'b/REVIEW.md', 'a/b/review.md']
    expect(reviewGuides(root, files)).toEqual(guides)
    expect(missingGuides(guides, ['./a/REVIEW.md', 'b/REVIEW.md'])).toEqual([
      'Review.MD',
      'a/b/review.md',
    ])
    expect(missingGuides(guides)).toEqual(guides)
    const headers = [
      'diff --git a/x y.ts b/x y.ts',
      'diff --git a/o.ts b/n.ts',
      'diff --git "a/\\303\\251.ts" b/e.ts',
      ' diff --git a/no b/no',
    ]
    expect(changedFiles(headers.join('\n'))).toEqual(['e.ts', 'n.ts', 'o.ts', 'x y.ts', 'é.ts'])
  })
})

describe('the GitHub App', () => {
  const app = { id: 42, slug: 'skillsaw-review' }
  const deps = (over: Partial<AppDeps> = {}): AppDeps => ({
    fetch: fakeFetch().fetch,
    env: {},
    home: temp(),
    now: () => 0,
    ...over,
  })

  it('reads the key from the environment, a file or the home folder', () => {
    const home = temp()
    mkdirSync(join(home, '.config/skillsaw'), { recursive: true })
    const at = (key?: string) => readKey(app, deps({ home, env: { SKILLSAW_APP_KEY: key } }), home)
    expect(at(KEY)).toBe(KEY)
    writeFileSync(join(home, 'k.pem'), KEY)
    expect(at('k.pem')).toBe(KEY)
    expect(at('~/k.pem')).toBe(KEY)
    expect(() => at('none.pem')).toThrow('SKILLSAW_APP_KEY names none.pem, which is not there')
    expect(() => at()).toThrow('cannot find the private key of the GitHub App skillsaw-review')
    expect(() => at('-----BEGIN x')).toThrow('SKILLSAW_APP_KEY is not a PEM private key')
    const own = join(home, '.config/skillsaw/skillsaw-review.pem')
    writeFileSync(own, 'secret words')
    expect(() => at()).toThrow('~/.config/skillsaw/skillsaw-review.pem is not a PEM private key')
    writeFileSync(own, KEY)
    expect(at()).toBe(KEY)
  })

  it('takes the default slug for a slug with no value', () => {
    expect(readApp({ polish: { app: { id: 1, slug: null } } }, {})?.slug).toBe('skillsaw-review')
    expect(readApp({ polish: null }, {})).toBeUndefined()
    expect(() => readApp({ polish: { app: null } }, {})).toThrow('polish.app must be an object')
    expect(() => readApp({ polish: { app: { id: null } } }, {})).toThrow('polish.app.id must be')
  })

  it('fails with the status of GitHub, and never with no token', async () => {
    const at = (url: string, res: Response) => {
      const fetch = fakeFetch(u => (u.endsWith(url) ? res : undefined)).fetch
      return appToken(app, KEY, 'acme/widget', deps({ fetch }))
    }
    await expect(at('/installation', new Response('', { status: 500 }))).rejects.toThrow(
      'GitHub refused the app (HTTP 500)',
    )
    await expect(at('/access_tokens', new Response('', { status: 403 }))).rejects.toThrow(
      'did not give a token to the app (HTTP 403)',
    )
    await expect(at('/access_tokens', new Response('{"token":""}'))).rejects.toThrow('HTTP 200')
  })
})

describe('the ladder commands', () => {
  const run = async (root: string, argv: string[], exec: Exec) => {
    const out: string[] = []
    const err: string[] = []
    const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
    const d = {
      fetch: fakeFetch().fetch,
      env: {},
      home: temp(),
      now: () => Date.parse('2026-12-02T12:00:00'),
    }
    const code = await polishCommand(exec, d).run(['ladder', ...argv], io)
    return { code, out, err }
  }
  /** git on the branch `b` with no remote and no name, and gh with the answer of `pr view`. */
  const machine = (
    view: (c: Call) => { code?: number; stdout?: string; stderr?: string } | undefined,
  ) =>
    fakeExec(c => {
      if (c.args.includes('--show-current')) return { stdout: 'b\n' }
      if (c.cmd === 'git') return { code: 1 }
      if (c.args[1] === 'view' && c.args[0] === 'pr') return view(c)
      return c.args[0] === 'repo' ? { code: 1 } : undefined
    })
  const REPORT = 'https://claude.ai/artifact/x'
  const recordFile = (root: string, over: object = {}) => {
    writeFileSync(join(root, 'r.json'), JSON.stringify({ ...record(), report: REPORT, ...over }))
    return ['--record', 'r.json']
  }

  it('opens a ladder with no pull request, and with an answer that has only a number', async () => {
    const root = await ladderRepo()
    const none = await run(root, ['open'], machine(() => ({ code: 1 })).exec)
    expect(none.out.slice(0, 2)).toEqual([
      'polish/b: no pull request',
      'parent: none: the ladder goes to the Maintenance group',
    ])
    for (const stdout of ['{', '{}', '{"number":"7"}'])
      expect((await run(root, ['open'], machine(() => ({ stdout })).exec)).out[0]).toBe(
        'polish/b: no pull request',
      )
    const seven = machine(() => ({ stdout: '{"number":7,"title":5}' }))
    expect((await run(root, ['open'], seven.exec)).out[0]).toBe('polish/b: #7')
    expect(treeJson(root).artifacts!['polish/b']).toEqual({
      title: 'b',
      branch: 'b',
      pr: 7,
      state: 'open',
      rungs: [],
    })
    expect(seven.calls.find(c => c.args[0] === 'pr')!.args).toEqual([
      'pr',
      'view',
      'b',
      '--json',
      'number,title,body,url',
    ])
    await expect(run(root, ['open', '--pr', '0'], seven.exec)).rejects.toThrow(
      '--pr must be a pull request number',
    )
    const detached = fakeExec(() => ({ code: 1 }))
    await expect(run(root, ['open'], detached.exec)).rejects.toThrow(
      'polish ladder open needs a branch: HEAD is detached',
    )
  })

  it('adds a round with no author name, no round limit and no finding', async () => {
    const root = await ladderRepo()
    const add = await run(
      root,
      [
        'add',
        ...recordFile(root, { rounds: undefined, findings: [] }),
        '--parent',
        'docs/prd/2026-11-03-notebook-export-jobs',
      ],
      machine(() => undefined).exec,
    )
    expect(add.out.slice(0, 3)).toEqual([
      'polish/b: round 2, health 71 → 74',
      'parent: prd/2026-11-03-notebook-export-jobs (from --parent)',
      'findings: 0',
    ])
    const rungs = treeJson(root).artifacts!['polish/b']!.rungs
    expect(rungs[0]).toMatchObject({ author: 'unknown (agent)', date: '2026-12-02', url: REPORT })
    const again = await run(root, ['add', ...recordFile(root)], machine(() => undefined).exec)
    expect(again.out[1]).toBe('parent: prd/2026-11-03-notebook-export-jobs (from --parent)')
    expect(again.out[2]).toBe('findings: 3 (1 fixed, 1 accepted, 1 not-fixed)')
  })

  it('refuses a record with no published report, and a page key with no page', async () => {
    const root = await ladderRepo()
    const add = (over: object) =>
      run(root, ['add', ...recordFile(root, over)], machine(() => undefined).exec)
    for (const report of [undefined, 'https://x.dev', 'docs/quality/x/index.html'])
      await expect(add({ report })).rejects.toThrow(
        'r.json: "report" must be the https://claude.ai/ URL',
      )
    await expect(add({ report: 'quality/none' })).rejects.toThrow(
      'r.json: docs/quality/none: "report" names this folder',
    )
    reportPage(root, 'here')
    expect((await add({ report: 'quality/here' })).code).toBe(0)
  })

  it('writes the state of each open pull request, and names each one that it cannot read', async () => {
    const root = await ladderRepo()
    const at = (pr: number | undefined, state = 'open') => ({
      title: 'T',
      branch: 'x',
      ...(pr ? { pr } : {}),
      state,
      rungs: [],
    })
    await seedLadders(root, {
      'polish/a': at(1),
      'polish/b': at(2),
      'polish/c': at(3),
      'polish/d': at(4),
      'polish/e': at(5),
      'polish/f': at(6),
      'polish/g': at(undefined),
      'polish/h': at(8, 'merged'),
      'polish/i': at(9),
    })
    const answers: Record<string, object> = {
      1: { stdout: '{"state":"OPEN"}' },
      2: { stdout: '{"state":"MERGED","mergedAt":"2026-12-01T10:00:00Z"}' },
      3: { stdout: '{"state":"MERGED","mergedAt":null,"closedAt":"2026-12-03T10:00:00Z"}' },
      4: { stdout: '{"state":"CLOSED","closedAt":null}' },
      5: { stdout: '{"state":"DRAFT"}' },
      6: { code: 1, stderr: ' not found\n' },
      9: { stdout: 'x' },
    }
    const m = machine(c => answers[c.args[2]!])
    const r = await run(root, ['sync', '--repo', 'o/r'], m.exec)
    expect(r.code).toBe(1)
    expect(r.out.slice(0, 4)).toEqual([
      '#1 open',
      '#2 merged 2026-12-01',
      '#3 merged 2026-12-03',
      '#4 closed',
    ])
    expect(r.err).toEqual([
      '#5: cannot read the pull request: no state in the answer',
      '#6: cannot read the pull request: not found',
      '#9: cannot read the pull request: no state in the answer',
    ])
    expect(m.calls.find(c => c.args[2] === '1')!.args).toEqual([
      'pr',
      'view',
      '1',
      '--json',
      'state,mergedAt,closedAt',
      '--repo',
      'o/r',
    ])
    const { artifacts } = treeJson(root)
    expect(Object.values(artifacts!).map(l => [l.state, l.closed])).toEqual([
      ['open', undefined],
      ['merged', '2026-12-01'],
      ['merged', '2026-12-03'],
      ['closed', undefined],
      ['open', undefined],
      ['open', undefined],
      ['open', undefined],
      ['merged', undefined],
      ['open', undefined],
    ])
    const empty = await ladderRepo()
    expect((await run(empty, ['sync'], m.exec)).code).toBe(0)
    const noGh: Exec = (cmd, args) => (cmd === 'gh' ? null : m.exec(cmd, args))
    expect((await run(empty, ['sync'], noGh)).err[0]).toContain('gh is not available')
  })
})

describe('the ledger, field by field', () => {
  type Raw = Record<string, any>
  const problems = (change: (l: Raw) => void) => {
    const l = JSON.parse(JSON.stringify(ledger())) as Raw
    change(l)
    return ledgerProblems(l)
  }
  it.each<[string, (l: Raw) => void, string]>([
    ['trunk', l => (l.trunk = ''), '"trunk" is necessary'],
    ['round', l => (l.round = -1), '"round" must be a number, 0 or more'],
    ['rounds', l => (l.rounds = 0), '"rounds" must be a number, 1 or more'],
    ['branches', l => (l.branches = []), '"branches" must be a list of one branch or more'],
    ['a branch', l => (l.branches[0] = 5), 'branches 1: "branch" is necessary'],
    [
      'pr',
      l => (l.branches[0].pr = 0),
      'branches 1 (orders-model): "pr" must be a pull request number',
    ],
    ['waves', l => (l.waves = {}), '"waves" must be a list'],
    [
      'a wave',
      l => (l.waves[0].start = { a: 'x' }),
      'waves 1: must be {"round", "start"}, with a full SHA for each branch',
    ],
    [
      'a wave with no round',
      l => delete l.waves[0].round,
      'waves 1: must be {"round", "start"}, with a full SHA for each branch',
    ],
    ['contracts', l => (l.contracts = 5), '"contracts" must be a list'],
    ['an id', l => (l.contracts[0].id = 'X-1'), 'contracts 1: "id" must have the form C-1'],
    ['an entry', l => (l.messages[0] = null), 'messages 1: "id" must have the form M-1'],
    [
      'an id two times',
      l => l.contracts.push(l.contracts[0]),
      'contracts C-1: the ID is there two times',
    ],
    [
      'no user',
      l => (l.contracts[0].users = []),
      'contracts C-1: "users" must name one branch or more',
    ],
    [
      'where',
      l => (l.contracts[0].where = '/x'),
      'contracts C-1: "where" must be a path inside the repo',
    ],
    [
      'changed',
      l => (l.contracts[0].changed = [0]),
      'contracts C-1: "changed" must be a list of rounds',
    ],
    ['note', l => (l.contracts[0].note = 5), 'contracts C-1: "note" must be a text'],
  ])('finds a bad %s', (_, change, want) => {
    expect(problems(change)).toContain(want)
  })

  it('keeps a stack with no pull request, and a message whose contract has no list of users', () => {
    expect(newLedger([{ number: undefined, head: 'a', base: 'main' }], 3)).toMatchObject({
      rounds: 3,
      branches: [{ branch: 'a', base: 'main' }],
    })
    const message = {
      id: 'M-9',
      round: 1,
      type: 'contract-change',
      from: 'orders-model',
      to: ['orders-api'],
      text: 'Changed.',
      contract: 'C-1',
      state: 'open',
    }
    const found = problems(l => {
      l.contracts[0].users = 5
      l.messages = [message]
    })
    expect(found).toEqual(['contracts C-1: "users" must name one branch or more'])
    expect(
      problems(l => (l.messages = [{ ...message, to: l.contracts[0].users, decision: 'D-99' }])),
    ).toContain('messages M-9: "decision" D-99 is not in the decisions')
    const closed = problems(
      l => (l.messages = [{ ...message, to: l.contracts[0].users, state: 'closed' }]),
    )
    expect(closed).toEqual(['messages M-9: a closed contract change needs an approved decision'])
  })
})

describe('the post of a review', () => {
  const API = 'repos/acme/widget/pulls/7'
  /** A fake GitHub that refuses the reviews that `refuse` names. */
  const post = (
    refuse: (comments: { path: string }[], body: string) => boolean,
    comments: object[] = [{ id: 1 }],
  ) => {
    const deleted: string[] = []
    const g = fakeExec(c => {
      const [path] = c.args.filter(a => a.startsWith('repos/'))
      if (path === API) return { stdout: HEAD }
      if (path?.includes('/comments?')) return { stdout: JSON.stringify(comments) }
      if (c.args.includes('DELETE')) deleted.push(path!)
      if (path !== `${API}/reviews`) return undefined
      const input = c.input as { comments: { path: string }[]; body: string }
      if (refuse(input.comments, input.body))
        return { code: 1, stdout: '{"message":"Bad line"}', stderr: 'gh: (HTTP 422)' }
      return { stdout: '{"id":9,"html_url":"https://g.dev/9"}' }
    })
    const out: string[] = []
    const input = {
      record: record() as RoundRecord,
      lines: diffLines(DIFF),
      repo: 'acme/widget',
      pr: 7,
      exec: g.exec,
      out: (l: string) => out.push(l),
    }
    return { run: () => postReview(input), out, deleted, calls: g.calls }
  }

  it('moves only the refused comment to the body, then each comment, then fails', () => {
    const one = post(c => c.some(x => x.path === 'src/jobs/queue.ts'))
    expect(one.run()).toBe('https://g.dev/9')
    expect(one.out[0]).toBe(
      'GitHub refused 1 inline comment: src/jobs/queue.ts:12. It is in the body only.',
    )
    expect(one.deleted).toEqual([`${API}/reviews/9`])
    expect(one.calls.filter(c => c.args.some(a => a.endsWith('/replies')))).toHaveLength(1)
    const two = post(
      (c, body) =>
        c.length > 1 || (c.length > 0 && body !== 'probe') || c.some(x => x.path.includes('retry')),
    )
    two.run()
    expect(two.out[0]).toBe(
      'GitHub refused 2 inline comments: src/jobs/retry.ts:42, src/jobs/queue.ts:12. They are in the body only.',
    )
    expect(() => post(() => true).run()).toThrow('GitHub refused the review: Bad line')
    // Each comment alone is good: then the next try has each finding in the body only.
    const none = post((c, body) => c.length > 1 && body !== 'probe')
    none.run()
    expect(none.out[0]).toContain('GitHub refused 2 inline comments')
    expect(() => post((_, body) => body !== 'probe').run()).toThrow(
      'GitHub refused the review: Bad line',
    )
  })

  it('gives gh the method, the filter and the body of each call', () => {
    const ok = post(() => false)
    ok.run()
    const args = ok.calls.map(c => c.args.join(' '))
    expect(args).toEqual([
      `api ${API} --jq .head.sha`,
      `api -X POST ${API}/reviews --input -`,
      `api ${API}/reviews/9/comments?per_page=100`,
      `api -X POST ${API}/comments/1/replies --input -`,
    ])
    expect(ok.calls.map(c => c.input === undefined)).toEqual([true, false, true, false])
  })

  it('posts no reply for a comment that GitHub does not list, and tells when gh is absent', () => {
    const few = post(() => false, [])
    few.run()
    expect(few.calls.some(c => c.args.some(a => a.endsWith('/replies')))).toBe(false)
    const input = {
      record: record() as RoundRecord,
      lines: new Map(),
      repo: 'a/b',
      pr: 1,
      out: () => {},
    }
    expect(() => postReview({ ...input, exec: () => null })).toThrow('gh is not installed')
    const failed = fakeExec(() => ({ code: 1, stdout: '{}', stderr: ' no net ' }))
    expect(() => postReview({ ...input, exec: failed.exec })).toThrow(
      'gh api GET repos/a/b/pulls/1 failed: no net',
    )
    const text = fakeExec(() => ({ code: 1, stdout: 'x', stderr: 'words' }))
    expect(() => postReview({ ...input, exec: text.exec })).toThrow('failed: words')
  })
})

describe('the round record', () => {
  const read = (value: unknown) => {
    const path = join(temp(), 'r.json')
    writeFileSync(path, JSON.stringify(value))
    return readRecord(path)
  }

  it('keeps each optional field, and gives no key for one that is absent', () => {
    const full = {
      ...fullRecord(),
      guides: ['./a//REVIEW.md'],
      reviewer: 'openai/gpt',
      authors: ['anthropic'],
      extra: 1,
    }
    const { extra, ...want } = { ...full, guides: ['a/REVIEW.md'] }
    expect(read(full)).toEqual(want)
    const { rounds, score, gates, ...small } = record()
    expect(Object.keys(read(small))).toEqual([
      'round',
      'level',
      'commit',
      'head',
      'gates',
      'findings',
    ])
    expect([rounds, score, gates, extra].length).toBe(4)
  })

  it.each([
    [[], 'cannot read the round record file'],
    [{ score: 5 }, '"score" must be {"before", "after"}'],
    [{ score: { before: 'x', after: 1 } }, '"score" must be'],
    [{ score: { before: 1 } }, '"score" must be'],
    [{ stop: '' }, '"stop" must be a line of text'],
    [{ reviewer: 5 }, '"reviewer" must be <lab>'],
    [{ gates: [{ command: 'x' }] }, 'gates 1 needs "command" and "result"'],
    [{ gates: [null] }, 'gates 1 needs "command" and "result"'],
    [{ findings: [null] }, 'finding 1 (no file): must be an object'],
    [{ findings: ['x'] }, 'finding 1 (no file): must be an object'],
    [{ findings: [{ ...record().findings[0], anchor: {} }] }, '"anchor" must have'],
    [{ findings: [{ ...record().findings[0], anchor: { symbol: 5 } }] }, '"anchor" must have'],
    [{ findings: [{ ...record().findings[0], anchor: { snippet: '' } }] }, '"anchor" must have'],
  ])('refuses %j', (over, message) => {
    expect(() => read(Array.isArray(over) ? over : { ...record(), ...over })).toThrow(message)
  })

  it('gives each text that people read to the STE check', () => {
    const names = (r: object) =>
      new Set(recordBlocks(r as RoundRecord).map(b => JSON.stringify(b).slice(0, 60)))
    expect(names(fullRecord()).size).toBeGreaterThan(names(record()).size + 6)
  })
})

describe('the texts of a round', () => {
  const ctx = (facts = {}) => ({ repo: 'o/r', lines: diffLines(DIFF), facts })
  const body = (r: object, facts = {}) => buildPlan(r as RoundRecord, ctx(facts)).review.body
  const row = (r: object, facts = {}) =>
    body(r, facts)
      .split('\n')
      .find(l => l.startsWith('| ') && !l.startsWith('| Status'))

  it('writes the header table for each kind of score, base and report', () => {
    const r = record()
    const at = (over: object, facts = {}) => row({ ...r, ...over }, facts)
    expect(at({})).toBe(
      '| ▲ UP · 74 | 71 → 74 | [`3f9c2ab`](https://github.com/o/r/commit/3f9c2ab) | Not known | Not known | None |',
    )
    expect(at({ score: undefined, commit: null, report: 'docs/x' })).toBe(
      '| Not measured | Not measured | None: the round changed nothing | Not known | Not known | `docs/x` |',
    )
    expect(at({ score: { before: null, after: 7 } })).toContain('| New code · 7 | 7 |')
    expect(at({ score: { before: 9, after: 7 } })).toContain('| ▼ DOWN · 7 | 9 → 7 |')
    expect(at({ score: { before: 7, after: 7 } })).toContain('| No change · 7 | 7 → 7 |')
    const sha = 'abcdef1234567890'
    expect(at({}, { date: '2026-12-01', base: { ref: 'main', sha: 'aaaaaaa' } })).toContain(
      '| `main` at `aaaaaaa` | 2026-12-01 |',
    )
    expect(at({}, { base: { ref: 'main' } })).toContain('| `main` |')
    expect(at({}, { base: { ref: sha } })).toContain('| `abcdef123` |')
    expect(at({}, { base: { ref: sha, sha: 'bbbbbbb' } })).toContain('| `bbbbbbb` |')
    expect(at({ report: 'https://x.dev' })).toContain('| [Round 2](https://x.dev) |')
    const key = { report: 'quality/x' }
    expect(at(key)).toContain('| `quality/x` |')
    expect(at(key, { report: { path: 'docs/quality/x' } })).toContain('| `docs/quality/x` |')
    expect(at(key, { report: { path: 'p', url: 'https://k.dev' } })).toContain(
      '| [Round 2](https://k.dev) |',
    )
    expect(body({ ...r, ...key })).toContain('\n\nThe quality report: `quality/x`\n\n')
  })

  it('writes the health, the loop and the results of the passes', () => {
    const r = record()
    const health = (over: object) =>
      body({ ...r, ...over })
        .split('#### Health\n\n')[1]!
        .split('\n\n')[0]
    expect(health({})).toBe('**71 → 74** (▲ UP, +3). The loop continues: round 3 of 5.')
    expect(health({ rounds: 2 })).toBe('**71 → 74** (▲ UP, +3).')
    expect(health({ rounds: undefined })).toBe('**71 → 74** (▲ UP, +3).')
    expect(health({ stop: 'Stopped.', score: undefined })).toBe('Not measured. Stopped.')
    expect(health({ score: { before: null, after: 7 } })).toContain('**7** (New code).')
  })

  it('writes the findings that are not in the table, and the line of the inline comments', () => {
    const [f] = record().findings
    const many = (n: number, over: object = {}) => ({
      ...record(),
      findings: Array.from({ length: n }, () => ({ ...f, line: undefined, ...over })),
    })
    const tail = (r: object) => body(r).split('#### Findings of the round\n\n')[1]!.split('\n\n')
    expect(tail(many(21))[1]).toBe('1 more finding is not in the table: 1 Important.')
    expect(tail({ ...many(22), report: 'x' })[1]).toBe(
      '2 more findings are not in the table: 2 Important. Each one is in the quality report.',
    )
    expect(tail(many(20))[1]).toMatch(/^<details>/)
    expect(tail(many(0))[0]).toBe('The four passes found nothing.')
    expect(body({ ...record(), findings: [f] })).toContain(
      '💬 1 finding is an inline comment on its line.',
    )
    expect(body(record())).toContain('💬 2 findings are inline comments on their lines.')
    expect(tail(many(1))[0]).toContain('| `src/jobs/retry.ts`'.replace('| `', '[`'))
    expect(tail(many(1, { id: 'CQ-CC', sha: undefined }))[0]).toContain('`CQ-CC` The retry count')
    expect(tail(many(1, { state: 'not-fixed', severity: 'Nit', reason: 'a|b' }))[0]).toContain(
      '⏸️ Not fixed: a\\|b · 🛠️ level high |',
    )
    const quiet = buildPlan(record() as RoundRecord, { lines: new Map() }).review.body
    expect(quiet).toContain('| `src/jobs/retry.ts:42` |')
  })

  it('writes the details, the verify result and the history of the branch', () => {
    const { verify, ...rest } = fullRecord()
    expect(body(fullRecord())).toContain(
      '<summary>Notes (1) · Review guides (2) · Gates (2) · Verify: corrected</summary>',
    )
    const confirmed = { ...rest, verify: { by: verify.by, result: 'confirmed' } }
    expect(body(confirmed)).toContain(
      'a read-only subagent confirmed each fix, reason and remediation.\n\n',
    )
    expect(body({ ...record(), gates: [] })).not.toContain('<details>')
    const place = {
      crumbs: [{ label: 'KB', href: 'https://k.dev' }, { label: 'Round 2' }],
      earlier: [
        { round: 1, health: [1, 2], url: 'https://r.dev' },
        { round: 0, health: [null, null], url: '' },
      ],
      kb: { label: 'Knowledge base' },
    }
    const text = body({ ...record(), score: undefined }, { place })
    expect(text).toContain('<sub>[KB](https://k.dev) › Round 2</sub>')
    expect(text).toContain(
      '[Round 1 · 2 ▲](https://r.dev) → Round 0 → **Round 2** · Knowledge base',
    )
  })

  it('writes the section of the quality report, with only the parts that are there', () => {
    expect(roundSection(undefined)).toBe('')
    const [f] = record().findings
    const bare = roundSection({ ...record(), gates: [], findings: [] } as unknown as RoundRecord)
    expect(bare).toContain('<p>The four passes found nothing.</p>')
    expect(bare).toContain('<p>0 findings in the round.</p>')
    for (const title of ['Notes', 'Review guides', 'Gates', 'Verify'])
      expect(bare).not.toContain(`<h3>${title}</h3>`)
    const one = roundSection({
      ...fullRecord(),
      findings: [{ ...f, line: undefined, id: 'CQ-CC', remediation: 'None.' }],
    } as unknown as RoundRecord)
    expect(one).toContain('<p>1 finding in the round.</p>')
    expect(one).toContain('<td><code>src/jobs/retry.ts</code></td><td>CQ-CC: The retry count')
    expect(one).toContain('<td></td><td>Fixed in 3f9c2ab</td>')
    const parts = [...one.matchAll(/<h3>(.*?)<\/h3>/g)].map(m => m[1])
    expect(parts).toEqual([
      'Passes',
      'Findings of the round',
      'Notes',
      'Review guides',
      'Gates',
      'Verify',
    ])
    expect(one).toContain(
      '<li>The loop stopped after round 2: the next round has nothing to fix.</li>',
    )
    const stopped = { ...record(), stop: 'Stopped.' } as unknown as RoundRecord
    expect(roundSection(stopped)).toContain('<h3>Notes</h3>\n<ul><li>Stopped.</li></ul>')
  })
})
