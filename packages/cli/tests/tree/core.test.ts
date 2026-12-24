import { describe, expect, it } from 'vitest'
import {
  childCounts,
  emptyTree,
  layout,
  publishOrder,
  techTree,
  treeErrors,
  whatsNew,
  type Page,
  type TreeFile,
  type TreeNode,
} from '../../src/tree/core'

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

const file = (over: Partial<TreeFile> = {}): TreeFile => ({ ...emptyTree(), ...over })

/** The tree as lines of keys, indented two spaces for each level, with group headings. */
function outline(pages: Page[], f: TreeFile): string[] {
  const out: string[] = []
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const n of nodes) {
      out.push(`${'  '.repeat(depth)}${n.key}${n.also.length ? ` also:${n.also.join(',')}` : ''}`)
      walk(n.children, depth + 1)
    }
  }
  for (const g of layout(pages, f).groups) {
    out.push(`# ${g.title}`)
    walk(g.nodes, 1)
  }
  return out
}

describe('tree core: parents', () => {
  it('takes a cited page of a lower rank as the parent, and not one of a higher rank', () => {
    const pages = [
      page('one-pager/a', { cites: ['prd/b'] }),
      page('prd/b', { cites: ['one-pager/a', 'adr/0001-c'] }),
      page('adr/0001-c', { cites: ['prd/b'] }),
    ]
    expect(outline(pages, file())).toEqual([
      '# Not placed',
      '  one-pager/a',
      '    prd/b',
      '      adr/0001-c',
    ])
  })

  it('takes the oldest candidate; a tie goes to the lower rank; the others get an also-cites line', () => {
    const pages = [
      page('one-pager/a', { date: '2026-12-02' }),
      page('prd/b', { date: '2026-12-02', cites: ['one-pager/a'] }),
      page('design-review/r', {
        date: '',
        changes: [
          { date: '2026-12-03', author: 'Sam', change: 'Later.' },
          { date: '2026-12-02', author: 'Sam', change: 'Made.' },
        ],
        cites: ['prd/b', 'one-pager/a'],
      }),
    ]
    expect(outline(pages, file())).toEqual([
      '# Not placed',
      '  one-pager/a',
      '    design-review/r',
      '    prd/b also:design-review/r',
    ])
    pages[1]!.date = '2026-11-30'
    pages[1]!.cites = []
    expect(outline(pages, file())).toEqual([
      '# Not placed',
      '  prd/b',
      '    design-review/r',
      '  one-pager/a also:design-review/r',
    ])
  })

  it('obeys a manual parent of any rank, the group of a root and the order of siblings', () => {
    const pages = [
      page('one-pager/a'),
      page('prd/b', { cites: ['one-pager/a'] }),
      page('walkthrough/w1', { date: '2026-10-01' }),
      page('walkthrough/w2', { date: '2026-09-01' }),
      page('quality/q'),
      page('one-pager/z', { date: '2026-01-01' }),
    ]
    const f = file({
      groups: [
        { id: 'g1', title: 'Group one' },
        { id: 'g2', title: 'Group two' },
      ],
      place: {
        'one-pager/a': { group: 'g2' },
        'one-pager/z': { parent: 'quality/q' },
        'quality/q': { group: 'g1' },
        'walkthrough/w1': { parent: 'one-pager/a', order: 1 },
        'walkthrough/w2': { parent: 'one-pager/a', order: 2 },
        'prd/b': { group: 'g1' },
      },
    })
    expect(outline(pages, f)).toEqual([
      '# Group one',
      '  quality/q',
      '    one-pager/z',
      '# Group two',
      '  one-pager/a',
      '    walkthrough/w1',
      '    walkthrough/w2',
      '    prd/b',
    ])
  })

  it('sorts siblings by order, then date, then key', () => {
    const pages = [page('adr/2', { date: '2026-01-02' }), page('adr/1'), page('adr/3')]
    pages[1]!.date = '2026-01-02'
    pages[2]!.date = '2026-01-01'
    expect(outline(pages, file()).slice(1)).toEqual(['  adr/3', '  adr/1', '  adr/2'])
  })

  const rung = (round: number, url: string) => ({
    round,
    date: '2026-12-02',
    author: 'Sam (agent)',
    url,
    head: '3f9c2ab',
    health: [71, 74] as [number, number],
    open: {},
  })
  const ladder = (parent: string | undefined, ...urls: string[]) => ({
    title: 'PR',
    branch: 'b',
    state: 'open' as const,
    ...(parent ? { parent } : {}),
    rungs: urls.map((u, i) => rung(i + 1, u)),
  })

  it('places the report page of each rung under the page of the parent of its ladder', () => {
    const pages = [
      page('one-pager/a'),
      page('prd/b', { cites: ['one-pager/a'], workItems: [{ id: 'WI-3', title: 'W', issue: '' }] }),
      page('walkthrough/w'),
      page('quality/q1', { date: '2026-12-01' }),
      page('quality/q2', { date: '2026-12-02' }),
      page('quality/q3'),
      page('quality/q4'),
      page('quality/q5'),
    ]
    const f = file({
      place: { 'quality/q5': { parent: 'one-pager/a' } },
      artifacts: {
        'polish/b': ladder(
          'prd/b#WI-3',
          'quality/q1',
          'https://claude.ai/artifact/x',
          'quality/q2',
        ),
        'polish/c': ladder(undefined, 'quality/q3'),
        'polish/d': ladder('walkthrough/w', 'quality/q4'),
        'polish/e': ladder('prd/b', 'quality/q5', 'quality/nothing'),
      },
    })
    // A ladder with a parent of the same rank does not place its reports. A manual parent wins.
    // The reports of a ladder with no parent go in the Maintenance group.
    expect(outline(pages, f)).toEqual([
      '# Not placed',
      '  one-pager/a',
      '    prd/b',
      '      quality/q1',
      '      quality/q2',
      '    quality/q5',
      '  quality/q4',
      '  walkthrough/w',
      '# Maintenance',
      '  quality/q3',
    ])
    expect(treeErrors(pages, f)).toEqual([
      'artifacts: the report quality/nothing of round 2 of polish/e names no page of the quality folder',
    ])
  })

  it('puts the report pages of a ladder with no parent page in the Maintenance group, last', () => {
    const pages = [
      page('prd/a'),
      page('quality/q1', { date: '2026-12-01' }),
      page('quality/q2', { date: '2026-12-02' }),
      page('quality/q3'),
      page('quality/q4'),
    ]
    const f = file({
      groups: [{ id: 'g1', title: 'Group one' }],
      // A manual group wins over the Maintenance group.
      place: { 'prd/a': { group: 'g1' }, 'quality/q3': { group: 'g1' } },
      artifacts: {
        'polish/a': ladder(undefined, 'quality/q2', 'quality/q3'),
        'polish/b': ladder('prd/gone', 'quality/q1'),
      },
    })
    expect(outline(pages, f)).toEqual([
      '# Group one',
      '  prd/a',
      '  quality/q3',
      '# Not placed',
      '  quality/q4',
      '# Maintenance',
      '  quality/q1',
      '  quality/q2',
    ])
    expect(layout(pages, f).groups.at(-1)!.id).toBe('p-maintenance')
    // With strict, only the page with no group is a problem: the Maintenance group places a report.
    expect(treeErrors(pages, f, true)).toEqual([
      'artifacts: the parent prd/gone of polish/b names no page',
      'quality/q4 is not placed: give it a group',
    ])
  })

  it('breaks a loop of manual parents and reports it', () => {
    const pages = [page('prd/a'), page('prd/b'), page('prd/c')]
    const f = file({ place: { 'prd/a': { parent: 'prd/b' }, 'prd/b': { parent: 'prd/a' } } })
    const lines = outline(pages, f)
    expect(lines.filter(l => l.trim().startsWith('prd/')).length).toBe(3)
    expect(treeErrors(pages, f)).toEqual(['place: a loop of parents: prd/a → prd/b → prd/a'])
  })
})

