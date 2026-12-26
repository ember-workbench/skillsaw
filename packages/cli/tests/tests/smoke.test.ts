import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { featureProblems, writesOf } from '../../src/tests/smoke'

const STEPS = `import { Given, When, Then } from './fixtures'

Given('the reader signs in', async ({ world }) => {
  await world.signIn()
})

Given('the reader has {int} active holds', async ({ world }, n: number) => {
  writes('local')
  await world.db.seedHolds(n)
})

When('the reader opens the title {string}', async ({ world }, title: string) => {
  await world.visit(title)
})

When('the reader places a hold at {string}', async ({ world }, branch: string) => {
  writes()
  await world.holdForm.submit(branch)
})

Then('the page says {string}', async ({ world }, text: string) => {
  await world.titlePage.read('queueLine').should.equal(text)
})
`

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sk-smoke-'))
  mkdirSync(join(root, 'e2e/features'), { recursive: true })
  mkdirSync(join(root, 'e2e/steps'), { recursive: true })
  writeFileSync(join(root, 'e2e/steps/holds.steps.ts'), STEPS)
})

const feature = (body: string, head = 'Feature: Holds') => {
  writeFileSync(
    join(root, 'e2e/features/holds.feature'),
    `${head}\n\n  Background:\n    Given the reader signs in\n\n${body}`,
  )
  return featureProblems(root)
}

describe('writesOf', () => {
  it('reads the targets of a step that writes data', () => {
    expect(writesOf('Given("a", async () => {\n  await go()\n})')).toBeUndefined()
    expect(writesOf('When("a", async () => {\n  writes()\n})')).toEqual([
      'local',
      'test',
      'staging',
    ])
    expect(writesOf('Given("a", async () => {\n  writes("local", "sandbox")\n})')).toEqual([
      'local',
      'staging',
    ])
  })
})

describe('featureProblems', () => {
  it('accepts a smoke scenario with only steps that read', () => {
    expect(
      feature(`  @FR-1 @smoke
  Scenario: Open a title
    When the reader opens the title "The Salt Road"
    Then the page says "Available"
`),
    ).toEqual([{ file: 'e2e/features/holds.feature', problems: [] }])
  })

  it('refuses a smoke scenario with a step that writes data', () => {
    const [r] = feature(`  @FR-1 @smoke
  Scenario: Place a hold on a title
    When the reader opens the title "The Salt Road"
    And the reader places a hold at "Central"
    Then the page says "You are number 3 in the queue."
`)
    expect(r!.problems).toEqual([
      'line 7: the smoke scenario "Place a hold on a title" has a step that writes data: "the reader places a hold at "Central"" (e2e/steps/holds.steps.ts:16); a smoke scenario is read-only',
    ])
  })

  it('refuses a scenario with @smoke on its feature too', () => {
    const [r] = feature(
      `  Scenario: Place a hold on a title
    When the reader places a hold at "Central"
`,
      '@smoke\nFeature: Holds',
    )
    expect(r!.problems).toHaveLength(1)
  })

  it('refuses a step that writes only on local in a scenario with no @local-only', () => {
    const body = (tags: string) => `  ${tags}
  Scenario: The limit of 10 active holds
    Given the reader has 10 active holds
    When the reader opens the title "A Field Guide to Moss"
`
    expect(feature(body('@FR-2'))[0]!.problems).toEqual([
      'line 7: the scenario "The limit of 10 active holds" has a step that cannot run on test and staging: "the reader has 10 active holds" (e2e/steps/holds.steps.ts:7); add @local-only',
    ])
    expect(feature(body('@FR-2 @local-only'))[0]!.problems).toEqual([])
  })

  it('refuses @smoke with @local-only', () => {
    const [r] = feature(`  @smoke @local-only
  Scenario: Open a title
    When the reader opens the title "The Salt Road"
`)
    expect(r!.problems).toEqual([
      'line 7: the smoke scenario "Open a title" has @local-only; a smoke scenario runs on each target',
    ])
  })

  it('refuses a smoke scenario with a step that has no step definition', () => {
    const body = (tags: string) => `  ${tags}
  Scenario: See the queue
    When the reader opens the queue
`
    expect(feature(body('@smoke'))[0]!.problems).toEqual([
      'line 7: the smoke scenario "See the queue" has a step with no step definition: "the reader opens the queue"; the check cannot tell that it is read-only',
    ])
    expect(feature(body('@smoke @planned'))[0]!.problems).toEqual([])
  })

  it('refuses a writes call that names production or a target that is not one', () => {
    writeFileSync(
      join(root, 'e2e/steps/more.steps.ts'),
      `When('the reader renews the loan', async () => {\n  writes('staging', 'production')\n})\n\nWhen('the reader pays the fine', async () => {\n  writes('qa')\n})\n`,
    )
    const [r] = feature(`  Scenario: Renew
    When the reader renews the loan
    And the reader pays the fine
`)
    expect(r!.problems).toEqual([
      'line 6: e2e/steps/more.steps.ts:1 names production in its writes call; no step writes data on production',
      'line 6: e2e/steps/more.steps.ts:5 has a writes call with "qa"; use local, test and staging',
    ])
  })
})

describe('skillsaw tests check', () => {
  const run = async (argv: string[]) => {
    const out: string[] = []
    const code = await main(argv, { cwd: root, out: l => out.push(l), err: l => out.push(l) })
    return { code, out }
  }

  it('prints ok for each feature file with no problem', async () => {
    feature(`  @smoke
  Scenario: Open a title
    When the reader opens the title "The Salt Road"
`)
    expect(await run(['tests', 'check'])).toEqual({
      code: 0,
      out: ['e2e/features/holds.feature: ok'],
    })
  })

  it('prints each problem, with exit code 1', async () => {
    feature(`  @smoke
  Scenario: Place a hold on a title
    When the reader places a hold at "Central"
`)
    const r = await run(['tests', 'check'])
    expect(r.code).toBe(1)
    expect(r.out[0]).toBe('e2e/features/holds.feature: 1 problem')
    expect(r.out[1]).toMatch(/a smoke scenario is read-only/)
  })

  it('prints the problems of the targets of the config', async () => {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ tests: { targets: { test: { baseUrl: 'https://t.example', key: 'x' } } } }),
    )
    const r = await run(['tests', 'check'])
    expect(r.code).toBe(1)
    expect(r.out).toEqual([
      '.skillsaw/config.json: 1 problem',
      '  - tests.targets.test.key is not a key: use baseUrl and signIn',
    ])
  })

  it('tells that the repo has no feature file', async () => {
    writeFileSync(join(root, 'e2e/steps/holds.steps.ts'), '')
    expect(await run(['tests', 'check'])).toEqual({ code: 0, out: ['no feature file'] })
  })
})
