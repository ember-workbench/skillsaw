import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { parse, type Node } from '../../src/core/html'
import {
  LADDERS,
  PRD_DIR,
  ladderRepo,
  reportPage,
  reportUrl,
  seedLadders,
} from '../polish/ladder-fixture'

// The ladders of the polish rounds in the knowledge base page (WI-4 and WI-5 of the plan).

const PANE = 'p-one-pager-2026-11-02-notebook-export-jobs'
const flat = (n: Node | undefined) => (n?.text() ?? '').split(/\s+/).filter(Boolean).join(' ')
const kb = (root: string) => parse(readFileSync(join(root, 'docs/index.html'), 'utf8'))
const navOf = (doc: Node) =>
  JSON.parse(doc.findAll('script', 'sk-nav')[0]!.text()) as {
    groups: {
      title: string
      projects: {
        title: string
        href: string
        docs: { key: string; label: string; title: string; href: string }[]
      }[]
    }[]
  }

async function run(root: string, ...argv: string[]) {
  const out: string[] = []
  const io: IO = { cwd: root, out: l => out.push(l), err: l => out.push(l) }
  const code = await main(argv, io)
  return { code, out: out.join('\n') }
}

afterEach(() => vi.useRealTimers())

describe('the Polish row of a project pane', () => {
  it('has one block for each work item with a ladder, in the order of the PRD (FR-5)', async () => {
    const root = await ladderRepo()
    await seedLadders(root)
    const pane = kb(root).byId(PANE)!
    const rows = pane.findAll('div', 'kb-row').map(r => r.attrs['data-kind'])
    expect(rows.slice(rows.indexOf('walkthrough'))).toEqual(['walkthrough', 'polish'])
    const polish = pane.findAll('div', 'kb-row').find(r => r.attrs['data-kind'] === 'polish')!
    const blocks = polish.findAll('div', 'kb-wi')
    expect(blocks.map(b => flat(b.findAll('p', 'kb-wi-h')[0]))).toEqual([
      'WI-1 ExportJob model and ExportWorker',
      'WI-2 Endpoints to start and read an export job',
      'WI-3 Export dialog with progress and download',
    ])
    expect(blocks[0]!.findAll('p', 'kb-wi-h')[0]!.findAll('a')[0]!.attrs.href).toBe(
      'prd/2026-11-03-notebook-export-jobs/index.html#WI-1',
    )
    const pr = blocks[2]!.findAll('li', 'kb-pr')[0]!
    expect(pr.findAll('a')[0]!.attrs.href).toBe('https://github.com/fernbook/notebooks/pull/219')
    expect(flat(pr.findAll('a')[0])).toBe('#219 Export dialog with progress')
    expect(flat(pr.findAll('span', 'tag')[0])).toBe('Open · 74')
    expect(
      pr
        .findAll('ol', 'kb-rungs')[0]!
        .findAll('a')
        .map(a => [flat(a), a.attrs.href]),
    ).toEqual([
      ['R1 71 ▲', reportUrl(219, 1)],
      ['R2 74 ▲', reportUrl(219, 2)],
    ])
    expect(flat(pr.findAll('p')[0])).toBe(
      '2 rounds · health 68 → 74 · 1 open Nit · round 2 of 5 · changed 2026-12-02.',
    )
    expect(flat(polish.findAll('p', 'kb-none').at(-1))).toBe('WI-4 and WI-5: no pull request yet.')
  })

  it('is not there for a project with no ladder', async () => {
    const root = await ladderRepo()
    expect(
      kb(root)
        .findAll('div', 'kb-row')
        .some(r => r.attrs['data-kind'] === 'polish'),
    ).toBe(false)
    expect(kb(root).byId('p-maintenance')).toBeUndefined()
  })

  it('rolls up the ladders on the PRD row and in the tags of the project (FR-6)', async () => {
    const root = await ladderRepo()
    await seedLadders(root)
    const pane = kb(root).byId(PANE)!
    expect(flat(pane.findAll('span', 'kb-roll')[0])).toBe('3 PRs · 7 rounds · health 74–81')
    const prd = pane.findAll('div', 'kb-row').find(r => r.attrs['data-kind'] === 'prd')!
    expect(flat(prd.findAll('p', 'kb-roll-line')[0])).toBe(
      'Polish: 3 PRs · 7 rounds · health 74–81 · 1 open Nit.',
    )
  })

  it('tags each ladder with the PR state and the health, in an element with the direction (FR-7)', async () => {
    const root = await ladderRepo()
    const down = {
      ...LADDERS['polish/wi-1-model'],
      rungs: [{ ...LADDERS['polish/wi-1-model'].rungs[0]!, health: [72, 70] }],
    }
    await seedLadders(root, { ...LADDERS, 'polish/wi-1-model': down })
    const prs = kb(root).byId(PANE)!.findAll('li', 'kb-pr')
    expect(prs.map(p => [p.attrs['data-status'], flat(p.findAll('span', 'tag')[0])])).toEqual([
      ['down', 'Merged · 70'],
      ['up', 'Merged · 79'],
      ['up', 'Open · 74'],
    ])
  })
})

