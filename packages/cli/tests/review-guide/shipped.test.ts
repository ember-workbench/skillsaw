// The review guides that ship with skillsaw. They are active in each repo, so each one must match
// only the code of its language, and must have the format of
// skills/review-guide/reference/guide-format.md.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { install, payloadDir } from '../../src/core/install'
import { guidesFor } from '../../src/review-guide/match'
import { checkGuide } from './format'

const DIR = join(payloadDir(), 'review-guides')
const NAMES = ['ember', 'ember-tests', 'go', 'python', 'ruby']

/** The names of the shipped guides that match each file, in a repo with these package.json files. */
function matched(files: string[], packages: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'shipped-'))
  for (const [path, text] of Object.entries(packages)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return Object.fromEntries(
    files.map(f => [f, guidesFor(root, [f], { plugin: payloadDir() }).map(m => m.guide.name)]),
  )
}

describe('the shipped review guides', () => {
  it('are one guide for each language, and one for the tests of Ember', () => {
    expect(readdirSync(DIR).sort()).toEqual(NAMES.map(n => `${n}.md`).sort())
  })

  it.each(NAMES)('%s has the format of a review guide', name => {
    checkGuide(join(DIR, `${name}.md`), name)
  })

  it('match the code of their language, in each folder of a monorepo', () => {
    const files = {
      'api/jobs/a.py': ['python'],
      'lib/a.rb': ['ruby'],
      'svc/a.go': ['go'],
      'web/app/components/a.gts': ['ember'],
      'web/app/routes/a.ts': ['ember'],
      'web/machines/cart/machine.ts': ['ember'],
      'packages/ui/src/modifiers/a.ts': ['ember'],
      'web/tests/unit/a-test.ts': ['ember-tests'],
      'web/tests/integration/a-test.gts': ['ember-tests'],
      'README.md': [],
      'web/app/styles/a.css': [],
    }
    const ember = '{"devDependencies":{"ember-source":"6.0.0"}}'
    expect(
      matched(Object.keys(files), {
        'web/package.json': ember,
        'packages/ui/package.json': ember,
      }),
    ).toEqual(files)
  })

  it('do not match the TypeScript of a repo with no Ember', () => {
    const files = ['app/page.ts', 'src/app/a.service.ts', 'tests/a.test.ts', 'e2e/a.spec.ts']
    const found = matched(files, { 'package.json': '{"dependencies":{"next":"16.0.0"}}' })
    expect(Object.values(found).flat()).toEqual([])
  })

  it('are not a copy in the host repo after an install: the CLI has them', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    for (const to of ['.claude', '.agents'])
      expect(existsSync(join(repo, to, 'review-guides'))).toBe(false)
  })
})
