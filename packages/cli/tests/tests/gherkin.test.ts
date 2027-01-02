import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { findScenario, scenarioNames, stepPattern } from '../../src/tests/gherkin'
import { highlight, renderFold, resolveTest } from '../../src/tests/render'

const FEATURE = `@holds
Feature: Holds

  Background:
    Given the reader "Okafor" signs in

  @FR-1
  Scenario: Place a hold on a title
    When the reader opens the title "The Salt Road"
    And the reader places a hold at "Central"
    Then the page says "You are number 3 in the queue."

  @FR-2 @planned @fixme
  Scenario: The limit of 10 active holds
    Given the reader has 10 active holds
    When the reader places a hold at "Central"
    Then the dialog says "You can have 10 active holds."
`

const STEPS = `import { Given, When, Then } from './fixtures'
import { HoldFormHarness } from '../harnesses/hold-form'
import { TitlePageHarness } from '@shelfmark/test-support'

Given('the reader {string} signs in', async ({ world }, name: string) => {
  await world.signIn(name)
})

When('the reader opens the title {string}', async ({ world }, title: string) => {
  await world.visit(\`/titles/\${title}\`)
})

When(/^the reader places a hold at "([^"]+)"$/, async ({ world }, branch: string) => {
  const form = new HoldFormHarness()
  await form.branch.select(branch)
  await form.submit()
})

Then('the page says {string}', async ({ world }, text: string) => {
  await new TitlePageHarness().read('queueLine').should.equal(text)
})
`

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sk-gherkin-'))
  mkdirSync(join(root, 'e2e/features'), { recursive: true })
  mkdirSync(join(root, 'e2e/steps'), { recursive: true })
  mkdirSync(join(root, 'e2e/harnesses'), { recursive: true })
  writeFileSync(join(root, 'e2e/features/holds.feature'), FEATURE)
  writeFileSync(join(root, 'e2e/steps/holds.steps.ts'), STEPS)
  writeFileSync(join(root, 'e2e/harnesses/hold-form.ts'), 'export class HoldFormHarness {}\n')
  writeFileSync(join(root, 'package.json'), '{"devDependencies":{"@shelfmark/test-support":"1"}}')
})

describe('stepPattern', () => {
  it('turns a Cucumber expression into a regex', () => {
    const re = stepPattern('the reader {string} has {int} hold(s)')
    expect(re.test('the reader "Okafor" has 3 holds')).toBe(true)
    expect(re.test("the reader 'Okafor' has 1 hold")).toBe(true)
    expect(re.test('the reader Okafor has 3 holds')).toBe(false)
    expect(
      stepPattern('a {word} and {float} and {}').test('a cat and 1.5 and anything at all'),
    ).toBe(true)
    expect(stepPattern('costs $5 (approx.)').test('costs $5 (approx.)')).toBe(false)
  })
})

describe('findScenario', () => {
  it('finds the scenario with its tags and the Background, and its steps', () => {
    const s = findScenario(root, {
      path: 'e2e/features/holds.feature',
      name: 'Place a hold on a title',
    })!
    expect(s.line).toBe(8)
    expect(s.source).toBe(
      [
        'Background:',
        '  Given the reader "Okafor" signs in',
        '',
        '@FR-1',
        'Scenario: Place a hold on a title',
        '  When the reader opens the title "The Salt Road"',
        '  And the reader places a hold at "Central"',
        '  Then the page says "You are number 3 in the queue."',
      ].join('\n'),
    )
    expect(s.planned).toBe(false)
    expect(s.steps.map(st => st.text)).toEqual([
      'the reader "Okafor" signs in',
      'the reader opens the title "The Salt Road"',
      'the reader places a hold at "Central"',
      'the page says "You are number 3 in the queue."',
    ])
  })

  it('marks a scenario with @planned as planned', () => {
    expect(
      findScenario(root, {
        path: 'e2e/features/holds.feature',
        name: 'The limit of 10 active holds',
      })?.planned,
    ).toBe(true)
  })

  it('matches each step to its definition, and lists a step with none', () => {
    const s = findScenario(root, {
      path: 'e2e/features/holds.feature',
      name: 'The limit of 10 active holds',
    })!
    expect(s.definitions.map(d => `${d.path}:${d.line}`)).toEqual([
      'e2e/steps/holds.steps.ts:5',
      'e2e/steps/holds.steps.ts:13',
    ])
    expect(s.definitions[1]!.source).toContain('await form.submit()')
    expect(s.unmatched).toEqual([
      'the reader has 10 active holds',
      'the dialog says "You can have 10 active holds."',
    ])
  })
})

