import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { loadConfig } from '../core/config'
import { readDesign, readRun } from '../e2e/read'
import { screenFiles } from '../e2e/screens'
import { formatVerdict, THRESHOLD, verify } from '../e2e/verify'
import { branchChange, mergeBase } from '../ladder/diff'
import { realExec } from '../polish/exec'

const USAGE = `skillsaw e2e verify [--report <file>] [--design <page or folder>]… [--threshold <0-1>]
                    [--base <ref>] [--no-design <reason>] [--json]

Tells if a feature is proved end to end. It reads the Playwright JSON report of the last run and
the Switchyard design page (machine.html) of each machine of the feature.

  --report     The Playwright JSON report. Default: "tests.report" of .skillsaw/config.json.
  --design     A design page, or its folder. Give it again for each machine.
               Default: "tests.visual.designs" of the config. With none, verify checks the tests
               only: this is the check of backend work. A branch that changes a screen then fails,
               when no test compared a screen with a design.
  --threshold  The largest part of the pixels of a region that may differ.
               Default: "tests.visual.threshold" of the config, else 0.01 (1%).
  --base       The branch or commit that gives the changed files. In a stack, give the branch below.
               Default: the merge base with origin/HEAD, origin/main or main. The files of a screen
               are the globs of "tests.visual.ui" of the config, else the common UI file types.
  --no-design  The branch changes a screen that needs no design, with the reason, for example a
               copy change. The output shows the reason. Tests and stories are never a screen.
  --json       Print the verdict as JSON.

Exit code 1 when a test failed, a screen does not match its design, a test loosened the threshold,
a state, a transition or a branch of a guard has no test, or a changed screen has no design.`

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

const list = (v: string | true | undefined): string[] => (typeof v === 'string' ? [v] : [])

type Flags = Record<string, string | true | undefined>

function readThreshold(flags: Flags, visual: Record<string, unknown>): number {
  const threshold = Number(flags.threshold ?? visual.threshold ?? THRESHOLD)
  if (!(threshold >= 0 && threshold <= 1))
    throw new UsageError('--threshold is a part of the pixels from 0 to 1, for example 0.01')
  return threshold
}

function readReason(flags: Flags): string | undefined {
  const reason = flags['no-design']
  if (reason !== undefined && (typeof reason !== 'string' || !reason.trim()))
    throw new UsageError('--no-design needs a reason, for example --no-design "Copy only"')
  return reason
}

/** Takes each `--design` out of the arguments, because `parseArgs` keeps only the last one. */
function splitDesigns(argv: string[]): { designs: string[]; rest: string[] } {
  const designs: string[] = []
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--design' && argv[i + 1] !== undefined) designs.push(argv[++i]!)
    else if (arg.startsWith('--design=')) designs.push(arg.slice('--design='.length))
    else rest.push(arg)
  }
  return { designs, rest }
}

/** The report of `--report`, else of the config. */
function readReport(flags: Flags, tests: Record<string, unknown>): string {
  const report =
    list(flags.report)[0] ?? (typeof tests.report === 'string' ? tests.report : undefined)
  if (!report?.endsWith('.json'))
    throw new UsageError(
      'e2e verify needs a Playwright JSON report: give --report <file>, or "tests": { "report": "<file>.json" } in .skillsaw/config.json',
    )
  return report
}

function options(argv: string[], root: string) {
  const { designs, rest } = splitDesigns(argv)
  const { flags } = parseArgs(rest, { booleans: ['json'] })
  const tests = (loadConfig(root).raw.tests ?? {}) as Record<string, unknown>
  const visual = (tests.visual ?? {}) as Record<string, unknown>
  const ui = strings(visual.ui)
  return {
    report: readReport(flags, tests),
    designs: designs.length ? designs : strings(visual.designs),
    threshold: readThreshold(flags, visual),
    base: list(flags.base)[0],
    noDesign: readReason(flags),
    ui: ui.length ? ui : undefined,
    json: flags.json === true,
  }
}

type Options = ReturnType<typeof options>

/** The changed files of a screen, and the line that tells what verify did with them. */
function changedScreens(o: Options, io: IO): { files: string[]; line?: string } {
  let base: string
  try {
    base = mergeBase(realExec, io.cwd, o.base)
  } catch (e) {
    if (o.base || !(e instanceof UsageError)) throw e
    return { files: [], line: `not checked: ${e.message}` }
  }
  // A file that the branch removes shows nothing, so it needs no design.
  const changed = branchChange(realExec, io.cwd, base)
    .map(f => f.path)
    .filter(f => existsSync(join(io.cwd, f)))
  const files = screenFiles(changed, o.ui)
  if (!files.length) return { files }
  return o.noDesign
    ? { files: [], line: `${files.length} changed, no design: ${o.noDesign}` }
    : { files, line: `${files.length} changed` }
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
    const screens = changedScreens(o, io)
    const verdict = verify(run, designs, o.threshold, screens.files)
    if (o.json) io.out(JSON.stringify({ ...verdict, screens }, null, 2))
    else {
      io.out(`Report     ${o.report}`)
      if (screens.line) io.out(`Screens    ${screens.line}`)
      formatVerdict(verdict).forEach(l => io.out(l))
    }
    return verdict.gaps.length ? 1 : 0
  },
}
