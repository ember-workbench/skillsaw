import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { readRecord, reportKey } from '../../src/polish/record'
import { HEAD, record } from './helpers'

function write(data: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), 'polish-')), 'round.json')
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data))
  return path
}

const finding = (over: Record<string, unknown> = {}) => ({ ...record().findings[0], ...over })
const fails = (data: unknown) => () => readRecord(write(data))

describe('readRecord', () => {
  it('reads a complete record', () => {
    const r = readRecord(write(record()))
    expect(r.head).toBe(HEAD)
    expect(r.findings).toHaveLength(3)
    expect(r.findings[0]).toMatchObject({ pass: 'Code review', line: 42, sha: '3f9c2ab' })
  })

  it('refuses a file that is not JSON, with one message', () => {
    expect(fails('{')).toThrow(UsageError)
    expect(fails('{')).toThrow(/cannot read the round record file .*round\.json/)
  })

  it('refuses a record with no head SHA, a bad level or no findings list', () => {
    expect(fails({ ...record(), head: 'abc' })).toThrow(/"head" must be the full SHA/)
    expect(fails({ ...record(), level: 'max' })).toThrow(/"level" must be one of low, medium, high/)
    // An old record with no level: the level of each comment and of the fixable list needs it.
    expect(fails({ ...record(), level: undefined })).toThrow(/"level" must be one of/)
    expect(fails({ ...record(), findings: undefined })).toThrow(/"findings" must be a list/)
    expect(fails({ ...record(), round: 0 })).toThrow(/"round" must be a number, 1 or more/)
    expect(fails({ ...record(), commit: 'zzz' })).toThrow(/"commit" must be a commit SHA or null/)
  })

  it('names the finding and the field that is wrong', () => {
    const bad = (f: Record<string, unknown>) => fails({ ...record(), findings: [finding(f)] })
    expect(bad({ pass: 'Lint' })).toThrow(
      /round\.json: finding 1 \(src\/jobs\/retry\.ts\): "pass" must be one of Simplify, Code quality, Code review, Security review/,
    )
    expect(bad({ severity: 'Good' })).toThrow(/"severity" must be one of Critical, Important, Nit/)
    expect(bad({ state: 'done' })).toThrow(/"state" must be one of fixed, accepted, not-fixed/)
    expect(bad({ file: '../x.ts' })).toThrow(/"file" must be a path inside the repo/)
    expect(bad({ line: 0 })).toThrow(/"line" must be a line number/)
    expect(bad({ finding: '' })).toThrow(/"finding" is necessary/)
    expect(bad({ remediation: '' })).toThrow(/"remediation" is necessary/)
    expect(bad({ state: 'accepted', reason: undefined })).toThrow(
      /"reason" is necessary for accepted and not-fixed/,
    )
    expect(bad({ sha: 'nope' })).toThrow(/"sha" must be a commit SHA/)
  })

  it('reads an anchor and a verify result, and refuses a bad one', () => {
    const r = readRecord(
      write({
        ...record(),
        verify: { by: 'a subagent', result: 'corrected', notes: ['One sentence was false.'] },
        findings: [finding({ anchor: { symbol: 'finish', snippet: 'this.count = 0' } })],
      }),
    )
    expect(r.findings[0]!.anchor).toEqual({ symbol: 'finish', snippet: 'this.count = 0' })
    expect(r.verify).toEqual({
      by: 'a subagent',
      result: 'corrected',
      notes: ['One sentence was false.'],
    })
    const bad = (f: Record<string, unknown>) => fails({ ...record(), findings: [finding(f)] })
    expect(bad({ anchor: {} })).toThrow(/"anchor" must have "symbol" or "snippet", each a text/)
    expect(bad({ anchor: { snippet: '' } })).toThrow(/"anchor" must have/)
    expect(bad({ anchor: 'x' })).toThrow(/"anchor" must have/)
    const verify = (v: unknown) => fails({ ...record(), verify: v })
    expect(verify({ by: 'x', result: 'maybe' })).toThrow(
      /"verify" must be \{"by", "result", "notes"\}: "result" one of confirmed, corrected/,
    )
    expect(verify({ result: 'confirmed' })).toThrow(/"verify" must be/)
    expect(verify({ by: 'x', result: 'confirmed', notes: [1] })).toThrow(/"verify" must be/)
  })

  it('reads the reviewer lab and the author labs, and refuses bad ones', () => {
    const r = readRecord(write({ ...record(), reviewer: 'openai/gpt-5.5', authors: ['anthropic'] }))
    expect(r.reviewer).toBe('openai/gpt-5.5')
    expect(r.authors).toEqual(['anthropic'])
    expect(readRecord(write({ ...record(), reviewer: 'google' })).reviewer).toBe('google')
    expect(fails({ ...record(), reviewer: 'Open AI' })).toThrow(
      /"reviewer" must be <lab> or <lab>\/<model>/,
    )
    expect(fails({ ...record(), authors: 'anthropic' })).toThrow(/"authors" must be a list of labs/)
    expect(fails({ ...record(), authors: ['an thropic'] })).toThrow(/"authors" must be/)
  })

  it('reads the passes with what each one checked, and refuses a bad one', () => {
    const passes = [{ pass: 'Security review', checked: 'The new input paths.' }]
    expect(readRecord(write({ ...record(), passes })).passes).toEqual(passes)
    const bad = (p: unknown) => fails({ ...record(), passes: p })
    const msg =
      /"passes" must be a list of \{"pass", "checked"\}: "pass" one of Simplify, Code quality, Code review, Security review/
    expect(bad([{ pass: 'Lint', checked: 'x' }])).toThrow(msg)
    expect(bad([{ pass: 'Simplify', checked: '' }])).toThrow(msg)
    expect(bad({})).toThrow(msg)
  })

  it('reads the pass of a review guide, with its name and its level', () => {
    const pass = 'Guide: components (user)'
    const r = readRecord(
      write({
        ...record(),
        findings: [finding({ pass })],
        passes: [{ pass: 'Guide: skill-text (repo)', checked: 'The two changed skills.' }],
      }),
    )
    expect(r.findings[0]!.pass).toBe(pass)
    expect(r.passes![0]!.pass).toBe('Guide: skill-text (repo)')
    const bad = (p: string) => fails({ ...record(), findings: [finding({ pass: p })] })
    const msg = /"pass" must be one of .*Security review, or "Guide: <name> \(repo\|user\|plugin\)"/
    for (const p of [
      'Guide: two words (user)',
      'Guide: components (team)',
      'Guide: components',
      'Guide:  (repo)',
    ])
      expect(bad(p), p).toThrow(msg)
  })

  it('reads the pass of a nested REVIEW.md: the name is the path of its folder', () => {
    const passes = ['Guide: packages/cli (repo)', 'Guide: App/Models.v2 (repo)']
    const r = readRecord(write({ ...record(), findings: passes.map(pass => finding({ pass })) }))
    expect(r.findings.map(f => f.pass)).toEqual(passes)
    const bad = (p: string) => fails({ ...record(), findings: [finding({ pass: p })] })
    for (const p of [
      'Guide: /packages (repo)',
      'Guide: packages/ (repo)',
      'Guide: packages//cli (repo)',
      'Guide: ../cli (repo)',
      'Guide: packages/./cli (repo)',
      // A name goes into the review body as it is: no character that Markdown or GitHub reads.
      'Guide: packages/@scope (repo)',
      'Guide: app/(shop) (repo)',
      'Guide: a|b (repo)',
    ])
      expect(bad(p), p).toThrow(/"pass" must be one of/)
  })

  it('refuses a gate with no command or no result', () => {
    expect(fails({ ...record(), gates: [{ command: 'pnpm test' }] })).toThrow(
      /gates 1 needs "command" and "result"/,
    )
  })
})

