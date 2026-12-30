import { isAbsolute, join } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { gate, gateLines } from '../quality/gate'
import { measure } from '../quality/measure'
import { checkReport, readAccepted, readFindings, writeReport } from '../quality/report'
import { OWN } from '../quality/imports'
import { findTool, installHint, realRun, type Run } from '../quality/run'
import { standardLines } from '../quality/standard'
import { languageOf, loadSpec, type Language, type Spec } from '../quality/spec'
import { table } from '../quality/table'
import { readRecord } from '../polish/record'

const USAGE = `skillsaw quality <action>

  doctor                                    List the measuring tools of each language in the repo: present or missing.
                                            Then list its standard linters, and the rules of the review guides that are off.
  measure [--base REF] [--json]             Measure the files that changed against the base and print a table.
  report [--base REF] [--findings FILE] [--accepted FILE] [--record FILE] [--out DIR] [--no-save]
                                            Measure, write the report page in a new folder, the index and one history point. Print the summary.
                                            Its last line is the page key of the report (quality/<folder>), for "report" of a round record.
  gate [--json]                             Measure each package of the repo. Exit code 1 when one is below its minimum health
                                            ("quality.gate" of .skillsaw/config.json: min, margin, packages, ignore). For CI.
  check <file>                              Validate a report page. Exit code 1 and one line for each problem.

  --base REF       The git ref to compare with. Default: quality.base of .skillsaw/config.json, the base of the
                   pull request, origin/main, origin/master, main, then master. A ref with no commit before HEAD is not used.
  --json           Print the measurement, or the result of the gate, as JSON.
  --findings FILE  The findings file of the review, as JSON.
  --accepted FILE  A JSON file with an "accepted" list: the findings that the team keeps, each with a reason.
  --record FILE    The round record of a polish round. The page gets a section with its findings, notes and gates.
  --out DIR        Write the page to DIR/index.html, outside the repo, for a page that goes to a link
                   (a claude.ai artifact). The quality index does not change; the history point is added.
  --no-save        Print the summary only. Write no page, no index and no history point.`

const HINT =
  'use `quality doctor`, `measure`, `report`, `gate` or `check <file>`; run `skillsaw quality --help` for the arguments'

const trackedFiles = (io: IO, run: Run) =>
  (run('git', ['-C', io.cwd, 'ls-files', '-z'])?.stdout ?? '').split('\0').filter(Boolean)

/** The languages of the files that git tracks. */
function languagesOf(spec: Spec, io: IO, run: Run): string[] {
  const files = trackedFiles(io, run)
  return Object.keys(spec.languages).filter(id => files.some(f => languageOf(spec, f) === id))
}

const NO_TOOL = `  ${'(no tool)'.padEnd(12)} not measured`

/** The tools of one run of `doctor`. It looks for each tool one time. */
function toolRows(spec: Spec, io: IO, run: Run) {
  const state = new Map<string, boolean>()
  const present = (id: string) => {
    if (!state.has(id)) state.set(id, id === OWN || findTool(spec, id, io.cwd, run) !== undefined)
    return state.get(id)!
  }
  const row = (id: string, metrics: string) => {
    const name = id.padEnd(12)
    if (present(id)) return `  ${name} present  ${metrics}`
    return `  ${name} missing  ${metrics}  Install: ${installHint(spec.tools[id]!, run, io.cwd)}`
  }
  const missing = () => [...state].filter(([, there]) => !there).map(([id]) => id)
  return { row, missing }
}

/** Prints the tools of one language: of the functions, of the linters and of the coupling. */
function printLanguage(io: IO, lang: Language, row: (id: string, metrics: string) => string) {
  io.out(lang.name)
  io.out(row('lizard', 'CQ-HEALTH, CQ-CC, CQ-FLOC, CQ-PARAM, CQ-NEST, CQ-LOC'))
  for (const l of lang.linters) io.out(row(l.tool, Object.keys(l.rules).join(', ')))
  if (lang.linterNote) io.out(`${NO_TOOL}  CQ-BRANCH, CQ-SIMP. ${lang.linterNote}.`)
  io.out(
    lang.coupling
      ? row(lang.coupling.tool, 'CQ-COUP')
      : `${NO_TOOL}  CQ-COUP. ${lang.couplingNote}`,
  )
}

/** Lists, for each language in the repo, the tools that are present and the tools that are missing. */
function doctor(io: IO, run: Run): number {
  const spec = loadSpec()
  const langs = languagesOf(spec, io, run)
  if (!langs.length) {
    const names = Object.values(spec.languages).map(l => l.name)
    io.out(`No file of a language that skillsaw measures. Languages: ${names.join(', ')}.`)
    return 0
  }
  const tools = toolRows(spec, io, run)
  for (const id of langs) printLanguage(io, spec.languages[id]!, tools.row)
  const missing = tools.missing()
  io.out('')
  io.out(
    missing.length
      ? `Missing: ${missing.join(', ')}. A metric with no tool shows as "not measured". It is not a failure.`
      : 'All tools are present.',
  )
  standardLines(spec, io.cwd, trackedFiles(io, run), run).forEach(io.out)
  return 0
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

/** The `quality` command with a given tool runner. Tests give recorded tool output. */
export function qualityCommand(run: Run): Command {
  return {
    name: 'quality',
    usage: USAGE,
    summary:
      'Measure and report the code quality of a change: quality doctor | measure | report | gate | check <file>',
    run(argv, io) {
      const args = parseArgs(argv, { booleans: ['json', 'no-save'] })
      const [action, file] = args.positionals
      if (action === 'doctor') return doctor(io, run)
      if (action === 'measure') return printMeasure(args, io, run)
      if (action === 'report') return report(args, io, run)
      if (action === 'gate') return runGate(args, io, run)
      if (action === 'check') return check(file, io)
      throw new UsageError(HINT)
    },
  }
}

export const command: Command = qualityCommand(realRun)
