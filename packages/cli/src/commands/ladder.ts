import { loadConfig, saveConfig } from '../core/config'
import { UsageError, type Command, type IO } from '../core/command'
import { branchChange, mergeBase } from '../ladder/diff'
import {
  RUNGS,
  countDiff,
  decide,
  decisionText,
  defaultLadder,
  expand,
  isRung,
  readLadder,
  type Ladder,
  type Rung,
} from '../ladder/ladder'
import { realExec, type Exec } from '../polish/exec'
import { eachArg } from './shared'

const USAGE = `skillsaw ladder <action>

The change ladder: the rungs patch, fix, win and feature of the "ladder" key of
.skillsaw/config.json, and the rules that raise a change to a higher rung.

  check [--claim <rung>] [--base <ref>] [--answer <id>=yes|no]... [--keep <rung> --reason <text>]
        [--slug <slug>] [--json]
                    Count the lines and the files of the branch since the base, apply each rule,
                    and print the rung, each reason, the settings of the rung, the branch and the
                    label. Exit code 1: a question of a rule is open. Ask the person, then run
                    again with --answer.
  init              Write the default ladder into .skillsaw/config.json. It keeps the other keys,
                    and it does not write over a ladder.
  show              Print the ladder as JSON. Exit code 1: the repo has no ladder.

  --claim    The rung that the person claims: ${RUNGS.join(', ')}. Default: fix.
  --base     The branch or commit to compare with. Default: the merge base with origin/HEAD,
             origin/main or main. The count also has the changes that are not committed and the
             new files.
  --answer   The answer to the question of a rule. Give one --answer for each question.
  --keep     Keep a rung. A rung under the rung of the rules needs --reason, and the output shows
             the override.
  --slug     Lower case words with hyphens. The output then has the branch name.
  --json     Print the decision as JSON.

Exit codes: 0 the rung is settled, 1 a question is open, 3 a usage error.`

interface Options {
  claim: Rung
  base?: string
  answers: Record<string, boolean>
  keep?: Rung
  reason?: string
  slug?: string
  json: boolean
}

function readRung(flag: string, value: string): Rung {
  if (!isRung(value)) throw new UsageError(`${flag} must be one of ${RUNGS.join(', ')}`)
  return value
}

function readAnswer(opts: Options, value: string): void {
  const m = /^([\w-]+)=(yes|no)$/.exec(value)
  if (!m) throw new UsageError(`--answer must be <id>=yes or <id>=no, not ${value}`)
  opts.answers[m[1]!] = m[2] === 'yes'
}

/** How each flag of `ladder check` goes into the options. */
const FLAGS = new Map<string, (opts: Options, next: () => string) => void>([
  ['--json', opts => (opts.json = true)],
  ['--claim', (opts, next) => (opts.claim = readRung('--claim', next()))],
  ['--keep', (opts, next) => (opts.keep = readRung('--keep', next()))],
  ['--base', (opts, next) => (opts.base = next())],
  ['--reason', (opts, next) => (opts.reason = next())],
  ['--slug', (opts, next) => (opts.slug = next())],
  ['--answer', (opts, next) => readAnswer(opts, next())],
])

export function parseLadderArgs(argv: string[]): Options {
  const opts: Options = { claim: 'fix', answers: {}, json: false }
  eachArg(argv, (arg, next) => {
    const read = FLAGS.get(arg)
    if (!read) throw new UsageError(`ladder check has no argument ${arg}`)
    read(opts, next)
  })
  if (opts.reason !== undefined && !opts.keep) throw new UsageError('--reason goes with --keep')
  return opts
}

function check(exec: Exec, argv: string[], io: IO): number {
  const opts = parseLadderArgs(argv)
  const ladder = readLadder(loadConfig(io.cwd).raw.ladder)
  const base = mergeBase(exec, io.cwd, opts.base)
  const change = countDiff(branchChange(exec, io.cwd, base), ladder.limits.ignore)
  const d = decide(ladder, change, opts)
  if (opts.json) {
    const report = {
      ...d,
      base,
      files: change.files,
      ignored: change.ignored,
      ...branchOf(ladder, d.rung, opts.slug),
      label: expand(ladder.label, { rung: d.rung }),
    }
    io.out(JSON.stringify(report, null, 2))
  } else for (const line of decisionText(ladder, d, change, opts.slug)) io.out(line)
  return d.open.length ? 1 : 0
}

/** The branch name of a slug, or nothing with no slug. */
function branchOf(ladder: Ladder, rung: Rung, slug: string | undefined): { branch?: string } {
  const branch = slug ? expand(ladder.branch, { rung, slug }) : undefined
  return branch ? { branch } : {}
}

function init(argv: string[], io: IO): number {
  if (argv.length) throw new UsageError('ladder init takes no argument')
  const config = loadConfig(io.cwd)
  if (config.raw.ladder !== undefined)
    throw new UsageError(
      '.skillsaw/config.json has a ladder. Change it in the file, or remove the key first.',
    )
  saveConfig(io.cwd, { ladder: defaultLadder(config.docs) })
  io.out('Wrote the default ladder to .skillsaw/config.json.')
  return 0
}

function show(argv: string[], io: IO): number {
  if (argv.length) throw new UsageError('ladder show takes no argument')
  const raw = loadConfig(io.cwd).raw.ladder
  if (raw === undefined) {
    io.err('.skillsaw/config.json has no ladder. Run `skillsaw ladder init`.')
    return 1
  }
  io.out(JSON.stringify(readLadder(raw), null, 2))
  return 0
}

/** Runs one action. */
function start(exec: Exec, argv: string[], io: IO): number {
  const [action, ...rest] = argv
  if (action === 'check') return check(exec, rest, io)
  if (action === 'init') return init(rest, io)
  if (action === 'show') return show(rest, io)
  throw new UsageError(
    'use `ladder check`, `ladder init` or `ladder show`; run `skillsaw ladder --help`',
  )
}

/** The ladder command. Tests give their own `exec`. */
export function ladderCommand(exec: Exec): Command {
  return {
    name: 'ladder',
    usage: USAGE,
    summary:
      'Find the rung of a change on the change ladder: ladder check [--claim R] [--answer id=yes|no] [--keep R --reason T] | ladder init | ladder show',
    run(argv, io) {
      try {
        return start(exec, argv, io)
      } catch (e) {
        if (!(e instanceof UsageError)) throw e
        io.err(`error: ${e.message}`)
        return 3
      }
    },
  }
}

export const command: Command = ladderCommand(realExec)
