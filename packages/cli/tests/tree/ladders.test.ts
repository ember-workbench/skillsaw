import { describe, expect, it } from 'vitest'
import type { RoundFinding } from '../../src/polish/record'
import { treeErrors, type Ladder, type Page, type TreeFile } from '../../src/tree/core'
import {
  findParent,
  ladderFacts,
  ladderFeed,
  ladderKey,
  ladderTag,
  ladderTree,
  noPullRequest,
  putRung,
  resolveParent,
  rollText,
  rollUp,
  rungFindings,
  rungLabel,
  rungOf,
  FINDING_CHARS,
  type PageRef,
} from '../../src/tree/ladders'

const URL1 = 'https://claude.ai/artifact/0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRS'

/** A round record of an invented product: round 2 of 5, health 71 to 74, one open Nit. */
const round = (n = 2, over: Record<string, unknown> = {}) => ({
  round: n,
  rounds: 5,
  head: '3f9c2ab0e1d2c3b4a5968778695a4b3c2d1e0f9a',
  report: URL1,
  score: { before: 71, after: 74 },
  findings: [
    finding({ severity: 'Important', state: 'fixed', line: 42 }),
    finding({ severity: 'Important', state: 'accepted', id: 'CQ-CC', file: 'src/jobs/queue.ts' }),
    finding({ severity: 'Nit', state: 'not-fixed', pass: 'Code quality' }),
  ],
  ...over,
})

/** One finding of a round record, with the fields that the rung does not keep. */
function finding(over: Partial<RoundFinding> = {}): RoundFinding {
  return {
    pass: 'Code review',
    severity: 'Important',
    file: 'src/jobs/retry.ts',
    finding: 'The retry count does not go back to zero after a success.',
    remediation: '`finish()` now sets the count to zero.',
    state: 'fixed',
    reason: 'a reason',
    sha: '3f9c2ab',
    anchor: { symbol: 'finish' },
    ...over,
  }
}

const AT = { date: '2026-12-02', author: 'Dana Okafor (agent)' }

const page = (key: string, over: Partial<Page> = {}): Page => ({
  key,
  kind: key.split('/')[0]!,
  title: key,
  status: 'Draft',
  state: 'draft',
  owner: 'Dana Okafor',
  summary: '',
  date: '2026-11-03',
  changes: [],
  cites: [],
  ...over,
})

const PRD = 'prd/2026-11-03-notebook-export-jobs'
const WORK = [1, 2, 3, 4, 5].map(i => ({
  id: `WI-${i}`,
  title: `Work item ${i}`,
  issue: i === 4 ? 'https://linear.app/fernbook/issue/NB-104/export-dialog' : '',
}))
const REFS: PageRef[] = [
  { key: PRD, path: `docs/${PRD}/index.html`, workItems: WORK },
  {
    key: 'adr/0001-export-jobs-on-the-queue',
    path: 'docs/adr/0001-export-jobs-on-the-queue/index.html',
    workItems: [],
  },
]

const ladder = (over: Partial<Ladder> = {}): Ladder => ({
  title: 'Export dialog with progress',
  branch: 'wi-3-export-dialog',
  pr: 219,
  state: 'open',
  rungs: [rungOf(round(1, { score: { before: 68, after: 71 } }), { ...AT, date: '2026-12-01' })],
  ...over,
})

