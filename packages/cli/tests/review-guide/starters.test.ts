// The starters of the review-guide skill: review guides that ship with the skill and are not
// active. The skill copies one into a repo, so each one must have the format of
// skills/review-guide/reference/guide-format.md.
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { assetDir } from '@skillsaw/analysis'
import { install, payloadDir } from '../../src/core/install'
import { checkGuide, readGuide } from '../../../../analysis/tests/review-guide/format'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const DIR = join(ROOT, 'skills/review-guide/starters')
const NAMES = [
  'django-migrations',
  'django-package',
  'django',
  'ember-addon',
  'rails-engine',
  'rails-migrations',
  'rails',
  'react',
]
const starters = () =>
  readdirSync(DIR)
    .filter(f => f.endsWith('.md'))
    .sort()

describe('the starters of the review-guide skill', () => {
  it('are the eight guides of the frameworks', () => {
    expect(starters()).toEqual(NAMES.map(n => `${n}.md`))
  })

  it.each(NAMES)('%s has the format of a review guide, with three sections or more', name => {
    const { headings } = checkGuide(join(DIR, `${name}.md`), name)
    expect(headings.length).toBeGreaterThan(2)
  })

  it.each(NAMES.filter(n => !n.endsWith('-migrations')))('%s ends with the Ethos section', name => {
    const { text } = readGuide(join(DIR, `${name}.md`))
    expect(
      text
        .split('\n')
        .filter(l => l.startsWith('## '))
        .at(-1),
    ).toBe('## Ethos (Nit)')
  })

  it('are in the installer payload, and an install copies them with the skill', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    for (const name of NAMES) {
      const file = `skills/review-guide/starters/${name}.md`
      expect(existsSync(join(payloadDir(), file)), file).toBe(true)
      for (const to of ['.claude', '.agents']) expect(existsSync(join(repo, to, file))).toBe(true)
    }
    // A starter is not active: no folder of the chain has it.
    for (const name of NAMES)
      expect(existsSync(join(assetDir(), `review-guides/${name}.md`)), name).toBe(false)
    expect(existsSync(join(repo, '.claude/review-guides'))).toBe(false)
  })
})
