import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { insightsCommand } from '../../src/commands/insights'
import type { Exec } from '../../src/polish/exec'
import { fakeExec, type Call } from '../polish/helpers'
import { LADDERS, cli, ladderRepo, seedLadders, treeJson } from '../polish/ladder-fixture'

const NOW = () => Date.parse('2026-12-06T12:00:00')
const AUTHORS = ['Dana Okafor', 'Ravi Menon', 'Ines Duarte', 'Tomasz Wolny', 'Aiko Mori']

/** The Fernbook ladders, each rung with one finding, and the rungs of each PR from a different author. */
const withFindings = () =>
  Object.fromEntries(
    Object.entries(LADDERS).map(([key, l], i) => [
      key,
      {
        ...l,
        rungs: l.rungs.map(r => ({
          ...r,
          author: `${AUTHORS[i]} (agent)`,
          findings: [
            {
              pass: 'Code review',
              severity: 'Nit',
              file: 'src/export/dialog.ts',
              line: 57,
              state: 'fixed',
              finding: 'A console.log of the job state stays in the dialog.',
            },
          ],
        })),
      },
    ]),
  )

const EVIDENCE = [
  { ladder: 'polish/bump-pdf', round: 1, index: 0 },
  { ladder: 'polish/fix-label', round: 1, index: 0 },
  { ladder: 'polish/wi-1-model', round: 2, index: 0 },
  { ladder: 'polish/wi-3-export-dialog', round: 1, index: 0 },
]

const RECORD = {
  id: 'console-log-in-src',
  title: 'A console.log stays in src',
  kind: 'check',
  state: 'open',
  pr: 241,
  prUrl: 'https://github.com/fernbook/notebooks/pull/241',
  evidence: EVIDENCE,
  author: 'Dana Okafor',
}

async function repo(insights?: Record<string, unknown>) {
  const root = await ladderRepo()
  await seedLadders(root, withFindings())
  if (insights) {
    const file = join(root, 'docs/tree.json')
    writeFileSync(file, JSON.stringify({ ...treeJson(root), insights }, null, 2) + '\n')
  }
  return root
}

function writeRecord(root: string, over: Record<string, unknown> = {}) {
  writeFileSync(join(root, 'insight.json'), JSON.stringify({ ...RECORD, ...over }))
  return 'insight.json'
}

async function run(root: string, argv: string[], exec: Exec = fakeExec(() => undefined).exec) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  let code: number
  try {
    code = await insightsCommand(exec, { now: NOW }).run(argv, io)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    err.push(`error: ${e.message}`)
    code = 2
  }
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const insights = (root: string) =>
  treeJson(root).insights as Record<string, Record<string, unknown>>
const raw = (root: string) => readFileSync(join(root, 'docs/tree.json'), 'utf8')

describe('insights add', () => {
  it('records console-log-in-src with the kind check, the state open, #241 and its 4 evidence keys (FR-8)', async () => {
    const root = await repo()
    const r = await run(root, ['add', '--record', writeRecord(root)])
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toEqual([
      'insight console-log-in-src: check, open, #241',
      'evidence: 4 findings in 4 PRs from 4 branches',
      'recurrence before: 4 of 5',
      'docs/tree.json: written',
      'docs/index.html: built',
    ])
    expect(insights(root)['console-log-in-src']).toEqual({
      title: 'A console.log stays in src',
      kind: 'check',
      state: 'open',
      pr: 241,
      prUrl: 'https://github.com/fernbook/notebooks/pull/241',
      dates: { open: '2026-12-06' },
      evidence: EVIDENCE,
      recurrence: { before: [4, 5] },
    })
  })

  it('writes no author name or login when insights add and tree build run, with findings from 5 authors (NFR-3)', async () => {
    const root = await repo()
    const r = await run(root, ['add', '--record', writeRecord(root, { login: 'dokafor' })])
    expect(r.code).toBe(0)
    expect(await cli(root, 'tree', 'build')).toBe(0)
    const links = readFileSync(join(root, 'docs/links.json'), 'utf8')
    const text = JSON.stringify(insights(root)) + r.out + links
    expect(text).not.toMatch(/author|login|dokafor/)
    for (const a of AUTHORS) for (const part of a.split(' ')) expect(text).not.toContain(part)
  })

  it('refuses an evidence key that is not a finding of a rung, and writes nothing', async () => {
    const root = await repo()
    const before = raw(root)
    const bad = [{ ladder: 'polish/bump-pdf', round: 1, index: 4 }]
    const r = await run(root, ['add', '--record', writeRecord(root, { evidence: bad })])
    expect(r.code).toBe(2)
    expect(r.err).toContain('polish/bump-pdf round 1 finding 4 is not a finding of a rung')
    expect(raw(root)).toBe(before)
  })

  it('keeps the insights section when tree build runs', async () => {
    const root = await repo()
    await run(root, ['add', '--record', writeRecord(root)])
    expect(await cli(root, 'tree', 'build')).toBe(0)
    expect(Object.keys(insights(root))).toEqual(['console-log-in-src'])
  })
})