describe('a rung', () => {
  it('has the round, the URL, the date, the author, the health and the open findings', () => {
    expect(rungOf(round(), AT)).toEqual({
      round: 2,
      rounds: 5,
      date: '2026-12-02',
      author: 'Dana Okafor (agent)',
      url: URL1,
      head: '3f9c2ab',
      health: [71, 74],
      open: { Nit: 1 },
      findings: rungFindings(round()),
    })
  })

  it('keeps pass, severity, ID, file, line, state and finding of each finding, in record order (FR-1)', () => {
    expect(rungOf(round(), AT).findings).toEqual([
      {
        pass: 'Code review',
        severity: 'Important',
        file: 'src/jobs/retry.ts',
        line: 42,
        state: 'fixed',
        finding: 'The retry count does not go back to zero after a success.',
      },
      {
        pass: 'Code review',
        severity: 'Important',
        id: 'CQ-CC',
        file: 'src/jobs/queue.ts',
        state: 'accepted',
        finding: 'The retry count does not go back to zero after a success.',
      },
      {
        pass: 'Code quality',
        severity: 'Nit',
        file: 'src/jobs/retry.ts',
        state: 'not-fixed',
        finding: 'The retry count does not go back to zero after a success.',
      },
    ])
  })

  it('has an empty findings list for a round with no finding (FR-1)', () => {
    expect(rungOf(round(1, { findings: [] }), AT).findings).toEqual([])
  })

  it('cuts a finding to 160 characters, with one space for each run of white space (FR-1)', () => {
    const [short, long, astral] = rungFindings({
      findings: [
        finding({ finding: '  The count\n\tstays   high. ' }),
        finding({ finding: 'a'.repeat(600) }),
        finding({ finding: `${'b'.repeat(FINDING_CHARS - 2)}😀😀😀` }),
      ],
    })
    expect(FINDING_CHARS).toBe(160)
    expect(short!.finding).toBe('The count stays high.')
    expect(long!.finding).toBe(`${'a'.repeat(FINDING_CHARS - 1)}…`)
    expect([...astral!.finding]).toHaveLength(FINDING_CHARS)
    expect(astral!.finding).toBe(`${'b'.repeat(FINDING_CHARS - 2)}😀…`)
    const exact = rungFindings({ findings: [finding({ finding: 'c'.repeat(FINDING_CHARS) })] })
    expect(exact[0]!.finding).toBe('c'.repeat(FINDING_CHARS))
  })

  it('grows by 10 KB or less with 20 findings of 600 characters (NFR-4)', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      finding({
        id: 'CQ-CC',
        line: 1000 + i,
        file: `src/jobs/a-long-folder-name/file-${i}.ts`,
        finding: 'x'.repeat(600),
      }),
    )
    const rung = rungOf(round(2, { findings: many }), AT)
    const { findings: _, ...bare } = rung
    const tree = (r: object): TreeFile => ({
      title: 'Knowledge base',
      owner: 'Dana',
      groups: [],
      place: {},
      published: {},
      artifacts: { 'polish/a': { ...ladder(), rungs: [r as Ladder['rungs'][number]] } },
    })
    const size = (r: object) => Buffer.byteLength(JSON.stringify(tree(r), null, 2))
    expect(size(rung) - size(bare)).toBeLessThanOrEqual(10 * 1024)
  })

  it('has null health when the record has no score', () => {
    expect(rungOf(round(1, { score: undefined, rounds: undefined }), AT)).toMatchObject({
      health: [null, null],
    })
    expect(rungOf(round(1, { rounds: undefined }), AT)).not.toHaveProperty('rounds')
  })

  it('replaces the rung of the same round and keeps the rungs in round order', () => {
    const l = putRung(ladder(), rungOf(round(3), AT))
    const again = putRung(putRung(l, rungOf(round(2), AT)), {
      ...rungOf(round(2), AT),
      health: [71, 76],
    })
    expect(again.rungs.map(r => r.round)).toEqual([1, 2, 3])
    expect(again.rungs[1]!.health).toEqual([71, 76])
  })

  it('adds 450 bytes or less to tree.json (NFR-3)', () => {
    const tree = (l: Ladder): TreeFile => ({
      title: 'Knowledge base',
      owner: 'Dana',
      groups: [],
      place: {},
      published: {},
      artifacts: { [ladderKey(l.branch)]: l },
    })
    let l = ladder()
    const before = JSON.stringify(tree(l), null, 2).length
    // The findings list has its own limit (NFR-4 of the insights PRD), so this test leaves it out.
    const { findings: _, ...base } = rungOf(round(2), AT)
    for (let n = 2; n <= 50; n++) l = putRung(l, { ...base, round: n })
    expect(JSON.stringify(tree(l), null, 2).length - before).toBeLessThanOrEqual(49 * 450)
  })
})

describe('the key of a ladder', () => {
  it('is polish/ and the branch as a slug', () => {
    expect(ladderKey('wi-3-export-dialog')).toBe('polish/wi-3-export-dialog')
    expect(ladderKey('Dana/NB-104 Export')).toBe('polish/dana-nb-104-export')
  })
})

