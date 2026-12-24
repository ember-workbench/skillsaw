import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse, type Node } from '../../src/core/html'
import {
  buildTree,
  hrefOf,
  keyOf,
  ladderContext,
  linkedKey,
  openWork,
  overviewText,
  publishRecord,
  readRepo,
  readTree,
  reportFrame,
  reportPage,
  reviewPlace,
  shareData,
  showTree,
  stalePages,
  treeGroups,
  viewerLadders,
  workOf,
} from '../../src/tree/tree'

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const CLAUDE = 'https://claude.ai/artifact/'

/** A small page of a kind: the parts that the tree reads. */
interface Small {
  title?: string
  status?: string
  owner?: string
  lead?: string
  cells?: string
  body?: string
  changes?: [string, string][]
}
const html = (p: Small) => `<body>
<main class="sheet"><header><h1>${p.title ?? 'A page'}</h1>
<p class="lead">${p.lead ?? ''}</p><dl class="meta">
<dd data-meta="status" data-status="${p.status ?? 'draft'}"><span class="tag">${p.status ?? 'Draft'}</span></dd>
<dd data-meta="owner">${p.owner ?? 'Sam'}</dd>${p.cells ?? ''}</dl></header>${p.body ?? ''}
<section id="changelog"><table>${(p.changes ?? []).map(([d, c]) => `<tr><td>${d}</td><td>Ann</td><td>${c}</td></tr>`).join('')}</table></section></main>`

const FOLDERS: Record<string, string> = {
  idea: 'ideas',
  'one-pager': 'one-pagers',
  prd: 'prd',
  adr: 'adr',
  walkthrough: 'walkthroughs',
  quality: 'quality',
  bug: 'bugs',
}
const pathOf = (key: string) => {
  const [kind, name] = key.split('/') as [string, string]
  return `docs/${FOLDERS[kind]}/${name}/index.html`
}

/** A repo with small pages, a tree.json and a config. */
function repo(pages: Record<string, Small>, tree: object = {}, config: object = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-tree-edges-'))
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  write('.skillsaw/config.json', JSON.stringify(config))
  for (const [key, page] of Object.entries(pages)) write(pathOf(key), html(page))
  write('docs/tree.json', JSON.stringify(tree))
  return root
}

const kb = (root: string): Node => parse(readFileSync(join(root, 'docs/index.html'), 'utf8'))
const link = (path: string, text = 'x') => `<a href="${path}">${text}</a>`
const rung = (round: number, over: object = {}) => ({
  round,
  date: `2026-12-0${round}`,
  author: 'Sam',
  url: `${CLAUDE}r${round}`,
  head: 'abc',
  health: [70, 80],
  open: {},
  ...over,
})
const ladder = (over: object = {}) => ({
  title: 'A branch',
  branch: 'feat/x',
  state: 'open',
  rungs: [rung(1)],
  ...over,
})

