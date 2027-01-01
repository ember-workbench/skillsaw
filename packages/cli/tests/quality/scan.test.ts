// `quality scan`: the checks that other tools make on the full repo.
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { loadSpec, realRun, type Run } from '@skillsaw/analysis'
import { repoOf } from './helpers'

const CI = { '.github/workflows/ci.yml': 'on: push\n' }
const hit = (ruleId: string, level: string, startLine: number) => ({
  ruleId,
  level,
  message: { text: `Text of ${ruleId}.` },
  locations: [
    {
      physicalLocation: {
        artifactLocation: { uri: '.github/workflows/ci.yml' },
        region: { startLine },
      },
    },
  ],
})
const report = (...results: unknown[]) =>
  JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'zizmor' } }, results }] })

/** Runs a `quality` command. `zizmor`: the exit code and the output of the scan, or null when absent. */
async function quality(
  argv: string[],
  files: Record<string, string>,
  zizmor: { code: number; stdout: string } | null,
) {
  const calls: string[][] = []
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    if (cmd !== 'zizmor' || !zizmor) return null
    if (args.includes('--version')) return { code: 0, stdout: 'zizmor 1.34.0\n' }
    calls.push(args)
    return zizmor
  }
  const out: string[] = []
  const io = { cwd: repoOf(files, {}), out: (s: string) => out.push(s), err: () => {} }
  const code = await qualityCommand(run).run(argv, io as never)
  return { code, out: out.join('\n'), calls }
}
const ok = (stdout: string) => ({ code: 0, stdout })

describe('quality scan', () => {
  it('prints each finding of zizmor, the highest severity first', async () => {
    const found = report(
      hit('zizmor/artipacked', 'note', 9),
      hit('zizmor/unpinned-uses', 'error', 20),
      hit('zizmor/unpinned-uses', 'error', 4),
    )
    const r = await quality(['scan'], CI, ok(found))
    expect(r.out.split('\n')).toEqual([
      'CQ-FLOW  Unsafe steps in the GitHub workflows (zizmor 1.34.0): 3 findings (2 high, 1 low)',
      '  high      .github/workflows/ci.yml:4 zizmor/unpinned-uses: Text of zizmor/unpinned-uses.',
      '  high      .github/workflows/ci.yml:20 zizmor/unpinned-uses: Text of zizmor/unpinned-uses.',
      '  low       .github/workflows/ci.yml:9 zizmor/artipacked: Text of zizmor/artipacked.',
      `  Fix: ${loadSpec().checks[0]!.fix}`,
    ])
    // A finding is advice: the gate decides.
    expect(r.code).toBe(0)
  })

  it('stops zizmor at a workflow that it cannot read', async () => {
    // Without this argument, zizmor leaves the file out and passes.
    const r = await quality(['scan'], CI, ok(report()))
    expect(r.calls).toHaveLength(1)
    expect(r.calls[0]).toContain('--strict-collection')
  })

  it('says when there is no finding', async () => {
    const r = await quality(['scan'], CI, ok(report()))
    expect(r.out).toBe('CQ-FLOW  Unsafe steps in the GitHub workflows (zizmor 1.34.0): no findings')
  })

  it('gives the findings as JSON', async () => {
    const r = await quality(['scan', '--json'], CI, ok(report(hit('zizmor/x', 'warning', 3))))
    const { checks, ...rest } = JSON.parse(r.out)
    expect(rest).toEqual({ schema: 1 })
    expect(checks).toMatchObject([
      {
        id: 'CQ-FLOW',
        tool: 'zizmor',
        version: '1.34.0',
        findings: [
          {
            rule: 'zizmor/x',
            severity: 'medium',
            file: '.github/workflows/ci.yml',
            line: 3,
            message: 'Text of zizmor/x.',
          },
        ],
      },
    ])
    expect(checks[0].description).toBeTruthy()
  })

  it('refuses to pass when the tool is absent', async () => {
    await expect(quality(['scan'], CI, null)).rejects.toThrow(
      /^zizmor is not here, so CQ-FLOW did not run\. Install: .*zizmor/,
    )
  })

  it.each([
    ['a failure', { code: 3, stdout: '' }],
    ['a failure with a report', { code: 1, stdout: report() }],
    ['no report', ok('')],
    ['a report that is cut', ok(report().slice(0, 40))],
  ])('refuses to pass for %s', async (_, zizmor) => {
    await expect(quality(['scan'], CI, zizmor)).rejects.toThrow(
      'zizmor gave no report that skillsaw can read, so CQ-FLOW did not run. Run it to see the cause: zizmor ',
    )
  })

  it('needs no tool in a repo with no workflow', async () => {
    const files = { 'a.ts': 'x\n', 'docs/.github/workflows/ci.yml': 'x\n' }
    const r = await quality(['scan'], files, null)
    expect(r).toMatchObject({ code: 0, out: 'No file of this repo needs a check.' })
  })

  it('reads an action of the repo also', async () => {
    const r = await quality(['scan'], { 'actions/a/action.yml': 'x\n' }, ok(report()))
    expect(r.out).toContain('no findings')
  })
})

describe('the checks in quality doctor', () => {
  it('shows the tool of a check that the repo needs', async () => {
    const present = await quality(['doctor'], CI, ok(''))
    expect(present.out).toMatch(/^Checks of quality scan\n {2}zizmor +present +CQ-FLOW$/m)
    const missing = await quality(['doctor'], CI, null)
    expect(missing.out).toMatch(/^ {2}zizmor +missing +CQ-FLOW +Install: .*zizmor/m)
    expect((await quality(['doctor'], { 'a.py': 'x\n' }, null)).out).not.toContain('zizmor')
  })

  it('gives them as JSON', async () => {
    const r = await quality(['doctor', '--json'], CI, null)
    expect(JSON.parse(r.out).checks).toMatchObject([
      { id: 'CQ-FLOW', tool: 'zizmor', present: false },
    ])
  })
})