describe('tree core: checks', () => {
  it('reports unknown keys, unknown parents, unknown and duplicate groups and bad URLs', () => {
    const pages = [page('prd/a'), page('adr/b')]
    const f = file({
      groups: [
        { id: 'g', title: 'G' },
        { id: 'g', title: 'G again' },
      ],
      place: {
        'prd/gone': { group: 'g' },
        'adr/b': { parent: 'prd/missing' },
        'prd/a': { group: 'nope' },
      },
      published: {
        'prd/a': { url: 'https://claude.ai/public/artifacts/1', hash: 'x' },
        tree: { url: 'http://example.com/x', hash: 'y' },
      },
    })
    expect(treeErrors(pages, f)).toEqual([
      'groups: the id g is in the list two times or more',
      'place: prd/gone names no page',
      'place: the parent prd/missing of adr/b names no page',
      'place: the group nope of prd/a is not in groups',
      'published: the url of tree must be an https://claude.ai/ URL',
    ])
  })

  it('accepts an http(s) up link and reports any other URL', () => {
    const pages = [page('prd/a')]
    const up = (url: string) => file({ up: { title: 'Bench', url } })
    expect(treeErrors(pages, up('https://bench.example.com/kb/'))).toEqual([])
    expect(treeErrors(pages, up('http://localhost:4173/kb/'))).toEqual([])
    for (const url of ['javascript:alert(1)', '../kb/', ''])
      expect(treeErrors(pages, up(url))).toEqual(['up: the url must be an http or https URL'])
  })

  it('with strict, also reports each page that is not placed', () => {
    const pages = [page('prd/a'), page('adr/b', { cites: ['prd/a'] })]
    expect(treeErrors(pages, file())).toEqual([])
    expect(treeErrors(pages, file(), true)).toEqual(['prd/a is not placed: give it a group'])
  })
})