describe('the pages of the repo', () => {
  it('reads the cells, the links and the work items of each page', () => {
    const cells = `<dd data-meta="date"> 2026-11-05 </dd><dd data-meta="idea">${link('../../ideas/i/index.html')}<a>y</a></dd>
      <dd data-meta="tracker" data-tracker="project"><a>n</a>${link('https://t.dev/p', '')}</dd><dd>z</dd>`
    const root = repo({
      'idea/i': {
        cells: `<dd data-meta="needs">${link('../j')}<a>x</a>${link('../../none')}</dd><dd data-meta="created">soon</dd>`,
      },
      'idea/j': {},
      'prd/p': {
        cells,
        changes: [['2026-12-01', 'Made.']],
        body: '<article class="work" id="WI-1" data-issue="AB-1"><h3>WI-1 One</h3></article><article class="work" id="x"></article><article class="work"></article><article class="work" id="WI-2"></article>',
      },
    })
    mkdirSync(join(root, 'docs/prd/empty'))
    mkdirSync(join(root, 'docs/prd/other'))
    writeFileSync(join(root, 'docs/prd/other/index.html'), '<p>not a page</p>')
    writeFileSync(join(root, 'docs/prd/index.html'), 'x')
    writeFileSync(join(root, 'docs/prd/file.txt'), 'x')
    const { pages, files } = readRepo(root)
    expect([...files.keys()].sort()).toEqual(['idea/i', 'idea/j', 'prd/index', 'prd/p'])
    expect(pages.map(p => [p.key, p.date, p.cites, p.needs])).toEqual([
      ['idea/i', '', ['idea/j'], ['idea/j']],
      ['idea/j', '', [], []],
      ['prd/p', '2026-11-05', ['idea/i'], undefined],
    ])
    expect(pages[2]).toMatchObject({
      title: 'A page',
      owner: 'Sam',
      changes: [{ date: '2026-12-01', author: 'Ann', change: 'Made.' }],
      project: { title: 'https://t.dev/p', url: 'https://t.dev/p' },
      workItems: [
        { id: 'WI-1', title: 'One', issue: 'AB-1' },
        { id: 'WI-2', title: '', issue: '' },
      ],
    })
    expect(pages[0]!.workItems).toBeUndefined()
    expect(pages[0]!.project).toBeUndefined()
    expect(ladderContext(root)).toMatchObject({
      dir: 'docs',
      pages: [{ key: 'idea/i', path: 'docs/ideas/i/index.html', workItems: [] }, {}, {}],
    })
    expect('pagesUrl' in ladderContext(root)).toBe(false)
  })

  it.each([
    ['../b', 'b'],
    ['../b/', 'b'],
    ['../b/index.html?x#y', 'b'],
    ['../c', undefined],
    ['', undefined],
    ['#x', undefined],
    ['/docs/b', undefined],
    ['https://a.dev', undefined],
  ])('finds the page of the link "%s"', (href, want) => {
    expect(linkedKey('docs/a/index.html', href, new Map([['docs/b/index.html', 'b']]))).toBe(want)
  })

  it('finds a key from a key, a folder or a file', () => {
    const root = repo({ 'prd/p': {} })
    const r = readRepo(root)
    for (const target of ['prd/p', 'docs/prd/p', 'docs/prd/p/index.html'])
      expect(keyOf(r, target)).toBe('prd/p')
    for (const target of ['tree', 'docs', 'docs/index.html']) expect(keyOf(r, target)).toBe('tree')
    expect(() => keyOf(r, 'docs/none')).toThrow('docs/none is not a page of the tree')
  })
})

describe('tree.json', () => {
  const NOT_LIST = 'groups must be a list of { id, title }'
  const LADDERS = 'artifacts must be an object of ladders'
  const BUNDLE = 'bundle must be { assets'
  const bad = (over: object) => ({ artifacts: { 'polish/x': ladder(over) } })
  it.each([
    [[], 'must be a JSON object'],
    [{ title: 5 }, 'title and owner must be strings'],
    [{ owner: null }, 'title and owner must be strings'],
    [{ groups: {} }, NOT_LIST],
    [{ groups: [null] }, NOT_LIST],
    [{ groups: [{ id: 'a' }] }, NOT_LIST],
    [{ groups: [{ title: 'a' }] }, NOT_LIST],
    [{ place: [] }, 'place must be an object'],
    [{ place: { a: 1 } }, 'place must be an object'],
    [{ published: [] }, 'published must be an object'],
    [{ published: { a: null } }, 'published must be an object'],
    [{ up: null }, 'up must be { title, url }'],
    [{ up: { title: 'x' } }, 'up must be { title, url }'],
    [{ up: { url: 'x' } }, 'up must be { title, url }'],
    [{ bundle: [] }, BUNDLE],
    [{ bundle: { assets: 'x' } }, BUNDLE],
    [{ bundle: { exclude: 'x' } }, BUNDLE],
    [{ bundle: { exclude: [1] } }, BUNDLE],
    [{ artifacts: [] }, LADDERS],
    [{ artifacts: { a: null } }, LADDERS],
    [bad({ title: 1 }), LADDERS],
    [bad({ branch: 1 }), LADDERS],
    [bad({ state: 'x' }), LADDERS],
    [bad({ rungs: {} }), LADDERS],
    [bad({ rungs: [null] }), LADDERS],
    [bad({ rungs: [rung(1, { round: 1.5 })] }), LADDERS],
    [bad({ rungs: [rung(1, { head: 1 })] }), LADDERS],
    [bad({ rungs: [rung(1, { health: [1] })] }), LADDERS],
    [bad({ rungs: [rung(1, { health: [1, 'x'] })] }), LADDERS],
    [bad({ rungs: [rung(1, { open: null })] }), LADDERS],
    [bad({ rungs: [rung(1, { findings: {} })] }), LADDERS],
  ])('refuses %j', (value, message) => {
    const root = repo({}, value)
    expect(() => readTree(root, 'docs')).toThrow(`docs/tree.json: ${message}`)
  })

  it('accepts the settings of a bundle, a ladder with no health, and no file', () => {
    const value = {
      title: 'T',
      up: { title: 'U', url: 'https://u.dev' },
      bundle: { assets: 'files', exclude: ['prd/p'] },
      artifacts: {
        'polish/x': ladder({ rungs: [rung(1, { health: [null, null], findings: [] })] }),
      },
    }
    const root = repo({}, value)
    expect(readTree(root, 'docs')).toEqual({
      owner: 'skillsaw',
      groups: [],
      place: {},
      published: {},
      ...value,
    })
    for (const bundle of [{}, { assets: 'cdn' }]) {
      writeFileSync(join(root, 'docs/tree.json'), JSON.stringify({ bundle }))
      expect(readTree(root, 'docs').bundle).toEqual(bundle)
    }
    writeFileSync(join(root, 'docs/tree.json'), '{')
    expect(() => readTree(root, 'docs')).toThrow('docs/tree.json is not valid JSON')
    rmSync(join(root, 'docs/tree.json'))
    expect(readTree(root, 'docs').title).toBe('Knowledge base')
  })
})