describe('insights sync', () => {
  const OPEN = {
    title: 'A console.log stays in src',
    kind: 'check',
    state: 'open',
    pr: 241,
    dates: { open: '2026-12-06' },
    evidence: EVIDENCE,
  }
  const gh = (state: Record<string, unknown>) =>
    fakeExec((c: Call) =>
      c.cmd === 'gh' && c.args[1] === 'view' ? { stdout: JSON.stringify(state) } : undefined,
    )

  it('writes merged with the date of the merge of #241 (FR-8)', async () => {
    const root = await repo({ 'console-log-in-src': OPEN })
    const g = gh({
      state: 'MERGED',
      mergedAt: '2026-12-08T10:00:00Z',
      closedAt: '2026-12-08T10:00:00Z',
    })
    const r = await run(root, ['sync', '--repo', 'fernbook/notebooks'], g.exec)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('console-log-in-src: #241 merged 2026-12-08')
    const s = insights(root)['console-log-in-src']!
    expect(s.state).toBe('merged')
    expect(s.dates).toEqual({ open: '2026-12-06', merged: '2026-12-08' })
    expect(g.calls.filter(c => c.cmd === 'gh' && c.args[1] === 'view')[0]!.args).toEqual([
      'pr',
      'view',
      '241',
      '--json',
      'state,mergedAt,closedAt',
      '--repo',
      'fernbook/notebooks',
    ])
  })

  it('writes dismissed with the reason "Pull request closed" when #241 closed with no merge (FR-8)', async () => {
    const root = await repo({ 'console-log-in-src': OPEN })
    const g = gh({ state: 'CLOSED', mergedAt: null, closedAt: '2026-12-07T10:00:00Z' })
    const r = await run(root, ['sync', '--repo', 'fernbook/notebooks'], g.exec)
    expect(r.code).toBe(0)
    const s = insights(root)['console-log-in-src']!
    expect([s.state, s.reason, (s.dates as Record<string, string>).dismissed]).toEqual([
      'dismissed',
      'Pull request closed',
      '2026-12-07',
    ])
  })

  it('prints a warning with no gh, changes nothing and exits 0', async () => {
    const root = await repo({ 'console-log-in-src': OPEN })
    const before = raw(root)
    const r = await run(root, ['sync'], (cmd, args, input, env) =>
      cmd === 'gh' ? null : fakeExec(() => undefined).exec(cmd, args, input, env),
    )
    expect(r.code).toBe(0)
    expect(r.err).toContain('gh is not available')
    expect(raw(root)).toBe(before)
  })

  /** Polished PRs from #300, first polished from 2026-11-01, and dialog-focus-return merged on 2026-11-11. */
  async function mergedRepo(count: number) {
    const ladders = Object.fromEntries(
      Array.from({ length: count }, (_, i) => {
        const pr = 300 + i
        const date = `2026-11-${String(i + 1).padStart(2, '0')}`
        const rung = { ...LADDERS['polish/bump-pdf'].rungs[0]!, date, findings: [] }
        return [
          `polish/b-${pr}`,
          { title: `PR ${pr}`, branch: `b-${pr}`, pr, state: 'merged', rungs: [rung] },
        ]
      }),
    )
    const ev = (pr: number) => ({ ladder: `polish/b-${pr}`, round: 1, index: 0 })
    const root = await ladderRepo()
    await seedLadders(root, ladders)
    const group = {
      title: 'The focus does not go back after a dialog closes',
      kind: 'rule',
      state: 'merged',
      pr: 210,
      dates: { open: '2026-11-05', merged: '2026-11-11' },
      evidence: [ev(303), ev(306), ev(310), { ...ev(315), after: true }],
    }
    writeFileSync(
      join(root, 'docs/tree.json'),
      JSON.stringify({ ...treeJson(root), insights: { 'dialog-focus-return': group } }),
    )
    return root
  }

  it('counts the recurrence of a merged group: 3 of 10 before, 1 of 10 after, measured (FR-9)', async () => {
    const root = await mergedRepo(21)
    const r = await run(root, ['sync'], fakeExec(() => undefined).exec)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('dialog-focus-return: measured, 3 → 1 of 10 (−67%)')
    const s = insights(root)['dialog-focus-return']!
    expect(s.state).toBe('measured')
    expect(s.recurrence).toEqual({ before: [3, 10], after: [1, 10] })
  })

  it('gives 1 of 6 so far with 6 polished PRs after the merge, and the state stays merged (FR-9)', async () => {
    const root = await mergedRepo(17)
    const r = await run(root, ['sync'], fakeExec(() => undefined).exec)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('dialog-focus-return: merged, 3 of 10 → 1 of 6 so far')
    const s = insights(root)['dialog-focus-return']!
    expect(s.state).toBe('merged')
    expect(s.recurrence).toEqual({ before: [3, 10], after: [1, 6] })
  })

  it('prints no recurrence line for a merged group with no polished PR after the merge (FR-9)', async () => {
    const root = await mergedRepo(11)
    const r = await run(root, ['sync'], fakeExec(() => undefined).exec)
    expect(r.code).toBe(0)
    expect(r.out).not.toContain('dialog-focus-return')
    const s = insights(root)['dialog-focus-return']!
    expect([s.state, s.recurrence]).toEqual(['merged', { before: [3, 10], after: [0, 0] }])
  })

  it('reports a bad insights section of tree.json', async () => {
    const root = await repo({
      x: { title: 'x', kind: 'lint', state: 'open', dates: {}, evidence: [] },
    })
    const r = await run(root, ['sync'])
    expect(r.code).toBe(2)
    expect(r.err).toContain('insights must be an object of groups')
  })
})

describe('insights dismiss', () => {
  it('records the dismissal with its reason, and a later add of the group is refused (FR-8)', async () => {
    const root = await repo()
    const r = await run(root, [
      'dismiss',
      'state-label-cq-cc',
      '--reason',
      'The team keeps these functions.',
    ])
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('insight state-label-cq-cc: dismissed')
    expect(insights(root)['state-label-cq-cc']).toEqual({
      title: 'state-label-cq-cc',
      state: 'dismissed',
      dates: { dismissed: '2026-12-06' },
      reason: 'The team keeps these functions.',
      evidence: [],
    })
    // tree.json stays valid with a group that has no kind.
    expect(await cli(root, 'tree', 'build')).toBe(0)
    const before = raw(root)
    const again = await run(root, [
      'add',
      '--record',
      writeRecord(root, { id: 'state-label-cq-cc' }),
    ])
    expect(again.code).toBe(2)
    expect(again.err).toContain('state-label-cq-cc is dismissed')
    expect(raw(root)).toBe(before)
  })

  it('needs --reason', async () => {
    const root = await repo()
    const r = await run(root, ['dismiss', 'state-label-cq-cc'])
    expect(r.code).toBe(2)
    expect(r.err).toContain('--reason')
  })
})
