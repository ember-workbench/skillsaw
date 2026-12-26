import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { makeRepo, run } from '../note/helpers'

const DIR = 'docs/qa-steps/2026-12-01-hold-queue'
const FILE = `${DIR}/index.html`
const REF = 'tests/acceptance/holds-test.gts#QA-1: place a hold'
const TEST = `import { HoldFormHarness } from '../harnesses/hold-form'

test('QA-1: place a hold', async function () {
  const form = new HoldFormHarness()
  await form.read('errors').should.eql([])
})
`

/** Fills each placeholder of a new page with text that passes the check. */
const fillQa = (text: string) =>
  text
    .replace(/data-test="\{\{[^}]*\}\}"/g, 'data-test="manual"')
    .replaceAll('{{FR-n}}', 'FR-1')
    .replaceAll('{{N}}', '1')
    .replace(/\{\{The id of the area[^}]*\}\}/, 'place-hold')
    .replace(/\{\{[^}]*\}\}/g, 'The reader places a hold on a book.')

let root: string
const read = () => readFileSync(join(root, FILE), 'utf8')
const write = (text: string) => writeFileSync(join(root, FILE), text)

/** Puts `attrs` and `inner` on the first check card of the page. */
function onFirstCheck(attrs: string, inner = ''): void {
  write(
    read()
      .replace(/(<article class="check" id="QA-1"[^>]*?)( data-test="[^"]*")?>/, `$1 ${attrs}>`)
      .replace(/(<article class="check" id="QA-1"[^>]*>)/, `$1${inner}`),
  )
}

beforeEach(async () => {
  root = makeRepo()
  mkdirSync(join(root, 'tests/acceptance'), { recursive: true })
  mkdirSync(join(root, 'tests/harnesses'), { recursive: true })
  writeFileSync(join(root, 'tests/acceptance/holds-test.gts'), TEST)
  writeFileSync(join(root, 'tests/harnesses/hold-form.ts'), 'export class HoldFormHarness {}\n')
  mkdirSync(join(root, 'docs/prd/2026-11-20-hold-queue'), { recursive: true })
  writeFileSync(
    join(root, 'docs/prd/2026-11-20-hold-queue/index.html'),
    '<html><body><h1>Hold queue PRD</h1><article class="req" id="FR-1">FR-1</article></body></html>',
  )
  await run(
    root,
    'qa-steps',
    'new',
    'hold-queue',
    '--title',
    'Q/A steps: Hold queue',
    '--owner',
    'Sam',
    '--date',
    '2026-12-01',
    '--prd',
    'docs/prd/2026-11-20-hold-queue',
  )
  write(fillQa(read()))
})

describe('the tests of a Q/A steps page', () => {
  it('has a Tests section in a new page', () => {
    expect(read()).toMatch(/<section id="tests">\s*<h2>Tests<\/h2>/)
  })

  it('builds the pill, the fold and the summary of a written test, and the same page again', async () => {
    onFirstCheck(`data-test="${REF}"`)
    expect((await run(root, 'qa-steps', 'build', DIR)).code).toBe(0)
    const once = read()
    expect(once).toContain(
      '<span class="sk-run" data-status="notrun"><span class="tag">Not run</span></span><!-- /sk-test --></h3>',
    )
    expect(once).toContain('<summary>Show the test</summary>')
    expect(once).toContain('<code>tests/acceptance/holds-test.gts:3</code>')
    expect(once).toContain('HoldFormHarness <small>custom</small>')
    expect(once).toContain('The tests did not run yet.')
    expect((await run(root, 'qa-steps', 'build', DIR)).code).toBe(0)
    expect(read()).toBe(once)
    expect((await run(root, 'qa-steps', 'check', DIR)).out).toBe(`${DIR}: ok`)
  })

  it('shows a suggested test for a test that is not in the repo', async () => {
    onFirstCheck(
      'data-test="tests/acceptance/notice-test.gts#QA-1: notice"',
      "<script type=\"text/x-suggested-test\">test('QA-1: notice', async function () {\n  await new NoticeHarness().read('sent').should.be.true\n})</script>",
    )
    expect((await run(root, 'qa-steps', 'build', DIR)).code).toBe(0)
    expect(read()).toContain('<summary>Show the suggested test</summary>')
    expect(read()).toContain('<code>tests/acceptance/notice-test.gts (new)</code>')
    expect((await run(root, 'qa-steps', 'check', DIR)).code).toBe(0)
  })

  it('gives an error for a test that is not in the repo and has no suggested test', async () => {
    onFirstCheck('data-test="tests/acceptance/holds-test.gts#QA-1: not there"')
    await run(root, 'qa-steps', 'build', DIR)
    const r = await run(root, 'qa-steps', 'check', DIR)
    expect(r.code).toBe(1)
    expect(r.out).toContain(
      'QA-1: tests/acceptance/holds-test.gts has no test "QA-1: not there"; write the test, or put a suggested test in <script type="text/x-suggested-test">',
    )
  })

  it('gives an error for a ref out of the repo', async () => {
    onFirstCheck('data-test="../secret.ts#x"')
    const r = await run(root, 'qa-steps', 'check', DIR)
    expect(r.out).toContain('must name a file inside the repo')
  })

  it('warns about a check with no test when the page has tests', async () => {
    onFirstCheck(`data-test="${REF}"`)
    write(
      read().replace(
        '</article>',
        '</article>\n  <article class="check" id="QA-2" data-covers="FR-1"><h3><span class="qa-id">QA-2</span> <span class="qa-title">Two</span></h3><dl><dt>Do</dt><dd>The reader opens a book.</dd><dt>Expect</dt><dd>The page shows the book.</dd></dl><p class="covers">Covers <a class="chip" href="../../prd/2026-11-20-hold-queue/index.html#FR-1">FR-1</a></p><div class="result" role="group" aria-label="Result of QA-2"><button type="button" data-result="pass" aria-pressed="false">✅ Pass</button><button type="button" data-result="fail" aria-pressed="false">❌ Fail</button><button type="button" data-result="blocked" aria-pressed="false">⏸️ Blocked</button><input type="text" class="qa-note" placeholder="Note" aria-label="Note for QA-2"></div></article>',
      ),
    )
    await run(root, 'qa-steps', 'build', DIR)
    const r = await run(root, 'qa-steps', 'check', DIR)
    expect(r.out).toContain(
      'QA-2 has no test: add data-test="<path>#<test name>", or data-test="manual"',
    )
    expect(r.out).toMatch(/: ok \(1 warning\)/)
  })

  it('runs the tests with --run and shows the result of each test', async () => {
    onFirstCheck(`data-test="${REF}"`)
    mkdirSync(join(root, '.skillsaw'), { recursive: true })
    writeFileSync(
      join(root, 'junit.src.xml'),
      '<testsuite><testcase classname="Acceptance | holds" name="QA-1: place a hold" time="0.9"><failure message="expected [ 1 ] to deeply equal []"/></testcase></testsuite>',
    )
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('junit.src.xml','junit.xml')"`,
          report: 'junit.xml',
        },
      }),
    )
    const r = await run(root, 'qa-steps', 'build', DIR, '--run')
    expect(r.code).toBe(0)
    expect(read()).toContain(
      '<span class="sk-run" data-status="fail"><span class="tag">Failed</span></span><!-- /sk-test --></h3>',
    )
    expect(read()).toContain('<p class="sk-fail">expected [ 1 ] to deeply equal []</p>')
    expect(read()).toContain('The last run had 0 passed and 1 failed.')
    expect(JSON.parse(readFileSync(join(root, DIR, 'run.json'), 'utf8')).tests[REF].status).toBe(
      'fail',
    )
  })

  it('runs the tests on the target of --target, and the page tells the target', async () => {
    onFirstCheck(`data-test="${REF}"`)
    mkdirSync(join(root, '.skillsaw'), { recursive: true })
    writeFileSync(join(root, 'junit.src.xml'), '<testsuite></testsuite>')
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('junit.src.xml','junit.xml')"`,
          report: 'junit.xml',
          targets: { staging: { baseUrl: 'https://staging.shelfmark.example' } },
        },
      }),
    )
    expect((await run(root, 'qa-steps', 'build', DIR, '--run', '--target', 'sandbox')).code).toBe(0)
    expect(read()).toMatch(/Run on \d{4}-\d\d-\d\d on the target staging/)
    const bad = await run(root, 'qa-steps', 'build', DIR, '--run', '--target', 'prod')
    expect(bad.code).toBe(2)
  })
})
