import { measure } from '@skillsaw/analysis'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { SCRIPT_BLOCK } from '../../src/core/comment-block'
import { buildReview } from '../../src/design-review/build'
import { buildOnePager } from '../../src/one-pager/one-pager'
import { buildPage, EMPTY_SCRIPT, syncVendor, type PageKind } from '../../src/prd/build'
import { writeReport } from '../../src/quality/report'
import { buildPage as buildWalkthrough, newPage } from '../../src/walkthrough/page'
import { sample, writeSample } from '../design-review/helpers'
import { fakeRun, pyRepo } from '../quality/helpers'

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '../../../../skills')

export const PRD = 'docs/prd/2026-12-01-example'
export const ADR = 'docs/adr/0001-example'
export const OP = 'docs/one-pagers/2026-03-01-hold-queue'
export const REVIEW = 'docs/design-reviews/2026-12-02-shelf'
export const TRIAGE = 'docs/triage/2026-12-01-acme'

export async function run(cwd: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

/** The example page of a skill, built at `rel` in the repo. */
function example(root: string, kind: PageKind, rel: string): void {
  const path = join(root, rel, 'index.html')
  mkdirSync(dirname(path), { recursive: true })
  const text = readFileSync(join(SKILLS, kind, 'reference/example.html'), 'utf8')
  writeFileSync(path, text)
  syncVendor(path)
  writeFileSync(path, buildPage(SCRIPT_BLOCK.replace(text, EMPTY_SCRIPT), root, kind))
}

/**
 * A repo with one page of each kind, the kind indexes and the knowledge base: a PRD, an ADR, a
 * one-pager with mock-ups, a walkthrough, a design review with a response, a quality report and a
 * triage run. The PRD links to the ADR.
 */
export async function kbRepo(): Promise<string> {
  const root = pyRepo()
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/app.ts'), 'one\ntwo\nthree\n')
  writeFileSync(join(root, 'src/app.py'), 'one\ntwo\nthree\n')
  mkdirSync(join(root, 'mock'))
  writeFileSync(join(root, 'mock/a.html'), '<!doctype html><title>A</title><p>A</p>')
  writeFileSync(join(root, 'mock/b.html'), '<!doctype html><title>B</title><p>B</p>')

  example(root, 'prd', PRD)
  example(root, 'adr', ADR)
  // A link from the PRD to the ADR, in the body of the page.
  const prd = join(root, PRD, 'index.html')
  writeFileSync(
    prd,
    readFileSync(prd, 'utf8').replace(
      /(<main class="sheet">[\s\S]*?<\/header>)/,
      '$1<p class="kb-test-link"><a href="../../adr/0001-example/index.html#decision">The ADR</a></p>',
    ),
  )

  cpSync(join(SKILLS, 'one-pager/reference/example'), join(root, OP), { recursive: true })
  buildOnePager(root, join(root, OP))

  const wt = newPage(root, {
    slug: 'hold',
    title: 'Hold a book',
    owner: 'Sam',
    date: '2026-01-01',
    audience: 'qa',
  })
  const steps = [{ id: 'open', title: 'Open', actions: [{ goto: '/' }], expected: 'The list.' }]
  writeFileSync(join(wt, 'steps.json'), JSON.stringify({ audience: 'qa', steps }))
  buildWalkthrough(root, wt)

  const dir = writeSample(root, sample({ context: 'Readers pick up held books.' }))
  mkdirSync(join(dir, 'responses'))
  writeFileSync(join(dir, 'responses/sam.json'), '{"reviewer":"Sam Rivera"}\n')
  buildReview(root, dir)
  // The page names a data file and the response. The bundle must have neither.
  writeFileSync(join(dir, 'notes.json'), '{}\n')
  const review = join(dir, 'index.html')
  writeFileSync(
    review,
    readFileSync(review, 'utf8').replace(
      '</main>',
      '<p data-notes="notes.json" data-response="responses/sam.json"></p></main>',
    ),
  )

  const m = measure(root, { base: 'main', run: fakeRun(root) })
  writeReport(root, m, undefined, { owner: 'Dev' })

  await run(
    root,
    'triage',
    'new',
    'acme',
    '--title',
    'ACME triage',
    '--owner',
    'Sam',
    '--date',
    '2026-12-01',
  )
  writeFileSync(
    join(root, 'items.json'),
    JSON.stringify([
      {
        id: 'ACME-1',
        type: 'project',
        title: 'Billing export',
        url: 'https://tracker.example.com/ACME/project/1',
        signals: {
          updated: '2026-11-20',
          description: 'ok',
          owner: 'Sam',
          openIssues: 2,
          doneIssues: 1,
        },
      },
    ]),
  )
  await run(root, 'triage', 'add', TRIAGE, '--file', 'items.json')
  await run(root, 'triage', 'build', TRIAGE)

  await run(root, 'index', 'all')
  await run(root, 'tree', 'build')
  return root
}
