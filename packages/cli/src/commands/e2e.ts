import { resolve } from 'node:path'
import { parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { loadConfig } from '../core/config'
import { readDesign, readRun } from '../e2e/read'
import { formatVerdict, THRESHOLD, verify } from '../e2e/verify'

const USAGE = `skillsaw e2e verify [--report <file>] [--design <page or folder>]… [--threshold <0-1>] [--json]

Tells if a feature is proved end to end. It reads the Playwright JSON report of the last run and
the Switchyard design page (machine.html) of each machine of the feature.

  --report     The Playwright JSON report. Default: "tests.report" of .skillsaw/config.json.
  --design     A design page, or its folder. Give it again for each machine.
               Default: "tests.visual.designs" of the config. With none, verify checks the tests
               only: this is the check of backend work.
  --threshold  The largest part of the pixels of a region that may differ.
               Default: "tests.visual.threshold" of the config, else 0.01 (1%).
  --json       Print the verdict as JSON.

Exit code 1 when a test failed, a screen does not match its design, a test loosened the threshold,
or a state, a transition or a branch of a guard has no test.`

const list = (v: string | true | undefined): string[] => (typeof v === 'string' ? [v] : [])

function options(argv: string[], root: string) {
  const designs: string[] = []
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--design' && argv[i + 1] !== undefined) designs.push(argv[++i]!)
    else rest.push(argv[i]!)
  }
  const { flags } = parseArgs(rest, { booleans: ['json'] })
  const tests = (loadConfig(root).raw.tests ?? {}) as Record<string, unknown>
  const visual = (tests.visual ?? {}) as Record<string, unknown>
  const report =
    list(flags.report)[0] ?? (typeof tests.report === 'string' ? tests.report : undefined)
  if (!report || !report.endsWith('.json'))
    throw new UsageError(
      'e2e verify needs a Playwright JSON report: give --report <file>, or "tests": { "report": "<file>.json" } in .skillsaw/config.json',
    )
  const threshold = Number(flags.threshold ?? visual.threshold ?? THRESHOLD)
  if (!(threshold >= 0 && threshold <= 1))
    throw new UsageError('--threshold is a part of the pixels from 0 to 1, for example 0.01')
  return {
    report,
    designs: designs.length
      ? designs
      : Array.isArray(visual.designs)
        ? visual.designs.filter((d): d is string => typeof d === 'string')
        : [],
    threshold,
    json: flags.json === true,
  }
}

export const command: Command = {
  name: 'e2e',
  usage: USAGE,
  summary:
    'Prove a feature end to end: e2e verify (each test passes, each state matches its design, each transition and guard branch ran)',
  run(argv, io) {
    const [action, ...rest] = argv
    if (action !== 'verify') throw new UsageError('use e2e verify')
    const o = options(rest, io.cwd)
    const run = readRun(resolve(io.cwd, o.report))
    const designs = o.designs.map(path => ({ path, data: readDesign(resolve(io.cwd, path)) }))
    const verdict = verify(run, designs, o.threshold)
    if (o.json) io.out(JSON.stringify(verdict, null, 2))
    else {
      io.out(`Report     ${o.report}`)
      formatVerdict(verdict).forEach(l => io.out(l))
    }
    return verdict.gaps.length ? 1 : 0
  },
}