describe('the parent of a --parent flag', () => {
  it('takes a page folder, a page file or a key, with an optional work item', () => {
    expect(resolveParent(`docs/${PRD}#WI-3`, REFS)).toBe(`${PRD}#WI-3`)
    expect(resolveParent(`docs/${PRD}/`, REFS)).toBe(PRD)
    expect(resolveParent(`./docs/${PRD}/index.html`, REFS)).toBe(PRD)
    expect(resolveParent(`${PRD}#WI-5`, REFS)).toBe(`${PRD}#WI-5`)
  })

  it('names the work items of the PRD when the work item is not on it', () => {
    expect(() => resolveParent(`docs/${PRD}#WI-9`, REFS)).toThrow(
      /WI-9 is not a work item of prd\/2026-11-03-notebook-export-jobs: it has WI-1 to WI-5/,
    )
  })

  it('refuses a folder that is not a page of the tree', () => {
    expect(() => resolveParent('docs/prd/nothing', REFS)).toThrow(/not a page of the tree/)
  })
})

describe('the parent from the pull request', () => {
  const find = (body: string, branch = 'wi-3-export-dialog') =>
    findParent({
      body,
      branch,
      pages: REFS,
      pagesUrl: 'https://fernbook.example/notebooks',
      published: { [PRD]: { url: 'https://claude.ai/code/artifact/abc' } },
      repo: 'fernbook/notebooks',
    })

  it('takes a relative link of the body', () => {
    expect(find(`Builds [WI-3](docs/${PRD}/index.html#WI-3).`)).toEqual({
      parent: `${PRD}#WI-3`,
      from: 'pr-body',
    })
  })

  it('takes a link under the pages URL', () => {
    expect(find(`Plan: https://fernbook.example/notebooks/docs/${PRD}/index.html#WI-3`)).toEqual({
      parent: `${PRD}#WI-3`,
      from: 'pr-body',
    })
  })

  it('takes the published claude.ai link of a page', () => {
    expect(find('See https://claude.ai/code/artifact/abc#WI-2 for the plan.')).toEqual({
      parent: `${PRD}#WI-2`,
      from: 'pr-body',
    })
  })

  it('takes a GitHub link of a page of this repo, and no page of another repo', () => {
    const blob = `https://github.com/fernbook/notebooks/blob/HEAD/docs/${PRD}/index.html`
    expect(find(`Plan: ${blob}`)).toEqual({ parent: PRD, from: 'pr-body' })
    expect(find(`Plan: ${blob.replace('fernbook/notebooks', 'other/repo')}`)).toBeUndefined()
  })

  it('keeps the page and drops a work item that is not on it', () => {
    expect(find(`[plan](docs/${PRD}/#WI-8)`)).toEqual({ parent: PRD, from: 'pr-body' })
  })

  it('takes the work item whose data-issue is the ticket URL of the body', () => {
    expect(find('Closes https://linear.app/fernbook/issue/NB-104/export-dialog')).toEqual({
      parent: `${PRD}#WI-4`,
      from: 'ticket',
    })
  })

  it('takes the work item whose data-issue has the ticket key of the branch', () => {
    expect(find('No links.', 'dana/nb-104-export-dialog')).toEqual({
      parent: `${PRD}#WI-4`,
      from: 'ticket',
    })
  })

  it('finds no parent with no match', () => {
    expect(find('Bump the PDF library. https://example.com/changelog', 'bump-pdf')).toBeUndefined()
  })
})

