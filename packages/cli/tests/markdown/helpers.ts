import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { SCRIPT_BLOCK } from '../../src/core/comment-block'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildQaText } from '../../src/note/note'
import { buildOnePager, newOnePager } from '../../src/one-pager/one-pager'
import { newQaSteps } from '../../src/qa-steps/qa-steps'
import { applyQaTests } from '../../src/qa-steps/tests'
import { newPrd } from '../../src/prd/new'
import { fill } from '../prd/helpers'
import { buildPage, EMPTY_SCRIPT, syncVendor, type PageKind } from '../../src/prd/build'
import { buildPage as buildWalkthrough, newPage } from '../../src/walkthrough/page'
import { makeRepo } from '../prd/helpers'

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '../../../../skills')

/** The example page of a skill, built in a new repo. */
export function example(kind: PageKind, rel: string): { root: string; path: string } {
  const root = makeRepo()
  const path = join(root, rel)
  mkdirSync(dirname(path), { recursive: true })
  const text = readFileSync(join(SKILLS, kind, 'reference/example.html'), 'utf8')
  writeFileSync(path, text)
  syncVendor(path)
  writeFileSync(path, buildPage(SCRIPT_BLOCK.replace(text, EMPTY_SCRIPT), root, kind))
  return { root, path }
}

/** The example one-pager, built in a new repo. Returns the path of the page. */
export function onePager(): string {
  const root = makeRepo()
  const dir = join(root, 'docs/one-pagers/2026-03-01-hold-queue')
  cpSync(join(SKILLS, 'one-pager/reference/example'), dir, { recursive: true })
  buildOnePager(root, dir)
  return join(dir, 'index.html')
}

/** A walkthrough with one step. Returns the path of the page. */
export function walkthrough(): string {
  const root = makeRepo()
  const dir = newPage(root, {
    slug: 'hold',
    title: 'Hold a book',
    owner: 'Sam',
    date: '2026-01-01',
    audience: 'qa',
  })
  const steps = [{ id: 'open', title: 'Open', actions: [{ goto: '/' }], expected: 'The list.' }]
  writeFileSync(join(dir, 'steps.json'), JSON.stringify({ audience: 'qa', steps }))
  return buildWalkthrough(root, dir)
}

/** A tour whose first step names a Gherkin scenario, with the Tests section. */
export function walkthroughWithTests(): string {
  const root = makeRepo()
  const dir = newPage(root, {
    slug: 'hold',
    title: 'Hold a book',
    owner: 'Sam',
    date: '2026-01-01',
    audience: 'both',
  })
  mkdirSync(join(root, 'e2e'), { recursive: true })
  writeFileSync(
    join(root, 'e2e/holds.feature'),
    'Feature: Holds\n\n  Scenario: Open the list\n    When the reader opens the list\n',
  )
  writeFileSync(
    join(root, 'e2e/holds.steps.ts'),
    "When('the reader opens the list', async () => {})\n",
  )
  const file = JSON.parse(readFileSync(join(dir, 'steps.json'), 'utf8'))
  const flow = file.flows[0].id
  file.flows[0] = { id: flow, title: 'Hold', text: 'Reserve a title.' }
  file.steps = [
    {
      id: 'open',
      title: 'Open',
      flow,
      actions: [{ goto: '/' }],
      expected: 'The list.',
      help: 'Open the list.',
      test: 'e2e/holds.feature#Open the list',
    },
  ]
  writeFileSync(join(dir, 'steps.json'), JSON.stringify(file))
  return buildWalkthrough(root, dir)
}

/** A one-pager as `one-pager new` writes it, with the release stepper. Returns the path. */
export function templateOnePager(): string {
  return newOnePager(makeRepo(), { slug: 'hold', title: 'Hold', owner: 'Sam', date: '2026-01-01' })
}

/** A Q/A steps page with a Loom link, built. Returns the path of the page. */
export function qaSteps(): string {
  const root = makeRepo()
  const path = newQaSteps(root, {
    slug: 'hold',
    title: 'Hold Q/A',
    owner: 'Sam',
    date: '2026-01-02',
    loom: 'https://www.loom.com/share/abc123',
  })
  writeFileSync(path, buildQaText(readFileSync(path, 'utf8'), root))
  return path
}