describe('the Maintenance group', () => {
  it('has the ladders with no parent, the newest first, and tree check --strict passes (FR-4)', async () => {
    const root = await ladderRepo()
    await seedLadders(root)
    const pane = kb(root).byId('p-maintenance')!
    expect(flat(pane.findAll('p', 'kb-path')[0])).toBe('Maintenance')
    expect(flat(pane.findAll('h2')[0])).toBe('Pull requests with no plan')
    expect(pane.findAll('li', 'kb-pr').map(p => flat(p.findAll('a')[0]))).toEqual([
      '#226 Update the PDF library',
      '#224 Fix the label of the export button',
    ])
    expect((await run(root, 'tree', 'check', '--strict')).code).toBe(0)
  })
})

describe("What's new", () => {
  it('has one row for each round, which links the report (FR-8)', async () => {
    const root = await ladderRepo()
    await seedLadders(root)
    const rows = kb(root)
      .byId('whats-new')!
      .findAll('tr')
      .map(tr => tr.findAll('td').map(flat))
    expect(rows).toContainEqual([
      '2026-12-02',
      '#219 Export dialog with progress',
      'Dana Okafor (agent)',
      'Polish round 2 of 5: health 71 → 74. 1 open Nit.',
    ])
    const link = kb(root)
      .byId('whats-new')!
      .findAll('a')
      .find(a => flat(a) === '#219 Export dialog with progress')!
    expect(link.attrs.href).toBe(reportUrl(219, 2))
  })
})