describe('a scenario on the page', () => {
  it('highlights Gherkin', () => {
    expect(highlight('Scenario: x\n  Given a', 'a.feature')).toContain('var(--shiki-token-keyword)')
  })

  it('has a Scenario tab and an Implementation tab, with the harnesses of the steps', () => {
    const v = resolveTest(
      root,
      'QA-1',
      'e2e/features/holds.feature#Place a hold on a title',
      undefined,
      undefined,
    )
    expect(v.harnesses.map(h => `${h.name} ${h.kind}`)).toEqual([
      'HoldFormHarness custom',
      'TitlePageHarness shipped',
    ])
    const html = renderFold(v)
    expect(html).toContain('<div class="tabs sk-test-tabs" data-group="t-QA-1">')
    expect(html).toContain('<button data-tab="scenario" type="button">Scenario</button>')
    expect(html).toContain(
      '<button data-tab="implementation" type="button">Implementation</button>',
    )
    expect(html).toContain('<div class="tab-panel" data-group="t-QA-1" data-tab="implementation">')
    expect(html).toContain('<code>e2e/steps/holds.steps.ts:13</code>')
  })

  it('shows a planned scenario as Planned, and lists the steps with no definition', () => {
    const v = resolveTest(
      root,
      'QA-5',
      'e2e/features/holds.feature#The limit of 10 active holds',
      undefined,
      undefined,
    )
    expect(v.status).toBe('planned')
    expect(renderFold(v)).toContain('<li>the reader has 10 active holds</li>')
  })
})

describe('the Background of a Rule', () => {
  const RULES = `Feature: Holds
  Background:
    Given a library

  Rule: Readers
    Scenario: A reader
      When a reader comes in

  Rule: Staff
    Background:
      Given a desk

    Scenario: A clerk
      When a clerk comes in
`
  const steps = (name: string) => {
    writeFileSync(join(root, 'e2e/features/rules.feature'), RULES)
    const s = findScenario(root, { path: 'e2e/features/rules.feature', name })!
    return { steps: s.steps.map(x => x.text), source: s.source }
  }

  it('goes with the scenarios of its rule only, after the Background of the feature', () => {
    expect(steps('A reader')).toEqual({
      steps: ['a library', 'a reader comes in'],
      source: 'Background:\n  Given a library\n\nScenario: A reader\n  When a reader comes in',
    })
    expect(steps('A clerk')).toEqual({
      steps: ['a library', 'a desk', 'a clerk comes in'],
      source:
        'Background:\n  Given a library\n\nBackground:\n  Given a desk\n\nScenario: A clerk\n  When a clerk comes in',
    })
  })

  it('does not go with a scenario of a different rule when the feature has no Background', () => {
    const text = RULES.replace(/ {2}Background:\n {4}Given a library\n\n/, '')
    writeFileSync(join(root, 'e2e/features/rules.feature'), text)
    const s = findScenario(root, { path: 'e2e/features/rules.feature', name: 'A reader' })!
    expect(s.steps.map(x => x.text)).toEqual(['a reader comes in'])
  })
})

describe('a doc string', () => {
  const DOC = `Feature: Check
  Scenario: Outer
    Given a file with:
      """
      Feature: Inner
        @smoke
        Scenario: Inner one
          When something happens

      """
    Then the check passes
`

  it('holds no scenario, tag or step of its own, and stays in the text of the scenario', () => {
    writeFileSync(join(root, 'e2e/doc.feature'), DOC)
    expect(scenarioNames(DOC)).toEqual(['Outer'])
    expect(findScenario(root, { path: 'e2e/doc.feature', name: 'Inner one' })).toBeUndefined()
    const s = findScenario(root, { path: 'e2e/doc.feature', name: 'Outer' })!
    expect(s.tags).toEqual([])
    expect(s.steps.map(t => t.text)).toEqual(['a file with:', 'the check passes'])
    expect(s.source).toContain('Scenario: Inner one')
    expect(s.source).toContain('Then the check passes')
  })
})
