import { flag, type Args } from '../core/args'
import type { Command, IO } from '../core/command'
import { today } from '../core/repo'
import { checkFile, prdConfig } from '../prd/check'
import { need, runPages } from '../prd/cli'
import { newPrd, onePagerNotice } from '../prd/new'
import { ideaNotice } from '../idea/idea'

const USAGE = `skillsaw prd <action>

  new <slug> --title T --owner O [--idea DIR] [--greenfield] [--date YYYY-MM-DD]
                    Make docs/prd/<date>-<slug>/index.html and print its path. The runtime blocks
                    are empty until the build, so the page is small to edit.
  build <file>… [--inline] [--run [--target NAME]]
                    Fill the runtime blocks and the tests of each page, write Mermaid to
                    docs/prd/_assets/ and write the PRD index again. --inline also writes
                    index.inline.html: one portable file. --run first runs the tests of the
                    criteria with the "tests" command of the config. --target gives the target
                    of the run: local (the default), test, staging or production
                    (skillsaw tests --help).
  check <file>…     Print one line for each problem. Exit code 1: a page has a problem.

  <slug>        Lower case words with hyphens, for example notebook-export.
  <file>        A page or its folder, relative to the repo root.
  --title       The name of the product or the feature.
  --owner       The person who owns the PRD.
  --idea        The folder of the idea. The command links the two pages in the two directions.
  --one-pager   An older form: the folder of a one-pager that came before the PRD.
  --greenfield  Use the template for a new product, with a landscape section.
  --date        The date in the folder name and in the page. Default: today.`

/** `prd new`: makes the page, and tells what the agent must know before it writes. */
function create(args: Args, io: IO): string {
  const onePager = flag(args, 'one-pager')
  const idea = flag(args, 'idea')
  const path = newPrd(io.cwd, {
    slug: args.positionals[1]!,
    title: need(args, 'title'),
    owner: need(args, 'owner'),
    date: flag(args, 'date') ?? today(),
    greenfield: args.flags.greenfield === true,
    onePager,
    idea,
  })
  // The notices go to stderr: stdout has the path only.
  const notice = sourceNotice(io.cwd, idea, onePager)
  if (notice) io.err(`notice: ${notice}`)
  const { regimes } = prdConfig(io.cwd)
  io.err(
    `notice: compliance regimes: ${regimes.join(', ') || 'none (prd.regimes of .skillsaw/config.json names them)'}`,
  )
  return path
}

/** The notice of the page that came before the PRD: the idea, else the one-pager. */
const sourceNotice = (root: string, idea: string | undefined, onePager: string | undefined) =>
  (idea && ideaNotice(root, idea)) || (onePager && onePagerNotice(root, onePager))

export const command: Command = {
  name: 'prd',
  usage: USAGE,
  summary:
    'Make, build or check a PRD page: prd new <slug> --title T --owner O [--idea DIR] [--greenfield] [--date D] | prd build <file> [--inline] [--run [--target NAME]] | prd check <file>',
  run(argv, io) {
    return runPages('prd', argv, io, {
      create: args => create(args, io),
      check: checkFile,
      booleans: ['greenfield'],
    })
  },
}