describe('the side tree', () => {
  it('lists the PRs only in the knowledge base, so a round changes no other page (NFR-1)', async () => {
    const root = await ladderRepo()
    const nav = navOf(kb(root))
    await seedLadders(root)
    const after = navOf(kb(root))
    const project = after.groups[0]!.projects[0]!
    expect(project.docs.filter(d => d.label === 'PR').map(d => [d.title, d.href])).toEqual([
      ['#212 Add the ExportJob model and the worker', reportUrl(212, 3)],
      ['#215 Endpoints to start and read a job', reportUrl(215, 2)],
      ['#219 Export dialog with progress', reportUrl(219, 2)],
    ])
    expect(after.groups.at(-1)).toEqual({
      title: 'Maintenance',
      projects: [
        {
          title: 'Pull requests with no plan',
          href: '#p-maintenance',
          docs: [
            {
              key: 'polish/bump-pdf',
              label: 'PR',
              title: '#226 Update the PDF library',
              href: reportUrl(226, 2),
            },
            {
              key: 'polish/fix-label',
              label: 'PR',
              title: '#224 Fix the label of the export button',
              href: reportUrl(224, 1),
            },
          ],
        },
      ],
    })
    expect(nav.groups.length).toBe(1)
    const prd = parse(readFileSync(join(root, PRD_DIR, 'index.html'), 'utf8'))
    expect(JSON.stringify(navOf(prd))).not.toContain('polish/')
  })

  it('makes only the knowledge base stale after a new rung', async () => {
    const root = await ladderRepo()
    await seedLadders(root)
    // A publish changes the links in the other pages: publish again until no page is stale.
    for (let pass = 0; pass < 3; pass++) {
      const out = (await run(root, 'tree', 'stale')).out
      if (out === 'none') break
      for (const key of out.split('\n').map(l => l.split(/\s+/)[0]!))
        await run(
          root,
          'tree',
          'publish-record',
          key,
          '--url',
          `https://claude.ai/artifact/${key.replace(/\W+/g, '-')}`,
        )
    }
    expect((await run(root, 'tree', 'stale')).out).toBe('none')
    const more = {
      ...LADDERS['polish/bump-pdf'],
      rungs: [
        ...LADDERS['polish/bump-pdf'].rungs,
        { ...LADDERS['polish/bump-pdf'].rungs[1]!, round: 3, date: '2026-12-04' },
      ],
    }
    await seedLadders(root, { ...LADDERS, 'polish/bump-pdf': more })
    expect((await run(root, 'tree', 'stale')).out).toBe('tree  docs/index.html')
  })
})

describe('a ladder of report pages in the quality folder (report=repo)', () => {
  const R1 = 'quality/2026-12-01-wi-3-export-dialog'
  const R2 = 'quality/2026-12-02-wi-3-export-dialog'
  const WI3 = LADDERS['polish/wi-3-export-dialog']

  /** The ladder of WI-3, with the page key of a report page in the quality folder in each rung. */
  async function repoLadder(config: Record<string, unknown> = {}) {
    const root = await ladderRepo(config)
    reportPage(root, R1.slice('quality/'.length), '2026-12-01')
    reportPage(root, R2.slice('quality/'.length))
    const rungs = [
      { ...WI3.rungs[0]!, url: R1 },
      { ...WI3.rungs[1]!, url: R2 },
    ]
    await seedLadders(root, { 'polish/wi-3-export-dialog': { ...WI3, rungs } })
    return root
  }

  it('places each report page under the PRD of the ladder, not in Not placed', async () => {
    const root = await repoLadder()
    const row = kb(root)
      .byId(PANE)!
      .findAll('div', 'kb-row')
      .find(r => r.attrs['data-kind'] === 'quality')!
    expect(row.findAll('a').map(a => a.attrs.href)).toEqual([
      `${R1}/index.html`,
      `${R2}/index.html`,
    ])
    expect(navOf(kb(root)).groups.map(g => g.title)).toEqual(['Notebooks'])
    const page = parse(readFileSync(join(root, 'docs', R2, 'index.html'), 'utf8'))
    expect(page.findAll('nav', 'sk-crumbs')[0]!.findAll('li').map(flat)).toEqual([
      'Knowledge base',
      'Notebooks',
      'Notebook Export Jobs',
      'PRD',
      'Code quality: 2026-12-02-wi-3-export-dialog',
    ])
    expect((await run(root, 'tree', 'check', '--strict')).code).toBe(0)
  })

  it("links each rung, the side tree entry and the What's new row to the report page", async () => {
    const root = await repoLadder()
    const pr = kb(root).byId(PANE)!.findAll('li', 'kb-pr')[0]!
    expect(
      pr
        .findAll('ol', 'kb-rungs')[0]!
        .findAll('a')
        .map(a => [flat(a), a.attrs.href]),
    ).toEqual([
      ['R1 71 ▲', `${R1}/index.html`],
      ['R2 74 ▲', `${R2}/index.html`],
    ])
    const entry = navOf(kb(root)).groups[0]!.projects[0]!.docs.find(d => d.label === 'PR')!
    expect([entry.title, entry.href]).toEqual([
      '#219 Export dialog with progress',
      `${R2}/index.html`,
    ])
    const feed = kb(root)
      .byId('whats-new')!
      .findAll('a')
      .find(a => flat(a) === '#219 Export dialog with progress')!
    expect(feed.attrs.href).toBe(`${R2}/index.html`)
  })

  it('links the report page under tracker.pagesUrl, and the PR to the last report with no PR link', async () => {
    const pages = 'https://fernbook.example/notebooks'
    const root = await repoLadder({ tracker: { pagesUrl: pages } })
    const rungs = [{ ...WI3.rungs[0]!, url: R1 }]
    // JSON leaves out the key with no value: the ladder has no PR link.
    await seedLadders(root, { 'polish/wi-3-export-dialog': { ...WI3, prUrl: undefined, rungs } })
    const pr = kb(root).byId(PANE)!.findAll('li', 'kb-pr')[0]!
    expect(pr.findAll('a').map(a => a.attrs.href)).toEqual([
      `${pages}/docs/${R1}/index.html`,
      `${pages}/docs/${R1}/index.html`,
    ])
  })
})

