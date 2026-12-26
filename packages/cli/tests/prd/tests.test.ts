import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { newPrd } from '../../src/prd/new'
import { fill, makeRepo } from './helpers'

const FEATURE = `Feature: Holds

  @FR-1
  Scenario: Place a hold
    When the reader places a hold
    Then the page shows the queue
`
const STEPS = `When('the reader places a hold', async () => {})
Then('the page shows the queue', async () => {})
`

let root: string
let path: string
const read = () => readFileSync(path, 'utf8')

async function run(...argv: string[]) {
  const out: string[] = []
  const code = await main(argv, { cwd: root, out: l => out.push(l), err: l => out.push(l) })
  return { code, out: out.join('\n') }
}

/** The filled template with `data-test` on the first criterion of FR-1. */
function withTests(ref: string, extra = ''): void {
  const text = read()
    .replace(
      /(<article class="req" id="FR-1">[\s\S]*?<ul class="ac">\s*<li)/,
      `$1 data-test="${ref}"`,
    )
    .replace(/(<article class="req" id="FR-1">[\s\S]*?<li data-test="[^"]*">)/, `$1${extra}`)
  writeFileSync(path, text)
}

beforeEach(() => {
  root = makeRepo()
  mkdirSync(join(root, 'e2e/features'), { recursive: true })
  writeFileSync(join(root, 'e2e/features/holds.feature'), FEATURE)
  writeFileSync(join(root, 'e2e/holds.steps.ts'), STEPS)
  path = newPrd(root, { slug: 'holds', title: 'Holds', owner: 'Joe', date: '2026-10-23' })
  writeFileSync(path, fill(path, root))
})

describe('the tests of a PRD', () => {
  it('shows the test of a criterion and the coverage of each FR, and checks it', async () => {
    withTests('e2e/features/holds.feature#Place a hold')
    expect((await run('prd', 'build', path)).code).toBe(0)
    const html = read()
    expect(html).toMatch(
      /<li data-test="e2e\/features\/holds\.feature#Place a hold">[\s\S]*?<span class="sk-run" data-status="notrun">/,
    )
    expect(html).toContain(
      '<button data-tab="implementation" type="button">Implementation</button>',
    )
    expect(html).toContain('<td><a href="#FR-1">FR-1</a></td><td>1 of 1</td>')
    const once = html
    await run('prd', 'build', path)
    expect(read()).toBe(once)
    expect((await run('prd', 'check', path)).out).toMatch(/: ok/)
  })

  it('gives an error for a scenario that is not found', async () => {
    withTests('e2e/features/holds.feature#No such scenario')
    await run('prd', 'build', path)
    expect((await run('prd', 'check', path)).out).toContain(
      'FR-1: e2e/features/holds.feature has no test "No such scenario"',
    )
  })

  it('warns about an FR with a criterion that has no test', async () => {
    withTests('e2e/features/holds.feature#Place a hold')
    writeFileSync(
      path,
      read().replace(
        /(<article class="req" id="FR-1">[\s\S]*?<\/li>)/,
        '$1\n    <li><b>Given</b> a reader<br><b>When</b> the reader waits<br><b>Then</b> the page shows the place<br></li>',
      ),
    )
    await run('prd', 'build', path)
    const r = await run('prd', 'check', path)
    expect(r.out).toContain('warning: FR-1: 1 of 2 criteria has no test')
    expect(r.code).toBe(0)
  })

  it('runs the tests with --run and shows the result of each criterion', async () => {
    withTests('e2e/features/holds.feature#Place a hold')
    mkdirSync(join(root, '.skillsaw'), { recursive: true })
    writeFileSync(
      join(root, 'j.src.xml'),
      '<testsuite><testcase classname="Holds" name="Place a hold" time="0.4"/></testsuite>',
    )
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('j.src.xml','j.xml')"`,
          report: 'j.xml',
        },
      }),
    )
    expect((await run('prd', 'build', path, '--run')).code).toBe(0)
    expect(read()).toMatch(/<span class="sk-run" data-status="pass">/)
  })

  it('runs the tests on the target of --target, and the page tells the target', async () => {
    withTests('e2e/features/holds.feature#Place a hold')
    mkdirSync(join(root, '.skillsaw'), { recursive: true })
    writeFileSync(join(root, 'j.src.xml'), '<testsuite></testsuite>')
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('j.src.xml','j.xml')"`,
          report: 'j.xml',
          targets: { staging: { baseUrl: 'https://staging.shelfmark.example' } },
        },
      }),
    )
    expect((await run('prd', 'build', path, '--run', '--target', 'staging')).code).toBe(0)
    expect(read()).toMatch(/The last run was on \d{4}-\d\d-\d\d on the target staging/)
    expect((await run('prd', 'build', path, '--run', '--target', 'prod')).code).toBe(2)
  })

  it('reads a criterion with a nested list, and removes the old block when the last ref goes', async () => {
    withTests('e2e/features/holds.feature#Place a hold')
    writeFileSync(
      path,
      read().replace(/(<li data-test="[^"]*">)/, '$1<ul><li>a sub-item</li></ul>'),
    )
    expect((await run('prd', 'build', path)).code).toBe(0)
    expect(read()).toMatch(
      /<ul><li>a sub-item<\/li><\/ul>[\s\S]*?<!-- sk-test --><span class="sk-run"/,
    )
    const once = read()
    await run('prd', 'build', path)
    expect(read()).toBe(once)
    writeFileSync(path, read().replace(/ data-test="[^"]*"/, ''))
    await run('prd', 'build', path)
    expect(read()).not.toContain('<!-- sk-test -->')
    expect(read()).toContain('<!-- sk-tests --><!-- /sk-tests -->')
  })

  it('shows Failed, not Planned, for a planned scenario that ran and failed', async () => {
    writeFileSync(
      join(root, 'e2e/features/holds.feature'),
      FEATURE.replace('@FR-1', '@FR-1 @planned'),
    )
    withTests('e2e/features/holds.feature#Place a hold')
    writeFileSync(
      join(root, 'docs/prd/2026-10-23-holds/run.json'),
      JSON.stringify({
        ranAt: '2026-12-08',
        commit: 'a1',
        tests: { 'e2e/features/holds.feature#Place a hold': { status: 'fail', ms: 3 } },
      }),
    )
    await run('prd', 'build', path)
    expect(read()).toMatch(/<span class="sk-run" data-status="fail">/)
  })
})
