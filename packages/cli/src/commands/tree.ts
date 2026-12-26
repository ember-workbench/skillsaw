import { flag, parseArgs, required, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { movedFolders } from '../core/config'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUNDLE_DIR, BUNDLE_MARK } from '../bundle/bundle'
import { bundleStale, recordBundle } from '../bundle/record'
import { TREE_KEY } from '../tree/core'
import {
  buildTree,
  checkTree,
  linearRecord,
  publishRecord,
  showTree,
  stalePages,
} from '../tree/tree'
import { plural } from './shared'

const USAGE = `skillsaw tree <action>

  build               Write the knowledge base page and tree.json (when it is absent) into the
                      tree folder, and the breadcrumbs into each page and kind index. Each new and
                      build of a kind does this too. In a repo with no pages it writes nothing.
  show                Print the tree: each group as a heading, then <key>  <status>  <title>,
                      indented under the parent. The pages with no group are under "Not placed".
  check [--strict]    Print the problems of tree.json: a key or a parent that names no page, a
                      loop of parents, an unknown or a duplicate group, a url that is not
                      https://claude.ai/. --strict also fails on each page that is not placed.
                      Exit code 1: tree.json has a problem.
  stale               Print <key>  <path> of each page, kind index and of the knowledge base
                      (tree) whose file is not the published file. Parents come before children,
                      the knowledge base last: publish in this order. With none: none. With a
                      record of the bundle, tree is stale when a file of the bundle changed, and
                      a page with no own link is not listed: the bundle has it.
  publish-record <key|dir|file> --url URL | --linear URL
                      Write the claude.ai link and the sha256 of the file now into published of
                      tree.json, then build the tree again. For tree, when
                      .skillsaw/publish/tree/ has a bundle (\`publish tree\`): the link, the
                      digest of each page, the asset names, the CLI version and the mode.
                      --linear: write the URL of the Linear document of the page
                      (\`publish <page> --to linear\`) and the sha256 of the file into linear
                      of tree.json. The tree does not change.

  <key>    <kind>/<folder name> such as prd/2026-12-02-hold-queue, <kind>/index, or tree.
  The tree folder is docs.tree of the config (\`docs set --tree DIR\`); default: the common
  parent of the kind folders.`

const HINT =
  'use `tree build`, `show`, `check`, `stale` or `publish-record`; run `skillsaw tree --help`'

interface Call {
  args: Args
  rest: string[]
  io: IO
}

function runBuild(c: Call): number {
  const built = buildTree(c.io.cwd)
  if (!built) {
    c.io.out('no pages: nothing to build')
    return 0
  }
  const { path, pages, groups, links } = built
  c.io.out(`${path}: ${plural(pages, 'page')} in ${plural(groups, 'group')}`)
  if (links)
    c.io.out(`${links.path}: ${plural(links.issues, 'issue')}, ${plural(links.items, 'work item')}`)
  return 0
}

function runShow(c: Call): number {
  const lines = showTree(c.io.cwd)
  c.io.out(lines.length ? lines.join('\n') : 'no pages')
  return 0
}

function runCheck(c: Call): number {
  const { path, errors } = checkTree(c.io.cwd, c.args.flags.strict === true)
  return printCheck(c.io, path, errors) ? 1 : 0
}

function runStale(c: Call): number {
  const stale = stalePages(c.io.cwd, bundleStale)
  c.io.out(stale.length ? stale.map(([key, path]) => `${key}  ${path}`).join('\n') : 'none')
  return 0
}

/** True when the publish folder of the knowledge base has a bundle of `publish tree`. */
function hasBundle(root: string): boolean {
  const viewer = join(root, BUNDLE_DIR, 'index.html')
  return existsSync(viewer) && readFileSync(viewer, 'utf8').includes(BUNDLE_MARK)
}

function runPublishRecord({ args, rest, io }: Call): number {
  const [page] = rest
  if (!page) throw new UsageError('tree publish-record needs a key, a folder or a file')
  const linear = flag(args, 'linear')
  if (linear !== undefined) {
    if (flag(args, 'url') !== undefined)
      throw new UsageError('give --url or --linear, not the two in one call')
    io.out(`${linearRecord(io.cwd, page, linear)}: Linear document ${linear}`)
    return 0
  }
  const url = required(args, 'url')
  if (page === TREE_KEY && hasBundle(io.cwd)) {
    const { pages, assets } = recordBundle(io.cwd, url)
    io.out(`${TREE_KEY}: published at ${url}, ${plural(pages, 'page')}, ${plural(assets, 'asset')}`)
    return 0
  }
  io.out(`${publishRecord(io.cwd, page, url)}: published at ${url}`)
  return 0
}

const ACTIONS = new Map<string | undefined, (c: Call) => number>([
  ['build', runBuild],
  ['show', runShow],
  ['check', runCheck],
  ['stale', runStale],
  ['publish-record', runPublishRecord],
])

export const command: Command = {
  name: 'tree',
  usage: USAGE,
  summary:
    'Knowledge base of all pages, with breadcrumbs: tree build | show | check [--strict] | stale | publish-record',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['strict'] })
    const [action, ...rest] = args.positionals
    const handler = ACTIONS.get(action)
    if (!handler) throw new UsageError(HINT)
    for (const w of movedFolders(io.cwd)) io.err(`warning: ${w}`)
    return handler({ args, rest, io })
  },
}
