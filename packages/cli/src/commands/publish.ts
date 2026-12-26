import { flag, parseArgs, type Args } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { ASSET_MODES, type AssetMode } from '../bundle/assets'
import { shown } from '../bundle/bundle'
import { writeBundle } from '../bundle/record'
import { lumberyardOf, lumberyardStatus, lumberyardUrl } from '../publish/lumberyard'
import { publishFolder, shownDir, sizeOf } from '../publish/publish'
import { TREE_KEY } from '../tree/core'
import { keyOf, readRepo } from '../tree/tree'
import { plural } from './shared'

const USAGE = `skillsaw publish <page> [--json]
skillsaw publish tree [--assets cdn|files] [--out DIR] [--json]
skillsaw publish check [<page>] [--json]

  Write the publish folder of a page: the files that go to claude.ai as one artifact. The folder
  is .skillsaw/publish/<key>/, which git ignores. The page in the repo does not change.

    index.html      The page. Its styles and scripts are files in assets/, so the page is small
                    for an agent that reads it. Its first lines tell where the Markdown is.
    index.md        The text of the page as Markdown, with the Mermaid source of each diagram.
    items/<id>.md   A PRD only: the context of each work item, as \`markdown --item\` gives it.
    assets/         The styles, the scripts and Mermaid with its licence.
    ui/, shots/ …   The files of the page folder that the page uses.

  A link to a page that has a claude.ai link (tree.json) gets that link. Publish all the files of
  the folder as one artifact, then run \`tree publish-record <key> --url <link>\`.

  publish tree writes the bundle of the knowledge base to .skillsaw/publish/tree/: one artifact
  for all the pages. index.html is the viewer: the tree, the search and the page in a frame.
  Each page is at its path under the docs folder, with its Markdown. index.md and llms.txt are
  the map of the pages, for an agent. Each style and script is in assets/ one time.

  publish check is for the doc target lumberyard. Lumberyard reads the default branch of the
  repo after each push, so no file goes to it. The check reads the index of the team and says
  if Lumberyard has the repo and, with <page>, the page. It exits 1 with the problem.

  <page>    A key (prd/2026-12-01-slug, prd/index), a page folder or its index.html.
  --assets  tree only. cdn (default): the scripts of skillsaw and Mermaid come from jsDelivr,
            with an integrity hash. files: each one is a file in assets/, for GitHub Pages.
            The default is bundle.assets of tree.json, else cdn.
  --out     tree only. Write the bundle to DIR, for example the docs folder of a site.
  --json    Print {"key", "dir", "files": [{"as", "path"}]}: "as" is the path in the artifact,
            "path" is the absolute path of the file. For tree, each file also has "changed",
            and the output has "remove" (the files to remove from the artifact), "replace"
            (true: publish with the mode replace) and "warnings".

  After a publish of the bundle, run \`tree publish-record tree --url <link>\`. On the first
  publish the link is new, so run \`publish tree\` again and send the files that changed.`

const size = (bytes: number) => {
  const kb = bytes / 1024
  return kb < 1024 ? `${Math.ceil(kb)} KB` : `${(kb / 1024).toFixed(1).replace(/\.0$/, '')} MB`
}

/** The asset mode of `--assets`, or undefined for the default. */
function assetMode(args: Args): AssetMode | undefined {
  const assets = flag(args, 'assets') as AssetMode | undefined
  if (assets !== undefined && !ASSET_MODES.includes(assets))
    throw new UsageError(`--assets must be ${ASSET_MODES.join(' or ')}`)
  return assets
}

/** The lines of a bundle: its folder with the counts, then each file to send or to remove. */
function bundleLines(root: string, out: ReturnType<typeof writeBundle>): string[] {
  return [
    `${shown(root, out.dir)}: ${plural(out.pages, 'page')}, ${out.files.length} files, ${size(out.size)}`,
    ...(out.replace
      ? ['  tree.json records no bundle: publish each file, with the mode replace']
      : []),
    ...out.files.filter(f => f.changed).map(f => `  changed ${f.as}`),
    ...out.remove.map(r => `  remove ${r}`),
  ]
}

function publishTree(args: Args, io: IO): number {
  if (args.positionals[1] !== undefined)
    throw new UsageError('use `publish tree [--assets cdn|files] [--out DIR] [--json]`')
  const out = writeBundle(io.cwd, { assets: assetMode(args), out: flag(args, 'out') })
  for (const w of out.warnings) io.err(`warning: ${w}`)
  if (args.flags.json === true) io.out(JSON.stringify(out, null, 2))
  else for (const line of bundleLines(io.cwd, out)) io.out(line)
  return 0
}

function publishPage(args: Args, io: IO): number {
  const [target, extra] = args.positionals
  if (!target || extra !== undefined) throw new UsageError('use `publish <page> [--json]`')
  for (const name of ['assets', 'out'])
    if (args.flags[name] !== undefined) throw new UsageError(`--${name} is for \`publish tree\``)
  const out = publishFolder(io.cwd, target)
  if (args.flags.json === true) {
    io.out(JSON.stringify(out, null, 2))
    return 0
  }
  io.out(`${shownDir(io.cwd, out.dir)}: ${out.files.length} files, ${size(sizeOf(out.files))}`)
  for (const f of out.files) io.out(`  ${f.as}`)
  return 0
}

async function publishCheck(args: Args, io: IO): Promise<number> {
  const [, page, extra] = args.positionals
  if (extra !== undefined) throw new UsageError('use `publish check [<page>] [--json]`')
  const { place, repo } = lumberyardOf(io.cwd)
  const key = page === undefined ? undefined : keyOf(readRepo(io.cwd), page)
  const status = await lumberyardStatus(place, repo, key)
  const url = page !== undefined && status.ok ? lumberyardUrl(io.cwd, page) : undefined
  if (args.flags.json === true) io.out(JSON.stringify({ ...status, url }, null, 2))
  else {
    ;(status.ok ? io.out : io.err)(status.message)
    if (url) io.out(url)
  }
  return status.ok ? 0 : 1
}

export const command: Command = {
  name: 'publish',
  usage: USAGE,
  summary: 'Write the files of a page for claude.ai, or the bundle of the knowledge base',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['json'] })
    if (args.positionals[0] === TREE_KEY) return publishTree(args, io)
    if (args.positionals[0] === 'check') return publishCheck(args, io)
    return publishPage(args, io)
  },
}
