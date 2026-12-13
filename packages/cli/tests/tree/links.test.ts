import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { issueId } from '../../src/tree/links'

function makeRepo(): string {
  return mkdtempSync(join(tmpdir(), 'skillsaw-links-'))
}

async function run(root: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd: root, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

const OP = 'docs/one-pagers/2026-11-30-lattice'
const PRD = 'docs/prd/2026-12-01-lattice-plan'
const ADR = 'docs/adr/0001-port-tests-first'
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8')
const links = (root: string) => JSON.parse(read(root, 'docs/links.json')) as Record<string, unknown>

function edit(root: string, path: string, change: (text: string) => string) {
  const file = join(root, path, 'index.html')
  writeFileSync(file, change(readFileSync(file, 'utf8')))
}

/** A one-pager, a PRD with its one-pager and an ADR on DEC-2, made with the real commands. */
async function lattice(): Promise<string> {
  const root = makeRepo()
  for (const argv of [
    ['one-pager', 'new', 'lattice', '--title', 'Lattice', '--owner', 'Ann', '--date', '2026-11-30'],
    ['one-pager', 'new', 'x', '--title', 'X', '--owner', 'Ann', '--date', '2026-11-29'],
    [
      'prd',
      'new',
      'lattice-plan',
      '--title',
      'Lattice plan',
      '--owner',
      'Ann',
      '--one-pager',
      OP,
      '--date',
      '2026-12-01',
    ],
    [
      'adr',
      'new',
      'port-tests-first',
      '--title',
      'Port tests first',
      '--owner',
      'Bo',
      '--prd',
      PRD,
      '--decision',
      'DEC-2',
      '--epic',
      'https://linear.app/workbench/project/lattice',
      '--date',
      '2026-12-02',
    ],
  ]) {
    const made = await run(root, ...argv)
    expect(made.code, made.err).toBe(0)
  }
  return root
}

/** Gives the work items of the template issues, a title, and a requirement to DEC-2. */
function plan(root: string) {
  edit(root, PRD, text =>
    text
      .replace(
        '<article class="work" id="WI-1" data-depends="" data-reqs="FR-1 NFR-1" data-estimate="3" data-team="{{Backend}}" data-issue="">',
        '<article class="work" id="WI-1" data-depends="" data-reqs="FR-1 NFR-1" data-estimate="3" data-team="{{Backend}}" data-issue="https://linear.app/workbench/issue/LAT-42/port-tests">',
      )
      .replace('{{Issue title, as the tracker will show it}}', 'Port the &lt;virtualizer&gt; tests')
      .replace(
        'data-estimate="2" data-team="{{Frontend}}" data-issue="">',
        'data-estimate="2" data-team="{{Frontend}}" data-issue="https://github.com/ember-workbench/kiln/issues/12">',
      )
      .replace('{{Issue title}}', 'Cards view')
      .replace(
        '<article class="decision" id="DEC-2" data-kind="technical" data-reqs="">',
        '<article class="decision" id="DEC-2" data-kind="technical" data-reqs="FR-1">',
      )
      .replace(
        '</section>\n\n<section id="future-work">',
        `  <article class="work" id="WI-3" data-depends="WI-2 WI-1" data-reqs="NFR-2" data-estimate="2" data-estimate-min="1" data-estimate-max="5" data-state="started" data-team="web" data-issue="https://acme.atlassian.net/browse/SHOP-7">
    <h3><span class="work-id">WI-3</span>Jira item<span data-status="building"><span class="tag">In progress</span></span><span class="pts">2 points</span></h3>
    <p>Scope.</p>
  </article>
  <article class="work" id="WI-4" data-depends="" data-reqs="" data-estimate="1" data-team="web" data-issue="https://linear.app/workbench/issue/LAT-42">
    <h3><span class="work-id">WI-4</span>Second item of LAT-42</h3>
    <p>Scope.</p>
  </article>
  <article class="work" id="WI-5" data-depends="" data-reqs="" data-estimate="1" data-team="web" data-issue="https://tickets.example.com/view?id=77">
    <h3><span class="work-id">WI-5</span>Other tracker</h3>
    <p>Scope.</p>
  </article>
</section>\n\n<section id="future-work">`,
      ),
  )
}

const PRD_KEY = 'prd/2026-12-01-lattice-plan'
const ADR_KEY = 'adr/0001-port-tests-first'

describe('links.json of tree build (FR-1 of the Kiln links PRD, FR-7 of the Kiln Tracker PRD)', () => {
  it('reads the issue ID with the rules of Linear, Jira and GitHub', () => {
    expect(issueId('https://linear.app/workbench/issue/LAT-42/port-tests')).toBe('LAT-42')
    expect(issueId('https://linear.app/workbench/issue/LAT-42')).toBe('LAT-42')
    expect(issueId('https://acme.atlassian.net/browse/SHOP-7')).toBe('SHOP-7')
    expect(issueId('https://github.com/ember-workbench/kiln/issues/12')).toBe(
      'ember-workbench/kiln#12',
    )
    expect(issueId('https://github.com/ember-workbench/kiln/pull/31')).toBe(
      'ember-workbench/kiln#31',
    )
    expect(issueId('LAT-42')).toBe('LAT-42')
    expect(issueId('https://tickets.example.com/view?id=77')).toBe(
      'https://tickets.example.com/view?id=77',
    )
  })

  it('maps each issue to its work items, with the requirements, decisions, ADRs, estimates, team and state of each', async () => {
    const root = await lattice()
    plan(root)

    const built = await run(root, 'tree', 'build')

    expect(built.out.split('\n')).toEqual([
      'docs/index.html: 4 pages in 1 group',
      'docs/links.json: 4 issues, 5 work items',
    ])
    // Version 2 (Kiln Tracker FR-7): the three estimates, the team and the state of each item.
    // A card with no range has no minimum and no maximum, and a card with no state has none.
    const item = (fields: Record<string, unknown>) => ({
      issue: null,
      reqs: [],
      decisions: [],
      adrs: [],
      depends: [],
      min: null,
      median: 1,
      max: null,
      team: 'web',
      state: null,
      ...fields,
    })
    expect(links(root)).toEqual({
      version: 2,
      tracker: null,
      issues: {
        'LAT-42': [`${PRD_KEY}#WI-1`, `${PRD_KEY}#WI-4`],
        'SHOP-7': [`${PRD_KEY}#WI-3`],
        'ember-workbench/kiln#12': [`${PRD_KEY}#WI-2`],
        'https://tickets.example.com/view?id=77': [`${PRD_KEY}#WI-5`],
      },
      items: {
        [`${PRD_KEY}#WI-1`]: item({
          title: 'Port the <virtualizer> tests',
          issue: 'https://linear.app/workbench/issue/LAT-42/port-tests',
          reqs: ['FR-1', 'NFR-1'],
          decisions: ['DEC-2'],
          adrs: [ADR_KEY],
          median: 3,
          team: '{{Backend}}',
        }),
        [`${PRD_KEY}#WI-2`]: item({
          title: 'Cards view',
          issue: 'https://github.com/ember-workbench/kiln/issues/12',
          reqs: ['FR-1'],
          decisions: ['DEC-2'],
          adrs: [ADR_KEY],
          depends: ['WI-1'],
          median: 2,
          team: '{{Frontend}}',
        }),
        [`${PRD_KEY}#WI-3`]: item({
          title: 'Jira item',
          issue: 'https://acme.atlassian.net/browse/SHOP-7',
          reqs: ['NFR-2'],
          depends: ['WI-2', 'WI-1'],
          min: 1,
          median: 2,
          max: 5,
          state: 'started',
        }),
        [`${PRD_KEY}#WI-4`]: item({
          title: 'Second item of LAT-42',
          issue: 'https://linear.app/workbench/issue/LAT-42',
        }),
        [`${PRD_KEY}#WI-5`]: item({
          title: 'Other tracker',
          issue: 'https://tickets.example.com/view?id=77',
        }),
      },
      pages: {
        'one-pager/2026-11-29-x': {
          title: 'X',
          kind: 'one-pager',
          path: 'docs/one-pagers/2026-11-29-x/index.html',
          onePager: null,
          tracker: null,
        },
        'one-pager/2026-11-30-lattice': {
          title: 'Lattice',
          kind: 'one-pager',
          path: `${OP}/index.html`,
          onePager: null,
          tracker: null,
        },
        [PRD_KEY]: {
          title: 'Lattice plan',
          kind: 'prd',
          path: `${PRD}/index.html`,
          onePager: 'one-pager/2026-11-30-lattice',
          tracker: null,
        },
        [ADR_KEY]: {
          title: 'Port tests first',
          kind: 'adr',
          path: `${ADR}/index.html`,
          onePager: null,
          tracker: { kind: 'epic', url: 'https://linear.app/workbench/project/lattice' },
        },
      },
    })
  })

  it('writes the keys in sorted order and no time, and writes nothing when the plan does not change (NFR-2)', async () => {
    const root = await lattice()
    plan(root)
    await run(root, 'tree', 'build')
    const text = read(root, 'docs/links.json')
    const sorted = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(sorted)
        : v !== null && typeof v === 'object'
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map(k => [k, sorted((v as Record<string, unknown>)[k])]),
            )
          : v
    expect(text).toBe(`${JSON.stringify(sorted(JSON.parse(text)), null, 2)}\n`)

    const again = await run(root, 'tree', 'build')

    expect(again.out).toBe('docs/index.html: 4 pages in 1 group')
    expect(read(root, 'docs/links.json')).toBe(text)
  })

  it('does not change for a page of another kind, such as a quality report', async () => {
    const root = await lattice()
    plan(root)
    await run(root, 'tree', 'build')
    const text = read(root, 'docs/links.json')
    mkdirSync(join(root, 'docs/quality'), { recursive: true })
    cpSync(join(root, ADR), join(root, 'docs/quality/2026-12-04-feat-x'), { recursive: true })

    const built = await run(root, 'tree', 'build')

    expect(built.out).toBe('docs/index.html: 5 pages in 1 group')
    expect(read(root, 'docs/links.json')).toBe(text)
  })

  it('copies kind, space and issueUrl of the tracker config, and not pagesUrl', async () => {
    const root = await lattice()
    const set = await run(
      root,
      'tracker',
      'set',
      '--kind',
      'linear',
      '--space',
      'LAT',
      '--pages-url',
      'https://docs.example.com/lattice/',
      '--issue-url',
      'https://linear.app/workbench/issue/{id}',
    )
    expect(set.code, set.err).toBe(0)

    await run(root, 'tree', 'build')

    expect(links(root).tracker).toEqual({
      kind: 'linear',
      space: 'LAT',
      issueUrl: 'https://linear.app/workbench/issue/{id}',
    })
  })

  it('refuses an issue URL with no {id}', async () => {
    const root = makeRepo()

    const set = await run(root, 'tracker', 'set', '--issue-url', 'https://linear.app/workbench')

    expect(set.code).toBe(2)
    expect(set.err).toContain('--issue-url must be an https URL with {id} in it')
  })

  it('lists each work item with no issue, and has no issues', async () => {
    const root = await lattice()

    await run(root, 'tree', 'build')

    const file = links(root)
    expect(file.issues).toEqual({})
    expect(Object.keys(file.items as object)).toEqual([`${PRD_KEY}#WI-1`, `${PRD_KEY}#WI-2`])
  })

  it('writes no links.json in a repo with no pages', async () => {
    const root = makeRepo()

    await run(root, 'tree', 'build')

    expect(existsSync(join(root, 'docs/links.json'))).toBe(false)
  })
})