describe('the report pages of a ladder with no parent (report=repo)', () => {
  const RB = 'quality/2026-12-03-bump-pdf'
  const RF = 'quality/2026-12-01-fix-label'
  const BUMP = LADDERS['polish/bump-pdf']
  const FIX = LADDERS['polish/fix-label']

  /** The two ladders of the Maintenance group, with a report page of the repo in the last rung. */
  async function maintenanceRepo() {
    const root = await ladderRepo()
    reportPage(root, RB.slice('quality/'.length), '2026-12-03')
    reportPage(root, RF.slice('quality/'.length), '2026-12-01')
    await seedLadders(root, {
      ...LADDERS,
      'polish/bump-pdf': { ...BUMP, rungs: [BUMP.rungs[0]!, { ...BUMP.rungs[1]!, url: RB }] },
      'polish/fix-label': { ...FIX, rungs: [{ ...FIX.rungs[0]!, url: RF }] },
    })
    return root
  }

  it('puts them in the Maintenance group, next to their ladder, and not in Not placed', async () => {
    const root = await maintenanceRepo()
    const nav = navOf(kb(root))
    expect(nav.groups.map(g => g.title)).toEqual(['Notebooks', 'Maintenance'])
    expect(nav.groups.at(-1)!.projects).toEqual([
      {
        title: 'Pull requests with no plan',
        href: '#p-maintenance',
        docs: [
          {
            key: 'polish/bump-pdf',
            label: 'PR',
            title: '#226 Update the PDF library',
            href: `${RB}/index.html`,
          },
          {
            key: RB,
            label: 'Quality report',
            title: 'Code quality: 2026-12-03-bump-pdf',
            href: `${RB}/index.html`,
          },
          {
            key: 'polish/fix-label',
            label: 'PR',
            title: '#224 Fix the label of the export button',
            href: `${RF}/index.html`,
          },
          {
            key: RF,
            label: 'Quality report',
            title: 'Code quality: 2026-12-01-fix-label',
            href: `${RF}/index.html`,
          },
        ],
      },
    ])
    expect((await run(root, 'tree', 'check', '--strict')).code).toBe(0)
  })

  it('lists them in the Maintenance pane, and gives no pane of their own', async () => {
    const root = await maintenanceRepo()
    const doc = kb(root)
    expect(doc.byId(`p-${RB.replace('/', '-')}`)).toBeUndefined()
    const row = doc
      .byId('p-maintenance')!
      .findAll('div', 'kb-row')
      .find(r => r.attrs['data-kind'] === 'quality')!
    expect(row.findAll('a').map(a => [flat(a), a.attrs.href])).toEqual([
      ['Code quality: 2026-12-03-bump-pdf', `${RB}/index.html`],
      ['Code quality: 2026-12-01-fix-label', `${RF}/index.html`],
    ])
  })

  it('gives each report page the crumbs of the Maintenance group', async () => {
    const root = await maintenanceRepo()
    const page = parse(readFileSync(join(root, 'docs', RF, 'index.html'), 'utf8'))
    const crumbs = page.findAll('nav', 'sk-crumbs')[0]!
    expect(crumbs.findAll('li').map(flat)).toEqual([
      'Knowledge base',
      'Maintenance',
      'Code quality: 2026-12-01-fix-label',
    ])
    expect(crumbs.findAll('a').map(a => a.attrs.href)).toEqual([
      '../../index.html',
      '../../index.html#p-maintenance',
    ])
    // The side tree of a report lists only its own entry, in the Maintenance group (DEC-4).
    expect(navOf(page).groups.at(-1)).toEqual({
      title: 'Maintenance',
      projects: [
        {
          title: 'Pull requests with no plan',
          href: '../../index.html#p-maintenance',
          docs: [
            {
              key: RF,
              label: 'Quality report',
              title: 'Code quality: 2026-12-01-fix-label',
              href: '#',
            },
          ],
        },
      ],
    })
  })
})

