import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import {
  childCounts,
  emptyTree,
  layout,
  maintenanceReports,
  projectName,
  splitParent,
  techTree,
  treeErrors,
  whatsNew,
  workItemRange,
  type Ladder,
  type Page,
  type Rung,
  type TreeFile,
} from '../../src/tree/core'
import { factsOf } from '../../src/tree/facts'
import {
  findParent,
  healthText,
  ladderFacts,
  ladderKey,
  ladderTree,
  noPullRequest,
  orderLadder,
  rollText,
  rollUp,
  roundWords,
  rungLabel,
  rungOf,
  type PageRef,
} from '../../src/tree/ladders'
import { issueId, linksOf, linksText } from '../../src/tree/links'
import { stepsOf } from '../../src/tree/steps'

const page = (key: string, over: Partial<Page> = {}): Page => ({
  key,
  kind: key.split('/')[0]!,
  title: key,
  status: 'Draft',
  state: 'draft',
  owner: 'Sam',
  summary: '',
  date: '2026-11-01',
  changes: [],
  cites: [],
  ...over,
})
const rung = (over: Partial<Rung> = {}): Rung => ({
  round: 1,
  date: '2026-12-01',
  author: 'Sam',
  url: 'https://claude.ai/artifact/x',
  head: 'abc',
  health: [70, 80],
  open: {},
  ...over,
})
const ladder = (over: Partial<Ladder> = {}): Ladder => ({
  title: 'T',
  branch: 'b',
  state: 'open',
  rungs: [rung()],
  ...over,
})
const file = (over: Partial<TreeFile> = {}): TreeFile => ({ ...emptyTree(), ...over })
const change = (date: string, text = date) => ({ date, author: 'Sam', change: text })

describe('values that are not good in a page', () => {
  it('keeps the name of a project whose URL has a bad percent code', () => {
    const name = (url: string) => projectName({ title: 'https://t.dev/p', url })
    expect(name('https://t.dev/project/50%-off')).toBe('50% off')
    expect(name('https://t.dev/project/my%20plan-0fc3c3aea6e8/?x#y')).toBe('My plan')
    expect(name('https://t.dev/project/---')).toBe('https://t.dev/p')
    expect(projectName({ title: 'Plan', url: 'x' })).toBe('Plan')
  })

  it('leaves a changelog row with a month that does not exist out of the feed', () => {
    const p = page('prd/a', { changes: [change('2026-13-01'), change('2026-12-01'), change('x')] })
    expect(whatsNew([p]).map(r => r.change)).toEqual(['2026-12-01'])
    expect(whatsNew([page('prd/a')])).toEqual([])
  })

  it('takes an issue with a URL that is not valid, or with the name constructor, as its own ID', () => {
    expect(issueId('https://a.dev:port/x')).toBe('https://a.dev:port/x')
    const doc = parse('<article class="work" id="WI-1" data-issue="constructor"></article>')
    const links = linksOf([{ page: page('prd/a'), path: 'p', doc }], {}, () => undefined)
    expect(JSON.parse(linksText(links)).issues).toEqual({ constructor: ['prd/a#WI-1'] })
  })
})

