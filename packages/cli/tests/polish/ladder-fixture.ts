import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'

// A repo of an invented product, Fernbook: the project "Notebook Export Jobs" in the group
// Notebooks, with a one-pager and a PRD of five work items. WI-4 has a ticket.

export const OP = 'docs/one-pagers/2026-11-02-notebook-export-jobs'
export const PRD_DIR = 'docs/prd/2026-11-03-notebook-export-jobs'
export const PRD = 'prd/2026-11-03-notebook-export-jobs'
export const TICKET = 'https://linear.app/fernbook/issue/NB-104/export-dialog'
export const WORK_TITLES = [
  'ExportJob model and ExportWorker',
  'Endpoints to start and read an export job',
  'Export dialog with progress and download',
  'Retry of a failed export',
  'Clean up old export files',
]

const quiet = (root: string): IO => ({ cwd: root, out: () => {}, err: () => {} })

/** Runs the CLI in the repo. */
export const cli = (root: string, ...argv: string[]) => main(argv, quiet(root))

const card = (title: string, i: number) =>
  `  <article class="work" id="WI-${i + 1}" data-depends="" data-reqs="FR-1" data-estimate="2" data-team="Web" data-issue="${i === 3 ? TICKET : ''}">
    <h3><span class="work-id">WI-${i + 1}</span>${title}</h3>
    <p>Scope.</p>
  </article>`

/** Makes the repo, with the tree built. */
export async function ladderRepo(
  config: Record<string, unknown> = {},
  root = mkdtempSync(join(tmpdir(), 'skillsaw-ladder-')),
): Promise<string> {
  mkdirSync(join(root, '.skillsaw'), { recursive: true })
  writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify(config))
  const meta = ['--title', 'Notebook Export Jobs', '--owner', 'Dana Okafor']
  await cli(root, 'one-pager', 'new', 'notebook-export-jobs', ...meta, '--date', '2026-11-02')
  await cli(
    root,
    'prd',
    'new',
    'notebook-export-jobs',
    ...meta,
    '--one-pager',
    OP,
    '--date',
    '2026-11-03',
  )
  const file = join(root, PRD_DIR, 'index.html')
  // The template cards are the rows before the fold of the dependency chart.
  const page = readFileSync(file, 'utf8').replace(
    / {2}<article class="work"[\s\S]*?(?= {2}<details class="more"><summary>Show the dependencies)/,
    () => `${WORK_TITLES.map(card).join('\n')}\n`,
  )
  writeFileSync(file, page)
  await cli(root, 'prd', 'build', `${PRD_DIR}/index.html`)
  writeFileSync(
    join(root, 'docs/tree.json'),
    JSON.stringify(
      {
        title: 'Knowledge base',
        owner: 'Dana Okafor',
        groups: [{ id: 'notebooks', title: 'Notebooks' }],
        place: { 'one-pager/2026-11-02-notebook-export-jobs': { group: 'notebooks' } },
        published: {},
      },
      null,
      2,
    ) + '\n',
  )
  await cli(root, 'tree', 'build')
  return root
}

/** tree.json of the repo, parsed. */
export const treeJson = (root: string) =>
  JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8')) as {
    artifacts?: Record<string, Record<string, unknown> & { rungs: Record<string, unknown>[] }>
    [key: string]: unknown
  }

/** The claude.ai link of the report of a round. */
export const reportUrl = (pr: number, round: number) =>
  `https://claude.ai/artifact/r${pr}-${round}-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ`

const rung = (pr: number, round: number, date: string, health: [number, number], open = {}) => ({
  round,
  rounds: 5,
  date,
  author: 'Dana Okafor (agent)',
  url: reportUrl(pr, round),
  head: '1d0c4e2',
  health,
  open,
})

/** The ladders of the mock-up: three PRs under WI-1 to WI-3, and two with no plan. */
export const LADDERS = {
  'polish/bump-pdf': {
    title: 'Update the PDF library',
    branch: 'bump-pdf',
    pr: 226,
    prUrl: 'https://github.com/fernbook/notebooks/pull/226',
    state: 'open',
    rungs: [rung(226, 1, '2026-12-02', [90, 90]), rung(226, 2, '2026-12-03', [90, 92])],
  },
  'polish/fix-label': {
    title: 'Fix the label of the export button',
    branch: 'fix-label',
    pr: 224,
    prUrl: 'https://github.com/fernbook/notebooks/pull/224',
    state: 'merged',
    closed: '2026-12-01',
    rungs: [rung(224, 1, '2026-12-01', [85, 88])],
  },
  'polish/wi-1-model': {
    title: 'Add the ExportJob model and the worker',
    branch: 'wi-1-model',
    pr: 212,
    prUrl: 'https://github.com/fernbook/notebooks/pull/212',
    state: 'merged',
    closed: '2026-11-12',
    parent: `${PRD}#WI-1`,
    parentFrom: 'pr-body',
    rungs: [
      rung(212, 1, '2026-11-08', [60, 64]),
      rung(212, 2, '2026-11-09', [64, 77]),
      rung(212, 3, '2026-11-10', [77, 81]),
    ],
  },
  'polish/wi-2-endpoints': {
    title: 'Endpoints to start and read a job',
    branch: 'wi-2-endpoints',
    pr: 215,
    prUrl: 'https://github.com/fernbook/notebooks/pull/215',
    state: 'merged',
    closed: '2026-11-20',
    parent: `${PRD}#WI-2`,
    parentFrom: 'pr-body',
    rungs: [rung(215, 1, '2026-11-17', [66, 70]), rung(215, 2, '2026-11-18', [70, 79])],
  },
  'polish/wi-3-export-dialog': {
    title: 'Export dialog with progress',
    branch: 'wi-3-export-dialog',
    pr: 219,
    prUrl: 'https://github.com/fernbook/notebooks/pull/219',
    state: 'open',
    parent: `${PRD}#WI-3`,
    parentFrom: 'pr-body',
    rungs: [rung(219, 1, '2026-12-01', [68, 71]), rung(219, 2, '2026-12-02', [71, 74], { Nit: 1 })],
  },
}

/**
 * Writes the report page of a round into the quality folder, as `quality report` with no `--out`
 * does (`report=repo`), with the header that the tree reads. Returns its page key.
 */
export function reportPage(root: string, folder: string, date = '2026-12-02'): string {
  const dir = join(root, 'docs/quality', folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Code quality: ${folder}</title>
<!-- skillsaw:style --><!-- /skillsaw:style -->
<main class="sheet">
  <header>
    <div class="overline">Code quality report</div>
    <h1>Code quality: ${folder}</h1>
    <p class="lead">Health 71 → 74 (UP).</p>
    <dl class="meta">
      <div><dt>Status</dt><dd data-meta="status" data-status="up"><span class="tag">UP · 74</span></dd></div>
      <div><dt>Owner</dt><dd data-meta="owner">Dana Okafor</dd></div>
      <div><dt>Date</dt><dd data-meta="date">${date}</dd></div>
    </dl>
  </header>
</main>
`,
  )
  return `quality/${folder}`
}

/** Writes ladders into tree.json, as `polish ladder add` does, and builds the tree. */
export async function seedLadders(root: string, artifacts: Record<string, unknown> = LADDERS) {
  const file = join(root, 'docs/tree.json')
  writeFileSync(file, JSON.stringify({ ...treeJson(root), artifacts }, null, 2) + '\n')
  await cli(root, 'tree', 'build')
}
