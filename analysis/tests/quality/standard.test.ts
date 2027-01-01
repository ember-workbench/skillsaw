// The standard linters of the metrics file, and the rules of the review guides that they check.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { parseLintConfig } from '../../src/quality/parse'
import { loadSpec } from '../../src/quality/spec'

describe('the arguments for a repo with its own config', () => {
  it('have each metric rule of the plain arguments', () => {
    const linters = Object.values(loadSpec().languages).flatMap(l => l.linters.filter(x => x.repo))
    expect(linters.map(l => l.tool)).toEqual(['ruff', 'rubocop'])
    for (const l of linters) {
      const rules = l.args.find(a => a.includes(','))!
      expect(
        l.repo!.args.some(a => a === rules || a.startsWith(`${rules},`)),
        l.tool,
      ).toBe(true)
    }
  })
})

describe('the rules that a linter config enables', () => {
  it('reads ember-template-lint, ruff and RuboCop', () => {
    const template = 'Linting 1 Total Files\n\n{"rules":{"a":{"severity":2},"b":{"severity":0}}}'
    expect(parseLintConfig('template-lint-config', template)).toEqual(new Set(['a']))
    const ruff =
      'x = [\n\tq (Q1),\n]\nlinter.rules.enabled = [\n\ta (B006),\n]\ny = [\n\tz (Z1),\n]\n'
    expect(parseLintConfig('ruff-settings', ruff)).toEqual(new Set(['B006']))
    const cops =
      '# Supports --autocorrect\nLint/A:\n  Description: d\n  Enabled: true\n\nStyle/B:\n  Enabled: false\n\nStyle/C:\n  Enabled: pending\n'
    expect(parseLintConfig('rubocop-cops', cops)).toEqual(new Set(['Lint/A']))
    for (const format of ['template-lint-config', 'ruff-settings', 'rubocop-cops'])
      expect(parseLintConfig(format, 'Oops'), format).toBeUndefined()
  })
})

describe('the rules in the review guides', () => {
  const guide = (name: string) => readFileSync(join(assetDir(), `review-guides/${name}.md`), 'utf8')

  it('are the rules that doctor checks', () => {
    const { standard } = loadSpec()
    for (const name of new Set(standard.flatMap(s => s.guide ?? []))) {
      const checked = standard.filter(s => s.guide === name).flatMap(s => s.rules)
      // A rule in a guide is in parentheses at the end of its line: (`a`), or (`a`, `b`).
      const text = guide(name).replace(/\s+/g, ' ')
      const named = [...text.matchAll(/\((`[^)]+`)\)\./g)].flatMap(m =>
        [...m[1]!.matchAll(/`([^`]+)`/g)].map(r => r[1]!),
      )
      expect(named.sort(), name).toEqual(checked.sort())
    }
  })
})
