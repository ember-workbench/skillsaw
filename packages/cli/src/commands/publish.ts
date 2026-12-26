import { flag, parseArgs, type Args } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { ASSET_MODES, type AssetMode } from '../bundle/assets'
import { shown } from '../bundle/bundle'
import { writeBundle } from '../bundle/record'
import { linearFolder, playwrightShoot } from '../publish/linear'
import { publishFolder, shownDir, sizeOf } from '../publish/publish'
import { TREE_KEY } from '../tree/core'
import { plural } from './shared'

const USAGE = `skillsaw publish <page> [--json]
skillsaw publish <page> --to linear [--no-shots] [--json]
skillsaw publish tree [--assets cdn|files] [--out DIR] [--json]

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

  publish --to linear writes the page as a Linear document to .skillsaw/publish/<key>/linear/:

    document.md     The text, as Markdown for the Linear editor. A callout links the live page
                    for the interactive parts. Each mock-up is a picture. The interview record
                    and the changelog are collapsible sections.
    images/         A PNG of each mock-up (Playwright of the repo) and each image of the page.

  --json prints {"key", "dir", "title", "document", "project", "live", "uploads", "existing",
  "warnings"}. Upload each file of "uploads" to Linear and replace its "placeholder" in the text
  with the URL of the upload. Save the document in "project" (a new document, or the "id" of
  "existing"), then run \`tree publish-record <key> --linear <url>\`.

  <page>    A key (prd/2026-12-01-slug, prd/index), a page folder or its index.html.
  --assets  tree only. cdn (default): the scripts of skillsaw and Mermaid come from jsDelivr,
            with an integrity hash. files: each one is a file in assets/, for GitHub Pages.
            The default is bundle.assets of tree.json, else cdn.
  --out     tree only. Write the bundle to DIR, for example the docs folder of a site.
  --to      claude (default) or linear.
  --no-shots
            linear only. Make no pictures of the mock-ups: name each one, with the live link.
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

async function publishLinear({ positionals, flags }: Args, io: IO): Promise<number> {
  const [target, extra] = positionals
  if (!target || extra !== undefined) throw new UsageError('use `publish <page> --to linear`')
  for (const name of ['assets', 'out'])
    if (flags[name] !== undefined) throw new UsageError(`--${name} is for \`publish tree\``)
  const warnings: string[] = []
  const shoot = flags['no-shots'] === true ? undefined : playwrightShoot(io.cwd, warnings)
  const out = await linearFolder(io.cwd, target, { shoot, warnings })
  for (const w of out.warnings) io.err(`warning: ${w}`)
  if (flags.json === true) {
    io.out(JSON.stringify(out, null, 2))
    return 0
  }
  io.out(`${shownDir(io.cwd, out.dir)}: ${out.title}`)
  io.out(
    `  project   ${out.project ?? 'none: give one, or run \`tracker set --docs-project URL\`'}`,
  )
  io.out(`  live page ${out.live ?? 'none'}`)
  io.out(
    `  document  ${out.existing ? `${out.existing.id}${out.existing.stale ? ' (stale)' : ''}` : 'new'}`,
  )
  for (const u of out.uploads) io.out(`  upload    ${shownDir(io.cwd, u.path)}`)
  return 0
}

export const command: Command = {
  name: 'publish',
  usage: USAGE,
  summary: 'Write the files of a page for claude.ai, or the bundle of the knowledge base',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['json', 'no-shots'] })
    const to = flag(args, 'to') ?? 'claude'
    if (to !== 'claude' && to !== 'linear') throw new UsageError('--to must be claude or linear')
    if (to === 'linear') return publishLinear(args, io)
    if (args.flags['no-shots'] !== undefined)
      throw new UsageError('--no-shots is for `publish <page> --to linear`')
    return args.positionals[0] === TREE_KEY ? publishTree(args, io) : publishPage(args, io)
  },
}
