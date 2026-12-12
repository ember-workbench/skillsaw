import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { findProgram } from '../../src/walkthrough/video/run'
import { runTests } from '../../src/tests/run'

const ffmpeg = findProgram('ffmpeg', process.env, process.platform)
const reason = ffmpeg ? '' : ' (SKIPPED: no ffmpeg)'

let root: string
let page: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sk-run-'))
  page = join(root, 'docs/qa-steps/2026-12-01-holds')
  mkdirSync(page, { recursive: true })
  mkdirSync(join(root, '.skillsaw'), { recursive: true })
})

function config(tests: unknown): void {
  writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ tests }))
}

/** A command that writes a Playwright JSON report with the given results. */
function fakeRun(results: unknown[]): string {
  const report = { suites: [{ specs: results }] }
  writeFileSync(join(root, 'report.src.json'), JSON.stringify(report))
  return `node -e "require('fs').copyFileSync('report.src.json','report.json')"`
}

const spec = (title: string, status: string, extra: Record<string, unknown> = {}) => ({
  title,
  file: 'holds.spec.ts',
  tests: [{ results: [{ status, duration: 1200, attachments: [], ...extra }] }],
})

describe('runTests', () => {
  it('gives an error when the config has no test command', () => {
    expect(() => runTests(root, page, [])).toThrow(/"tests": { "run"/)
  })

  it('runs the command, reads the report and writes run.json with each result', () => {
    config({
      run: fakeRun([
        spec('QA-1: place a hold', 'passed'),
        spec('QA-2: notice', 'failed', { error: { message: 'expected 1 to equal 2' } }),
      ]),
      report: 'report.json',
    })
    const run = runTests(root, page, [
      { id: 'QA-1', ref: 'e2e/holds.spec.ts#QA-1: place a hold' },
      { id: 'QA-2', ref: 'e2e/holds.spec.ts#QA-2: notice' },
      { id: 'QA-3', ref: 'manual' },
      { id: 'QA-4', ref: 'e2e/holds.spec.ts#QA-4: not in the report' },
    ])
    expect(run.tests).toEqual({
      'e2e/holds.spec.ts#QA-1: place a hold': { status: 'pass', ms: 1200 },
      'e2e/holds.spec.ts#QA-2: notice': {
        status: 'fail',
        ms: 1200,
        message: 'expected 1 to equal 2',
      },
    })
    expect(JSON.parse(readFileSync(join(page, 'run.json'), 'utf8'))).toEqual(run)
  })

  it('gives an error when the command writes no report', () => {
    config({ run: 'node -e "process.exit(1)"', report: 'report.json' })
    expect(() => runTests(root, page, [])).toThrow(/report\.json/)
  })

  it.skipIf(!ffmpeg)(`cuts a GIF from the video of a test${reason}`, { timeout: 60_000 }, () => {
    const video = join(root, 'v.webm')
    execFileSync(ffmpeg!, [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=1:size=320x240:rate=12',
      video,
    ])
    config({
      run: fakeRun([
        spec('QA-1: place a hold', 'passed', { attachments: [{ name: 'video', path: video }] }),
      ]),
      report: 'report.json',
    })
    const run = runTests(root, page, [{ id: 'QA-1', ref: 'e2e/holds.spec.ts#QA-1: place a hold' }])
    expect(run.tests['e2e/holds.spec.ts#QA-1: place a hold']?.gif).toBe('shots/QA-1.gif')
    expect(readFileSync(join(page, 'shots/QA-1.gif')).subarray(0, 6).toString()).toBe('GIF89a')
  })

  it('does not write a GIF out of the page folder for a strange id', () => {
    config({ run: fakeRun([spec('x', 'passed')]), report: 'report.json' })
    runTests(root, page, [{ id: '../../evil', ref: 'e2e/a.spec.ts#x' }])
    expect(existsSync(join(root, 'docs/evil.gif'))).toBe(false)
  })
})