describe('the groups and the parents', () => {
  const keys = (list: Page[], f: TreeFile) =>
    layout(list, f).groups.map(g => [g.id, g.title, ...g.nodes.map(n => n.key)])

  it('puts a root in its group, in the group of its project, or in "Not placed"', () => {
    const project = (title: string) => ({ project: { title, url: 'https://t.dev/x' } })
    const list = [
      page('prd/a', project('Zeta Plan')),
      page('prd/b', project('Alpha')),
      page('prd/c', project('Known')),
      page('prd/d', project('Alpha')),
      page('prd/e'),
      page('prd/f', project('Alpha')),
      page('prd/g'),
      page('odd/h'),
    ]
    const f = file({
      groups: [
        { id: 'project-known', title: 'K' },
        { id: 'mine', title: 'M' },
        { id: 'mine', title: 'Again' },
        { id: 'empty', title: 'E' },
      ],
      place: {
        'prd/d': { group: 'mine', order: 2 },
        'prd/e': { group: 'mine', order: 1 },
        'prd/f': { group: 'lost' },
        'prd/g': { order: Number.NaN },
      },
    })
    expect(keys(list, f)).toEqual([
      ['project-known', 'K', 'prd/c'],
      ['mine', 'M', 'prd/e', 'prd/d'],
      ['project-alpha', 'Alpha', 'prd/b', 'prd/f'],
      ['project-zeta-plan', 'Zeta Plan', 'prd/a'],
      ['', 'Not placed', 'odd/h', 'prd/g'],
    ])
  })

  it('takes the oldest candidate, then the lower rank, then the key', () => {
    const child = page('note/n', { cites: ['prd/b', 'prd/a', 'idea/c', 'none/x', 'note/n'] })
    const parent = (...more: Page[]) => layout([child, ...more], file()).groups[0]!.nodes[0]!.key
    expect(parent(page('prd/a'), page('prd/b'))).toBe('prd/a')
    expect(parent(page('prd/a'), page('idea/c'))).toBe('idea/c')
    expect(parent(page('prd/a', { date: '' }), page('prd/b'))).toBe('prd/b')
  })

  it('goes back to the cited parent when a manual parent closes a loop', () => {
    const list = [page('idea/a'), page('prd/b', { cites: ['idea/a'] }), page('idea/z')]
    const f = file({
      place: {
        'idea/a': { parent: 'prd/b' },
        'prd/b': { parent: 'idea/a' },
        'idea/z': { parent: 'none' },
      },
    })
    const { groups, loops } = layout(list, f)
    expect(loops).toEqual([
      ['idea/a', 'prd/b', 'idea/a'],
      ['idea/a', 'prd/b', 'idea/a'],
    ])
    expect(groups[0]!.nodes.map(n => n.key)).toEqual(['idea/a', 'idea/z'])
    expect(groups[0]!.nodes[0]!.children.map(n => n.key)).toEqual(['prd/b'])
  })

  it('puts the reports of a ladder with no parent page in the Maintenance group', () => {
    const list = [
      page('quality/r', { cites: ['prd/a'] }),
      page('quality/s'),
      page('prd/a'),
      page('note/n'),
    ]
    const f = file({
      artifacts: {
        'polish/one': ladder({ rungs: [rung({ url: 'quality/r' }), rung({ url: 'note/n' })] }),
        'polish/two': ladder({ parent: 'prd/none', rungs: [rung({ url: 'quality/r' })] }),
        'polish/three': ladder({ parent: 'prd/a#WI-1', rungs: [rung({ url: 'quality/s' })] }),
      },
    })
    expect([...maintenanceReports(list, f)]).toEqual([['quality/r', 'polish/one']])
    expect(layout(list, f).groups[0]!.nodes[1]!.children.map(n => n.key)).toEqual([
      'quality/r',
      'quality/s',
    ])
    expect(keys([page('quality/r')], f)).toEqual([['p-maintenance', 'Maintenance', 'quality/r']])
  })

  it('names each problem of tree.json', () => {
    const list = [
      page('prd/a', { workItems: [{ id: 'WI-1', title: 'x', issue: '' }] }),
      page('prd/b'),
      page('quality/r'),
    ]
    const errors = (over: Partial<TreeFile>, strict = false) => treeErrors(list, file(over), strict)
    expect(errors({})).toEqual([])
    expect(errors({ groups: [{ id: 'g', title: 'G' }] }, true)).toEqual(
      ['prd/a', 'prd/b', 'quality/r'].map(k => `${k} is not placed: give it a group`),
    )
    expect(
      errors({
        groups: [
          { id: 'g', title: 'G' },
          { id: 'g', title: 'H' },
        ],
        place: {
          'prd/z': { parent: 'x' },
          'prd/a': { parent: 'prd/y', group: 'h' },
          'prd/b': { group: 'g' },
        },
        published: {
          'prd/a': null as never,
          tree: { url: 'http://x', hash: '' },
          'prd/b': { url: 'https://claude.ai/x', hash: '' },
        },
        up: { title: 'U', url: 'x' },
      }),
    ).toEqual([
      'groups: the id g is in the list two times or more',
      'place: prd/z names no page',
      'place: the parent prd/y of prd/a names no page',
      'place: the group h of prd/a is not in groups',
      'published: the url of prd/a must be an https://claude.ai/ URL',
      'published: the url of tree must be an https://claude.ai/ URL',
      'up: the url must be an http or https URL',
    ])
    const at = (over: Partial<Ladder>) => errors({ artifacts: { 'polish/x': ladder(over) } })
    expect(at({ parent: 'prd/a' })).toEqual([])
    expect(at({ parent: 'prd/a#WI-1', rungs: [rung({ url: 'quality/r' })] })).toEqual([])
    expect(at({ parent: 'prd/z#WI-1' })).toEqual([
      'artifacts: the parent prd/z#WI-1 of polish/x names no page',
    ])
    expect(at({ parent: 'prd/a#WI-2' })).toEqual([
      'artifacts: the parent prd/a#WI-2 of polish/x names no work item of prd/a: it has WI-1',
    ])
    expect(at({ parent: 'prd/b#' })).toEqual([
      'artifacts: the parent prd/b# of polish/x names no work item of prd/b: it has no work item',
    ])
    expect(
      at({ rungs: [rung({ url: 'quality/z' }), rung({ url: 'x' }), rung({ round: 2 }), rung()] }),
    ).toEqual([
      'artifacts: the report quality/z of round 1 of polish/x names no page of the quality folder',
      'artifacts: the url of round 1 of polish/x must be an https://claude.ai/ URL',
      'artifacts: polish/x has round 1 two times or more',
    ])
  })

  it('writes the small texts of a page', () => {
    const items = (...ids: string[]) => workItemRange(ids.map(id => ({ id, title: '', issue: '' })))
    expect([items(), items('a'), items('a', 'b'), items('a', 'b', 'c')]).toEqual([
      'no work item',
      'a',
      'a and b',
      'a to c',
    ])
    expect(splitParent('a#b#c')).toEqual(['a', 'b#c'])
    const kids = ['odd/x', 'odd/y', 'even/z', 'adr/1'].map(
      k => layout([page(k)], file()).groups[0]!.nodes[0]!,
    )
    expect(childCounts({ ...kids[0]!, children: kids })).toBe('1 ADR · 1 even · 2 odds')
  })

  it('orders the needs of the ideas, and passes over a need that is no idea', () => {
    const list = [
      page('idea/c', { needs: ['idea/b', 'idea/a', 'idea/a', 'idea/c', 'prd/x'] }),
      page('idea/b', { state: 'accepted' }),
      page('idea/a'),
    ]
    const tree = techTree(list)
    expect(tree.edges).toEqual([
      ['idea/a', 'idea/c'],
      ['idea/b', 'idea/c'],
    ])
    expect(tree.tiers.map(t => t.map(n => [n.page.key, n.locked]))).toEqual([
      [
        ['idea/a', false],
        ['idea/b', false],
      ],
      [['idea/c', true]],
    ])
    expect(techTree([page('idea/a')])).toEqual({ tiers: [], edges: [], loops: [] })
    const loop = [page('idea/a', { needs: ['idea/b'] }), page('idea/b', { needs: ['idea/a'] })]
    expect(techTree(loop)).toMatchObject({
      edges: [['idea/b', 'idea/a']],
      loops: [['idea/a', 'idea/b', 'idea/a']],
    })
  })
})

