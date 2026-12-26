import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { today } from '../core/repo'
import { buildQaText } from '../note/note'
import { need, pagePath } from '../prd/cli'
import { checkQaStepsFile, newQaSteps } from '../qa-steps/qa-steps'
import { applyQaTests, qaRunItems, qaTestWarnings } from '../qa-steps/tests'
import { runTests } from '../tests/run'
import { targetName } from '../tests/targets'

const USAGE = `skillsaw qa-steps <action>

  new <slug> --title T --owner O [--one-pager DIR] [--prd DIR] [--loom URL] [--date YYYY-MM-DD]
                    Make docs/qa-steps/<date>-<slug>/index.html and print its path. The runtime
                    blocks are empty until the build, so the page is small to edit.
  build <file>… [--run [--target NAME]]
                    Fill the runtime blocks and the tests of each page, and write the Q/A steps
                    index again. With --run, first run the tests with the "tests" command of the
                    config and write run.json and the GIFs beside the page. --target gives the
                    target of the run: local (the default), test, staging or production
                    (skillsaw tests --help).
  check <file>…     Print one line for each problem. Exit code 1: a page has a problem.

  <slug>       Lower case words with hyphens, for example hold-queue.
  <file>       A page or its folder, relative to the repo root.
  --title      The title of the page, for example "Q/A steps: Hold queue".
  --owner      The person who owns the checks.
  --one-pager  The folder of the feature one-pager. The Related cell links it.
  --prd        The folder of the PRD. The Related cell and the requirement chips link it.
  --loom       The Loom share link of the video of the test.
  --date       The date in the folder name and in the page. Default: today.`

const HINT =
  'use `qa-steps new`, `qa-steps build` or `qa-steps check`; run `skillsaw qa-steps --help`'

/** What an action reads: the arguments after the action name, the flags and the I/O. */
interface Call {
  args: Args
  rest: string[]
  io: IO
}

function runNew({ args, rest, io }: Call): number {
  if (!rest[0])
    throw new UsageError('qa-steps new needs a slug, for example `qa-steps new hold-queue`')
  const path = newQaSteps(io.cwd, {
    slug: rest[0],
    title: need(args, 'title'),
    owner: need(args, 'owner'),
    date: flag(args, 'date') ?? today(),
    onePager: flag(args, 'one-pager'),
    prd: flag(args, 'prd'),
    loom: flag(args, 'loom'),
  })
  io.out(relative(io.cwd, path))
  return 0
}

function runBuild({ args, rest, io }: Call): number {
  if (!rest.length) throw new UsageError('qa-steps build needs one file or more')
  for (const file of rest) {
    const path = pagePath(io.cwd, file)
    const text = readFileSync(path, 'utf8')
    if (args.flags.run)
      runTests(
        io.cwd,
        dirname(path),
        qaRunItems(text),
        m => io.err(`warning: ${m}`),
        targetName(flag(args, 'target')),
      )
    writeFileSync(path, buildQaText(applyQaTests(text, io.cwd, dirname(path)), io.cwd))
    io.out(`built ${file}`)
  }
  updateIndex(io.cwd, 'qa-steps')
  return 0
}

function runCheck({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError('qa-steps check needs one file or more')
  // No `some`: each page must print its result.
  const failed = rest.map(file => {
    const path = pagePath(io.cwd, file)
    const warnings = qaTestWarnings(readFileSync(path, 'utf8'))
    return printCheck(io, file, checkQaStepsFile(path, io.cwd), warnings)
  })
  return failed.includes(true) ? 1 : 0
}

const ACTIONS = new Map<string | undefined, (call: Call) => number>([
  ['new', runNew],
  ['build', runBuild],
  ['check', runCheck],
])

export const command: Command = {
  name: 'qa-steps',
  usage: USAGE,
  summary:
    'Make, build or check a Q/A steps page: qa-steps new <slug> --title T --owner O [--one-pager DIR] [--prd DIR] [--loom URL] | qa-steps build <file>… [--run [--target NAME]] | qa-steps check <file>…',
  run(argv, io) {
    let args: Args
    try {
      args = parseArgs(argv, { booleans: ['run'] })
    } catch (e) {
      throw new UsageError((e as Error).message)
    }
    const [action, ...rest] = args.positionals
    const handler = ACTIONS.get(action)
    if (!handler) throw new UsageError(HINT)
    return handler({ args, rest, io })
  },
}
