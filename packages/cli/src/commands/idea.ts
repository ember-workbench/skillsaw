import { relative } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { buildIdea, checkFile, newIdea } from '../idea/idea'
import { newUi } from '../one-pager/one-pager'

const USAGE = `skillsaw idea <action>

  new <slug> --title T --owner O [--date YYYY-MM-DD]
                                Make docs/ideas/<date>-<slug>/index.html, build it and print its path.
  ui <dir> <name> --title T     Make the rough mock-up page ui/<name>.html in the folder of an idea.
  build <file>…                 Fill the runtime blocks of each page and of its ui/ pages. Write the index again.
  check <file>…                 Print one line for each problem. Exit code 1: a page has a problem.

  <slug>, <name>   Lower case words with hyphens, for example bulk-tags.
  <dir>, <file>    An idea or its folder, relative to the repo root.
  --title          The title of the idea, or what a mock-up page shows.
  --owner          The person who owns the idea.
  --date           The date in the folder name and in the page. Default: today.

  The PRD comes next: skillsaw prd new <slug> --idea <dir>.`

const HINT =
  'use `idea new`, `ui`, `build` or `check`; run `skillsaw idea --help` for the arguments'

function need(args: Args, name: string): string {
  const value = flag(args, name)
  if (!value) throw new UsageError(`--${name} is necessary`)
  return value
}

const rel = (io: IO, path: string) => relative(io.cwd, path)

/** What an action reads: the arguments after the action name, the flags and the I/O. */
interface Call {
  args: Args
  rest: string[]
  io: IO
}

function runNew({ args, rest, io }: Call): number {
  if (!rest[0]) throw new UsageError(HINT)
  const file = newIdea(io.cwd, {
    slug: rest[0],
    title: need(args, 'title'),
    owner: need(args, 'owner'),
    date: flag(args, 'date'),
  })
  updateIndex(io.cwd, 'idea')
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
    for (const file of buildIdea(io.cwd, path)) io.out(`built ${rel(io, file)}`)
  updateIndex(io.cwd, 'idea')
  return 0
}

function runCheck({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError(HINT)
  // No `some`: each page must print its result.
  const failed = rest.map(path => printCheck(io, path, checkFile(io.cwd, path)))
  return failed.includes(true) ? 1 : 0
}

const ACTIONS = new Map<string | undefined, (c: Call) => number>([
  ['new', runNew],
  ['ui', runUi],
  ['build', runBuild],
  ['check', runCheck],
])

export const command: Command = {
  name: 'idea',
  usage: USAGE,
  summary:
    'Idea one-pager: idea new <slug> --title T --owner O | ui <dir> <name> --title T | build <file>… | check <file>…',
  run(argv, io) {
    const args = parseArgs(argv)
    const [action, ...rest] = args.positionals
    const handler = ACTIONS.get(action)
    if (!handler) throw new UsageError(HINT)
    return handler({ args, rest, io })
  },
}
