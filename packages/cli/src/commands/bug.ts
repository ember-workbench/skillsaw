import { readFileSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { buildBug, checkBugFile, newBug, setBugStatus } from '../bug/bug'
import { attachMedia } from '../bug/media'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { today } from '../core/repo'
import { gitOwner } from '../note/note'
import { need, pagePath } from '../prd/cli'

const USAGE = `skillsaw bug <action>

  new <slug> --title T [--owner O] [--related DIR] [--date YYYY-MM-DD]
                    Make docs/bugs/<date>-<slug>/index.html and print its path. The runtime
                    blocks are empty until the build.
  attach <file> <media>… [--caption C] [--alt A]
                    Add each file or https URL to section#media. A file goes into the media
                    folder beside the page: an image, a video, the first 200 lines of a log, or a
                    link to download another file. A URL, such as a Loom or YouTube link, becomes
                    a link. A log or a HAR file loses its secret values before the copy.
  status <file> <status> [--test PATH] [--pr URL] [--by NAME] [--date YYYY-MM-DD]
                    Set the status: reported, reproduced, fixed or released. A reproduced bug
                    needs its failing test, and a fixed bug needs the link of the fix.
  build <file>…     Fill the runtime blocks of each page and write the bug index again.
  check <file>…     Print one line for each problem. Exit code 1: a page has a problem. Text that
                    is not ASD-STE100, a media file over 10 MB and an empty media section get a
                    warning line, and the page can still pass.

  <slug>     Lower case words with hyphens, for example holds-vanish.
  <file>     A page or its folder, relative to the repo root.
  <media>    A file of 50 MB or less, or an https URL.
  --title    One line: what goes wrong.
  --owner    The person who reports the bug. Default: user.name of the git config.
  --related  The folder of a page of the repo that the bug is about, for example a PRD.
  --date     The date in the folder name, or the date of the changelog row. Default: today.
  --caption  The caption of each item. A video and a URL need one.
  --alt      The alt text of each image. Default: the caption.
  --test     The failing test, for example tests/holds.test.ts.
  --pr       The https link of the pull request of the fix.
  --by       The author of the changelog row. Default: user.name of the git config.`

const HINT =
  'use `bug new`, `bug attach`, `bug status`, `bug build` or `bug check`; run `skillsaw bug --help`'

/** What an action reads: the arguments after the action name, the flags and the I/O. */
interface Call {
  args: Args
  rest: string[]
  io: IO
}

function runNew({ args, rest, io }: Call): number {
  if (!rest[0]) throw new UsageError('bug new needs a slug, for example `bug new holds-vanish`')
  const owner = flag(args, 'owner') ?? gitOwner(io.cwd)
  if (!owner)
    throw new UsageError('--owner is necessary: git has no user.name for the reporter of the bug')
  const path = newBug(io.cwd, {
    slug: rest[0],
    title: need(args, 'title'),
    owner,
    date: flag(args, 'date') ?? today(),
    related: flag(args, 'related'),
  })
  io.out(relative(io.cwd, path))
  return 0
}

function runAttach({ args, rest, io }: Call): number {
  const [page, ...sources] = rest
  if (!page) throw new UsageError('bug attach needs a page and a file or an https URL')
  const { added, warnings } = attachMedia(io.cwd, pagePath(io.cwd, page), sources, {
    caption: flag(args, 'caption'),
    alt: flag(args, 'alt'),
  })
  for (const w of warnings) io.err(`warning: ${w}`)
  for (const a of added) io.out(`added ${a}`)
  return 0
}

function runStatus({ args, rest, io }: Call): number {
  const [page, status] = rest
  if (!page || !status)
    throw new UsageError(
      'bug status needs a page and a status, for example `bug status <page> fixed`',
    )
  const by = flag(args, 'by') ?? gitOwner(io.cwd)
  if (!by) throw new UsageError('--by is necessary: git has no user.name for the changelog row')
  const path = pagePath(io.cwd, page)
  const label = setBugStatus(io.cwd, path, {
    status,
    test: flag(args, 'test'),
    pr: flag(args, 'pr'),
    by,
    date: flag(args, 'date') ?? today(),
  })
  io.out(`${relative(io.cwd, path)}: ${label}`)
  return 0
}

function runBuild({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError('bug build needs one file or more')
  for (const file of rest) {
    const path = pagePath(io.cwd, file)
    writeFileSync(path, buildBug(readFileSync(path, 'utf8'), io.cwd))
    io.out(`built ${file}`)
  }
  updateIndex(io.cwd, 'bug')
  return 0
}

function runCheck({ rest, io }: Call): number {
  if (!rest.length) throw new UsageError('bug check needs one file or more')
  // No `some`: each page must print its result.
  const failed = rest.map(file => {
    const { errors, warnings } = checkBugFile(pagePath(io.cwd, file), io.cwd)
    return printCheck(io, file, errors, warnings)
  })
  return failed.includes(true) ? 1 : 0
}

const ACTIONS = new Map<string | undefined, (call: Call) => number>([
  ['new', runNew],
  ['attach', runAttach],
  ['status', runStatus],
  ['build', runBuild],
  ['check', runCheck],
])

export const command: Command = {
  name: 'bug',
  usage: USAGE,
  summary:
    'Make, fill, build or check a bug report: bug new <slug> --title T | bug attach <file> <media>… | bug status <file> <status> | bug build <file>… | bug check <file>…',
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
