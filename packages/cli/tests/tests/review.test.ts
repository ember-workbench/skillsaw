// The findings of the code review and the security review of the tests on the page.
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { findScenario, stepDefinitions } from '../../src/tests/gherkin'
import { topLevelItems } from '../../src/tests/markup'
import { blockAt } from '../../src/tests/ref'
import { readRun, renderPill, resolveTest } from '../../src/tests/render'
import { matchRef, parseReport } from '../../src/tests/report'
import { runTests } from '../../src/tests/run'
import { applyQaTests } from '../../src/qa-steps/tests'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sk-review-'))
})

const pw = (specs: unknown[]) => JSON.stringify({ suites: [{ specs }] })
const result = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  duration: 10,
  attachments: [],
  ...extra,
})

describe('the report', () => {
  it('makes one entry for a test that ran in two Playwright projects, with the worst status', () => {
    const entries = parseReport(
      pw([
        {
          title: 'Place a hold',
          file: 'holds.spec.ts',
          tests: [
            { results: [result('passed')] },
            { results: [result('failed', { error: { message: 'x' } })] },
          ],
        },
      ]),
      'r.json',
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ status: 'fail', message: 'x' })
  })

  it('reads a test with no result as skipped', () => {
    const entries = parseReport(
      pw([{ title: 'A', file: 'a.spec.ts', tests: [{ results: [] }] }]),
      'r.json',
    )
    expect(entries[0]).toMatchObject({ status: 'skip', ms: 0 })
  })

  it('compares the files at a folder boundary, and prefers a hit in the same file', () => {
    const e = (title: string, file: string, ms: number) => ({
      title,
      file,
      status: 'pass' as const,
      ms,
    })
    expect(
      matchRef([e('A', 'holds.feature.spec.js', 1), e('A', 'unholds.feature.spec.js', 2)], {
        path: 'e2e/unholds.feature',
        name: 'A',
      })?.ms,
    ).toBe(2)
    expect(
      matchRef(
        [e('A', 'e2e/features/a.feature.spec.js', 1), e('A', 'e2e/features/b.feature.spec.js', 2)],
        { path: 'e2e/features/b.feature', name: 'A' },
      )?.ms,
    ).toBe(2)
    expect(
      matchRef([e('A', 'other.spec.ts', 1)], { path: 'e2e/mine.spec.ts', name: 'A' }),
    ).toBeUndefined()
  })

  it('reads a JUnit name that has the describe path of Playwright', () => {
    const entries = parseReport(
      '<testsuite><testcase classname="holds.spec.ts" name="Holds › Place a hold" time="1"/></testsuite>',
      'j.xml',
    )
    expect(matchRef(entries, { path: 'e2e/holds.spec.ts', name: 'Place a hold' })?.ms).toBe(1000)
  })
})

describe('the run', () => {
  it('deletes the old report before the command, so an old report is not read as a new run', () => {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ tests: { run: 'node -e "process.exit(2)"', report: 'r.json' } }),
    )
    writeFileSync(
      join(root, 'r.json'),
      pw([{ title: 'A', file: 'a.spec.ts', tests: [{ results: [result('passed')] }] }]),
    )
    expect(() => runTests(root, root, [{ id: 'X', ref: 'a.spec.ts#A' }])).toThrow(/no report/)
  })

  it('checks each ref before the command runs', () => {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, 'ran'), '')
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tests: { run: "node -e \"require('fs').writeFileSync('touched','')\"", report: 'r.json' },
      }),
    )
    expect(() => runTests(root, root, [{ id: 'X', ref: '../out.ts#A' }])).toThrow(/inside the repo/)
    expect(existsSync(join(root, 'touched'))).toBe(false)
  })

  it('keeps the other results when one name is in two tests, and tells it', () => {
    mkdirSync(join(root, '.skillsaw'))
    const report = pw([
      { title: 'A', file: 'x/a.spec.ts', tests: [{ results: [result('passed')] }] },
      { title: 'A', file: 'y/a.spec.ts', tests: [{ results: [result('passed')] }] },
      { title: 'B', file: 'b.spec.ts', tests: [{ results: [result('passed')] }] },
    ])
    writeFileSync(join(root, 'src.json'), report)
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tests: {
          run: `node -e "require('fs').copyFileSync('src.json','r.json')"`,
          report: 'r.json',
        },
      }),
    )
    const said: string[] = []
    const run = runTests(
      root,
      root,
      [
        { id: 'X', ref: 'z/a.spec.ts#A' },
        { id: 'Y', ref: 'b.spec.ts#B' },
      ],
      (m: string) => said.push(m),
    )
    expect(Object.keys(run.tests)).toEqual(['b.spec.ts#B'])
    expect(said[0]).toMatch(/X: 2 tests in the report have the name "A"/)
  })
})

