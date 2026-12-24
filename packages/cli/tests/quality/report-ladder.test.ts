import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse, type Node } from '../../src/core/html'
import type { RoundRecord } from '../../src/polish/record'
import { measure } from '../../src/quality/measure'
import { checkReport, writeReport } from '../../src/quality/report'
import {
  LADDERS,
  PRD,
  ladderRepo,
  reportPage,
  reportUrl,
  seedLadders,
  treeJson,
} from '../polish/ladder-fixture'
import { record } from '../polish/helpers'
import { fakeRun, pyRepo } from './helpers'

// The report of a polish round shows its place in the tree (WI-6 of the polish ladder plan).

const flat = (n: Node | undefined) => (n?.text() ?? '').split(/\s+/).filter(Boolean).join(' ')
const PAGES = 'https://fernbook.example/notebooks'

/** The ladder of the branch of pyRepo (feature/tangle): round 1 of #219, under `parent`. */
const ladder = (parent?: string) => ({
  ...LADDERS['polish/wi-3-export-dialog'],
  branch: 'feature/tangle',
  ...(parent ? { parent } : { parent: undefined, parentFrom: undefined }),
  rungs: [LADDERS['polish/wi-3-export-dialog'].rungs[0]!],
})

/** A git repo with pages, a ladder for its branch, and the report of round 2 written to a folder outside it. */
async function built(
  artifacts: Record<string, unknown> | undefined,
  config = {},
  prepare: (root: string) => void = () => {},
) {
  const root = await ladderRepo({ livery: { name: 'Fernbook' }, ...config }, pyRepo())
  prepare(root)
  if (artifacts) await seedLadders(root, artifacts)
  const out = mkdtempSync(join(tmpdir(), 'skillsaw-round-'))
  const m = measure(root, { base: 'main', run: fakeRun(root) })
  const r = writeReport(root, m, undefined, {
    now: new Date('2026-12-02T10:00:00Z'),
    owner: 'Dana Okafor',
    round: record() as RoundRecord,
    out,
  })
  return { root, ...r, doc: parse(readFileSync(r.path, 'utf8')) }
}

const crumbs = (doc: Node) => doc.findAll('nav', 'sk-crumbs')[0]?.findAll('li').map(flat)
const cell = (doc: Node, name: string) => doc.findAll('dd').find(d => d.attrs['data-meta'] === name)