describe('the build', () => {
  it('writes the same files on two different days (NFR-2)', async () => {
    const root = await ladderRepo()
    await seedLadders(root)
    const copy = mkdtempSync(join(tmpdir(), 'skillsaw-ladder-copy-'))
    cpSync(join(root, 'docs'), copy, { recursive: true })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-15T08:00:00Z'))
    await run(root, 'tree', 'build')
    const files = (dir: string): string[] =>
      readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => join(e.parentPath, e.name).slice(dir.length))
        .sort()
    expect(files(join(root, 'docs'))).toEqual(files(copy))
    for (const f of files(copy))
      expect(readFileSync(join(root, 'docs', f), 'utf8'), f).toBe(
        readFileSync(join(copy, f), 'utf8'),
      )
  })

  it('builds an older rung with no findings list as today, next to a rung with one (FR-1)', async () => {
    // The rung strip of pull request 219: the label, the title and the link of each rung.
    const strip219 = (root: string) => {
      const pr = kb(root)
        .byId(PANE)!
        .findAll('li', 'kb-pr')
        .find(p => p.findAll('a')[0]?.attrs.href === LADDERS['polish/wi-3-export-dialog'].prUrl)
      return pr
        ?.findAll('ol', 'kb-rungs')[0]
        ?.findAll('li')
        .map(li => [flat(li), li.findAll('a')[0]?.attrs.title, li.findAll('a')[0]?.attrs.href])
    }
    const today = await ladderRepo()
    await seedLadders(today)
    const root = await ladderRepo()
    const WI3 = LADDERS['polish/wi-3-export-dialog']
    const old = WI3.rungs[0]!
    expect(old).not.toHaveProperty('findings')
    const rungs = [old, { ...WI3.rungs[1]!, findings: [] }]
    await seedLadders(root, { ...LADDERS, 'polish/wi-3-export-dialog': { ...WI3, rungs } })
    const r = await run(root, 'tree', 'build')
    expect(r.code).toBe(0)
    expect(strip219(root)!.map(([text]) => text)).toEqual(['R1 71 ▲', 'R2 74 ▲'])
    expect(strip219(root)).toEqual(strip219(today))
  })

  it('refuses a rung whose findings are not a list (FR-1)', async () => {
    const root = await ladderRepo()
    const WI3 = LADDERS['polish/wi-3-export-dialog']
    const rungs = [{ ...WI3.rungs[0]!, findings: 'none' }]
    await seedLadders(root, { 'polish/wi-3-export-dialog': { ...WI3, rungs } })
    const r = await run(root, 'tree', 'build')
    expect(r.code).not.toBe(0)
    expect(r.out).toMatch(/artifacts must be an object of ladders/)
  })
})