describe('the ladders', () => {
  it('writes each text of a round and of a ladder', () => {
    expect(ladderKey('--/')).toBe('polish/head')
    expect(
      [
        [1, 2],
        [null, 2],
        [1, null],
        [null, null],
      ].map(h => healthText(h as Rung['health'])),
    ).toEqual(['health 1 → 2', 'health 2', 'health 1', 'no health'])
    const words = (health: Rung['health']) => [
      rungLabel(rung({ health })),
      roundWords(rung({ health })),
    ]
    expect(words([null, null])).toEqual([{ text: 'R1', title: 'Round 1: no health' }, 'Round 1'])
    expect(words([5, null])).toEqual([{ text: 'R1 5', title: 'Round 1: health 5' }, 'Round 1 · 5'])
    expect(words([5, 5])).toEqual([
      { text: 'R1 5', title: 'Round 1: health 5, no change' },
      'Round 1 · 5',
    ])
    expect(words([5, 4])).toEqual([
      { text: 'R1 4 ▼', title: 'Round 1: health 4, down' },
      'Round 1 · 4 ▼',
    ])
    expect(ladderFacts(ladder({ rungs: [] }))).toBe('0 rounds · 0 open.')
    expect(ladderFacts(ladder({ rungs: [], state: 'closed' }))).toBe('0 rounds · 0 open · closed.')
    expect(ladderFacts(ladder())).toBe('1 round · health 70 → 80 · 0 open · changed 2026-12-01.')
    const half = rung({ health: [null, 8], rounds: 3, open: { Nit: 2, Critical: 0 } })
    expect(ladderFacts(ladder({ rungs: [half] }))).toBe(
      '1 round · health 8 · 2 open Nit · round 1 of 3 · changed 2026-12-01.',
    )
    expect(ladderFacts(ladder({ state: 'merged', closed: '2026-12-09' }))).toBe(
      '1 round · health 70 → 80 · 0 open · merged 2026-12-09.',
    )
  })

  it('adds the ladders up', () => {
    expect(rollUp([])).toEqual({ prs: 0, rounds: 0, low: null, high: null, open: {} })
    const roll = rollUp([
      ladder({ rungs: [rung(), rung({ health: [60, null], open: { Nit: 1 } })] }),
      ladder({ rungs: [rung({ open: { Nit: 2, Critical: 1 } })] }),
      ladder({ rungs: [] }),
    ])
    expect(roll).toEqual({ prs: 3, rounds: 3, low: 60, high: 80, open: { Nit: 3, Critical: 1 } })
    expect(rollText(roll, true)).toBe(
      '3 PRs · 3 rounds · health 60–80 · 3 open Nit · 1 open Critical',
    )
    expect(rollText({ ...roll, prs: 1, rounds: 1, low: 9, high: 9 }, false)).toBe(
      '1 PR · 1 round · health 9',
    )
    expect(rollText(rollUp([]), true)).toBe('0 PRs · 0 rounds')
  })

  it('makes a rung with the open findings in the order of their severity', () => {
    const finding = (severity: string, over = {}) => ({
      pass: 'p',
      severity,
      file: 'f',
      finding: ' a  b ',
      state: 'not-fixed',
      ...over,
    })
    const made = rungOf(
      {
        round: 1,
        head: 'abcdefghij',
        findings: [
          finding('Odd'),
          finding('Nit'),
          finding('Critical'),
          finding('Nit', { state: 'fixed', id: 'CQ-CC', line: 3 }),
        ] as never,
      },
      { date: 'd', author: 'a' },
    )
    expect(Object.entries(made.open)).toEqual([
      ['Critical', 1],
      ['Nit', 1],
      ['Odd', 1],
    ])
    expect(made).toMatchObject({ url: '', head: 'abcdefg', health: [null, null] })
    expect('rounds' in made).toBe(false)
    expect(made.findings![0]).toEqual({
      pass: 'p',
      severity: 'Odd',
      file: 'f',
      state: 'not-fixed',
      finding: 'a b',
    })
    expect(made.findings![3]).toMatchObject({ id: 'CQ-CC', line: 3 })
    const full = {
      rungs: [],
      parentFrom: 'flag',
      parent: 'p',
      closed: 'c',
      state: 'open',
      prUrl: 'u',
      pr: 1,
      branch: 'b',
      title: 't',
    } as Ladder
    expect(Object.keys(orderLadder(full))).toEqual([
      'title',
      'branch',
      'pr',
      'prUrl',
      'state',
      'closed',
      'parent',
      'parentFrom',
      'rungs',
    ])
    expect(Object.keys(orderLadder({ ...ladder(), prUrl: '', closed: '' }))).toEqual([
      'title',
      'branch',
      'state',
      'rungs',
    ])
  })

  it('puts the ladders under their page and their work item, the oldest first', () => {
    const list = [
      page('prd/a', { workItems: ['WI-1', 'WI-2'].map(id => ({ id, title: '', issue: '' })) }),
      page('prd/b'),
    ]
    const at = (parent: string | undefined, date?: string) =>
      ladder({ parent, rungs: date ? [rung({ date })] : [] })
    const { byPage, maintenance } = ladderTree(
      list,
      file({
        artifacts: {
          k1: at('prd/a#WI-2', '2026-12-02'),
          k2: at('prd/a#WI-2', '2026-12-01'),
          k3: at('prd/a#WI-9'),
          k4: at('prd/b#WI-1'),
          k5: at(undefined, '2026-12-01'),
          k6: at('prd/z', '2026-12-05'),
          k7: at(undefined),
          k8: at('prd/a#WI-1'),
          k0: at(undefined, '2026-12-01'),
        },
      }),
    )
    const blocks = [...byPage].map(([key, all]) => [
      key,
      ...all.map(b => [b.page, b.wi?.id, ...b.ladders.map(l => l.key)]),
    ])
    expect(blocks).toEqual([
      ['prd/a', ['prd/a', undefined, 'k3'], ['prd/a', 'WI-1', 'k8'], ['prd/a', 'WI-2', 'k2', 'k1']],
      ['prd/b', ['prd/b', undefined, 'k4']],
    ])
    expect(maintenance.map(l => l.key)).toEqual(['k6', 'k0', 'k5', 'k7'])
    expect(noPullRequest(list[0]!, byPage.get('prd/a')!)).toBe('')
    expect(noPullRequest(list[0]!, byPage.get('prd/a')!.slice(0, 1))).toBe(
      'WI-1 and WI-2: no pull request yet.',
    )
    expect(noPullRequest(list[0]!, byPage.get('prd/a')!.slice(0, 2))).toBe(
      'WI-2: no pull request yet.',
    )
    expect(noPullRequest(list[1]!, [])).toBe('')
    expect(ladderTree(list, file()).maintenance).toEqual([])
  })

  it.each([
    ['https://claude.ai/artifact/x/?a#b', 'prd/a'],
    ['https://claude.ai/artifact/y', undefined],
    ['https://pages.dev/kb/docs/prd/a/index.html#WI-1', 'prd/a#WI-1'],
    ['https://pages.dev/kb/docs/prd/a#WI-7', 'prd/a'],
    ['https://pages.dev/other', undefined],
    ['https://github.com/O/r/blob/main/docs/prd/a/index.html?plain=1', 'prd/a'],
    ['https://github.com/o/other/blob/main/docs/prd/a/index.html', undefined],
    ['./docs/prd/a/', 'prd/a'],
    ['docs/prd/a#WI-1', 'prd/a#WI-1'],
    ['//docs/prd/a', undefined],
    ['docs/prd/%E0', undefined],
  ])('finds the parent of the link %s', (href, want) => {
    const pages: PageRef[] = [
      {
        key: 'prd/a',
        path: 'docs/prd/a/index.html',
        workItems: [{ id: 'WI-1', title: '', issue: '' }],
      },
    ]
    const published = {
      'prd/z': null as never,
      'prd/a': { url: 'https://claude.ai/artifact/X' },
      tree: { url: 'https://claude.ai/artifact/y' },
    }
    const found = findParent({
      body: `See [it](${href} "t").`,
      branch: 'x',
      pages,
      pagesUrl: 'https://pages.dev/kb/',
      published,
      repo: 'o/R',
    })
    expect(found?.parent).toBe(want)
  })

  it('finds the parent from the ticket of the body or of the branch', () => {
    const work = (issue: string) => [
      { key: 'prd/a', path: 'p', workItems: [{ id: 'WI-1', title: '', issue }] },
    ]
    const at = (issue: string, body: string | undefined, branch: string) =>
      findParent({ body, branch, pages: work(issue), published: {} })
    const ticket = { parent: 'prd/a#WI-1', from: 'ticket' }
    expect(at('https://t.dev/i/AB-1', 'Fixes https://t.dev/i/AB-1/slug.', 'x')).toEqual(ticket)
    expect(at('https://t.dev/i/AB-1/slug', '<https://t.dev/i/AB-1>', 'x')).toEqual(ticket)
    expect(at('https://t.dev/i/AB-1', undefined, 'sam/ab-1-fix')).toEqual(ticket)
    expect(at('https://t.dev/i/AB-12', undefined, 'sam/ab-1-fix')).toBeUndefined()
    expect(at('AB-1', undefined, 'sam/ab-1-fix')).toBeUndefined()
    expect(at('https://t.dev/i/AB-1', undefined, 'fix')).toBeUndefined()
  })
})

