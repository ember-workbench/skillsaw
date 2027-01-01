// The skills have no copy of the analysis: a new version of it needs no change of a skill.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assetDir, loadSpec } from '@skillsaw/analysis'
import { install } from '../../src/core/install'

const spec = loadSpec()
const NAMES = readdirSync(join(assetDir(), 'review-guides')).map(f => f.replace(/\.md$/, ''))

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

describe('the review guides that ship with skillsaw', () => {
  it('have no list of their names in the skills: `hints` and `polish guides` name them', () => {
    const root = join(import.meta.dirname, '../../../..')
    const skills = readdirSync(join(root, 'skills'), { recursive: true, encoding: 'utf8' })
      .filter(f => f.endsWith('.md'))
      .map(f => join('skills', f))
    for (const file of ['AGENTS.md', ...skills]) {
      const text = readFileSync(join(root, file), 'utf8')
      // A skill can point to one guide, and a language key can have the name of a guide.
      const lists = text
        .split(/\n\s*\n/)
        .filter(p => NAMES.filter(n => p.includes(`\`${n}\``)).length > 2)
      expect(lists, file).toEqual([])
    }
  })

  it('are not a copy in the host repo after an install: the CLI has them', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    for (const to of ['.claude', '.agents'])
      expect(existsSync(join(repo, to, 'review-guides'))).toBe(false)
  })
})
