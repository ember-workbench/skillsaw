import { isAbsolute, join } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { loadConfig } from '../core/config'
import {
  checkLines,
  checkStandard,
  type Doctor,
  type DoctorLanguage,
  doctorOf,
  type DoctorTool,
  gate,
  gateLines,
  limitLines,
  loadSpec,
  measure,
  realRun,
  scan,
  scanLines,
  type Run,
  type Spec,
  standardLines,
  table,
} from '@skillsaw/analysis'
import { checkReport, readAccepted, readFindings, writeReport } from '../quality/report'
import { readRecord } from '../polish/record'

const USAGE = `skillsaw quality <action>

  doctor [--check] [--json]                 List the measuring tools of each language in the repo: present or missing.
                                            Then list its standard linters, the rules of the review guides that are off, and the limits.
                                            --check: exit code 1 when a package has no standard linter, or a rule is off. For CI.
                                            "quality.standard.skip" of .skillsaw/config.json has the exceptions, each with a reason.
  measure [--base REF] [--json]             Measure the files that changed against the base and print a table.
  report [--base REF] [--findings FILE] [--accepted FILE] [--record FILE] [--out DIR] [--no-save]
                                            Measure, write the report page in a new folder, the index and one history point. Print the summary.
                                            Its last line is the page key of the report (quality/<folder>), for "report" of a round record.
  gate [--json]                             Measure each package of the repo. Exit code 1 when one is below its minimum health
                                            ("quality.gate" of .skillsaw/config.json: min, margin, packages, ignore). For CI.
  scan [--json]                             Run the scanners that the repo needs, and print their findings. Now: zizmor, for the GitHub
                                            workflows. The findings are advice: exit code 0. A scanner that is absent or fails is an error.
  check <file>                              Validate a report page. Exit code 1 and one line for each problem.

  --base REF       The git ref to compare with. Default: quality.base of .skillsaw/config.json, the base of the
                   pull request, origin/main, origin/master, main, then master. A ref with no commit before HEAD is not used.
  --json           Print the tools of doctor, the measurement or the result of the gate, as JSON.
                   The measurement has the meaning of each metric ID, and each tool with its version.
  --findings FILE  The findings file of the review, as JSON.
  --accepted FILE  A JSON file with an "accepted" list: the findings that the team keeps, each with a reason.
  --record FILE    The round record of a polish round. The page gets a section with its findings, notes and gates.
  --out DIR        Write the page to DIR/index.html, outside the repo, for a page that goes to a link
                   (a claude.ai artifact). The quality index does not change; the history point is added.
  --no-save        Print the summary only. Write no page, no index and no history point.`

const HINT =
  'use `quality doctor`, `measure`, `report`, `gate`, `scan` or `check <file>`; run `skillsaw quality --help` for the arguments'

const trackedFiles = (io: IO, run: Run) =>
  (run('git', ['-C', io.cwd, 'ls-files', '-z'])?.stdout ?? '').split('\0').filter(Boolean)

/** The line of one tool of a language, or of metrics with no tool. */
const doctorLine = (name: string, state: string, metrics: string[], more = '') =>
  `  ${name.padEnd(12)} ${state}  ${metrics.join(', ')}${more}`

function toolLine({ tool, present, metrics, install }: DoctorTool): string {
  return present
    ? doctorLine(tool, 'present', metrics)
    : doctorLine(tool, 'missing', metrics, `  Install: ${install}`)
}

/** The lines of one language: of the functions, of the linters and of the coupling. */
function languageLines({ name, tools, notMeasured }: DoctorLanguage): string[] {
  const rows = [
    ...tools.map(t => ({ metrics: t.metrics, line: toolLine(t) })),
    ...notMeasured.map(({ metrics, why }) => ({
      metrics,
      line: doctorLine('(no tool)', 'not measured', metrics, `. ${why}`),
    })),
  ]
  const coupling = (r: { metrics: string[] }) => Number(r.metrics.includes('CQ-COUP'))
  return [name, ...rows.sort((a, b) => coupling(a) - coupling(b)).map(r => r.line)]
}

