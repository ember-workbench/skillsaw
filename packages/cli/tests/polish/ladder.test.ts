import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import type { AppDeps } from '../../src/polish/app'
import type { Exec } from '../../src/polish/exec'
import { fakeExec, fakeFetch, record, type Call } from './helpers'
import {
  PRD,
  PRD_DIR,
  TICKET,
  cli,
  ladderRepo,
  reportPage,
  seedLadders,
  treeJson,
} from './ladder-fixture'

const REPORT = 'https://claude.ai/artifact/0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRS'
const BRANCH = 'wi-3-export-dialog'
const PR_URL = 'https://github.com/fernbook/notebooks/pull/219'

const deps = (now = '2026-12-02T12:00:00'): AppDeps => ({
  fetch: fakeFetch().fetch,
  env: {},
  home: mkdtempSync(join(tmpdir(), 'polish-home-')),
  now: () => Date.parse(now),
})

/** git of a repo on BRANCH with a GitHub remote, and gh with pull request 219 and its body. */
const git = (
  body: string,
  over: (c: Call) => ReturnType<Parameters<typeof fakeExec>[0]> = () => undefined,
) =>
  fakeExec(c => {
    const o = over(c)
    if (o) return o
    if (c.cmd === 'git' && c.args.includes('--show-current')) return { stdout: `${BRANCH}\n` }
    if (c.cmd === 'git' && c.args.includes('user.name')) return { stdout: 'Dana Okafor\n' }
    if (c.cmd === 'git' && c.args.includes('get-url'))
      return { stdout: 'git@github.com:fernbook/notebooks.git\n' }
    if (c.cmd === 'gh' && c.args[0] === 'pr' && c.args[1] === 'view')
      return {
        stdout: JSON.stringify({
          number: 219,
          title: 'Export dialog with progress',
          body,
          url: PR_URL,
        }),
      }
    return undefined
  })

/** No gh on the machine: each gh call gives null. */
const noGh =
  (exec: Exec): Exec =>
  (cmd, args, input, env) =>
    cmd === 'gh' ? null : exec(cmd, args, input, env)

function writeRecord(root: string, over: Record<string, unknown> = {}, name = 'round.json') {
  writeFileSync(join(root, name), JSON.stringify({ ...record(), report: REPORT, ...over }))
  return name
}

