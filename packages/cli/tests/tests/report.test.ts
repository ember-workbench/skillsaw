import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { matchRef, parseReport } from '../../src/tests/report'

const PLAYWRIGHT = JSON.stringify({
  suites: [
    {
      title: 'holds.spec.ts',
      file: 'holds.spec.ts',
      specs: [],
      suites: [
        {
          title: 'Acceptance | holds',
          file: 'holds.spec.ts',
          specs: [
            {
              title: 'QA-1: place a hold',
              file: 'holds.spec.ts',
              tests: [
                {
                  results: [
                    {
                      status: 'failed',
                      duration: 900,
                      error: { message: 'first try' },
                      attachments: [],
                    },
                    {
                      status: 'passed',
                      duration: 1400,
                      attachments: [
                        { name: 'video', contentType: 'video/webm', path: '/tmp/r/video.webm' },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              title: 'QA-4: a second hold',
              file: 'holds.spec.ts',
              tests: [
                {
                  results: [
                    {
                      status: 'failed',
                      duration: 900,
                      error: { message: "\u001b[31mexpected [] to deeply equal [ 'x' ]\u001b[39m" },
                      attachments: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
})

const JUNIT = `<?xml version="1.0"?>
<testsuites><testsuite name="Acceptance | holds">
<testcase classname="Acceptance | holds" name="Acceptance | holds: QA-1: place a hold" time="1.25"/>
<testcase classname="Acceptance | holds" name="QA-4: a second hold" time="0.5"><failure message="expected [] to deeply equal [ &apos;x&apos; ]">stack</failure></testcase>
<testcase classname="Other" name="QA-7: later" time="0"><skipped/></testcase>
</testsuite></testsuites>`

describe('parseReport', () => {
  it('reads the last result of each Playwright test, with its video and its error', () => {
    expect(parseReport(PLAYWRIGHT, 'report.json')).toEqual([
      {
        title: 'QA-1: place a hold',
        file: 'holds.spec.ts',
        status: 'pass',
        ms: 1400,
        video: '/tmp/r/video.webm',
      },
      {
        title: 'QA-4: a second hold',
        file: 'holds.spec.ts',
        status: 'fail',
        ms: 900,
        message: "expected [] to deeply equal [ 'x' ]",
      },
    ])
  })

  it('reads a JUnit report', () => {
    expect(parseReport(JUNIT, 'junit.xml')).toEqual([
      {
        title: 'Acceptance | holds: QA-1: place a hold',
        file: 'Acceptance | holds',
        status: 'pass',
        ms: 1250,
      },
      {
        title: 'QA-4: a second hold',
        file: 'Acceptance | holds',
        status: 'fail',
        ms: 500,
        message: "expected [] to deeply equal [ 'x' ]",
      },
      { title: 'QA-7: later', file: 'Other', status: 'skip', ms: 0 },
    ])
  })
})

describe('matchRef', () => {
  const entries = parseReport(JUNIT, 'junit.xml')

  it('matches the leaf title, also after a suite prefix', () => {
    expect(
      matchRef(entries, { path: 'tests/holds-test.gts', name: 'QA-1: place a hold' })?.ms,
    ).toBe(1250)
    expect(
      matchRef(entries, { path: 'tests/holds-test.gts', name: 'QA-4: a second hold' })?.status,
    ).toBe('fail')
    expect(
      matchRef(entries, { path: 'tests/holds-test.gts', name: 'place a hold' }),
    ).toBeUndefined()
  })

  it('gives an error when two tests match and the file does not decide', () => {
    const two = [
      { title: 'QA-1: x', file: 'a.spec.ts', status: 'pass' as const, ms: 1 },
      { title: 'QA-1: x', file: 'b.spec.ts', status: 'pass' as const, ms: 2 },
    ]
    expect(matchRef(two, { path: 'e2e/b.spec.ts', name: 'QA-1: x' })?.ms).toBe(2)
    expect(() => matchRef(two, { path: 'e2e/c.spec.ts', name: 'QA-1: x' })).toThrow(/2 tests/)
  })

  it('reads the feature file of a test that playwright-bdd made', () => {
    const two = [
      {
        title: 'Cancel',
        file: '.features-gen/e2e/features/holds.feature.spec.js',
        status: 'pass' as const,
        ms: 1,
      },
      {
        title: 'Cancel',
        file: '.features-gen/e2e/features/loans.feature.spec.js',
        status: 'fail' as const,
        ms: 2,
      },
    ]
    expect(matchRef(two, { path: 'e2e/features/loans.feature', name: 'Cancel' })?.ms).toBe(2)
  })
})

describe('a report that is not a report', () => {
  it('gives an error of the user for text that is not JSON, and no entry for other JSON', () => {
    expect(() => parseReport('{"suites": [', 'out/report.json')).toThrow(
      new UsageError('the report out/report.json is not JSON'),
    )
    for (const text of ['null', '{}', '[]']) expect(parseReport(text, 'r.json')).toEqual([])
  })
})
