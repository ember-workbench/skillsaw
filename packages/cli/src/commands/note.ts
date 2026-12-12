import { readFileSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { today } from '../core/repo'
import { buildNote, checkNoteFile, gitOwner, newNote, noteKind } from '../note/note'
import { pagePath } from '../prd/cli'

const USAGE = `skillsaw note <action>

  new <title> [--owner O] [--date YYYY-MM-DD] [--related DIR] [--slug S]
                    Make docs/notes/<date>-<slug>/index.html and print its path. The slug comes
                    from the title. The runtime blocks are empty until the build.
  build <file>…     Fill the runtime blocks of each page and write the note index again.
  check <file>…     Print one line for each problem. Exit code 1: a page has a problem. Text that
                    is not ASD-STE100 gets a warning line on stderr, and the page can still pass.

  <title>    The title of the note. The words after "new" are the title.
  <file>     A page or its folder, relative to the repo root.
  --owner    The person who owns the note. Default: user.name of the git config.
  --date     The date in the folder name and in the page. Default: today.
  --related  The folder of a page of the repo that the note is about, for example a PRD. The
             knowledge base puts the note under that page.
  --slug     Lower case words with hyphens for the folder name. Default: from the title.`

const HINT = 'use `note new`, `note build` or `note check`; run `skillsaw note --help`'

/** What an action reads: the arguments after the action name, the flags and the I/O. */
interface Call {
  args: Args
  rest: string[]
  io: IO
}

function runNew({ args, rest, io }: Call): number {
  const title = rest.join(' ')
  if (!title.trim())
    throw new UsageError('note new needs a title, for example `note new "Hold queue"`')
  const owner = flag(args, 'owner') ?? gitOwner(io.cwd)
  if (!owner)
    throw new UsageError('--owner is necessary: git has no user.name for the owner of the note')
  const path = newNote(io.cwd, {
    title,
    owner,
    date: flag(args, 'date') ?? today(),
    slug: flag(args, 'slug'),
    related: flag(args, 'related'),
  })
  io.out(relative(io.cwd, path))
  return 0
}

function runBuild({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError('note build needs one file or more')
  const kinds = new Set<'note' | 'qa-steps'>()
  for (const file of rest) {
    const path = pagePath(io.cwd, file)
    writeFileSync(path, buildNote(readFileSync(path, 'utf8'), io.cwd, path))
    kinds.add(noteKind(io.cwd, path))
    io.out(`built ${file}`)
  }
  for (const kind of kinds) updateIndex(io.cwd, kind)
  return 0
}

function runCheck({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError('note check needs one file or more')
  // No `some`: each page must print its result.
  const failed = rest.map(file => {
    const { errors, warnings } = checkNoteFile(pagePath(io.cwd, file), io.cwd)
    for (const w of warnings) io.err(`warning: ${file}: ${w}`)
    return printCheck(io, file, errors)
  })
  return failed.includes(true) ? 1 : 0
}

const ACTIONS = new Map<string | undefined, (call: Call) => number>([
  ['new', runNew],
  ['build', runBuild],
  ['check', runCheck],
])

export const command: Command = {
  name: 'note',
  usage: USAGE,
  summary:
    'Make, build or check a note that a person writes: note new <title> [--owner O] [--related DIR] | note build <file>… | note check <file>…',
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