async function run(root: string, argv: string[], exec: Exec, d = deps()) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await polishCommand(exec, d).run(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const LINK = `Builds [WI-3](${PRD_DIR}/index.html#WI-3).`

describe('polish ladder open', () => {
  it('records the pull request with no round, under the work item of the PR body', async () => {
    const root = await ladderRepo()
    const r = await run(root, ['ladder', 'open'], git(LINK).exec)
    expect(r.code).toBe(0)
    expect(r.out.split('\n').slice(0, 2)).toEqual([
      'polish/wi-3-export-dialog: #219',
      `parent: ${PRD}#WI-3 (from the PR body of #219)`,
    ])
    expect(treeJson(root).artifacts!['polish/wi-3-export-dialog']).toMatchObject({
      pr: 219,
      state: 'open',
      parent: `${PRD}#WI-3`,
      rungs: [],
    })
    expect(await cli(root, 'tree', 'check')).toBe(0)
    expect(await cli(root, 'publish', 'tree')).toBe(0)
  })

  it('is the ladder that the first round goes on, and it keeps the rounds that are there', async () => {
    const root = await ladderRepo()
    await run(root, ['ladder', 'open'], git(LINK).exec)
    const add = ['ladder', 'add', '--record', writeRecord(root)]
    expect((await run(root, add, git('').exec)).out).toContain(`parent: ${PRD}#WI-3`)
    await run(root, ['ladder', 'open'], git(LINK).exec)
    expect(treeJson(root).artifacts!['polish/wi-3-export-dialog']!.rungs).toHaveLength(1)
  })

  it('opens the ladder again for a new pull request on the branch of a closed one', async () => {
    const root = await ladderRepo()
    const key = 'polish/wi-3-export-dialog'
    const old = { title: 'Old', branch: BRANCH, pr: 200, state: 'closed', closed: '2026-11-30' }
    await seedLadders(root, { [key]: { ...old, parent: `${PRD}#WI-3`, rungs: [] } })
    await run(root, ['ladder', 'open'], git(LINK).exec)
    const ladder = treeJson(root).artifacts![key]!
    expect(ladder).toMatchObject({ pr: 219, state: 'open', parent: `${PRD}#WI-3` })
    expect(ladder).not.toHaveProperty('closed')
  })

  it('gives a new pull request no link and no title of the old one', async () => {
    const root = await ladderRepo()
    const key = 'polish/wi-3-export-dialog'
    const old = { title: 'Old', branch: BRANCH, pr: 200, prUrl: PR_URL, state: 'closed' }
    await seedLadders(root, { [key]: { ...old, parent: `${PRD}#WI-3`, rungs: [] } })
    await run(root, ['ladder', 'open', '--pr', '219'], noGh(git(LINK).exec))
    const ladder = treeJson(root).artifacts![key]!
    expect(ladder).toMatchObject({ pr: 219, title: BRANCH, state: 'open' })
    expect(ladder).not.toHaveProperty('prUrl')
  })

  it('names the idea page, because its row of steps changes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-ladder-idea-'))
    const meta = ['--title', 'Export', '--owner', 'Ann']
    await cli(root, 'idea', 'new', 'export', ...meta, '--date', '2026-11-02')
    const idea = 'docs/ideas/2026-11-02-export'
    const prd = 'docs/prd/2026-11-03-export'
    await cli(root, 'prd', 'new', 'export', ...meta, '--idea', idea, '--date', '2026-11-03')
    const open = ['ladder', 'open', '--parent', `${prd}#WI-1`]
    const r = await run(root, open, git('').exec)
    expect(r.out.split('\n').slice(2)).toEqual([
      'docs/tree.json: written',
      'docs/index.html: built',
      `${idea}/index.html: built`,
    ])
    // The second run changes nothing, so it names no page.
    expect((await run(root, open, git('').exec)).out).not.toContain(idea)
  })

  it('records each pull request of a stack in one write', async () => {
    const root = await ladderRepo()
    const list = [
      { number: 219, headRefName: BRANCH, baseRefName: 'main' },
      { number: 220, headRefName: 'wi-5-clean-up', baseRefName: BRANCH },
    ]
    const bodies: Record<string, string> = { 219: 'WI-3', 220: 'WI-5' }
    const { exec } = git('', c => {
      if (c.cmd !== 'gh') return undefined
      if (c.args[0] === 'stack') return { code: 1 }
      if (c.args[1] === 'list') return { stdout: JSON.stringify(list) }
      const wi = bodies[c.args[2]!]
      const body = `Builds [${wi}](${PRD_DIR}/index.html#${wi}).`
      return { stdout: JSON.stringify({ number: Number(c.args[2]), title: wi, body, url: '' }) }
    })
    const r = await run(root, ['ladder', 'open', '--stack'], exec)
    expect(r.out.split('\n').filter(l => l.startsWith('polish/'))).toEqual([
      'polish/wi-3-export-dialog: #219',
      'polish/wi-5-clean-up: #220',
    ])
    expect(r.out.match(/tree\.json: written/g)).toHaveLength(1)
    expect(treeJson(root).artifacts).toMatchObject({
      'polish/wi-3-export-dialog': { pr: 219, parent: `${PRD}#WI-3` },
      'polish/wi-5-clean-up': { pr: 220, parent: `${PRD}#WI-5` },
    })
  })

  it('refuses the facts of one pull request with --stack', async () => {
    const root = await ladderRepo()
    for (const one of [
      ['--pr', '219'],
      ['--parent', PRD_DIR],
    ])
      await expect(
        run(root, ['ladder', 'open', '--stack', ...one], git(LINK).exec),
      ).rejects.toThrow(/is for one pull request/)
  })

  it('needs a branch', async () => {
    const root = await ladderRepo()
    const detached = git(LINK, c =>
      c.args.includes('--show-current') ? { stdout: '' } : undefined,
    )
    await expect(run(root, ['ladder', 'open'], detached.exec)).rejects.toThrow(
      'polish ladder open needs a branch',
    )
  })
})

