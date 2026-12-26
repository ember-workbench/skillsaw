import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(['walkthrough', ...argv], {
    cwd,
    out: l => out.push(l),
    err: l => err.push(l),
  })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const DIR = 'docs/walkthroughs/2026-01-02-hold-queue'
const REF = 'tests/acceptance/holds-test.gts#the title page offers a hold'
const TEST = `import { TitlePageHarness } from '../harnesses/title-page'

test('the title page offers a hold', async function () {
  await new TitlePageHarness().read('canPlaceHold').should.be.true
})
`

let cwd: string
const read = (name = 'index.html') => readFileSync(join(cwd, DIR, name), 'utf8')

/** Writes steps.json with two steps of one flow, and a 1-pixel screenshot for each. */
function steps(extra: Record<string, unknown>[]): void {
  const file = JSON.parse(read('steps.json'))
  const flow = file.flows[0].id
  file.flows[0] = { id: flow, title: 'Place a hold', text: 'Reserve a title.' }
  file.steps = extra.map((e, i) => ({
    id: `s${i + 1}`,
    title: `Step ${i + 1}`,
    flow,
    actions: [],
    expected: 'The page shows the title.',
    help: 'Open the title.',
    ...e,
  }))
  writeFileSync(join(cwd, DIR, 'steps.json'), JSON.stringify(file))
  mkdirSync(join(cwd, DIR, 'shots'), { recursive: true })
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  extra.forEach((_, i) =>
    writeFileSync(join(cwd, DIR, 'shots', `${String(i + 1).padStart(2, '0')}-s${i + 1}.png`), png),
  )
}

beforeEach(async () => {
  cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-tests-'))
  mkdirSync(join(cwd, 'tests/acceptance'), { recursive: true })
  mkdirSync(join(cwd, 'tests/harnesses'), { recursive: true })
  writeFileSync(join(cwd, 'tests/acceptance/holds-test.gts'), TEST)
  writeFileSync(join(cwd, 'tests/harnesses/title-page.ts'), 'export class TitlePageHarness {}\n')
  await run(
    cwd,
    'new',
    'hold-queue',
    '--title',
    'Hold queue',
    '--owner',
    'Sam',
    '--date',
    '2026-01-02',
  )
})

describe('the tests of a walkthrough', () => {
  it('has a Tests section in a new page', () => {
    expect(read()).toMatch(/<section id="tests">\s*<h2>Tests<\/h2>/)
  })

  it('shows the pill and the test of a step in the tour, and the summary', async () => {
    steps([
      { test: REF },
      { test: 'tests/acceptance/n-test.gts#notice', suggestedTest: "test('notice', () => {})" },
    ])
    expect((await run(cwd, 'build', DIR)).code).toBe(0)
    const html = read()
    expect(html).toMatch(
      /<p class="wt-pos">Step 1 of 2<!-- sk-test --> <span class="sk-run" data-status="notrun">/,
    )
    expect(html).toContain('<summary>Show the test</summary>')
    expect(html).toContain('<summary>Show the suggested test</summary>')
    expect(html).toContain('<code>tests/acceptance/holds-test.gts:3</code>')
    expect(html).toContain('1 of the 2 steps has a test, 1 has a suggested test')
    expect((await run(cwd, 'check', DIR)).out).not.toContain('not the steps of steps.json')
  })

  it('gives an error for a test that is not found, and warns about a step with no test', async () => {
    steps([{ test: 'tests/acceptance/holds-test.gts#not there' }, {}])
    await run(cwd, 'build', DIR)
    const r = await run(cwd, 'check', DIR)
    expect(r.out).toContain(
      'step "s1": tests/acceptance/holds-test.gts has no test "not there"; write the test, or put the suggested code in "suggestedTest"',
    )
    expect(r.out).toContain(
      'warning: step "s2" has no test: add "test": "<path>#<test name>", or "test": "manual"',
    )
  })

  it('runs the tests with --run', async () => {
    steps([{ test: REF }])
    mkdirSync(join(cwd, '.skillsaw'), { recursive: true })
    writeFileSync(
      join(cwd, 'j.src.xml'),
      '<testsuite><testcase classname="x" name="the title page offers a hold" time="0.4"/></testsuite>',
    )
    writeFileSync(
      join(cwd, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('j.src.xml','j.xml')"`,
          report: 'j.xml',
        },
      }),
    )
    expect((await run(cwd, 'build', DIR, '--run')).code).toBe(0)
    expect(read()).toMatch(/Step 1 of 1<!-- sk-test --> <span class="sk-run" data-status="pass">/)
    expect(read()).toContain('The last run had 1 passed and 0 failed.')
  })

  it('runs the tests on the target of --target, and the page tells the target', async () => {
    steps([{ test: REF }])
    mkdirSync(join(cwd, '.skillsaw'), { recursive: true })
    writeFileSync(join(cwd, 'j.src.xml'), '<testsuite></testsuite>')
    writeFileSync(
      join(cwd, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('j.src.xml','j.xml')"`,
          report: 'j.xml',
          targets: { staging: { baseUrl: 'https://staging.shelfmark.example' } },
        },
      }),
    )
    expect((await run(cwd, 'build', DIR, '--run', '--target', 'staging')).code).toBe(0)
    expect(read()).toMatch(/Run on \d{4}-\d\d-\d\d on the target staging/)
    expect((await run(cwd, 'build', DIR, '--run', '--target', 'prod')).code).toBe(2)
  })

  it('passes the check after an edit of a test file: the test blocks change only on build', async () => {
    steps([{ test: REF }])
    await run(cwd, 'build', DIR)
    writeFileSync(
      join(cwd, 'tests/acceptance/holds-test.gts'),
      TEST.replace('should.be.true', 'should.equal(true)'),
    )
    expect((await run(cwd, 'check', DIR)).out).not.toContain('not the steps of steps.json')
  })
})