describe('the checks of the ladders in tree.json', () => {
  const file = (artifacts: Record<string, Ladder>): TreeFile => ({
    title: 'Knowledge base',
    owner: 'Dana',
    groups: [],
    place: {},
    published: {},
    artifacts,
  })
  const pages = [page(PRD, { workItems: WORK })]

  it('reports a parent that names no page, and a work item that is not on its PRD', () => {
    expect(
      treeErrors(
        pages,
        file({
          'polish/a': ladder({ parent: 'prd/nothing' }),
          'polish/b': ladder({ parent: `${PRD}#WI-9` }),
          'polish/c': ladder({ parent: `${PRD}#WI-3` }),
        }),
      ),
    ).toEqual([
      'artifacts: the parent prd/nothing of polish/a names no page',
      `artifacts: the parent ${PRD}#WI-9 of polish/b names no work item of ${PRD}: it has WI-1 to WI-5`,
    ])
  })

  it('reports a rung URL that is not a claude.ai URL, and two rungs with the same round', () => {
    const l = ladder()
    expect(
      treeErrors(
        pages,
        file({
          'polish/a': { ...l, rungs: [{ ...l.rungs[0]!, url: 'http://example.com/r1' }] },
          'polish/b': { ...l, rungs: [l.rungs[0]!, l.rungs[0]!] },
        }),
      ),
    ).toEqual([
      'artifacts: the url of round 1 of polish/a must be an https://claude.ai/ URL',
      'artifacts: polish/b has round 1 two times or more',
    ])
  })
})

/** A rung with only what the layout reads. */
const step = (n: number, date: string, health: [number | null, number | null], open = {}) => ({
  ...rungOf(round(n, { score: { before: health[0], after: health[1] }, findings: [] }), {
    ...AT,
    date,
  }),
  open,
})

/** The ladders of the mock-up: three PRs under WI-1 to WI-3, and two with no plan. */
const LADDERS: Record<string, Ladder> = {
  'polish/wi-1-model': {
    title: 'Add the ExportJob model and the worker',
    branch: 'wi-1-model',
    pr: 212,
    state: 'merged',
    closed: '2026-11-12',
    parent: `${PRD}#WI-1`,
    parentFrom: 'pr-body',
    rungs: [
      step(1, '2026-11-08', [60, 64]),
      step(2, '2026-11-09', [64, 77]),
      step(3, '2026-11-10', [77, 81]),
    ],
  },
  'polish/wi-2-endpoints': {
    title: 'Endpoints to start and read a job',
    branch: 'wi-2-endpoints',
    pr: 215,
    state: 'merged',
    closed: '2026-11-20',
    parent: `${PRD}#WI-2`,
    rungs: [step(1, '2026-11-17', [66, 70]), step(2, '2026-11-18', [70, 79])],
  },
  'polish/wi-3-export-dialog': {
    title: 'Export dialog with progress',
    branch: 'wi-3-export-dialog',
    pr: 219,
    state: 'open',
    parent: `${PRD}#WI-3`,
    rungs: [
      { ...step(1, '2026-12-01', [68, 71]), rounds: 5 },
      { ...step(2, '2026-12-02', [71, 74], { Nit: 1 }), rounds: 5 },
    ],
  },
  'polish/bump-pdf': {
    title: 'Update the PDF library',
    branch: 'bump-pdf',
    pr: 226,
    state: 'open',
    rungs: [step(1, '2026-12-02', [90, 90]), step(2, '2026-12-03', [90, 92])],
  },
  'polish/fix-label': {
    title: 'Fix the label of the export button',
    branch: 'fix-label',
    pr: 224,
    state: 'merged',
    closed: '2026-12-01',
    rungs: [step(1, '2026-12-01', [85, 88])],
  },
}

const TREE: TreeFile = {
  title: 'Knowledge base',
  owner: 'Dana',
  groups: [],
  place: {},
  published: {},
  artifacts: LADDERS,
}

