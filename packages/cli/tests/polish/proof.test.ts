import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { missingProofs, proofCell, proofText } from '../../src/polish/proof'
import { readRecord, type RoundFinding } from '../../src/polish/record'
import { roundSection } from '../../src/polish/round-section'
import { buildPlan } from '../../src/polish/review'
import { polishCommand } from '../../src/commands/polish'
import { DIFF, fakeExec, record } from './helpers'

const RUN = { command: 'pnpm vitest run tests/retry.test.ts', output: 'expected 0, got 3' }

const write = (data: unknown): string => {
  const path = join(mkdtempSync(join(tmpdir(), 'proof-')), 'round.json')
  writeFileSync(path, JSON.stringify(data))
  return path
}
const finding = (over: Record<string, unknown> = {}) =>
  ({ ...record().findings[0], proof: undefined, ...over }) as unknown as RoundFinding
const withFinding = (over: Record<string, unknown>) => ({
  ...record(),
  findings: [finding(over)],
})

describe('the proof of a finding', () => {
  it('reads a run, and a reason for no run', () => {
    expect(readRecord(write(withFinding({ proof: RUN }))).findings[0]!.proof).toEqual(RUN)
    const none = { unproven: 'The defect needs the production queue.' }
    expect(readRecord(write(withFinding({ proof: none }))).findings[0]!.proof).toEqual(none)
  })

  it('refuses a proof that is not complete, or that is the two forms at one time', () => {
    const bad = (proof: unknown) => () => readRecord(write(withFinding({ proof })))
    for (const proof of [
      'pnpm test',
      {},
      { command: 'pnpm test' },
      { output: 'failed' },
      { command: 'pnpm test', output: ' ' },
      { unproven: '' },
      { ...RUN, unproven: 'No run.' },
    ])
      expect(bad(proof), JSON.stringify(proof)).toThrow(/"proof" must be \{"command", "output"\}/)
  })

  it('refuses a command of two lines and a long output', () => {
    const bad = (proof: unknown) => () => readRecord(write(withFinding({ proof })))
    expect(bad({ ...RUN, command: 'a\nb' })).toThrow(/one line/)
    expect(bad({ ...RUN, output: 'x\n'.repeat(11) })).toThrow(/10 lines/)
    expect(bad({ ...RUN, output: 'x'.repeat(1001) })).toThrow(/1000 characters/)
  })
})

describe('missingProofs', () => {
  it('names each serious finding of a review that has no proof', () => {
    const problems = missingProofs([
      finding(),
      finding({ pass: 'Security review', severity: 'Critical', file: 'src/auth.ts' }),
      finding({ pass: 'Guide: jobs (repo)' }),
    ])
    expect(problems).toHaveLength(3)
    expect(problems[1]).toMatch(/^finding 2 \(src\/auth\.ts\): a Critical finding needs "proof"/)
  })

  it('asks for no proof of a Nit, of a measured limit or of a simplify finding', () => {
    expect(
      missingProofs([
        finding({ severity: 'Nit' }),
        finding({ pass: 'Code quality', id: 'CQ-CC' }),
        finding({ pass: 'Simplify' }),
        finding({ proof: RUN }),
        finding({ proof: { unproven: 'No environment here has the queue.' } }),
      ]),
    ).toEqual([])
  })
})

describe('the text of a proof', () => {
  it('shows the command and its output in one code block', () => {
    expect(proofText(finding({ proof: RUN }))).toBe(
      '**Proof**\n\n```console\n$ pnpm vitest run tests/retry.test.ts\nexpected 0, got 3\n```',
    )
  })

  it('makes a fence that the output cannot close', () => {
    const text = proofText(finding({ proof: { ...RUN, output: '```\n@team <b>x</b>' } }))
    expect(text).toMatch(/^\*\*Proof\*\*\n\n````console\n/)
    expect(text).toMatch(/\n````$/)
  })

  it('removes a secret value', () => {
    const proof = { command: 'curl -H "Authorization: Bearer abc123def456" /me', output: '200' }
    expect(proofText(finding({ proof }))).not.toContain('abc123def456')
  })

  it('says that a finding is not proven, with the reason', () => {
    const proof = { unproven: 'The defect needs the production queue.' }
    expect(proofText(finding({ proof }))).toBe(
      '**Unproven** The defect needs the production queue.',
    )
    expect(proofCell(finding({ proof }))).toBe('Unproven: The defect needs the production queue.')
  })

  it('is one line in a table cell, and a pipe or a backtick does not break the cell', () => {
    const proof = { command: 'a | b `c`', output: 'one\ntwo' }
    expect(proofCell(finding({ proof }))).toBe("Proof: `a \\| b 'c'`: `one two`")
    expect(proofCell(finding())).toBe('')
  })
})

describe('the review and the report', () => {
  const serious = { ...record(), findings: [finding({ proof: RUN })] }

  it('puts the proof in the inline comment', () => {
    const plan = buildPlan(readRecord(write(serious)), {
      lines: new Map([['src/jobs/retry.ts', new Set([42])]]),
    })
    expect(plan.review.comments[0]!.body).toContain('$ pnpm vitest run tests/retry.test.ts')
    expect(plan.review.body).not.toContain('tests/retry.test.ts')
  })

  it('puts the proof in the row of a finding with no inline comment', () => {
    const plan = buildPlan(readRecord(write(serious)), { lines: new Map() })
    expect(plan.review.body).toContain('<br>Proof: `pnpm vitest run tests/retry.test.ts`')
  })

  it('puts the proof in the round section of the quality report', () => {
    expect(roundSection(readRecord(write(serious)))).toContain(
      'Proof: <code>pnpm vitest run tests/retry.test.ts</code>',
    )
  })

  it('refuses to post a round with a serious finding that has no proof', async () => {
    const { exec, calls } = fakeExec(c => (c.cmd === 'git' ? { stdout: DIFF } : undefined))
    const err: string[] = []
    const out: string[] = []
    const io = {
      cwd: mkdtempSync(join(tmpdir(), 'proof-')),
      out: (s: string) => void out.push(s),
      err: (s: string) => void err.push(s),
    }
    const file = write({ ...record(), findings: [finding({ proof: undefined })] })
    const argv = ['review', '--record', file, '--pr', '7', '--repo', 'acme/widget', '--post']
    expect(await polishCommand(exec).run(argv, io as never)).toBe(1)
    expect([...out, ...err].join('\n')).toMatch(/finding 1 .*an Important finding needs "proof"/)
    expect(calls.some(c => c.args.includes('POST'))).toBe(false)
  })
})
