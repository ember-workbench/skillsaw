import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { isTest, languageOf, loadSpec, metricText, thresholdsFor } from '../../src/quality/spec'

const spec = loadSpec()
const LANGS = ['typescript', 'python', 'ruby', 'go', 'java', 'kotlin', 'csharp', 'rust', 'solidity']

describe('the metrics file', () => {
  it('has the 9 languages, each with linters that map rules to metric IDs, or a note', () => {
    expect(Object.keys(spec.languages)).toEqual(LANGS)
    const ids = new Set(spec.metrics.map(m => m.id))
    for (const lang of Object.values(spec.languages)) {
      expect(lang.linters.length > 0 || Boolean(lang.linterNote)).toBe(true)
      for (const l of lang.linters) {
        expect(spec.tools[l.tool]).toBeDefined()
        for (const id of Object.keys(l.rules)) expect(ids.has(id)).toBe(true)
      }
      // skillsaw reads the imports of some languages itself: that is not a tool of the list.
      if (lang.coupling?.tool === 'skillsaw') continue
      if (lang.coupling) expect(spec.tools[lang.coupling.tool]).toBeDefined()
      else expect(lang.couplingNote).toBeTruthy()
    }
  })

  it('keeps the metric IDs of the method', () => {
    const ids = spec.metrics.map(m => m.id)
    for (const id of [
      'CQ-HEALTH',
      'CQ-CC',
      'CQ-BRANCH',
      'CQ-FLOC',
      'CQ-PARAM',
      'CQ-NEST',
      'CQ-SIMP',
      'CQ-LOC',
      'CQ-COUP',
      'SM-RULE',
      'CQ-ENUM',
      'CQ-COV',
    ]) {
      expect(ids).toContain(id)
    }
  })

  it('gives each tool an install command', () => {
    for (const tool of Object.values(spec.tools)) expect(tool.install).toBeTruthy()
  })
})

describe('languageOf', () => {
  it('finds the language from the extension', () => {
    expect(languageOf(spec, 'src/a.tsx')).toBe('typescript')
    expect(languageOf(spec, 'a/b.rs')).toBe('rust')
    expect(languageOf(spec, 'README.md')).toBeUndefined()
  })
})

describe('thresholdsFor', () => {
  it('puts the language values on the defaults', () => {
    expect(thresholdsFor(spec, 'python', undefined).cc).toBe(10)
    expect(thresholdsFor(spec, 'go', undefined).cc).toBe(15)
    expect(thresholdsFor(spec, 'typescript', undefined).param).toBe(4)
  })
  it('puts the values of the team on top: for all languages, or for one', () => {
    const quality = { thresholds: { cc: 12, go: { cc: 20 } } }
    expect(thresholdsFor(spec, 'python', quality).cc).toBe(12)
    expect(thresholdsFor(spec, 'go', quality).cc).toBe(20)
  })
  it('refuses a threshold that is not a positive number, or a key that it does not know', () => {
    expect(() => thresholdsFor(spec, 'python', { thresholds: { cc: 0 } })).toThrow(UsageError)
    expect(() => thresholdsFor(spec, 'python', { thresholds: { ccc: 3 } })).toThrow(/ccc/)
  })
})

describe('isTest', () => {
  it('knows the usual test paths', () => {
    for (const p of [
      'tests/a.py',
      'src/a.test.ts',
      'spec/a_spec.rb',
      'pkg/a_test.go',
      'src/test/java/A.java',
      'app/test_a.py',
      'contracts/Vault.t.sol',
    ]) {
      expect(isTest(p), p).toBe(true)
    }
    for (const p of ['src/contest.ts', 'app/latest.py', 'src/a.ts'])
      expect(isTest(p), p).toBe(false)
  })
})

describe('metricText', () => {
  it('fills the threshold text with the numbers', () => {
    const cc = spec.metrics.find(m => m.id === 'CQ-CC')!
    expect(metricText(cc.threshold, { ...spec.defaults, healthy: 80 })).toBe('≤ 10')
  })
})

describe('the skill text', () => {
  const text = (path: string) =>
    readFileSync(join(import.meta.dirname, '../../../../skills', path), 'utf8')
  const skill = text('code-quality/SKILL.md')

  it('has no copy of a limit or of a file type: the analysis can change with no new skill', () => {
    expect(skill).not.toMatch(/≤|\blimit \d/)
    expect(skill).not.toMatch(/`\.[a-z]{2,}`/)
    for (const m of spec.metrics) expect(skill, m.id).not.toContain(`| ${m.id} |`)
    for (const key of Object.keys(spec.defaults))
      expect(text('README.md'), key).not.toMatch(new RegExp(`\`${key}\` \\d`))
  })
  it('names each threshold key of the config, and the commands that give the limits', () => {
    expect(skill).toContain('npx @skillsaw/cli quality doctor')
    const keys = ['legend', 'thresholds', 'noTool', ...Object.keys(spec.defaults)]
    for (const key of keys) expect(skill, key).toContain(`\`${key}\``)
  })
})