describe('the ladders in the tree', () => {
  const pages = [page(PRD, { workItems: WORK }), page('adr/0001-export-jobs-on-the-queue')]

  it('puts each ladder under its work item, in the order of the work items (FR-5)', () => {
    const { byPage } = ladderTree(pages, TREE)
    const blocks = byPage.get(PRD)!
    expect(blocks.map(b => [b.wi?.id, b.ladders.map(l => l.ladder.pr)])).toEqual([
      ['WI-1', [212]],
      ['WI-2', [215]],
      ['WI-3', [219]],
    ])
    expect(noPullRequest(pages[0]!, blocks)).toBe('WI-4 and WI-5: no pull request yet.')
  })

  it('puts the ladders with no parent in the Maintenance list, the newest first (FR-4)', () => {
    expect(ladderTree(pages, TREE).maintenance.map(n => n.ladder.pr)).toEqual([226, 224])
    const placed = { ...TREE, artifacts: { 'polish/wi-1-model': LADDERS['polish/wi-1-model']! } }
    expect(ladderTree(pages, placed).maintenance).toEqual([])
  })

  it('puts a ladder whose parent names no page in the Maintenance list, and keeps a page with a bad work item', () => {
    const bad: TreeFile = {
      ...TREE,
      artifacts: {
        'polish/a': { ...LADDERS['polish/fix-label']!, parent: 'prd/nothing' },
        'polish/b': { ...LADDERS['polish/fix-label']!, parent: `${PRD}#WI-9` },
      },
    }
    const t = ladderTree(pages, bad)
    expect(t.maintenance.map(n => n.key)).toEqual(['polish/a'])
    expect(t.byPage.get(PRD)!.map(b => [b.wi, b.ladders.map(l => l.key)])).toEqual([
      [undefined, ['polish/b']],
    ])
  })

  it('rolls up the counts, the health range and the open findings (FR-6)', () => {
    const three = ['polish/wi-1-model', 'polish/wi-2-endpoints', 'polish/wi-3-export-dialog'].map(
      k => LADDERS[k]!,
    )
    expect(rollText(rollUp(three), true)).toBe('3 PRs · 7 rounds · health 74–81 · 1 open Nit')
    expect(rollText(rollUp(three), false)).toBe('3 PRs · 7 rounds · health 74–81')
    expect(rollText(rollUp([LADDERS['polish/fix-label']!]), true)).toBe(
      '1 PR · 1 round · health 88',
    )
  })

  it('tags a ladder with the state of the PR and the health after its last round (FR-7)', () => {
    expect(ladderTag(LADDERS['polish/wi-3-export-dialog']!)).toEqual({
      text: 'Open · 74',
      status: 'up',
    })
    const down = { ...LADDERS['polish/wi-1-model']!, rungs: [step(1, '2026-11-08', [72, 70])] }
    expect(ladderTag(down)).toEqual({ text: 'Merged · 70', status: 'down' })
    const none = { ...down, state: 'closed' as const, rungs: [step(1, '2026-11-08', [null, null])] }
    expect(ladderTag(none)).toEqual({ text: 'Closed', status: '' })
  })

  it('writes the rounds and the health of a ladder as one facts line', () => {
    expect(ladderFacts(LADDERS['polish/wi-1-model']!)).toBe(
      '3 rounds · health 60 → 81 · 0 open · merged 2026-11-12.',
    )
    expect(ladderFacts(LADDERS['polish/wi-3-export-dialog']!)).toBe(
      '2 rounds · health 68 → 74 · 1 open Nit · round 2 of 5 · changed 2026-12-02.',
    )
  })

  it('gives each rung a text and a title with the direction in words (NFR-4)', () => {
    expect(rungLabel(step(2, '2026-12-02', [71, 74]))).toEqual({
      text: 'R2 74 ▲',
      title: 'Round 2: health 74, up',
    })
    expect(rungLabel(step(3, '2026-12-02', [74, 70]))).toEqual({
      text: 'R3 70 ▼',
      title: 'Round 3: health 70, down',
    })
    expect(rungLabel(step(1, '2026-12-02', [70, 70]))).toEqual({
      text: 'R1 70',
      title: 'Round 1: health 70, no change',
    })
    expect(rungLabel(step(1, '2026-12-02', [null, null]))).toEqual({
      text: 'R1',
      title: 'Round 1: no health',
    })
  })

  it("gives one What's new row for each rung (FR-8)", () => {
    const rows = ladderFeed(TREE).filter(r => r.date === '2026-12-02')
    expect(rows.map(r => [r.date, r.title, r.change])).toEqual([
      ['2026-12-02', '#226 Update the PDF library', 'Polish round 1 of 5: health 90 → 90.'],
      [
        '2026-12-02',
        '#219 Export dialog with progress',
        'Polish round 2 of 5: health 71 → 74. 1 open Nit.',
      ],
    ])
    expect(rows[1]!.href).toBe(URL1)
  })
})