describe('reportKey: the page key of a report in the quality folder (FR-4, FR-5 of the Kiln links PRD)', () => {
  const keyOf = (report: unknown) => reportKey(readRecord(write({ ...record(), report })))

  it('gives the page key of one folder of the quality folder', () => {
    expect(keyOf('quality/2026-12-04-feat-row-pinning')).toBe('quality/2026-12-04-feat-row-pinning')
    expect(keyOf('quality/2026-12-04-feat-row-pinning-02')).toBe(
      'quality/2026-12-04-feat-row-pinning-02',
    )
  })

  it('gives nothing for a URL, a path, a key of an other kind or no report', () => {
    expect(keyOf('https://claude.ai/artifact/xyz')).toBeUndefined()
    expect(keyOf('docs/quality/2026-12-04-feat-x/index.html')).toBeUndefined()
    expect(keyOf('prd/2026-12-04-plan')).toBeUndefined()
    expect(keyOf(undefined)).toBeUndefined()
  })

  it('gives nothing for a key that leaves the quality folder or names two folders', () => {
    for (const report of [
      'quality/..',
      'quality/.hidden',
      'quality/a/b',
      'quality/',
      'quality/a b',
    ])
      expect(keyOf(report), report).toBeUndefined()
  })

  it('names the page key in the message of a bad report', () => {
    expect(fails({ ...record(), report: '' })).toThrow(
      /"report" must be a URL, a path or a page key/,
    )
  })
})
