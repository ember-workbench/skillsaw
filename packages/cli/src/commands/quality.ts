import { isAbsolute, join } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { gate, gateLines } from '../quality/gate'
import { measure } from '../quality/measure'
import { checkReport, readAccepted, readFindings, writeReport } from '../quality/report'
import { OWN } from '../quality/imports'
import { findTool, installHint, realRun, type Run } from '../quality/run'
import { languageOf, loadSpec } from '../quality/spec'
import { table } from '../quality/table'
import { readRecord } from '../polish/record'

const USAGE = `skillsaw quality <action>

  doctor                                    List the measuring tools of each language in the repo: present or missing.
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

/** Lists, for each language in the repo, the tools that are present and the tools that are missing. */
function doctor(io: IO, run: Run): number {
  const spec = loadSpec()
  const files = (run('git', ['-C', io.cwd, 'ls-files', '-z'])?.stdout ?? '').split('\0')
  const langs = Object.keys(spec.languages).filter(id =>
    files.some(f => languageOf(spec, f) === id),
  )
  if (!langs.length) {
    io.out(
      `No file of a language that skillsaw measures. Languages: ${Object.values(spec.languages)
        .map(l => l.name)
        .join(', ')}.`,
    )
    return 0
  }
  const state = new Map<string, boolean>()
  const row = (id: string, metrics: string) => {
    if (!state.has(id)) state.set(id, id === OWN || findTool(spec, id, io.cwd, run) !== undefined)
    return `  ${id.padEnd(12)} ${state.get(id) ? 'present' : 'missing'}  ${metrics}${state.get(id) ? '' : `  Install: ${installHint(spec.tools[id]!, run, io.cwd)}`}`
  }
  for (const id of langs) {
    const lang = spec.languages[id]!
    io.out(`${lang.name}`)
    io.out(row('lizard', 'CQ-HEALTH, CQ-CC, CQ-FLOC, CQ-PARAM, CQ-NEST, CQ-LOC'))
    for (const l of lang.linters) io.out(row(l.tool, Object.keys(l.rules).join(', ')))
    if (lang.linterNote)
      io.out(`  ${'(no tool)'.padEnd(12)} not measured  CQ-BRANCH, CQ-SIMP. ${lang.linterNote}.`)
    io.out(
      lang.coupling
        ? row(lang.coupling.tool, 'CQ-COUP')
        : `  ${'(no tool)'.padEnd(12)} not measured  CQ-COUP. ${lang.couplingNote}`,
    )
  }
  const missing = [...state].filter(([, present]) => !present).map(([id]) => id)
  io.out('')
  io.out(
    missing.length
      ? `Missing: ${missing.join(', ')}. A metric with no tool shows as "not measured". It is not a failure.`
      : 'All tools are present.',
  )
  return 0
}

/** Measures, writes the report unless `--no-save` is there, and prints the summary. */
function report(args: Args, io: IO, run: Run): number {
  const inRepo = (path: string) => (isAbsolute(path) ? path : join(io.cwd, path))
  const findings = flag(args, 'findings')
  const accepted = flag(args, 'accepted')
  const out = flag(args, 'out')
  const record = flag(args, 'record')
  const { summary } = writeReport(
    io.cwd,
    measure(io.cwd, { base: flag(args, 'base'), run }),
    findings === undefined ? undefined : readFindings(inRepo(findings)),
    {
      run,
      save: !args.flags['no-save'],
      accepted: accepted === undefined ? [] : readAccepted(inRepo(accepted)),
      out: out === undefined ? undefined : inRepo(out),
      ...(record === undefined ? {} : { round: readRecord(inRepo(record)) }),
    },
  )
  summary.forEach(io.out)
  return 0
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
      const inRepo = (path: string) => (isAbsolute(path) ? path : join(io.cwd, path))
      if (action === 'doctor') return doctor(io, run)
      if (action === 'measure') {
        const m = measure(io.cwd, { base: flag(args, 'base'), run })
        if (args.flags.json) io.out(JSON.stringify(m, null, 2))
        else table(m).forEach(io.out)
        return 0
      }
      if (action === 'report') return report(args, io, run)
      if (action === 'gate') return runGate(args, io, run)
      if (action === 'check') {
        if (!file) throw new UsageError('quality check needs the path of a report page')
        return printCheck(io, file, checkReport(inRepo(file))) ? 1 : 0
      }
      throw new UsageError(HINT)
    },
  }
}

export const command: Command = qualityCommand(realRun)