describe('polish ladder add', () => {
  it('records the round as a rung of the ladder of the branch, under the work item of the PR body (FR-1, FR-3)', async () => {
    const root = await ladderRepo()
    const r = await run(root, ['ladder', 'add', '--record', writeRecord(root)], git(LINK).exec)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toEqual([
      'polish/wi-3-export-dialog: round 2 of 5, health 71 → 74',
      `parent: ${PRD}#WI-3 (from the PR body of #219)`,
      'findings: 3 (1 fixed, 1 accepted, 1 not-fixed)',
      'docs/tree.json: written',
      'docs/index.html: built',
    ])
    expect(treeJson(root).artifacts).toEqual({
      'polish/wi-3-export-dialog': {
        title: 'Export dialog with progress',
        branch: BRANCH,
        pr: 219,
        prUrl: PR_URL,
        state: 'open',
        parent: `${PRD}#WI-3`,
        parentFrom: 'pr-body',
        rungs: [
          {
            round: 2,
            rounds: 5,
            date: '2026-12-02',
            author: 'Dana Okafor (agent)',
            url: REPORT,
            head: '3f9c2ab',
            health: [71, 74],
            open: { Nit: 1 },
            findings: [
              {
                pass: 'Code review',
                severity: 'Important',
                file: 'src/jobs/retry.ts',
                line: 42,
                state: 'fixed',
                finding: 'The retry count does not go back to zero after a success.',
              },
              {
                pass: 'Code quality',
                severity: 'Important',
                id: 'CQ-CC',
                file: 'src/jobs/queue.ts',
                line: 12,
                state: 'accepted',
                finding: '`nextJob` breaks CQ-CC (14).',
              },
              {
                pass: 'Code quality',
                severity: 'Nit',
                file: 'src/jobs/old.ts',
                line: 3,
                state: 'not-fixed',
                finding: 'The docstring style is not the style of the package.',
              },
            ],
          },
        ],
      },
    })
    // The other keys of tree.json stay.
    expect(treeJson(root).groups).toEqual([{ id: 'notebooks', title: 'Notebooks' }])
  })

  it('copies the findings of the record into the rung, and prints their count (FR-1)', async () => {
    const root = await ladderRepo()
    const g = git(LINK)
    const none = await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root, { round: 1, findings: [] })],
      g.exec,
    )
    expect(none.out.split('\n')).toContain('findings: 0')
    const two = record().findings.map(f => ({ ...f, state: 'fixed' }))
    const r = await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root, { findings: two.slice(0, 2) })],
      g.exec,
    )
    expect(r.out.split('\n')).toContain('findings: 2 (2 fixed)')
    const rungs = treeJson(root).artifacts!['polish/wi-3-export-dialog']!.rungs
    expect(rungs.map(x => (x.findings as unknown[]).length)).toEqual([0, 2])
  })

  it('gives the rung of round 2 one item with pass, severity, file, state and finding for each of 3 findings (FR-1)', async () => {
    const root = await ladderRepo()
    const name = writeRecord(root, {}, 'round-2.record.json')
    expect(record().findings).toHaveLength(3)
    const r = await run(root, ['ladder', 'add', '--record', name], git(LINK).exec)
    expect(r.code).toBe(0)
    const rung = treeJson(root).artifacts!['polish/wi-3-export-dialog']!.rungs.find(
      x => x.round === 2,
    )!
    const items = rung.findings as Record<string, unknown>[]
    expect(items).toHaveLength(3)
    for (const item of items)
      for (const key of ['pass', 'severity', 'file', 'state', 'finding'])
        expect(typeof item[key], key).toBe('string')
  })

  it('grows the rung by 10 KB or less for a round with 20 findings of 600 characters (NFR-4)', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...record().findings[0]!,
      id: 'CQ-CC',
      file: `src/jobs/a-long-folder-name/file-${i}.ts`,
      line: 1000 + i,
      finding: 'x'.repeat(600),
    }))
    const size = async (findings: unknown[]) => {
      const root = await ladderRepo()
      const name = writeRecord(root, { findings })
      expect((await run(root, ['ladder', 'add', '--record', name], git(LINK).exec)).code).toBe(0)
      return Buffer.byteLength(readFileSync(join(root, 'docs/tree.json'), 'utf8'))
    }
    expect((await size(many)) - (await size([]))).toBeLessThanOrEqual(10 * 1024)
  })

  it('writes one rung for a round that runs again, with the values of the new record', async () => {
    const root = await ladderRepo()
    const g = git(LINK)
    await run(root, ['ladder', 'add', '--record', writeRecord(root)], g.exec)
    await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root, { score: { before: 71, after: 76 } })],
      g.exec,
    )
    const rungs = treeJson(root).artifacts!['polish/wi-3-export-dialog']!.rungs
    expect(rungs.map(x => [x.round, x.health])).toEqual([[2, [71, 76]]])
  })

  it('keeps the parent of the ladder at a later round, and takes a new one only from --parent', async () => {
    const root = await ladderRepo()
    await run(root, ['ladder', 'add', '--record', writeRecord(root, { round: 1 })], git(LINK).exec)
    const later = git('No links now.')
    const r = await run(root, ['ladder', 'add', '--record', writeRecord(root)], later.exec)
    expect(r.out).toContain(`parent: ${PRD}#WI-3 (from the PR body of #219)`)
    const moved = await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root, { round: 3 }), '--parent', `${PRD_DIR}#WI-2`],
      later.exec,
    )
    expect(moved.out).toContain(`parent: ${PRD}#WI-2 (from --parent)`)
    const l = treeJson(root).artifacts!['polish/wi-3-export-dialog']!
    expect([l.parent, l.parentFrom, l.rungs.length]).toEqual([`${PRD}#WI-2`, 'flag', 3])
  })

  it('takes the work item of the ticket when the body links no page', async () => {
    const root = await ladderRepo()
    const r = await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root)],
      git(`Closes ${TICKET}`).exec,
    )
    expect(r.out).toContain(`parent: ${PRD}#WI-4 (from the ticket of #219)`)
    expect(treeJson(root).artifacts!['polish/wi-3-export-dialog']!.parentFrom).toBe('ticket')
  })

  it('refuses a work item that is not on the PRD, names its work items and writes nothing', async () => {
    const root = await ladderRepo()
    const before = readFileSync(join(root, 'docs/tree.json'), 'utf8')
    const g = git(LINK)
    await expect(
      run(
        root,
        ['ladder', 'add', '--record', writeRecord(root), '--parent', `${PRD_DIR}#WI-9`],
        g.exec,
      ),
    ).rejects.toThrow(`WI-9 is not a work item of ${PRD}: it has WI-1 to WI-5`)
    expect(readFileSync(join(root, 'docs/tree.json'), 'utf8')).toBe(before)
    expect(g.calls.filter(c => c.cmd === 'gh')).toEqual([])
  })

  it('records a round with the page key of its report in the quality folder (report=repo)', async () => {
    const root = await ladderRepo()
    const key = reportPage(root, '2026-12-02-wi-3-export-dialog')
    const r = await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root, { report: key })],
      git(LINK).exec,
    )
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toEqual([
      'polish/wi-3-export-dialog: round 2 of 5, health 71 → 74',
      `parent: ${PRD}#WI-3 (from the PR body of #219)`,
      'findings: 3 (1 fixed, 1 accepted, 1 not-fixed)',
      'docs/tree.json: written',
      'docs/index.html: built',
      'docs/quality/2026-12-02-wi-3-export-dialog/index.html: built',
    ])
    const l = treeJson(root).artifacts!['polish/wi-3-export-dialog']!
    expect([l.parent, l.parentFrom]).toEqual([`${PRD}#WI-3`, 'pr-body'])
    expect(l.rungs).toEqual([
      {
        round: 2,
        rounds: 5,
        date: '2026-12-02',
        author: 'Dana Okafor (agent)',
        url: key,
        head: '3f9c2ab',
        health: [71, 74],
        open: { Nit: 1 },
        findings: [
          {
            pass: 'Code review',
            severity: 'Important',
            file: 'src/jobs/retry.ts',
            line: 42,
            state: 'fixed',
            finding: 'The retry count does not go back to zero after a success.',
          },
          {
            pass: 'Code quality',
            severity: 'Important',
            id: 'CQ-CC',
            file: 'src/jobs/queue.ts',
            line: 12,
            state: 'accepted',
            finding: '`nextJob` breaks CQ-CC (14).',
          },
          {
            pass: 'Code quality',
            severity: 'Nit',
            file: 'src/jobs/old.ts',
            line: 3,
            state: 'not-fixed',
            finding: 'The docstring style is not the style of the package.',
          },
        ],
      },
    ])
  })

  it('refuses a page key whose folder has no report page, names the folder and writes nothing', async () => {
    const root = await ladderRepo()
    const before = readFileSync(join(root, 'docs/tree.json'), 'utf8')
    await expect(
      run(
        root,
        ['ladder', 'add', '--record', writeRecord(root, { report: 'quality/2026-12-09-none' })],
        git(LINK).exec,
      ),
    ).rejects.toThrow(
      'docs/quality/2026-12-09-none: "report" names this folder, and it has no report page',
    )
    expect(readFileSync(join(root, 'docs/tree.json'), 'utf8')).toBe(before)
  })

  it('refuses a record with no https claude.ai report link, names the field and writes nothing', async () => {
    const root = await ladderRepo()
    const before = readFileSync(join(root, 'docs/tree.json'), 'utf8')
    for (const report of [undefined, 'docs/quality/2026-12-02-x/index.html', 'http://claude.ai/a'])
      await expect(
        run(root, ['ladder', 'add', '--record', writeRecord(root, { report })], git(LINK).exec),
      ).rejects.toThrow(/"report" must be the https:\/\/claude\.ai\/ URL/)
    expect(readFileSync(join(root, 'docs/tree.json'), 'utf8')).toBe(before)
  })

  it('uses only --parent with no gh: the title is the branch, and with no flag there is no parent', async () => {
    const root = await ladderRepo()
    const r = await run(
      root,
      ['ladder', 'add', '--record', writeRecord(root)],
      noGh(git(LINK).exec),
    )
    expect(r.out).toContain('parent: none: the ladder goes to the Maintenance group')
    expect(treeJson(root).artifacts!['polish/wi-3-export-dialog']).toMatchObject({
      title: BRANCH,
      state: 'open',
    })
    expect(treeJson(root).artifacts!['polish/wi-3-export-dialog']).not.toHaveProperty('parent')
    const given = await run(
      root,
      [
        'ladder',
        'add',
        '--record',
        writeRecord(root, { round: 3 }),
        '--pr',
        '219',
        '--parent',
        `${PRD_DIR}#WI-3`,
      ],
      noGh(git(LINK).exec),
    )
    expect(given.code).toBe(0)
    expect(treeJson(root).artifacts!['polish/wi-3-export-dialog']).toMatchObject({
      pr: 219,
      parent: `${PRD}#WI-3`,
    })
  })

  it('needs a branch', async () => {
    const root = await ladderRepo()
    const detached = git(LINK, c =>
      c.args.includes('--show-current') ? { stdout: '\n' } : undefined,
    )
    await expect(
      run(root, ['ladder', 'add', '--record', writeRecord(root)], detached.exec),
    ).rejects.toThrow(/needs a branch/)
  })

  it('writes tree.json in a repo with no tree.json yet', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-ladder-empty-'))
    const r = await run(root, ['ladder', 'add', '--record', writeRecord(root)], noGh(git('').exec))
    expect(r.code).toBe(0)
    expect(existsSync(join(root, 'docs/tree.json'))).toBe(true)
    expect(Object.keys(treeJson(root).artifacts!)).toEqual(['polish/wi-3-export-dialog'])
  })
})