function doctorLines(spec: Spec, { languages, standard }: Doctor): string[] {
  if (!languages.length) {
    const names = Object.values(spec.languages).map(l => l.name)
    return [`No file of a language that skillsaw measures. Languages: ${names.join(', ')}.`]
  }
  const missing = new Set(
    languages.flatMap(l => l.tools.filter(t => !t.present).map(({ tool }) => tool)),
  )
  return [
    ...languages.flatMap(languageLines),
    '',
    missing.size
      ? `Missing: ${[...missing].join(', ')}. A metric with no tool shows as "not measured". It is not a failure.`
      : 'All tools are present.',
    ...standardLines(standard),
  ]
}

/** Lists, for each language in the repo, the tools that are present and the tools that are missing. */
function doctor(args: Args, io: IO, run: Run): number {
  const spec = loadSpec()
  const result = doctorOf(spec, io.cwd, trackedFiles(io, run), run)
  const check = args.flags.check ? checkStandard(result) : undefined
  if (args.flags.json) io.out(JSON.stringify(result, null, 2))
  // The limits are for a person who writes code. A check shows only what it checks.
  else
    [
      ...doctorLines(spec, result),
      ...checkLines(result),
      ...(check?.lines ?? limitLines(result)),
    ].forEach(io.out)
  return check?.ok === false ? 1 : 0
}

/** The absolute path of a path that the user gave from the repo root. */
const inRepo = (io: IO, path: string) => (isAbsolute(path) ? path : join(io.cwd, path))

/** Measures, writes the report unless `--no-save` is there, and prints the summary. */
function report(args: Args, io: IO, run: Run): number {
  /** What `read` gives for the path of a flag, or undefined with no flag. */
  const ofFlag = <T>(name: string, read: (path: string) => T): T | undefined => {
    const path = flag(args, name)
    return path === undefined ? undefined : read(inRepo(io, path))
  }
  const m = measure(io.cwd, { base: flag(args, 'base'), run })
  const findings = ofFlag('findings', readFindings)
  const accepted = ofFlag('accepted', readAccepted) ?? []
  const out = ofFlag('out', path => path)
  const round = ofFlag('record', readRecord)
  const { summary } = writeReport(io.cwd, m, findings, {
    run,
    save: !args.flags['no-save'],
    accepted,
    out,
    ...(round === undefined ? {} : { round }),
  })
  summary.forEach(io.out)
  return 0
}

/** Measures, and prints the table or the JSON. */
function printMeasure(args: Args, io: IO, run: Run): number {
  const m = measure(io.cwd, { base: flag(args, 'base'), run })
  if (args.flags.json) io.out(JSON.stringify(m, null, 2))
  else table(m).forEach(io.out)
  return 0
}

function check(file: string | undefined, io: IO): number {
  if (!file) throw new UsageError('quality check needs the path of a report page')
  return printCheck(io, file, checkReport(inRepo(io, file))) ? 1 : 0
}

/** Prints the health of each package. Exit code 1 when a package is below its minimum. */
function runGate(args: Args, io: IO, run: Run): number {
  const result = gate(io.cwd, run)
  if (args.flags.json) io.out(JSON.stringify(result, null, 2))
  else gateLines(result).forEach(io.out)
  return result.ok ? 0 : 1
}

/** Prints the findings of each scanner that the repo needs. */
function runScan(args: Args, io: IO, run: Run): number {
  const result = scan(io.cwd, run)
  if (args.flags.json) io.out(JSON.stringify(result, null, 2))
  else scanLines(result).forEach(io.out)
  return 0
}

/** The `quality` command with a given tool runner. Tests give recorded tool output. */
export function qualityCommand(run: Run): Command {
  return {
    name: 'quality',
    usage: USAGE,
    summary:
      'Measure and report the code quality of a change: quality doctor | measure | report | gate | scan | check <file>',
    run(argv, io) {
      const args = parseArgs(argv, { booleans: ['json', 'no-save', 'check'] })
      const [action, file] = args.positionals
      if (action === 'check') return check(file, io)
      // The analysis reads only the `quality` key, and this finds a mistake in each other key.
      loadConfig(io.cwd)
      if (action === 'doctor') return doctor(args, io, run)
      if (action === 'measure') return printMeasure(args, io, run)
      if (action === 'report') return report(args, io, run)
      if (action === 'gate') return runGate(args, io, run)
      if (action === 'scan') return runScan(args, io, run)
      throw new UsageError(HINT)
    },
  }
}

export const command: Command = qualityCommand(realRun)
