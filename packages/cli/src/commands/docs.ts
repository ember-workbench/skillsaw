import { refreshLocal } from '../core/local'
import { flag, parseArgs, type Args } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { DOC_TARGETS, loadConfig, movedFolders, saveConfig } from '../core/config'
import { KINDS, type Kind } from '../core/kinds'
import { givenFlags } from './shared'

const SOURCE_TEXT = {
  config: 'config',
  parent: 'the folder of the other kinds',
  default: 'default',
}

const USAGE = `skillsaw docs <action>

  show                       Print the folder of each artifact kind and of the
                             knowledge base (tree), as JSON. Stderr tells where
                             each value comes from: the config, the folder of the other kinds (a
                             kind with no key in a docs section), or the default.
  set [--adr DIR] [--prd DIR] [--one-pager DIR] [--walkthrough DIR] [--quality DIR] [--design-review DIR]
      [--triage DIR] [--note DIR] [--qa-steps DIR] [--bug DIR] [--tree DIR]
      [--target ${DOC_TARGETS.join('|')}] [--place URL] [--template KIND=URL]
                             Write the folders into .skillsaw/config.json. One flag or more is necessary.
                             --tree is the folder of the knowledge base page and tree.json; it is
                             not a kind. Default: the common parent of the kind folders.
                             --target is the one place that receives the pages of the repo.
                             Default: claude (claude.ai). --place is the https URL of the parent
                             page, the project or the team of the target that gets a new page.
                             --template is the https link of the template of one kind (idea, prd,
                             adr, one-pager or bug) in the target. See \`skillsaw template --help\`.

  DIR is a path in the repo, relative to the repo root. The command refuses a path that leaves the repo.`

/** Each flag of a folder. `tree` is the folder of the knowledge base, which is not a kind. */
const FOLDERS = [...Object.keys(KINDS), 'tree'].map(name => [name, name] as const)
const PUBLISH = [
  ['target', 'target'],
  ['place', 'place'],
] as const

/** The template links of the config with the link of `--template KIND=URL`, or nothing with no flag. */
function givenTemplate(args: Args, root: string): { templates?: Record<string, string> } {
  const template = flag(args, 'template')
  if (template === undefined) return {}
  const eq = template.indexOf('=')
  if (eq < 1) throw new UsageError('--template needs KIND=URL, for example prd=https://…')
  const link = { [template.slice(0, eq)]: template.slice(eq + 1) }
  return { templates: { ...loadConfig(root).templates, ...link } }
}

/** Writes the flags of `docs set` into the config. */
function set(args: Args, root: string): void {
  const publish = { ...givenFlags(args, PUBLISH), ...givenTemplate(args, root) }
  const sections = { docs: givenFlags(args, FOLDERS), publish }
  const given = Object.entries(sections).filter(([, values]) => Object.keys(values).length)
  if (!given.length)
    throw new UsageError('docs set needs one flag or more, for example --adr docs/decisions')
  saveConfig(root, Object.fromEntries(given))
  refreshLocal(root)
}

/** Prints the folders and the target: the data to stdout, and where each value comes from to stderr. */
function show(io: IO): void {
  const config = loadConfig(io.cwd)
  const { target, place, templates, tree } = config
  const data = {
    ...config.docs,
    tree,
    target,
    ...(place ? { place } : {}),
    ...(Object.keys(templates).length ? { templates } : {}),
  }
  io.out(JSON.stringify(data, null, 2))
  for (const [kind, dir] of Object.entries(config.docs))
    io.err(`${kind}: ${dir} (${SOURCE_TEXT[config.docsSource[kind as Kind]]})`)
  io.err(`tree: ${tree} (${SOURCE_TEXT[config.treeSource]})`)
  io.err(`target: ${target}${place ? ` at ${place}` : ''}`)
  for (const w of movedFolders(io.cwd)) io.err(`warning: ${w}`)
}

export const command: Command = {
  name: 'docs',
  summary:
    'Show or set the folder of each artifact kind: docs show | docs set --adr DIR --prd DIR …',
  usage: USAGE,
  run(argv, io) {
    const args = parseArgs(argv)
    const action = args.positionals[0]
    if (action !== 'show' && action !== 'set') throw new UsageError('use `docs show` or `docs set`')
    if (action === 'set') set(args, io.cwd)
    show(io)
    return 0
  },
}
