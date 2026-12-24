import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { splitStyle, vendorVersion } from '../../src/bundle/assets'
import { planBundle, type Plan } from '../../src/bundle/bundle'
import type { ViewerData, ViewerDoc } from '../../src/bundle/data'
import { mapText } from '../../src/bundle/map'
import { changesOf, digestOf } from '../../src/bundle/record'

const doc = (key: string, over: Partial<ViewerDoc> = {}): ViewerDoc => ({
  key,
  kind: 'adr',
  label: 'ADR',
  title: key,
  status: '',
  date: '',
  lead: '',
  path: `${key}/index.html`,
  link: key.replace('/', '-'),
  depth: 0,
  sections: [],
  ...over,
})

const pr = (key: string, href: string) => ({ key, title: key.toUpperCase(), state: 'open', href })
const project = (docs: ViewerDoc[], over: object = {}) => ({
  key: docs[0]!.key,
  title: 'P',
  pane: 'p',
  docs,
  ...over,
})

const DATA: ViewerData = {
  title: 'Books',
  owner: 'Sam',
  lead: '',
  cli: '1',
  mode: 'cdn',
  overview: 'overview.html',
  groups: [
    {
      id: 'g',
      title: '',
      projects: [
        project(
          [
            doc('adr/1', {
              title: 'A [b]',
              status: 'Accepted',
              date: '2026-12-01',
              md: 'adr/1/index.md',
            }),
            doc('adr/2', { depth: 1 }),
          ],
          { prs: [pr('x', 'https://claude.ai/r/1')] },
        ),
      ],
    },
    { id: 'empty', title: 'Empty', projects: [] },
    {
      id: 'm',
      title: 'Not shown',
      projects: [
        project([doc('quality/1')], { ladder: 'y' }),
        project([doc('quality/2')], { ladder: 'gone' }),
      ],
    },
  ],
  maintenance: { title: 'Maintenance', project: 'p', pane: 'm', prs: [pr('y', '#quality-1')] },
  indexes: [
    {
      key: 'adr/index',
      kind: 'adr',
      title: 'ADRs',
      path: 'adr/index.html',
      md: 'adr/index.md',
      link: 'adr',
    },
    {
      key: 'quality/index',
      kind: 'quality',
      title: 'Reports',
      path: 'quality/index.html',
      link: 'quality',
    },
  ],
}
const link = (l: string) => `at#${l}`
const NONE = '(no Markdown: a browser draws its text)'

describe('mapText', () => {
  it('gives each section in order, with the report pages under their pull request', () => {
    const lines = mapText(DATA, link).split('\n')
    expect(lines[2]).toMatch(/^> 4 pages in 2 groups\. Each link opens/)
    expect([...lines.slice(0, 2), ...lines.slice(3)]).toEqual([
      '# Books',
      '',
      '',
      '## Not placed',
      '',
      '- [A \\[b\\]](adr/1/index.md): ADR · Accepted · changed 2026-12-01 · at#adr-1',
      `  - adr/2 ${NONE}: ADR · at#adr-2`,
      '  - Pull request X: open · last polish report https://claude.ai/r/1',
      '',
      '## Maintenance',
      '',
      '- Pull request Y: open · last polish report at#quality-1',
      `  - quality/1 ${NONE}: ADR · at#quality-1`,
      `- quality/2 ${NONE}: ADR · at#quality-2`,
      '',
      '## Indexes',
      '',
      '- [ADRs](adr/index.md): at#adr',
      '- Reports: at#quality',
      '',
    ])
  })

  it('leaves out an empty section', () => {
    const one = [project([doc('adr/1')])]
    const small: ViewerData = {
      ...DATA,
      groups: [{ id: 'g', title: 'G', projects: one }],
      maintenance: { ...DATA.maintenance!, prs: [] },
      indexes: [],
    }
    const map = mapText(small, link)
    expect(map).toContain('> 1 page in 1 group. Each')
    expect(map.split('\n').slice(3)).toEqual([
      '',
      '## G',
      '',
      `- adr/1 ${NONE}: ADR · at#adr-1`,
      '',
    ])
    expect(mapText({ ...small, maintenance: undefined }, link)).toBe(map)
    // Report pages with no pull request still give the section.
    const alone = { ...DATA, maintenance: { ...DATA.maintenance!, prs: [] } }
    expect(mapText(alone, link)).toContain('## Maintenance\n\n- quality/1')
  })
})

describe('changesOf', () => {
  const files = new Map<string, string>([
    ['index.html', 'v'],
    ['assets/a.js', 'a'],
    ['adr/1/index.html', 'one'],
    ['adr/2/index.html', 'two'],
  ])
  const plan = { files, data: DATA } as unknown as Plan
  const now = digestOf(files, DATA)
  const record = { url: 'u', ...now }

  it('lists the changed files, and the files to remove with the root files first', () => {
    const last = {
      ...record,
      assets: ['a.js', 'old.js'],
      root: 'other',
      pages: { ...now.pages, 'adr/2': 'other', 'adr/9': 'gone', 'adr/8': 'gone' },
    }
    const old = {
      files: ['zebra.txt', 'llms.txt', 'index.html', 'adr/1/index.html'],
      guess: (key: string) => (key === 'adr/9' ? 'adr/9/index.html' : undefined),
    }
    expect(changesOf(plan, last, old)).toEqual({
      changed: new Set(['index.html', 'adr/2/index.html']),
      remove: ['llms.txt', 'adr/9/index.html', 'adr/9/index.md', 'assets/old.js', 'zebra.txt'],
      replace: false,
    })
  })

  it('has no change after the same publish, and replaces all with no record of the pages', () => {
    expect(changesOf(plan, record, { files: [] })).toEqual({
      changed: new Set(),
      remove: [],
      replace: false,
    })
    const none = { url: 'u', hash: 'h' }
    expect(changesOf(plan, none, { files: ['x'] })).toEqual({
      changed: new Set(files.keys()),
      remove: [],
      replace: true,
    })
  })
})

describe('the parts of a bundle', () => {
  it('refuses a repo with no pages', () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-bundle-'))
    expect(() => planBundle(root)).toThrow('the repo has no pages: the bundle needs one or more')
  })

  it('gives no part for an empty style, and no version for a licence that is not there', () => {
    expect(splitStyle(' \n')).toEqual([])
    const file = join(mkdtempSync(join(tmpdir(), 'skillsaw-bundle-')), 'lib.LICENSE.txt')
    expect(vendorVersion(file, 'lib')).toBeUndefined()
    writeFileSync(file, 'lib 1.2.3\nMIT')
    expect([vendorVersion(file, 'lib'), vendorVersion(file, 'other')]).toEqual(['1.2.3', undefined])
  })
})
