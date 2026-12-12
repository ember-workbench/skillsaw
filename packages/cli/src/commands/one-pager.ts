import { relative } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { newFromPrd } from '../one-pager/from-prd'
import {
  buildOnePager,
  checkFile,
  newOnePager,
  newUi,
  onePagerWarnings,
  pageFile,
} from '../one-pager/one-pager'
import { readFileSync } from 'node:fs'
import { printCheck } from '../core/check'
import { trackerTarget } from '../core/tracker'

const USAGE = `skillsaw one-pager <action>

  new <slug> --title T --owner O --prd DIR [--epic URL | --project URL] [--date YYYY-MM-DD]
                                Make docs/one-pagers/<date>-<slug>/index.html, build it and print its path.
                                With --prd, the PRD must be approved and each of its ADRs closed.
  ui <dir> <name> --title T     Make the mock-up page ui/<name>.html in the folder of a one-pager.
  build <file>…                 Fill the runtime blocks of each page and of its ui/ pages. Write the index again.
  check <file>…                 Print one line for each problem. Exit code 1: a page has a problem.

  <slug>, <name>   Lower case words with hyphens, for example hold-queue.
  <dir>, <file>    A one-pager or its folder, relative to the repo root.
  --title          The title of the page, or what a mock-up page shows.
  --prd            The folder of the finished PRD. The command links the two pages in the two directions.
  --owner          The person who owns the one-pager.
  --epic, --project
                   The epic or the project of the issue tracker that the feature is for. The page links it.
  --date           The date in the folder name and in the page. Default: today.`

function need(args: Args, name: string): string {
  const value = flag(args, name)
  if (!value) throw new UsageError(`--${name} is necessary`)
  return value
}

const HINT =
  'use `one-pager new`, `ui`, `build` or `check`; run `skillsaw one-pager --help` for the arguments'

/** What an action reads: the arguments after the action name, the flags and the I/O. */
interface Call {
  args: Args
  rest: string[]
  io: IO
}

const rel = (io: IO, path: string) => relative(io.cwd, path)

function runNew({ args, rest, io }: Call): number {
  if (!rest[0]) throw new UsageError(HINT)
  const opts = {
    slug: rest[0],
    title: need(args, 'title'),
    owner: need(args, 'owner'),
    date: flag(args, 'date'),
    tracker: trackerTarget(args),
  }
  const prd = flag(args, 'prd')
  const file = prd ? newFromPrd(io.cwd, { ...opts, prd }) : newOnePager(io.cwd, opts)
  updateIndex(io.cwd, 'one-pager')
  io.out(rel(io, file))
  return 0
}

function runUi({ args, rest, io }: Call): number {
  if (!rest[0] || !rest[1]) throw new UsageError(HINT)
  io.out(rel(io, newUi(io.cwd, rest[0], rest[1], need(args, 'title'))))
  return 0
}

function runBuild({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError(HINT)
  for (const path of rest)
    for (const file of buildOnePager(io.cwd, path)) io.out(`built ${rel(io, file)}`)
  updateIndex(io.cwd, 'one-pager')
  return 0
}

function runCheck({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError(HINT)
  // No `some`: each page must print its result.
  const failed = rest.map(path => {
    // A warning goes to stderr and does not fail the check.
    for (const w of onePagerWarnings(readFileSync(pageFile(io.cwd, path), 'utf8')))
      io.err(`warning: ${path}: ${w}`)
    return printCheck(io, path, checkFile(io.cwd, path))
  })
  return failed.includes(true) ? 1 : 0
}

const ACTIONS = new Map<string | undefined, (call: Call) => number>([
  ['new', runNew],
  ['ui', runUi],
  ['build', runBuild],
  ['check', runCheck],
])

export const command: Command = {
  name: 'one-pager',
  usage: USAGE,
  summary:
    'Release one-pager: one-pager new <slug> --title T --owner O --prd DIR | ui <dir> <name> --title T | build <file>… | check <file>…',
  run(argv, io) {
    let args: Args
    try {
      args = parseArgs(argv)
    } catch (e) {
      throw new UsageError((e as Error).message)
    }
    const [action, ...rest] = args.positionals
    const handler = ACTIONS.get(action)
    if (!handler) throw new UsageError(HINT)
    return handler({ args, rest, io })
  },
}
