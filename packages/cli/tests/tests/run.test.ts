import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

  describe('the target', () => {
    /** A command that writes E2E_TARGET of its environment into target.txt, and an empty report. */
    const witness = () => {
      writeFileSync(
        join(root, 'fake.js'),
        `const fs = require('fs')
fs.writeFileSync('target.txt', String(process.env.E2E_TARGET))
fs.writeFileSync('report.json', JSON.stringify({ suites: [] }))`,
      )
      return 'node fake.js'
    }
    const ran = () => readFileSync(join(root, 'target.txt'), 'utf8')
    const TARGETS = {
      staging: { baseUrl: 'https://staging.shelfmark.example' },
      production: { baseUrl: 'https://shelfmark.example' },
    }

    it('runs on local with no target, and records it', () => {
      config({ run: witness(), report: 'report.json' })
      expect(runTests(root, page, []).target).toBe('local')
      expect(ran()).toBe('local')
      expect(JSON.parse(readFileSync(join(page, 'run.json'), 'utf8')).target).toBe('local')
    })

    it('gives the target to the command in E2E_TARGET, and records it', () => {
      config({ run: witness(), report: 'report.json', targets: TARGETS })
      expect(runTests(root, page, [], () => {}, 'staging').target).toBe('staging')
      expect(ran()).toBe('staging')
    })

    it('selects production only from its argument: not from the environment or the config', () => {
      config({ run: witness(), report: 'report.json', target: 'production', targets: TARGETS })
      const before = process.env.E2E_TARGET
      process.env.E2E_TARGET = 'production'
      try {
        expect(runTests(root, page, []).target).toBe('local')
        expect(ran()).toBe('local')
      } finally {
        if (before === undefined) delete process.env.E2E_TARGET
        else process.env.E2E_TARGET = before
      }
    })

    it('refuses a remote target that the config does not have, before the tests run', () => {
      config({ run: witness(), report: 'report.json' })
      expect(() => runTests(root, page, [], () => {}, 'test')).toThrow(/tests\.targets\.test/)
      expect(existsSync(join(root, 'target.txt'))).toBe(false)
    })

    it('refuses production while a smoke scenario has a step that writes data', () => {
      config({ run: witness(), report: 'report.json', targets: TARGETS })
      mkdirSync(join(root, 'e2e'))
      writeFileSync(
        join(root, 'e2e/holds.steps.ts'),
        `When('the reader places a hold', async () => {\n  writes()\n})\n`,
      )
      writeFileSync(
        join(root, 'e2e/holds.feature'),
        'Feature: Holds\n\n  @smoke\n  Scenario: Place a hold\n    When the reader places a hold\n',
      )
      expect(() => runTests(root, page, [], () => {}, 'production')).toThrow(
        /e2e\/holds\.feature.*a smoke scenario is read-only/s,
      )
      expect(existsSync(join(root, 'target.txt'))).toBe(false)
      // The same repo runs on staging: only production needs the smoke rules.
      expect(runTests(root, page, [], () => {}, 'staging').target).toBe('staging')
    })
  })

  it('does not write a GIF out of the page folder for a strange id', () => {
    // A program with the name ffmpeg that writes its last argument, so each machine cuts a GIF.
    const bin = join(root, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'ffmpeg'), '#!/bin/sh\nfor to; do :; done\necho GIF89a >"$to"\n', {
      mode: 0o755,
    })
    const video = join(root, 'v.webm')
    writeFileSync(video, 'x')
    const attachments = [{ name: 'video', path: video }]
    config({ run: fakeRun([spec('x', 'passed', { attachments })]), report: 'report.json' })
    vi.stubEnv('PATH', `${bin}${delimiter}${process.env.PATH}`)
    try {
      const run = runTests(root, page, [{ id: '../../evil', ref: 'e2e/holds.spec.ts#x' }])
      expect(run.tests['e2e/holds.spec.ts#x']?.gif).toBe('shots/______evil.gif')
    } finally {
      vi.unstubAllEnvs()
    }
    expect(readdirSync(join(page, 'shots'))).toEqual(['______evil.gif'])
    expect(existsSync(join(page, 'shots', '../../evil.gif'))).toBe(false)
  })
})
