import { readFileSync } from 'node:fs'
import { dirname, relative } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { DATE, today } from '../core/repo'
import { addComment, setState, unknownAnchors } from '../idea/feedback'
import { buildIdea, checkFile, checkWarnings, newIdea } from '../idea/idea'
import { newUi, pageFile } from '../one-pager/one-pager'

const USAGE = `skillsaw idea <action>

  new <slug> --title T --owner O [--date YYYY-MM-DD]
                                Make docs/ideas/<date>-<slug>/index.html, build it and print its path.
  ui <dir> <name> --title T     Make the rough mock-up page ui/<name>.html in the folder of an idea.
  build <file>…                 Fill the runtime blocks of each page and of its ui/ pages. Write the index again.
  check <file>…                 Print one line for each problem. Exit code 1: a page has a problem.
  feedback add <dir> --reviewer N --text T [--anchor ID [--quote Q]] [--date YYYY-MM-DD] [--source S]
                                Record one comment in feedback.json of the idea, and print its id.
  feedback set <dir> <id> --state S [--result R]
                                Write the state of a comment, and the result in the words of the owner.

  <slug>, <name>   Lower case words with hyphens, for example bulk-tags.
  <dir>, <file>    An idea or its folder, relative to the repo root.
  --title          The title of the idea, or what a mock-up page shows.
  --owner          The person who owns the idea.
  --date           The date in the folder name and in the page, or of a comment. Default: today.
  --reviewer       The name of the person who gave the comment.
  --text           The comment, in the words of the person.
  --anchor         The id of the element that the comment is about. With no anchor, the comment
                   is about the document.
  --quote          The exact words of the element that the comment is about.
  --source         Where the comment came from, for example the id of its thread. A second
                   comment with the same source is refused.
  --state          open, in-page (the owner changed the text), for-prd (it became an open
                   question) or declined.
  --result         What the owner did. Necessary for each state other than open. For for-prd,
                   it is the open question.

  After feedback add or set, run build: the page shows the record.

  The PRD comes next: skillsaw prd new <slug> --idea <dir>.`

const HINT =
  'use `idea new`, `ui`, `build`, `check` or `feedback`; run `skillsaw idea --help` for the arguments'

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
  const failed = rest.map(path =>
    printCheck(io, path, checkFile(io.cwd, path), checkWarnings(io.cwd, path)),
  )
  return failed.includes(true) ? 1 : 0
}

/** `feedback add <dir>`: records one comment and prints its id. */
function addFeedback(args: Args, page: string, io: IO): void {
  const date = flag(args, 'date') ?? today()
  if (!DATE.test(date)) throw new UsageError(`--date "${date}" must be YYYY-MM-DD`)
  const comment = addComment(dirname(page), {
    reviewer: need(args, 'reviewer'),
    text: need(args, 'text'),
    date,
    anchor: flag(args, 'anchor'),
    quote: flag(args, 'quote'),
    source: flag(args, 'source'),
  })
  // The comment is in the record now. An anchor with no element is only a warning.
  const record = { version: 1 as const, comments: [comment] }
  for (const line of unknownAnchors(readFileSync(page, 'utf8'), record)) io.err(`warning: ${line}`)
  io.out(comment.id)
}

/** `feedback set <dir> <id>`: writes the state of a comment and prints its id. */
function setFeedback(args: Args, page: string, id: string | undefined, io: IO): void {
  if (!id) throw new UsageError('feedback set needs the id of a comment, for example FB-1')
  setState(dirname(page), id, need(args, 'state'), flag(args, 'result'))
  io.out(id)
}

/** `feedback add` and `feedback set`: the record of the comments of an idea. */
function runFeedback({ args, rest: [action, path, id], io }: Call): number {
  if (!path || (action !== 'add' && action !== 'set')) throw new UsageError(HINT)
  const page = pageFile(io.cwd, path)
  if (action === 'set') setFeedback(args, page, id, io)
  else addFeedback(args, page, io)
  return 0
}

const ACTIONS = new Map<string | undefined, (c: Call) => number>([
  ['new', runNew],
  ['ui', runUi],
  ['build', runBuild],
  ['check', runCheck],
  ['feedback', runFeedback],
])

export const command: Command = {
  name: 'idea',
  usage: USAGE,
  summary:
    'Idea one-pager: idea new <slug> --title T --owner O | ui <dir> <name> --title T | build <file>… | check <file>… | feedback add|set <dir> …',
  run(argv, io) {
    const args = parseArgs(argv)
    const [action, ...rest] = args.positionals
    const handler = ACTIONS.get(action)
    if (!handler) throw new UsageError(HINT)
    return handler({ args, rest, io })
  },
}