/**
 * A Q/A steps page with tests: a failed test with its GIF, a suggested test, and a manual check.
 */
export function qaStepsWithTests(): string {
  const root = makeRepo()
  const path = newQaSteps(root, {
    slug: 'hold',
    title: 'Hold Q/A',
    owner: 'Sam',
    date: '2026-01-02',
  })
  const dir = dirname(path)
  mkdirSync(join(root, 'tests/acceptance'), { recursive: true })
  mkdirSync(join(root, 'e2e/features'), { recursive: true })
  writeFileSync(
    join(root, 'e2e/features/holds.feature'),
    'Feature: Holds\n\n  @FR-1\n  Scenario: Place a hold\n    When the reader places a hold\n    Then the page says "You are number 3"\n    And the reader waits\n',
  )
  writeFileSync(
    join(root, 'e2e/holds.steps.ts'),
    "import { FormHarness } from '@ember-formwright/test-support'\n\nWhen('the reader places a hold', async () => {\n  await new FormHarness().submit()\n})\n\nThen('the page says {string}', async (_, text: string) => {\n  await new FormHarness().read('status').should.equal(text)\n})\n",
  )
  writeFileSync(
    join(root, 'tests/acceptance/holds-test.gts'),
    "import { FormHarness } from '@ember-formwright/test-support'\n\ntest('QA-1: place a hold', async function () {\n  const form = new FormHarness()\n  await form.read('errors').should.eql([])\n})\n",
  )
  writeFileSync(
    join(root, 'package.json'),
    '{"devDependencies":{"@ember-formwright/test-support":"1"}}',
  )
  writeFileSync(
    join(dir, 'run.json'),
    JSON.stringify({
      ranAt: '2026-01-03T10:00:00.000Z',
      commit: 'a1b2c3d',
      tests: {
        'tests/acceptance/holds-test.gts#QA-1: place a hold': {
          status: 'fail',
          ms: 900,
          message: "expected [ 'Required' ] to deeply equal []",
          gif: 'shots/QA-1.gif',
        },
      },
    }),
  )
  const card = (id: string, test: string, extra = '') =>
    `<article class="check" id="${id}" data-covers="FR-1" data-test="${test}"><h3><span class="qa-id">${id}</span> <span class="qa-title">Check ${id}</span></h3><dl><dt>Do</dt><dd>Open the title.</dd><dt>Expect</dt><dd>The page shows the title.</dd></dl>${extra}<div class="result" role="group" aria-label="Result of ${id}"><button type="button" data-result="pass" aria-pressed="false">✅ Pass</button></div></article>`
  const text = readFileSync(path, 'utf8').replace(
    /<article class="check" id="QA-1"[\s\S]*?<\/article>/,
    card('QA-1', 'tests/acceptance/holds-test.gts#QA-1: place a hold') +
      card(
        'QA-2',
        'tests/acceptance/notice-test.gts#QA-2: notice',
        "<script type=\"text/x-suggested-test\">test('QA-2: notice', async function () {\n  await new NoticeHarness().read('sent').should.be.true\n})</script>",
      ) +
      card('QA-3', 'manual') +
      card('QA-4', 'e2e/features/holds.feature#Place a hold'),
  )
  writeFileSync(path, buildQaText(applyQaTests(text, root, dir), root))
  return path
}

/** A PRD whose first criterion names a Gherkin scenario, with the coverage in #tests. */
export function prdWithTests(): string {
  const root = makeRepo()
  mkdirSync(join(root, 'e2e/features'), { recursive: true })
  writeFileSync(
    join(root, 'e2e/features/holds.feature'),
    'Feature: Holds\n\n  @FR-1 @planned\n  Scenario: Place a hold\n    When the reader places a hold\n',
  )
  writeFileSync(
    join(root, 'e2e/holds.steps.ts'),
    "When('the reader places a hold', async () => {})\n",
  )
  const path = newPrd(root, { slug: 'holds', title: 'Holds', owner: 'Joe', date: '2026-10-23' })
  const text = fill(path, root).replace(
    /(<article class="req" id="FR-1">[\s\S]*?<ul class="ac">\s*<li)/,
    '$1 data-test="e2e/features/holds.feature#Place a hold"',
  )
  writeFileSync(path, buildPage(text, root, 'prd', false, dirname(path)))
  return path
}