describe('the links of a page', () => {
  it('gives the published link, the link under the pages URL, or a relative link', () => {
    const tree = {
      title: 'KB',
      published: { 'prd/p': { url: `${CLAUDE}p`, hash: '' }, 'adr/a': { url: 'x', hash: '' } },
    }
    const pages = { 'prd/p': { title: 'Plan' }, 'adr/a': {} }
    const plain = repo(pages, tree)
    const hosted = repo(pages, tree, { tracker: { pagesUrl: 'https://h.dev/k/' } })
    const at = (root: string, key: string, local?: boolean) =>
      hrefOf(readRepo(root), readTree(root, 'docs'), key, pathOf('prd/z'), local)
    expect(at(plain, 'prd/p')).toBe(`${CLAUDE}p`)
    expect(at(plain, 'prd/p', true)).toBe('../p/index.html')
    expect(at(plain, 'adr/a')).toBe('../../adr/a/index.html')
    expect(at(plain, 'tree')).toBe('../../index.html')
    for (const pagesUrl of ['h.dev', 'ftp://h.dev'])
      expect(at(repo(pages, tree, { tracker: { pagesUrl } }), 'adr/a')).toBe(
        '../../adr/a/index.html',
      )
    expect(at(hosted, 'adr/a')).toBe('https://h.dev/k/docs/adr/a/index.html')
    const share = (root: string, key: string) =>
      shareData(readRepo(root), readTree(root, 'docs'), key)
    expect(share(plain, 'prd/p')).toEqual({ key: 'prd/p', title: 'Plan', links: [] })
    expect(share(plain, 'prd/z').title).toBe('prd/z')
    expect(share(plain, 'prd/index').title).toBe('Product requirements')
    expect(share(plain, 'odd/index').title).toBe('odd/index')
    expect(share(hosted, 'tree')).toEqual({
      key: 'tree',
      title: 'KB',
      publicBase: 'https://h.dev/k',
      links: [{ kind: 'public', url: 'https://h.dev/k/docs/index.html' }],
    })
    expect(share(hosted, 'prd/z').links).toEqual([])
    expect(ladderContext(hosted).pagesUrl).toBe('https://h.dev/k/')
    expect(reportPage(plain, 'quality/r')).toEqual({ path: 'docs/quality/r/index.html' })
    expect(reportPage(hosted, 'quality/r').url).toMatch(
      /^https:\/\/h\.dev\/k\/docs\/index\.html#.*quality/,
    )
    const team = repo(pages, { published: { tree: { url: `${CLAUDE}t`, hash: '' } } })
    expect(reportPage(team, 'quality/r').url).toMatch(/^https:\/\/claude\.ai\/artifact\/t#/)
  })
})

describe('the knowledge base page', () => {
  it('writes the item of a page with its lead, its facts and the page that replaces it', () => {
    const cite = `<dd data-meta="idea">${link('../../ideas/i')}</dd>`
    const root = repo({
      'idea/i': {
        title: 'The idea',
        lead: 'Same lead.',
        changes: [['2026-12-01', 'A']],
        cells: `<dd data-meta="tracker" data-tracker="project">${link('https://t.dev/p', 'Plan')}</dd>`,
      },
      'prd/a': { title: 'Old', status: 'superseded', cells: cite, lead: 'Same lead.' },
      'prd/b': {
        title: 'Other',
        status: 'rejected',
        cells: cite,
        lead: 'Own lead.',
        body: '<p id="FR-1"></p>',
      },
      'prd/c': { title: 'Bare', cells: cite, owner: 'Sam' },
    })
    const edit = (key: string, href: string) => {
      const file = join(root, pathOf(key))
      writeFileSync(
        file,
        readFileSync(file, 'utf8').replace('</span></dd>', `</span>${link(href)}</dd>`),
      )
    }
    edit('prd/a', '../b')
    edit('prd/b', 'https://n.dev')
    buildTree(root)
    const pane = kb(root).byId('p-idea-i')!
    const items = pane.findAll('li').map(li => flat(li.text()))
    expect(items).toEqual([
      'The idea DraftChanged 2026-12-01.',
      'Old superseded Replaced by Other.',
      'Other rejectedOwn lead. 1 FR. Replaced by https://n.dev.',
      'Bare Draft',
    ])
    expect(pane.findAll('li').map(li => 'data-old' in li.attrs)).toEqual([false, true, true, false])
    expect(flat(pane.findAll('p', 'kb-tags')[0]!.text())).toBe('DraftSamPlanChanged 2026-12-01')
    expect(pane.findAll('p', 'kb-lead').map(p => p.text())).toEqual(['Same lead.'])
    expect(
      pane
        .findAll('div', 'kb-row')
        .map(r => [r.attrs['data-kind'], r.findAll('p', 'kb-none').length]),
    ).toEqual([
      ['one-pager', 1],
      ['idea', 0],
      ['prd', 0],
      ['adr', 1],
      ['walkthrough', 1],
    ])
    const alone = repo({ 'bug/b': { owner: 'Bo' } })
    buildTree(alone)
    const bare = kb(alone).byId('p-bug-b')!
    expect(bare.findAll('p', 'kb-lead')).toEqual([])
    expect(flat(bare.findAll('p', 'kb-tags')[0]!.text())).toBe('DraftBo')
    expect(
      kb(alone)
        .findAll('dd')
        .find(d => d.attrs['data-meta'] === 'date')!
        .text(),
    ).toBe('')
  })

  it('draws the tech tree with its places, its lines and the locked ideas', () => {
    const needs = (...ids: string[]) => ({
      cells: `<dd data-meta="needs">${ids.map(i => link(`../${i}`)).join('')}</dd>`,
    })
    const root = repo({
      'idea/a': { title: 'A title of more than twenty-eight', status: 'accepted' },
      'idea/b': { title: 'Second' },
      'idea/c': { title: 'Third', ...needs('a', 'b') },
      'idea/d': { title: 'Fourth', ...needs('a') },
    })
    buildTree(root)
    const pane = kb(root).byId('tech-tree')!
    expect(pane.findAll('li').map(li => flat(li.text()))).toEqual([
      'Tier 1: A title of more than twenty-eight (accepted); Second (Draft)',
      'Tier 2: Third (Draft, locked, needs A title of more than twenty-eight, Second); Fourth (Draft, needs A title of more than twenty-eight)',
    ])
    expect(pane.findAll('path').map(p => p.attrs.d)).toEqual([
      'M220 28C256 28 256 28 292 28',
      'M220 104C256 104 256 28 292 28',
      'M220 28C256 28 256 104 292 104',
    ])
    const nodes = pane.findAll('a', 'kb-tt-node')
    expect(nodes.map(n => n.findAll('text').map(t => t.text()))).toEqual([
      ['A title of more than twenty…', 'accepted'],
      ['Second', 'Draft'],
      ['Third', 'Draft · locked'],
      ['Fourth', 'Draft'],
    ])
    expect(nodes[2]!.attrs).toMatchObject({
      href: 'ideas/c/index.html',
      'data-locked': '',
      'aria-label': 'Third, Draft, needs A title of more than twenty-eight, Second',
    })
    expect('data-locked' in nodes[3]!.attrs).toBe(false)
    const places = nodes[3]!.findAll().map(n => [n.tag, n.attrs.x, n.attrs.y])
    expect(places).toEqual([
      ['title', undefined, undefined],
      ['rect', '292', '76'],
      ['text', '304', '99'],
      ['text', '304', '118'],
    ])
    expect(pane.findAll('svg')[0]!.attrs).toMatchObject({
      viewbox: '-2 -2 516 136',
      width: '516',
      height: '136',
    })
  })

  it('cuts a long title in the tech tree between two characters', () => {
    const root = repo({
      'idea/a': { title: `${'x'.repeat(26)}\u{1F4A1}\u{1F4A1} more` },
      'idea/b': { cells: `<dd data-meta="needs">${link('../a')}</dd>` },
    })
    buildTree(root)
    const text = kb(root).byId('tech-tree')!.findAll('text')[0]!.text()
    expect(text).toBe(`${'x'.repeat(26)}\u{1F4A1}…`)
  })

  it('writes the crumbs with the up link, the livery name and the kind for a title that repeats', () => {
    const pages = {
      'idea/i': { title: 'Same' },
      'prd/p': { title: 'Same', cells: `<dd data-meta="idea">${link('../../ideas/i')}</dd>` },
    }
    const crumbs = (config: object, tree: object, path = pathOf('prd/p')) => {
      const root = repo(pages, tree, config)
      writeFileSync(join(root, 'docs/prd/index.html'), '<body><main></main></body>')
      buildTree(root)
      const nav = parse(readFileSync(join(root, path), 'utf8')).findAll('nav', 'sk-crumbs')[0]!
      return nav.findAll('li').map(li => flat(li.text()))
    }
    expect(crumbs({}, {})).toEqual(['Knowledge base', 'Not placed', 'Same', 'PRD'])
    const up = { up: { title: 'Family', url: 'https://f.dev' }, title: 'KB' }
    const named = { livery: { name: 'Acme' } }
    expect(crumbs(named, up)).toEqual(['Family', 'Not placed', 'Same', 'PRD'])
    expect(crumbs({}, up, 'docs/index.html')).toEqual(['Family', 'KB'])
    expect(crumbs(named, up, 'docs/index.html')).toEqual(['Family'])
    expect(crumbs({}, { up: { title: 'F', url: 'javascript:x' } }, 'docs/prd/index.html')).toEqual([
      'F javascript:x',
      'Knowledge base',
      'Product requirements',
    ])
  })
})

describe('the ladders of the polish rounds', () => {
  const work = (...ids: string[]) =>
    ids.map(id => `<article class="work" id="${id}"><h3>${id} Item</h3></article>`).join('')
  const pages = {
    'prd/p': { title: 'Plan', body: work('WI-1', 'WI-2') },
    'quality/q': { title: 'Report Q' },
    'quality/r': { title: 'Report R' },
    'quality/s': { title: 'Report S' },
  }
  const artifacts = {
    'polish/feat-a': ladder({
      title: 'A',
      branch: 'feat/a',
      pr: 7,
      prUrl: 'https://g.dev/7',
      parent: 'prd/p#WI-1',
      rungs: [rung(1), rung(2, { rounds: 3 })],
    }),
    'polish/feat-b': ladder({
      title: 'B',
      branch: 'feat/b',
      parent: 'prd/p#WI-1',
      rungs: [rung(1, { url: 'x', health: [null, null] })],
    }),
    'polish/feat-c': ladder({ title: 'C', branch: 'feat/c', parent: 'prd/p' }),
    'polish/feat-d': ladder({
      title: 'D',
      branch: 'feat/d',
      rungs: [rung(1, { url: 'quality/q' }), rung(2, { url: 'quality/r' })],
    }),
    'polish/feat-e': ladder({ title: 'E', branch: 'feat/e', state: 'merged', rungs: [] }),
  }

  it('writes the Polish row and the Maintenance pane', () => {
    const root = repo(pages, { artifacts, place: { 'quality/s': { group: 'none' } } })
    buildTree(root)
    const doc = kb(root)
    const row = doc.byId('p-prd-p')!.findAll('div', 'kb-row').at(-1)!
    expect(row.attrs['data-kind']).toBe('polish')
    expect(row.findAll('p', 'kb-wi-h').map(p => flat(p.text()))).toEqual([
      'Plan',
      'WI-1 Item 2 PRs · 3 rounds · health 80',
    ])
    expect(
      row
        .findAll('li', 'kb-pr')
        .map(li => [li.attrs['data-status'], ...li.findAll('a').map(a => a.attrs.href)]),
    ).toEqual([
      ['up', `${CLAUDE}r1`, `${CLAUDE}r1`],
      ['up', 'https://g.dev/7', `${CLAUDE}r1`, `${CLAUDE}r2`],
      [undefined, undefined],
    ])
    expect(row.findAll('p', 'kb-none').map(p => p.text())).toEqual(['WI-2: no pull request yet.'])
    const pane = doc.byId('p-maintenance')!
    expect(flat(pane.findAll('p', 'kb-tags')[0]!.text())).toBe(
      'Auto group2 PRs · 2 rounds · health 80Changed 2026-12-02',
    )
    const reports = pane.findAll('div', 'kb-row').at(-1)!
    expect(reports.findAll('a').map(a => a.attrs.href)).toEqual([
      'quality/q/index.html',
      'quality/r/index.html',
    ])
    const nav = JSON.parse(doc.findAll('script', 'sk-nav')[0]!.text())
    expect(nav.groups.at(-1)).toMatchObject({
      title: 'Maintenance',
      projects: [
        {
          href: '#p-maintenance',
          docs: [
            { key: 'polish/feat-d', label: 'PR', href: 'quality/r/index.html' },
            { key: 'quality/q' },
            { key: 'quality/r' },
            { key: 'polish/feat-e', href: '#' },
          ],
        },
      ],
    })
    expect(nav.groups.at(-1).projects[0].docs[1].status).toBeUndefined()
    expect(nav.groups[0].projects[0].docs.map((d: { key: string }) => d.key)).toEqual([
      'prd/p',
      'polish/feat-c',
      'polish/feat-a',
      'polish/feat-b',
    ])
    const feed = doc
      .byId('whats-new')!
      .findAll('tr')
      .slice(1)
      .map(tr => tr.findAll('a')[0]?.attrs.href)
    expect(feed).toEqual([
      `${CLAUDE}r2`,
      'quality/r/index.html',
      `${CLAUDE}r1`,
      undefined,
      `${CLAUDE}r1`,
      'quality/q/index.html',
    ])
    // A page lists no ladder, and a report lists only itself.
    const navAt = (key: string) =>
      JSON.parse(
        parse(readFileSync(join(root, pathOf(key)), 'utf8'))
          .findAll('script', 'sk-nav')[0]!
          .text(),
      )
    const keys = (key: string) =>
      navAt(key).groups.flatMap((g: { projects: { docs: { key: string }[] }[] }) =>
        g.projects.flatMap(p => p.docs.map(d => d.key)),
      )
    expect(keys('prd/p')).toEqual(['prd/p'])
    expect(keys('quality/r')).toEqual(['prd/p', 'quality/r'])
    expect(navAt('prd/p')).toMatchObject({ here: 'prd/p', kb: '../../index.html' })
  })

  it('leaves out an empty date, and puts a report with no ladder of its own last', () => {
    const only = repo(
      { 'quality/q': {}, 'quality/r': {} },
      {
        artifacts: {
          'polish/x': ladder({ rungs: [] }),
          'polish/y': ladder({ rungs: [rung(1, { url: 'quality/r' })] }),
        },
        groups: [{ id: 'p-maintenance', title: 'M' }],
        place: { 'quality/q': { group: 'p-maintenance' } },
      },
    )
    buildTree(only)
    const pane = kb(only).byId('p-maintenance')!
    expect(
      pane
        .findAll('div', 'kb-row')
        .at(-1)!
        .findAll('a')
        .map(a => a.attrs.href),
    ).toEqual(['quality/r/index.html', 'quality/q/index.html'])
    const empty = repo({ 'prd/p': {} }, { artifacts: { 'polish/x': ladder({ rungs: [] }) } })
    buildTree(empty)
    const tags = kb(empty).byId('p-maintenance')!.findAll('p', 'kb-tags')[0]!
    expect(flat(tags.text())).toBe('Auto group1 PR · 0 rounds')
    expect(kb(empty).byId('p-maintenance')!.findAll('div', 'kb-row')).toHaveLength(1)
  })

  it('gives the frame of a report under a work item, in Maintenance and with no ladder', () => {
    const tree = {
      artifacts,
      published: { tree: { url: `${CLAUDE}t`, hash: '' } },
      up: { title: 'Family', url: 'https://f.dev' },
      groups: [{ id: 'g', title: 'Group' }],
      place: { 'prd/p': { group: 'g' } },
    }
    const root = repo(pages, tree)
    const f = reportFrame(root, 'feat/a', { round: 2, score: { before: 80, after: 75 } })!
    const items = (text: string, tag = 'li') =>
      parse(text)
        .findAll(tag)
        .map(n => flat(n.text()))
    expect(items(f.crumbs)).toEqual([
      'Family',
      'Knowledge base',
      'Group',
      'Plan',
      'WI-1',
      '#7',
      'Round 2',
    ])
    expect(f.overline).toBe(' · Polish round 2 of 3')
    expect(items(f.meta, 'dd')).toEqual(['Plan · WI-1', '#7 · Open'])
    expect(items(f.strip)).toEqual(['Round 1 · 80 ▲', 'Round 2 · 75 ▼', 'Round 3 of 3'])
    expect(
      parse(f.strip)
        .findAll('a')
        .map(a => a.attrs.href),
    ).toEqual([`${CLAUDE}r1`, `${CLAUDE}t`])
    expect(f.line).toBe('Ladder: polish/feat-a, round 2, under prd/p#WI-1')
    const c = reportFrame(
      repo(pages, { ...tree, up: undefined }, { livery: { name: 'Acme' } }),
      'feat/c',
      { round: 1, rounds: 1 },
    )!
    expect(items(c.crumbs)).toEqual(['Group', 'Plan', 'C', 'Round 1'])
    expect(items(c.meta, 'dd')).toEqual(['Plan', 'None yet'])
    expect(items(c.strip)).toEqual(['Round 1'])
    const e = reportFrame(root, 'feat/e', { round: 1 })!
    expect(items(e.crumbs)).toEqual(['Family', 'Knowledge base', 'Maintenance', 'E', 'Round 1'])
    expect(items(e.meta, 'dd')).toEqual(['None: the Maintenance group', 'None yet'])
    expect(e.overline).toBe(' · Polish round 1')
    expect(e.line).toBe('Ladder: polish/feat-e, round 1, under the Maintenance group')
    expect(reportFrame(root, 'none', { round: 1 })).toBeUndefined()
    expect(reviewPlace(root, 'none', 1)).toBeUndefined()
  })

  it('gives the place of a round, with the links that open from outside the repo', () => {
    const published = {
      tree: { url: `${CLAUDE}t`, hash: '' },
      'prd/p': { url: `${CLAUDE}p`, hash: '' },
    }
    const root = repo(pages, { artifacts, published })
    expect(reviewPlace(root, 'feat/a', 2)).toEqual({
      crumbs: [
        { label: 'Not placed', href: `${CLAUDE}t#group-not-placed` },
        { label: 'Plan', href: `${CLAUDE}p` },
        { label: 'WI-1', href: `${CLAUDE}p#WI-1` },
        { label: '#7', href: 'https://g.dev/7' },
        { label: 'Round 2' },
      ],
      earlier: [{ round: 1, health: [70, 80], url: `${CLAUDE}r1` }],
      kb: { label: 'Knowledge base: WI-1', href: `${CLAUDE}t#p-prd-p` },
      date: '2026-12-02',
    })
    const c = reviewPlace(root, 'feat/c', 9)!
    expect(c.kb).toEqual({ label: 'Knowledge base: Plan', href: `${CLAUDE}t#p-prd-p` })
    expect('date' in c).toBe(false)
    const d = reviewPlace(root, 'feat/d', 2)!
    expect(d.kb).toEqual({ label: 'Knowledge base: Maintenance', href: `${CLAUDE}t#p-maintenance` })
    expect(d.earlier[0]!.url).toMatch(/^https:\/\/claude\.ai\/artifact\/t#.*quality/)
    const lost = ladder({ branch: 'feat/z', parent: 'prd/none#WI-9' })
    const gone = repo(pages, { artifacts: { 'polish/feat-z': lost } })
    expect(reviewPlace(gone, 'feat/z', 1)!.kb.label).toBe('Knowledge base: WI-9')
    const plain = repo(pages, { artifacts })
    expect(reviewPlace(plain, 'feat/a', 1)!.crumbs.slice(0, 3)).toEqual([
      { label: 'Not placed' },
      { label: 'Plan' },
      { label: 'WI-1' },
    ])
    expect(reviewPlace(plain, 'feat/d', 2)!.earlier[0]!.url).toBe('')
    expect(reviewPlace(plain, 'feat/b', 2)!.earlier[0]!.url).toBe('')
  })

  it('gives the pull requests of the viewer, with the reports that are in the bundle', () => {
    const root = repo(pages, { artifacts }, { tracker: { pagesUrl: 'https://h.dev' } })
    const [r, tree] = [readRepo(root), readTree(root, 'docs')]
    const none = new Set<string>()
    const all = viewerLadders(r, tree, none)
    const node = treeGroups(r, tree, none)[0]!.nodes[0]!
    expect(all.project(node)).toEqual([
      { key: 'polish/feat-c', title: 'C', state: 'open', href: `${CLAUDE}r1` },
      { key: 'polish/feat-a', title: '#7 A', state: 'open', href: `${CLAUDE}r2` },
    ])
    expect(all.maintenance).toEqual([
      {
        key: 'polish/feat-d',
        title: 'D',
        state: 'open',
        href: expect.stringMatching(/^#.*quality/),
        reports: ['quality/q', 'quality/r'],
      },
    ])
    const out = new Set(['quality/r', 'prd/p'])
    const less = viewerLadders(r, tree, out)
    expect(less.maintenance.map(l => [l.key, l.href])).toEqual([
      ['polish/feat-a', `${CLAUDE}r2`],
      ['polish/feat-d', 'https://h.dev/docs/quality/r/index.html'],
      ['polish/feat-c', `${CLAUDE}r1`],
    ])
    const overview = parse(overviewText(r, tree, out))
    expect(overview.byId('p-prd-p')).toBeUndefined()
    expect(
      overview
        .byId('p-maintenance')!
        .findAll('div', 'kb-row')
        .at(-1)!
        .findAll('a')
        .map(a => a.attrs.href),
    ).toEqual(['quality/q/index.html'])
  })
})

describe('the actions', () => {
  const chain = {
    'idea/i': { title: 'Idea', status: 'accepted' },
    'prd/p': { title: 'Plan', cells: `<dd data-meta="idea">${link('../../ideas/i')}</dd>` },
    'bug/b': { title: 'Bug', status: 'released' },
    'bug/c': {
      title: 'Open bug',
      status: 'reported',
      cells: '<dd data-meta="created">2026-01-01</dd>',
    },
    'idea/o': { title: 'Old', status: 'rejected' },
    'adr/a': { title: 'Alone' },
  }

  it('prints the tree, and gives the work of a page', () => {
    const root = repo(chain)
    expect(showTree(root)).toEqual([
      'Not placed',
      '  bug/c  reported  Open bug',
      '  adr/a  draft  Alone',
      '  bug/b  released  Bug',
      '  idea/i  accepted  Idea',
      '    prd/p  draft  Plan',
      '  idea/o  rejected  Old',
    ])
    expect(openWork(root).map(w => [w.key, w.process, w.next?.id])).toEqual([
      ['bug/c', 'bug', 'repro'],
      ['idea/i', 'feature', 'prd'],
    ])
    expect(workOf(root, 'prd/p')).toMatchObject({
      key: 'idea/i',
      path: 'docs/ideas/i/index.html',
      next: { path: 'docs/prd/p/index.html' },
    })
    expect('next' in workOf(root, 'bug/b')).toBe(false)
    expect(() => workOf(root, 'adr/a')).toThrow('adr/a is in no feature and no bug')
  })

  it('records a publish, and lists the pages that differ from their published copy', () => {
    const root = repo({ 'prd/p': {}, 'adr/a': {} })
    expect(() => publishRecord(root, 'prd/p', 'https://x.dev')).toThrow(
      'must be an https://claude.ai/ URL',
    )
    expect(() => publishRecord(root, 'tree', `${CLAUDE}t`)).toThrow(
      'docs/index.html is not there; run `tree build`',
    )
    const stale = () => stalePages(root).map(([key]) => key)
    expect(stale()).toEqual(['adr/a', 'prd/p'])
    buildTree(root)
    expect(stale()).toEqual(['adr/a', 'prd/p', 'tree'])
    expect(publishRecord(root, 'docs/prd/p', `${CLAUDE}p`)).toBe('prd/p')
    // The link of the page is new in the crumbs of the other pages, not in its own file.
    expect(stale()).toEqual(['adr/a', 'tree'])
    const json = join(root, 'docs/tree.json')
    const tree = JSON.parse(readFileSync(json, 'utf8'))
    tree.published.tree = { url: `${CLAUDE}t`, hash: '', pages: {} }
    writeFileSync(json, JSON.stringify(tree))
    expect(stalePages(root, () => true).map(([key]) => key)).toEqual(['tree'])
    expect(stalePages(root, () => false)).toEqual([])
  })

  it('never writes over another index.html, and writes nothing with no page', () => {
    const root = repo({ 'prd/p': {} })
    writeFileSync(join(root, 'docs/index.html'), 'mine')
    expect(() => buildTree(root)).toThrow(
      'docs/index.html is not a knowledge base page of skillsaw',
    )
    const none = repo({})
    expect(buildTree(none)).toBeUndefined()
    expect(existsSync(join(none, 'docs/index.html'))).toBe(false)
    rmSync(join(root, 'docs/index.html'))
    rmSync(join(root, 'docs/tree.json'))
    expect(buildTree(root)).toEqual({
      path: 'docs/index.html',
      pages: 1,
      groups: 1,
      links: { path: 'docs/links.json', issues: 0, items: 0 },
    })
    expect(existsSync(join(root, 'docs/tree.json'))).toBe(true)
    expect(buildTree(root)).toEqual({ path: 'docs/index.html', pages: 1, groups: 1 })
  })
})

describe('a folder of the knowledge base that is not there', () => {
  it('is made by a build and by a publish record', () => {
    for (const use of [
      (root: string) => buildTree(root),
      (root: string) => publishRecord(root, 'idea/i', `${CLAUDE}i`),
    ]) {
      const root = repo({ 'idea/i': {} }, {}, { docs: { tree: 'site/kb' } })
      use(root)
      expect(existsSync(join(root, 'site/kb/index.html'))).toBe(true)
      expect(existsSync(join(root, 'site/kb/tree.json'))).toBe(true)
    }
  })
})