describe('links.json', () => {
  it('reads the parts of a card and of a header, also when they are not there', () => {
    const doc = parse(`<dl><dd data-meta="one-pager"><a>x</a><a href="op">y</a></dd>
      <dd data-meta="tracker"><a href="x">x</a><a href="https://t.dev/e">e</a></dd></dl>
      <article class="work"><h3>WI-9 T</h3></article>
      <article class="work" id="WI-1" data-reqs="FR-1" data-estimate="3" data-estimate-min="2" data-estimate-max=" " data-issue="https://github.com/o/r/issues" data-team=" A  B " data-state="done" data-depends="WI-2"><h3>One</h3></article>
      <article class="work" id="WI-2" data-reqs="FR-2 FR-1" data-issue="https://github.com/o/r/issues"><h3>WI-2 Two</h3></article>
      <article class="decision"><p class="adr"><a>x</a></p></article>
      <article class="decision" id="DEC-1" data-reqs="FR-1"><p class="adr"><a href="a1">x</a><a href="no">y</a></p></article>
      <article class="decision" id="DEC-2" data-reqs="FR-2 FR-1"><p class="adr"><a href="a1">x</a></p></article>`)
    const keyOf = (from: string, href: string) => ({ op: 'one-pager/x', a1: `adr/1 ${from}` })[href]
    const links = linksOf(
      [
        { page: page('prd/a'), path: 'pp', doc },
        {
          page: page('adr/1'),
          path: 'pa',
          doc: parse('<dd data-meta="tracker"><a href="x">x</a></dd>'),
        },
        { page: page('one-pager/x'), path: 'po', doc },
        { page: page('note/n'), path: 'pn', doc },
        { page: page('prd/b'), path: 'pb', doc: parse('') },
      ],
      { tracker: { kind: 'k', space: 5, pagesUrl: 'x' } },
      keyOf,
    )
    expect(links).toEqual({
      version: 3,
      tracker: { kind: 'k' },
      issues: { 'https://github.com/o/r/issues': ['prd/a#WI-1', 'prd/a#WI-2'] },
      items: {
        'prd/a#': {
          title: 'WI-9 T',
          issue: null,
          reqs: [],
          decisions: [],
          adrs: [],
          depends: [],
          min: null,
          median: 0,
          max: null,
          team: '',
          state: null,
        },
        'prd/a#WI-1': {
          title: 'One',
          issue: 'https://github.com/o/r/issues',
          reqs: ['FR-1'],
          decisions: ['DEC-1', 'DEC-2'],
          adrs: ['adr/1 pp'],
          depends: ['WI-2'],
          min: 2,
          median: 3,
          max: null,
          team: 'A B',
          state: 'done',
        },
        'prd/a#WI-2': {
          title: 'Two',
          issue: 'https://github.com/o/r/issues',
          reqs: ['FR-2', 'FR-1'],
          decisions: ['DEC-1', 'DEC-2'],
          adrs: ['adr/1 pp'],
          depends: [],
          min: null,
          median: 0,
          max: null,
          team: '',
          state: null,
        },
      },
      pages: {
        'prd/a': {
          title: 'prd/a',
          kind: 'prd',
          path: 'pp',
          onePager: 'one-pager/x',
          tracker: { kind: '', url: 'https://t.dev/e' },
        },
        'adr/1': { title: 'adr/1', kind: 'adr', path: 'pa', onePager: null, tracker: null },
        'one-pager/x': {
          title: 'one-pager/x',
          kind: 'one-pager',
          path: 'po',
          onePager: null,
          tracker: { kind: '', url: 'https://t.dev/e' },
        },
        'prd/b': { title: 'prd/b', kind: 'prd', path: 'pb', onePager: null, tracker: null },
      },
    })
    for (const tracker of [undefined, null, 'x', {}, { kind: 1 }])
      expect(linksOf([], { tracker }, keyOf).tracker).toBeNull()
    expect(linksText(linksOf([], {}, keyOf))).toBe(
      '{\n  "issues": {},\n  "items": {},\n  "pages": {},\n  "tracker": null,\n  "version": 3\n}\n',
    )
  })

  it('reads the ID of a GitHub issue only from the path of one', () => {
    expect(issueId('https://github.com/o/r/issues/x')).toBe('https://github.com/o/r/issues/x')
    expect(issueId('https://github.com/o/r/wiki/3')).toBe('https://github.com/o/r/wiki/3')
    expect(issueId('https://github.com/')).toBe('https://github.com/')
    expect(issueId('some words')).toBe('some words')
  })
})

