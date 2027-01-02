import { describe, expect, it } from 'vitest'
import { readFeature } from '../../src/live/feature'

const only = (text: string) => {
  const { scenarios, problems } = readFeature(text)
  expect(problems).toEqual([])
  return scenarios
}

describe('readFeature', () => {
  it('gives each scenario its name, line, tags and steps, with the background first', () => {
    const [a, b] = only(`@notes
Feature: Notes
  A note is one page.

  Background:
    Given a git repository

  # The first one
  @planned
  Scenario: New note
    When I run \`notes new\`
    Then the exit code is 0

  Scenario: List
    When I run \`notes list\`
`)
    expect(a).toMatchObject({ name: 'New note', line: 10, tags: ['@notes', '@planned'] })
    expect(a!.steps.map(s => [s.line, s.text])).toEqual([
      [6, 'a git repository'],
      [11, 'I run `notes new`'],
      [12, 'the exit code is 0'],
    ])
    expect(b).toMatchObject({ name: 'List', tags: ['@notes'] })
    expect(b!.steps).toHaveLength(2)
  })

  it('reads a doc string as it is: its indent, its step words and its comments', () => {
    const [s] = only(`Feature: F
  Scenario: S
    Given a file "a.md" with:
      """
      # Title
        Given more
      | not a table |

      """
    When I run \`x\`
`)
    expect(s!.steps.map(t => t.text)).toEqual(['a file "a.md" with:', 'I run `x`'])
    expect(s!.steps[0]!.doc).toBe('# Title\n  Given more\n| not a table |\n')
  })

  it('reads the table of a step, with an escaped pipe', () => {
    const [s] = only(`Feature: F
  Scenario: S
    Then only these files changed:
      | a.md |
      | b\\|c.md |
`)
    expect(s!.steps[0]!.table).toEqual([['a.md'], ['b|c.md']])
  })

  it('gives one scenario for each row of an outline', () => {
    const rows = only(`Feature: F
  Scenario Outline: Kind
    When I run \`notes new --kind <kind>\`
      """
      <kind> <other>
      """
    Then the exit code is <code>

    Examples:
      | kind | code |
      | memo | 0    |
      | $&   | 2    |
`)
    expect(rows.map(r => r.name)).toEqual(['Kind (memo, 0)', 'Kind ($&, 2)'])
    expect(rows[1]!.steps.map(s => s.text)).toEqual([
      'I run `notes new --kind $&`',
      'the exit code is 2',
    ])
    expect(rows[0]!.steps[0]!.doc).toBe('memo <other>')
  })

  it('uses the background of the rule of the scenario, and not of a different rule', () => {
    const [a, b] = only(`Feature: F
  Background:
    Given one
  Rule: A
    Background:
      Given two
    Scenario: In A
      When x
  Rule: B
    Example: In B
      When y
`)
    expect(a!.steps.map(s => s.text)).toEqual(['one', 'two', 'x'])
    expect(b!.steps.map(s => s.text)).toEqual(['one', 'y'])
  })

  it.each([
    [
      'a step with a spelling error',
      'Given one\n    Wen I run `x`',
      'line 4: cannot read "Wen I run `x`"',
    ],
    [
      'a doc string with no end',
      'Given one\n      """\n      text',
      'line 4: the doc string has no end',
    ],
    ['a table with no step', '| a |', 'line 3: a table with no step'],
  ])('reports %s', (_, body, problem) => {
    expect(readFeature(`Feature: F\n  Scenario: S\n    ${body}\n`).problems).toContain(problem)
  })

  it('reports an outline with no example, because it would run nothing', () => {
    const { scenarios, problems } = readFeature(`Feature: F
  Scenario Outline: S
    When I run \`x\`
`)
    expect(scenarios).toEqual([])
    expect(problems).toEqual(['line 2: the outline "S" has no row in its Examples'])
  })
})
