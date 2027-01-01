// A polish round that commits its report page into the quality folder (`report=repo`): the rung of
// the round, the place of the report under the plan, the files of the round commit, and the side
// tree of the other pages (NFR-3 and DEC-4 of the Kiln links PRD).
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { polishCommand } from '../../src/commands/polish'
import type { IO } from '../../src/core/command'
import type { RoundRecord } from '../../src/polish/record'
import { measure } from '@skillsaw/analysis'
import { writeReport } from '../../src/quality/report'
import { showTree } from '../../src/tree/tree'
import { fakeExec, fakeFetch, record } from '../polish/helpers'
import { fakeRun, pyRepo } from './helpers'

interface Nav {
  here: string
  groups: { title: string; projects: { title: string; docs: { key: string }[] }[] }[]
}
const navOf = (root: string, path: string): Nav =>
  JSON.parse(
    /<script type="application\/json" class="sk-nav">([\s\S]*?)<\/script>/.exec(
      readFileSync(join(root, path), 'utf8'),
    )![1]!,
  ) as Nav
const keys = (nav: Nav) => nav.groups.flatMap(g => g.projects.flatMap(p => p.docs.map(d => d.key)))

/** Each file under `docs/` and `.skillsaw/` with its text. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else out.set(relative(root, p), readFileSync(p, 'utf8'))
    }
  }
  for (const top of ['docs', '.skillsaw']) walk(join(root, top))
  return out
}

/** The files that are new or changed between two snapshots, sorted. */
const changed = (before: Map<string, string>, after: Map<string, string>) =>
  [...after].filter(([file, text]) => before.get(file) !== text).map(([file]) => file)

const PLAN = 'docs/prd/2026-11-03-hold'

/** git on the branch of the repo, and gh with pull request 31, whose body links the plan. */
const gh = fakeExec(c => {
  if (c.cmd === 'git' && c.args.includes('--show-current')) return { stdout: 'feature/tangle\n' }
  if (c.cmd === 'git' && c.args.includes('user.name')) return { stdout: 'Dev\n' }
  if (c.cmd === 'gh' && c.args[0] === 'pr' && c.args[1] === 'view')
    return {
      stdout: JSON.stringify({
        number: 31,
        title: 'Untangle the sample',
        body: `Builds [the plan](${PLAN}/index.html).`,
        url: 'https://github.com/acme/hold/pull/31',
      }),
    }
  return undefined
})

describe('a round that commits its report page', () => {
  const root = pyRepo()
  const io: IO = { cwd: root, out: () => {}, err: () => {} }
  const run = (...argv: string[]) => main(argv, io)
  /** Step 8 of polish-once with report=repo: the report, then the rung with its page key. */
  const round = async (n: number, hour: number) => {
    const made = writeReport(root, measure(root, { base: 'main', run: fakeRun(root) }), undefined, {
      now: new Date(`2026-12-02T${hour}:00:00Z`),
      owner: 'Dev',
      round: record() as RoundRecord,
    })
    // The agent reads the page key from the last line of the summary.
    const key = made.summary.at(-1)!.replace(/^Page key: /, '')
    const file = join(root, `round-${n}.json`)
    writeFileSync(file, JSON.stringify({ ...record(), round: n, report: key }))
    const deps = {
      fetch: fakeFetch().fetch,
      env: {},
      home: mkdtempSync(join(tmpdir(), 'polish-home-')),
      now: () => Date.parse('2026-12-02T12:00:00Z'),
    }
    const code = await polishCommand(gh.exec, deps).run(['ladder', 'add', '--record', file], io)
    expect(code).toBe(0)
    return made
  }
  let first: Awaited<ReturnType<typeof round>>
  let before: Map<string, string>
  let second: Awaited<ReturnType<typeof round>>
  let after: Map<string, string>

  beforeAll(async () => {
    await run(
      'one-pager',
      'new',
      'hold',
      '--title',
      'Hold',
      '--owner',
      'Ann',
      '--date',
      '2026-11-02',
    )
    await run(
      'prd',
      'new',
      'hold',
      '--title',
      'Hold PRD',
      '--owner',
      'Ann',
      '--one-pager',
      'docs/one-pagers/2026-11-02-hold',
      '--date',
      '2026-11-03',
    )
    await run('prd', 'build', `${PLAN}/index.html`)
    await run('tree', 'build')
    first = await round(1, 10)
    await run('tree', 'build')
    before = snapshot(root)
    second = await round(2, 11)
    after = snapshot(root)
  }, 60_000)

  it('ends the summary with the page key of the new folder', () => {
    expect(first.summary.at(-1)).toBe('Page key: quality/2026-12-02-feature-tangle')
    expect(second.summary.at(-1)).toBe('Page key: quality/2026-12-02-feature-tangle-02')
  })

  it('adds a rung with the page key of the report to the ladder of the branch', () => {
    const tree = JSON.parse(after.get('docs/tree.json')!) as {
      artifacts: Record<string, { parent: string; rungs: { round: number; url: string }[] }>
    }
    const ladder = tree.artifacts['polish/feature-tangle']!
    expect(ladder.parent).toBe('prd/2026-11-03-hold')
    expect(ladder.rungs.map(r => [r.round, r.url])).toEqual([
      [1, 'quality/2026-12-02-feature-tangle'],
      [2, 'quality/2026-12-02-feature-tangle-02'],
    ])
  })

  it('places each report under the plan of the ladder, and not as a root of its own', () => {
    // Each line of the tree: a group, or the indent and the key of a page. The one-pager has no
    // group in this repo.
    expect(showTree(root).map(l => l.replace(/^(\s+\S+).*$/, '$1'))).toEqual([
      'Not placed',
      '  one-pager/2026-11-02-hold',
      '    prd/2026-11-03-hold',
      '      quality/2026-12-02-feature-tangle',
      '      quality/2026-12-02-feature-tangle-02',
    ])
  })

  it('changes 4 files or fewer next to the report folder (NFR-3)', () => {
    expect(changed(before, after).sort()).toEqual([
      '.skillsaw/quality-history.json',
      'docs/index.html',
      'docs/quality/2026-12-02-feature-tangle-02/index.html',
      'docs/quality/index.html',
      'docs/tree.json',
    ])
  })

  it('leaves the quality reports out of the side tree of the other pages (DEC-4)', () => {
    for (const page of [
      'docs/one-pagers/2026-11-02-hold/index.html',
      `${PLAN}/index.html`,
      'docs/prd/index.html',
    ]) {
      const nav = navOf(root, page)
      expect(
        keys(nav).some(k => k.startsWith('quality/')),
        page,
      ).toBe(false)
      expect(
        nav.groups.every(g => g.projects.every(p => p.docs.length)),
        page,
      ).toBe(true)
    }
    expect(keys(navOf(root, `${PLAN}/index.html`))).toEqual([
      'one-pager/2026-11-02-hold',
      'prd/2026-11-03-hold',
    ])
  })

  it('keeps the own entry of a report, and each report in the side tree of the knowledge base', () => {
    const own = navOf(root, 'docs/quality/2026-12-02-feature-tangle-02/index.html')
    expect(keys(own).filter(k => k.startsWith('quality/'))).toEqual([
      'quality/2026-12-02-feature-tangle-02',
    ])
    expect(keys(navOf(root, 'docs/index.html')).filter(k => k.startsWith('quality/'))).toEqual([
      'quality/2026-12-02-feature-tangle',
      'quality/2026-12-02-feature-tangle-02',
    ])
  })

  it('does not change links.json (NFR-2)', () => {
    expect(after.get('docs/links.json')).toBe(before.get('docs/links.json'))
  })
})