describe('the steps and the facts of a page', () => {
  const steps = (list: Page[], ladders: Ladder[] = [], all: Page[] = list) =>
    stepsOf(layout(list, file()).groups[0]!.nodes[0]!, ladders, all).map(s =>
      [s.id, s.state, s.skill, s.note, s.key].filter(Boolean).join(' | '),
    )
  const idea = page('idea/i')
  const work = (...issues: string[]) =>
    issues.map((issue, i) => ({ id: `WI-${i + 1}`, title: '', issue }))

  it('writes each step of an idea alone, of a plan and of a shipped plan', () => {
    expect(steps([idea])).toEqual([
      'idea | current | idea | Draft | idea/i',
      'prd | todo | prd | No PRD yet',
      'adr | skipped | adr | No ADR',
      'tickets | todo | tickets | No work items yet',
      'build | todo | implement | No work items yet',
      'polish | todo | polish-stack | No pull request yet',
      'prove | todo | qa-steps | No Q/A steps and no walkthrough yet',
      'rollout | todo | one-pager | No release one-pager yet',
    ])
    const prd = (over: Partial<Page>) => page('prd/p', { cites: ['idea/i'], ...over })
    const pull = (n: number, over: Partial<Ladder> = {}) =>
      ladder({ parent: `prd/p#WI-${n}`, ...over })
    const plan = [
      idea,
      prd({ state: 'approved', status: 'Approved', workItems: work('u', '') }),
      page('adr/1', { cites: ['prd/p'], state: 'accepted' }),
      page('adr/2', { cites: ['prd/p'], state: 'proposed' }),
      page('adr/0', { cites: ['prd/p'], state: 'superseded' }),
    ]
    expect(
      steps(plan, [pull(1), pull(2, { state: 'closed' }), ladder({ parent: 'prd/x#WI-2' })]),
    ).toEqual([
      'idea | done | idea | Draft | idea/i',
      'prd | done | prd | Approved | prd/p',
      'adr | current | adr | 1 of 2 ADRs are decided | adr/2',
      'tickets | todo | tickets | 1 of 2 work items have a ticket',
      'build | todo | implement | 1 of 2 work items have a pull request',
      'polish | todo | polish-stack | 1 of 1 pull requests are polished',
      'prove | todo | qa-steps | No Q/A steps and no walkthrough yet',
      'rollout | todo | one-pager | No release one-pager yet',
    ])
    const built = [
      idea,
      prd({ state: 'building', status: 'Building', workItems: work('u', 'v') }),
      page('adr/1', { cites: ['prd/p'], state: 'accepted' }),
      page('walkthrough/w', { cites: ['prd/p'], title: 'Walk' }),
      page('qa-steps/q', { cites: ['prd/p'], title: 'Steps' }),
    ]
    const release = page('one-pager/o', { cites: ['prd/p'] })
    const pulls = [pull(1, { state: 'merged', rungs: [] }), pull(2)]
    expect(steps(built, pulls, [...built, page('one-pager/x'), release]).slice(2)).toEqual([
      'adr | done | adr | 1 of 1 ADRs are decided | adr/1',
      'tickets | done | tickets | 2 of 2 work items have a ticket',
      'build | done | implement | 2 of 2 work items have a pull request',
      'polish | done | polish-stack | 2 of 2 pull requests are polished',
      'prove | done | qa-steps | Steps | qa-steps/q',
      'rollout | current | deploy | 1 of 2 work items are merged: merge the stack from the bottom up | one-pager/o',
    ])
    const merged = [pull(1, { state: 'merged' }), pull(2, { state: 'merged' })]
    expect(steps(built, merged, [...built, release]).at(-1)).toBe(
      'rollout | current | deploy | The one-pager is there | one-pager/o',
    )
    const shipped = [idea, prd({ state: 'shipped', status: 'Shipped', workItems: work('') })]
    expect(steps(shipped).filter(s => / (current|todo) /.test(s))).toEqual([
      'tickets | current | tickets | 0 of 1 work items have a ticket',
      'prove | todo | qa-steps | No Q/A steps and no walkthrough yet',
    ])
    expect(steps(shipped).at(-1)).toBe('rollout | done | one-pager | Shipped')
    const cited = [page('idea/i', { cites: ['one-pager/o'] }), page('idea/j')]
    expect(
      steps(cited, [], [...cited, page('one-pager/o', { state: 'superseded' })]).at(-1),
    ).toContain('No release')
    expect(steps(cited, [], [...cited, page('one-pager/o')]).at(-1)).toContain('one-pager/o')
  })

  it('writes the steps of a bug, and none for another kind', () => {
    expect(steps([page('bug/b', { state: 'reproduced', status: 'Reproduced' })])).toEqual([
      'report | done | bug-report | bug/b',
      'repro | done | repro | Reproduced',
      'fix | current | quick',
      'release | todo | deploy',
    ])
    expect(steps([page('bug/b', { state: 'odd' })])[0]).toBe(
      'report | current | bug-report | bug/b',
    )
    expect(steps([page('prd/p')])).toEqual([])
  })

  it('writes no facts for a page with no parts', () => {
    for (const kind of ['one-pager', 'prd', 'adr', 'walkthrough', 'note', 'odd'])
      expect(factsOf(kind, parse('')), kind).toBe('')
    expect(factsOf('one-pager', parse('<div id="risks"><table></table></div>'))).toBe('')
  })
})