/** Writes ladders into tree.json, as `polish ladder add` does. */
function seed(root: string, artifacts: Record<string, unknown>) {
  const file = join(root, 'docs/tree.json')
  writeFileSync(file, JSON.stringify({ ...treeJson(root), artifacts }, null, 2) + '\n')
}

const rung = (round: number) => ({
  round,
  date: '2026-11-10',
  author: 'Dana Okafor (agent)',
  url: REPORT,
  head: '1d0c4e2',
  health: [70, 79],
  open: {},
})

const ladderOf = (pr: number, state = 'open', over: Record<string, unknown> = {}) => ({
  title: `PR ${pr}`,
  branch: `b-${pr}`,
  pr,
  state,
  rungs: [rung(1)],
  ...over,
})

describe('polish ladder sync', () => {
  const states: Record<string, unknown> = {
    '212': { state: 'MERGED', mergedAt: '2026-11-12T09:30:00Z', closedAt: '2026-11-12T09:30:00Z' },
    '215': { state: 'CLOSED', mergedAt: null, closedAt: '2026-11-20T16:00:00Z' },
    '219': { state: 'OPEN', mergedAt: null, closedAt: null },
  }
  const gh = () =>
    git('', c =>
      c.cmd === 'gh' && c.args[0] === 'pr' && c.args[1] === 'view'
        ? { stdout: JSON.stringify(states[c.args[2]!]) }
        : undefined,
    )

  it('writes the state and the date of each open ladder with a pull request (FR-2)', async () => {
    const root = await ladderRepo()
    seed(root, {
      'polish/b-200': ladderOf(200, 'merged', { closed: '2026-10-01' }),
      'polish/b-212': ladderOf(212),
      'polish/b-215': ladderOf(215),
      'polish/b-219': ladderOf(219),
      'polish/no-pr': { ...ladderOf(1), pr: undefined },
    })
    const g = gh()
    const r = await run(root, ['ladder', 'sync'], g.exec)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toEqual([
      '#212 merged 2026-11-12',
      '#215 closed 2026-11-20',
      '#219 open',
      'docs/tree.json: written',
      'docs/index.html: built',
    ])
    const a = treeJson(root).artifacts!
    expect([a['polish/b-212']!.state, a['polish/b-212']!.closed]).toEqual(['merged', '2026-11-12'])
    expect([a['polish/b-215']!.state, a['polish/b-215']!.closed]).toEqual(['closed', '2026-11-20'])
    expect(a['polish/b-219']).toEqual(ladderOf(219))
    expect(a['polish/b-200']).toEqual(ladderOf(200, 'merged', { closed: '2026-10-01' }))
    // One gh call for each open ladder with a pull request, and nothing else.
    const views = g.calls.filter(c => c.cmd === 'gh' && c.args[1] === 'view').map(c => c.args[2])
    expect(views).toEqual(['212', '215', '219'])
  })

  it('prints that gh is not available, exits 1 and does not change tree.json', async () => {
    const root = await ladderRepo()
    seed(root, { 'polish/b-212': ladderOf(212) })
    const before = readFileSync(join(root, 'docs/tree.json'), 'utf8')
    const r = await run(root, ['ladder', 'sync'], noGh(gh().exec))
    expect(r.code).toBe(1)
    expect(r.err).toContain('gh is not available')
    expect(readFileSync(join(root, 'docs/tree.json'), 'utf8')).toBe(before)
  })

  it('keeps the state of a pull request that gh cannot read, and exits 1', async () => {
    const root = await ladderRepo()
    seed(root, { 'polish/b-212': ladderOf(212), 'polish/b-219': ladderOf(219) })
    const g = git('', c =>
      c.cmd === 'gh' && c.args[2] === '212'
        ? { code: 1, stderr: 'no pull requests found' }
        : c.cmd === 'gh' && c.args[1] === 'view'
          ? { stdout: JSON.stringify(states['219']) }
          : undefined,
    )
    const r = await run(root, ['ladder', 'sync'], g.exec)
    expect(r.code).toBe(1)
    expect(r.err).toContain('#212: cannot read the pull request: no pull requests found')
    expect(treeJson(root).artifacts!['polish/b-212']!.state).toBe('open')
  })
})
