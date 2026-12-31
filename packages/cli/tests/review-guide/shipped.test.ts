// The review guides that ship with skillsaw. They are active in each repo, so each one must match
// only the code of its language, and must have the format of
// skills/review-guide/reference/guide-format.md.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { install, payloadDir } from '../../src/core/install'
import { guidesFor } from '../../src/review-guide/match'
import { checkGuide } from './format'

const DIR = join(payloadDir(), 'review-guides')
const NAMES = ['ember', 'ember-tests', 'go', 'python', 'ruby', 'test-proof']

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
  it('are one guide for each language, one for the tests of Ember, and one for all tests', () => {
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
      'web/tests/unit/a-test.ts': ['ember-tests', 'test-proof'],
      'web/tests/integration/a-test.gts': ['ember-tests', 'test-proof'],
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

  it('match only the tests in the TypeScript of a repo with no Ember', () => {
    const files = {
      'app/page.ts': [],
      'src/app/a.service.ts': [],
      'tests/a.test.ts': ['test-proof'],
      'e2e/a.spec.ts': ['test-proof'],
    }
    expect(
      matched(Object.keys(files), { 'package.json': '{"dependencies":{"next":"16.0.0"}}' }),
    ).toEqual(files)
  })

  it('match the test files of each language with test-proof, and no fixture or helper', () => {
    const tests = [
      'src/a.test.tsx',
      'src/a.spec.js',
      'cypress/e2e/cart/add.js',
      'cypress/e2e/a.cy.ts',
      'e2e/features/holds.feature',
      'e2e/steps/holds.steps.ts',
      'api/tests/test_a.py',
      'api/a_test.py',
      'svc/a_test.go',
      'spec/models/a_spec.rb',
      'test/models/a_test.rb',
      'src/__tests__/a.js',
      'shop/tests.py',
      'web/tests/a-test.tsx',
      'src/a_test.ts',
      'src/a.test.cjs',
      'src/ATests.java',
      'src/ATests.kt',
      'src/ATest.cs',
      'tests/ATest.php',
      'test/a_test.exs',
      'test/a_test.dart',
      'Tests/ATests.swift',
    ]
    const others = [
      'tests/fixtures/a.json',
      'tests/helpers/login.ts',
      'src/__snapshots__/a.test.ts.snap',
      'src/latest.ts',
      'api/tests/factories.py',
      'spec/spec_helper.rb',
    ]
    const found = matched([...tests, ...others])
    expect(Object.keys(found).filter(f => found[f]!.includes('test-proof'))).toEqual(tests)
  })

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