describe('tree core: views', () => {
  it('counts the children by kind', () => {
    const pages = [
      page('prd/p'),
      page('adr/1', { cites: ['prd/p'] }),
      page('adr/2', { cites: ['prd/p'] }),
      page('design-review/r', { cites: ['prd/p'] }),
    ]
    const root = layout(pages, file()).groups[0]!.nodes[0]!
    expect(childCounts(root)).toBe('2 ADRs · 1 design review')
    expect(childCounts(root.children[0]!)).toBe('')
  })

  it('lists the changes of the 30 days up to the newest change, newest first, 50 at most', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      date: '2026-11-20',
      author: 'Sam',
      change: `c${i}`,
    }))
    const pages = [
      page('prd/a', {
        changes: [
          { date: '2026-12-01', author: 'Ann', change: 'Newest.' },
          { date: '2026-10-31', author: 'Ann', change: 'Too old.' },
          { date: '2026-11-01', author: 'Ann', change: 'Edge.' },
        ],
      }),
      page('adr/b', { changes: many }),
    ]
    const rows = whatsNew(pages)
    expect(rows.length).toBe(50)
    expect(rows[0]).toEqual({ key: 'prd/a', date: '2026-12-01', author: 'Ann', change: 'Newest.' })
    expect(rows.map(r => r.change)).not.toContain('Too old.')
    expect(whatsNew([pages[0]!]).map(r => r.change)).toEqual(['Newest.', 'Edge.'])
  })

  it('gives the publish order: each parent before its children, the tree page last', () => {
    const pages = [
      page('adr/1', { cites: ['prd/p'] }),
      page('prd/p', { cites: ['one-pager/o'] }),
      page('one-pager/o'),
      page('quality/q'),
    ]
    expect(publishOrder(pages, file())).toEqual([
      'one-pager/o',
      'prd/p',
      'adr/1',
      'quality/q',
      'tree',
    ])
  })
})

describe('tree core: initiatives from the tracker project', () => {
  it('puts a root with a tracker project in a group with the name of that project', () => {
    const project = {
      title: 'https://linear.app/acme/project/unified-viewer-chrome-0fc3c3aea6e8',
      url: 'https://linear.app/acme/project/unified-viewer-chrome-0fc3c3aea6e8',
    }
    const pages = [
      page('one-pager/a', { project }),
      page('prd/b', { cites: ['one-pager/a'] }),
      page('one-pager/c', { project: { title: 'Hold queue', url: 'https://x.test/p/1' } }),
      page('adr/0001-d'),
    ]
    expect(outline(pages, file())).toEqual([
      '# Hold queue',
      '  one-pager/c',
      '# Unified viewer chrome',
      '  one-pager/a',
      '    prd/b',
      '# Not placed',
      '  adr/0001-d',
    ])
    expect(treeErrors(pages, file(), true)).toEqual(['adr/0001-d is not placed: give it a group'])
  })

  it('keeps a manual group before the tracker project', () => {
    const pages = [
      page('one-pager/a', { project: { title: 'Hold queue', url: 'https://x.test/p/1' } }),
    ]
    const f = file({
      groups: [{ id: 'ops', title: 'Operations' }],
      place: { 'one-pager/a': { group: 'ops' } },
    })
    expect(outline(pages, f)).toEqual(['# Operations', '  one-pager/a'])
  })
})

describe('tree core: the tech tree of the ideas', () => {
  const idea = (name: string, needs: string[] = [], state = 'draft') =>
    page(`idea/${name}`, { needs: needs.map(n => `idea/${n}`), state })

  it('is empty when no idea needs an idea', () => {
    expect(techTree([idea('a'), idea('b'), page('prd/x')]).tiers).toEqual([])
  })

  it('puts each idea one tier after the last idea that it needs', () => {
    const t = techTree([idea('d', ['b', 'c']), idea('c', ['a']), idea('b'), idea('a'), idea('e')])
    expect(t.tiers.map(tier => tier.map(n => n.page.key))).toEqual([
      ['idea/a', 'idea/b', 'idea/e'],
      ['idea/c'],
      ['idea/d'],
    ])
    expect(t.edges).toEqual([
      ['idea/a', 'idea/c'],
      ['idea/b', 'idea/d'],
      ['idea/c', 'idea/d'],
    ])
  })

  it('locks an idea until each idea that it needs is accepted', () => {
    const locked = (pages: Page[]) =>
      techTree(pages)
        .tiers.flat()
        .filter(n => n.locked)
        .map(n => n.page.key)
    expect(locked([idea('a'), idea('b', ['a'])])).toEqual(['idea/b'])
    expect(locked([idea('a', [], 'accepted'), idea('b', ['a'])])).toEqual([])
  })

  it('ignores a need that is not an idea of the repo, and the idea itself', () => {
    const t = techTree([idea('a', ['a', 'gone']), idea('b', ['a']), page('prd/x')])
    expect(t.edges).toEqual([['idea/a', 'idea/b']])
  })

  it('reports a loop of needs, and draws the tree without the link that closes it', () => {
    const pages = [idea('a', ['c']), idea('b', ['a']), idea('c', ['b'])]
    const t = techTree(pages)
    expect(t.loops).toEqual([['idea/a', 'idea/c', 'idea/b', 'idea/a']])
    expect(t.tiers.flat()).toHaveLength(3)
    expect(treeErrors(pages, file())).toContain(
      'needs: a loop of ideas: idea/a → idea/c → idea/b → idea/a',
    )
  })
})
