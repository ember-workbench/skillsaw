import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { findTest, harnessesOf, parseRef } from '../../src/tests/ref'

const HOLDS = `import { module, test } from 'qunit'
import { visit } from '@ember/test-helpers'
import { FormHarness, SelectHarness } from '@ember-formwright/test-support'
import { HoldFormHarness } from 'shelfmark/tests/harnesses/hold-form'
import { TitlePageHarness } from '../harnesses/title-page'

module('Acceptance | holds', function (hooks) {
  test('QA-1: place a hold on a title', async function () {
    await visit('/titles/the-salt-road')
    const form = new HoldFormHarness()
    await form.branch.read('value').should.equal('central')
  })

  test('QA-4: a second hold', async function () {
    const title = new TitlePageHarness()
    await title.read('canPlaceHold').should.be.false
  })
})
`

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sk-tests-'))
  mkdirSync(join(root, 'tests/acceptance'), { recursive: true })
  mkdirSync(join(root, 'tests/harnesses'), { recursive: true })
  writeFileSync(join(root, 'tests/acceptance/holds-test.gts'), HOLDS)
  writeFileSync(join(root, 'tests/harnesses/title-page.ts'), 'export class TitlePageHarness {}')
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ devDependencies: { '@ember-formwright/test-support': '1.0.0' } }),
  )
})

describe('parseRef', () => {
  it('splits the path and the test name at the first #', () => {
    expect(parseRef('tests/a-test.gts#QA-1: a # in the name')).toEqual({
      path: 'tests/a-test.gts',
      name: 'QA-1: a # in the name',
    })
  })

  it('gives manual for the word manual', () => {
    expect(parseRef('manual')).toBe('manual')
  })

  it('gives an error for a ref with no name or with a path outside the repo', () => {
    expect(() => parseRef('tests/a-test.gts')).toThrow(/path#test name/)
    expect(() => parseRef('tests/a-test.gts#')).toThrow(/path#test name/)
    expect(() => parseRef('../other/a-test.gts#x')).toThrow(/inside the repo/)
    expect(() => parseRef('/etc/passwd#x')).toThrow(/inside the repo/)
  })
})

describe('findTest', () => {
  it('finds the test, its line and its source to the end of the call', () => {
    const t = findTest(root, {
      path: 'tests/acceptance/holds-test.gts',
      name: 'QA-1: place a hold on a title',
    })
    expect(t?.line).toBe(8)
    expect(t?.source.split('\n')[0]).toBe(
      "test('QA-1: place a hold on a title', async function () {",
    )
    expect(t?.source.split('\n').at(-1)).toBe('})')
    expect(t?.source).toContain("should.equal('central')")
    expect(t?.source).not.toContain('QA-4')
  })

  it('gives undefined when the file or the test is not there', () => {
    expect(
      findTest(root, { path: 'tests/acceptance/holds-test.gts', name: 'QA-9: no' }),
    ).toBeUndefined()
    expect(findTest(root, { path: 'tests/none-test.gts', name: 'x' })).toBeUndefined()
  })

  it('does not read a symbolic path out of the repo', () => {
    // The file outside has the test, so only the check of the path can give undefined.
    const outside = join(mkdtempSync(join(tmpdir(), 'sk-outside-')), 'holds-test.gts')
    writeFileSync(outside, HOLDS)
    symlinkSync(outside, join(root, 'tests/acceptance/link-test.gts'))
    const name = 'QA-1: place a hold on a title'
    expect(findTest(root, { path: relative(root, outside), name })).toBeUndefined()
    expect(findTest(root, { path: 'tests/acceptance/link-test.gts', name })).toBeUndefined()
  })
})

describe('harnessesOf', () => {
  it('sorts each harness of a test: shipped from a dependency, custom from the app, else suggested', () => {
    const t = findTest(root, {
      path: 'tests/acceptance/holds-test.gts',
      name: 'QA-1: place a hold on a title',
    })!
    const t4 = findTest(root, {
      path: 'tests/acceptance/holds-test.gts',
      name: 'QA-4: a second hold',
    })!
    expect(harnessesOf(root, t.file, t.source)).toEqual([
      { name: 'HoldFormHarness', kind: 'custom', from: 'shelfmark/tests/harnesses/hold-form' },
    ])
    expect(harnessesOf(root, t4.file, t4.source)).toEqual([
      { name: 'TitlePageHarness', kind: 'custom', from: 'tests/harnesses/title-page.ts' },
    ])
    const suggested = 'const desk = new CheckInHarness()\nconst f = new FormHarness()'
    expect(harnessesOf(root, t.file, suggested)).toEqual([
      { name: 'CheckInHarness', kind: 'suggested', from: '' },
      { name: 'FormHarness', kind: 'shipped', from: '@ember-formwright/test-support' },
    ])
  })

  it('reads each form of an import: a default with names, and a type in the names', () => {
    const file = join(root, 'tests/acceptance/forms-test.ts')
    writeFileSync(
      file,
      `import base, { DeskHarness, type FormHarness } from '@ember-formwright/test-support'
import type ShelfHarness from '../harnesses/title-page'
`,
    )
    const code = 'new DeskHarness(); new FormHarness(); new ShelfHarness()'
    expect(harnessesOf(root, file, code)).toEqual([
      { name: 'DeskHarness', kind: 'shipped', from: '@ember-formwright/test-support' },
      { name: 'FormHarness', kind: 'shipped', from: '@ember-formwright/test-support' },
      { name: 'ShelfHarness', kind: 'custom', from: 'tests/harnesses/title-page.ts' },
    ])
  })
})