describe('the report of a polish round with a ladder', () => {
  it('has the crumbs of the tree, down to the work item, the PR and the round (FR-9)', async () => {
    const r = await built(
      { 'polish/feature-tangle': ladder(`${PRD}#WI-3`) },
      { tracker: { pagesUrl: PAGES } },
    )
    expect(crumbs(r.doc)).toEqual([
      'Notebooks',
      'Notebook Export Jobs',
      'PRD',
      'WI-3',
      '#219',
      'Round 2',
    ])
    const links = r.doc
      .findAll('nav', 'sk-crumbs')[0]!
      .findAll('a')
      .map(a => a.attrs.href)
    expect(links).toEqual([
      `${PAGES}/docs/index.html#group-notebooks`,
      `${PAGES}/docs/one-pagers/2026-11-02-notebook-export-jobs/index.html`,
      `${PAGES}/docs/prd/2026-11-03-notebook-export-jobs/index.html`,
      `${PAGES}/docs/prd/2026-11-03-notebook-export-jobs/index.html#WI-3`,
      'https://github.com/fernbook/notebooks/pull/219',
    ])
    expect(flat(r.doc.findAll('div', 'overline')[0])).toBe(
      'Code quality report · Polish round 2 of 5',
    )
    expect(r.summary).toContain(`Ladder: polish/feature-tangle, round 2, under ${PRD}#WI-3`)
  })

  it('has the Plan and Pull request cells, and a strip that links the earlier rounds', async () => {
    const r = await built({ 'polish/feature-tangle': ladder(`${PRD}#WI-3`) })
    expect(flat(cell(r.doc, 'plan'))).toBe('Notebook Export Jobs · WI-3')
    expect(flat(cell(r.doc, 'pr'))).toBe('#219 · Open')
    const strip = r.doc.findAll('nav', 'q-ladder')[0]!
    expect(strip.attrs['aria-label']).toBe('Rounds of #219')
    const items = strip.findAll('li')
    expect(items.map(flat)).toEqual(['Round 1 · 71 ▲', 'Round 2 · 74 ▲', 'Round 3 of 5'])
    expect(items[0]!.findAll('a')[0]!.attrs.href).toBe(reportUrl(219, 1))
    expect(items[1]!.attrs['aria-current']).toBe('page')
    expect(items[2]!.attrs.class).toBe('later')
    // The side tree is the tree of the knowledge base, with this PR marked.
    const nav = JSON.parse(r.doc.findAll('script', 'sk-nav')[0]!.text()) as {
      here: string
      groups: { projects: { docs: { key: string; href: string }[] }[] }[]
    }
    expect(nav.here).toBe('polish/feature-tangle')
    const docs = nav.groups[0]!.projects[0]!.docs
    expect(docs.find(d => d.key === 'polish/feature-tangle')!.href).toBe('#')
    expect(checkReport(r.path)).toEqual([])
  })

  it('links an earlier round with a report page in the quality folder in the bundle', async () => {
    const folder = '2026-12-01-feature-tangle'
    const l = ladder(`${PRD}#WI-3`)
    const r = await built(
      { 'polish/feature-tangle': { ...l, rungs: [{ ...l.rungs[0]!, url: `quality/${folder}` }] } },
      { tracker: { pagesUrl: PAGES } },
      root => reportPage(root, folder, '2026-12-01'),
    )
    const first = r.doc.findAll('nav', 'q-ladder')[0]!.findAll('li')[0]!
    expect(first.findAll('a')[0]!.attrs.href).toBe(
      `${PAGES}/docs/index.html#quality-2026-12-01-feature-tangle`,
    )
  })

  it('names the Maintenance group for a ladder with no parent', async () => {
    const r = await built({ 'polish/feature-tangle': ladder() })
    expect(crumbs(r.doc)).toEqual(['Maintenance', '#219', 'Round 2'])
    expect(flat(cell(r.doc, 'plan'))).toBe('None: the Maintenance group')
    expect(checkReport(r.path)).toEqual([])
  })

  it('links the published pages with their claude.ai links', async () => {
    const root = await ladderRepo({ livery: { name: 'Fernbook' } }, pyRepo())
    const tree = treeJson(root)
    writeFileSync(
      join(root, 'docs/tree.json'),
      JSON.stringify({
        ...tree,
        published: { [PRD]: { url: 'https://claude.ai/artifact/prd', hash: 'x' } },
        artifacts: { 'polish/feature-tangle': ladder(`${PRD}#WI-3`) },
      }),
    )
    const out = mkdtempSync(join(tmpdir(), 'skillsaw-round-'))
    const m = measure(root, { base: 'main', run: fakeRun(root) })
    const { path } = writeReport(root, m, undefined, { round: record() as RoundRecord, out })
    const doc = parse(readFileSync(path, 'utf8'))
    expect(
      cell(doc, 'plan')!
        .findAll('a')
        .map(a => a.attrs.href),
    ).toEqual(['https://claude.ai/artifact/prd', 'https://claude.ai/artifact/prd#WI-3'])
    // An unpublished page with no pages URL has no link that would break outside the repo.
    expect(
      doc
        .findAll('nav', 'sk-crumbs')[0]!
        .findAll('a')
        .map(a => flat(a)),
    ).toEqual(['PRD', 'WI-3', '#219'])
    // A page in the quality folder gets its place from the build of the tree, not from the ladder.
    const inRepo = writeReport(root, m, undefined, { round: record() as RoundRecord })
    expect(cell(parse(readFileSync(inRepo.path, 'utf8')), 'plan')).toBeUndefined()
  })
})

describe('the report of a polish round with no ladder', () => {
  it('is the page of today: no crumbs, no strip and no new cells (FR-9)', async () => {
    const r = await built(undefined)
    expect(readFileSync(r.path, 'utf8')).not.toContain('skillsaw:crumbs')
    expect(r.doc.findAll('nav', 'q-ladder')).toEqual([])
    expect(cell(r.doc, 'plan')).toBeUndefined()
    expect(flat(r.doc.findAll('div', 'overline')[0])).toBe('Code quality report')
    expect(r.summary.some(l => l.startsWith('Ladder:'))).toBe(false)
  })
})