describe('run.json', () => {
  it('gives an error of the user for text that is not JSON, and no test for other JSON', () => {
    const file = join(root, 'run.json')
    writeFileSync(file, '{')
    expect(() => readRun(root)).toThrow(`${file} is not JSON: run the tests again with --run`)
    for (const text of ['null', '3', '{"tests":null}']) {
      writeFileSync(file, text)
      expect(readRun(root)).toEqual({ ranAt: '', commit: '', tests: {} })
    }
  })

  it('reads only valid results: a status of the list, a number, and a GIF in shots/', () => {
    writeFileSync(
      join(root, 'run.json'),
      JSON.stringify({
        ranAt: '2026-12-08',
        commit: 'a1',
        tests: {
          'a#A': { status: 'pass"><img src=x onerror=alert(1)>', ms: 1 },
          'a#B': { status: 'pass', ms: 1, gif: 'https://tracker.example/p.gif' },
          'a#C': { status: 'fail', ms: 2, gif: 'shots/QA-1.gif' },
        },
      }),
    )
    const run = readRun(root)!
    expect(run.tests).toEqual({
      'a#B': { status: 'pass', ms: 1 },
      'a#C': { status: 'fail', ms: 2, gif: 'shots/QA-1.gif' },
    })
    expect(renderPill({ id: 'x', status: 'pass', harnesses: [] })).not.toContain('onerror')
  })
})

describe('the code blocks', () => {
  it('ends a block with tabs at the line that closes it', () => {
    const lines = ['test("a", () => {', '\tfoo(() => {', '\t\tbar()', '\t})', '\tbaz()', '})']
    expect(blockAt(lines, 0).source.split('\n')).toHaveLength(6)
  })
})

describe('the step definitions', () => {
  beforeEach(() => {
    mkdirSync(join(root, 'e2e'))
    writeFileSync(
      join(root, 'e2e/a.feature'),
      [
        'Feature: A',
        '',
        '  @FR-1',
        '  # a comment',
        '  Scenario Outline: Hold <n> titles',
        '    When the reader holds <n> titles',
        '    Then the page says "done @planned"',
        '',
        '    Examples:',
        '      | n |',
        '      | 3 |',
        '',
        '  Example: Short form',
        '    When the reader holds 1 titles',
      ].join('\n'),
    )
    writeFileSync(
      join(root, 'e2e/a.steps.ts'),
      "When(\n  'the reader holds {int} titles',\n  async () => {\n    await go()\n  },\n)\nThen('the page says {string}', async () => {})\n",
    )
  })

  it('reads a definition whose text is on the next line', () => {
    expect(stepDefinitions(root).map(d => d.line)).toEqual([1, 7])
  })

  it('matches the steps of an outline with the first row of its examples, and reads only tag lines', () => {
    const s = findScenario(root, { path: 'e2e/a.feature', name: 'Hold <n> titles' })!
    expect(s.unmatched).toEqual([])
    expect(s.planned).toBe(false)
    expect(findScenario(root, { path: 'e2e/a.feature', name: 'Short form' })?.line).toBe(13)
  })

  it('does not follow a symbolic link out of the repo, or a loop', () => {
    const outside = mkdtempSync(join(tmpdir(), 'sk-outside-'))
    writeFileSync(join(outside, 'secret.steps.ts'), "Given('a secret', async () => { token() })\n")
    symlinkSync(outside, join(root, 'e2e/vendor'))
    symlinkSync(root, join(root, 'e2e/loop'))
    symlinkSync(join(root, 'nothing'), join(root, 'e2e/dangling'))
    expect(stepDefinitions(root).map(d => d.path)).toEqual(['e2e/a.steps.ts', 'e2e/a.steps.ts'])
  })

  it('reads a long line of backslashes fast', () => {
    writeFileSync(join(root, 'e2e/slow.ts'), "Given('" + '\\'.repeat(60) + '\n')
    const start = Date.now()
    stepDefinitions(root)
    expect(Date.now() - start).toBeLessThan(1000)
  })
})

describe('the markup', () => {
  it('finds the top-level items of a list with a nested list', () => {
    const items = topLevelItems(
      '<li data-test="a">One<ul><li>sub</li></ul></li><li data-test="b">Two</li>',
    )
    expect(items).toEqual([
      '<li data-test="a">One<ul><li>sub</li></ul></li>',
      '<li data-test="b">Two</li>',
    ])
  })

  it('removes an old test block when the check has no test now, and reads a ref with ">"', () => {
    mkdirSync(join(root, 'e2e'))
    writeFileSync(join(root, 'e2e/a.feature'), 'Feature: A\n\n  Scenario: a > b\n    When x\n')
    const card = (attrs: string) =>
      `<section id="tests"><h2>Tests</h2><!-- sk-tests --><!-- /sk-tests --></section><article class="check" id="QA-1"${attrs}><h3>One</h3><div class="result"></div></article>`
    const once = applyQaTests(card(' data-test="e2e/a.feature#a > b"'), root, root)
    expect(once).toContain('<span class="sk-run" data-status="notrun">')
    const removed = applyQaTests(once.replace(' data-test="e2e/a.feature#a > b"', ''), root, root)
    expect(removed).not.toContain('sk-run')
    const bad = applyQaTests(once.replace('e2e/a.feature#a > b', '../x#y'), root, root)
    expect(bad).not.toContain('sk-run')
  })

  it('shows a test once: resolveTest with a cache reads the step files one time', () => {
    mkdirSync(join(root, 'e2e'))
    writeFileSync(join(root, 'e2e/a.feature'), 'Feature: A\n\n  Scenario: S\n    When x\n')
    const cache = {}
    resolveTest(root, 'a', 'e2e/a.feature#S', undefined, undefined, cache)
    expect(Object.keys(cache)).toEqual(['defs'])
  })
})
