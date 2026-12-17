import { refreshLocal } from '../core/local'
import { flag, parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { DOC_TARGETS, loadConfig, saveConfig } from '../core/config'
import { KINDS, type Kind } from '../core/kinds'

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

export const command: Command = {
  name: 'docs',
  summary:
    'Show or set the folder of each artifact kind: docs show | docs set --adr DIR --prd DIR …',
  usage: USAGE,
  run(argv, io) {
    const args = parseArgs(argv)
    const action = args.positionals[0]
    if (action !== 'show' && action !== 'set') throw new UsageError('use `docs show` or `docs set`')
    if (action === 'set') {
      const docs = Object.fromEntries(
        [...Object.keys(KINDS), 'tree'].flatMap(kind => {
          const value = flag(args, kind)
          return value === undefined ? [] : [[kind, value]]
        }),
      )
      const publish: Record<string, unknown> = Object.fromEntries(
        ['target', 'place'].flatMap(key => {
          const value = flag(args, key)
          return value === undefined ? [] : [[key, value]]
        }),
      )
      const template = flag(args, 'template')
      if (template !== undefined) {
        const eq = template.indexOf('=')
        if (eq < 1) throw new UsageError('--template needs KIND=URL, for example prd=https://…')
        publish.templates = {
          ...loadConfig(io.cwd).templates,
          [template.slice(0, eq)]: template.slice(eq + 1),
        }
      }
      const patch = {
        ...(Object.keys(docs).length ? { docs } : {}),
        ...(Object.keys(publish).length ? { publish } : {}),
      }
      if (!Object.keys(patch).length) {
        throw new UsageError('docs set needs one flag or more, for example --adr docs/decisions')
      }
      saveConfig(io.cwd, patch)
      refreshLocal(io.cwd)
    }
    const config = loadConfig(io.cwd)
    const place = {
      ...(config.place ? { place: config.place } : {}),
      ...(Object.keys(config.templates).length ? { templates: config.templates } : {}),
    }
    io.out(
      JSON.stringify(
        { ...config.docs, tree: config.tree, target: config.target, ...place },
        null,
        2,
      ),
    )
    for (const [kind, dir] of Object.entries(config.docs)) {
      io.err(`${kind}: ${dir} (${SOURCE_TEXT[config.docsSource[kind as Kind]]})`)
    }
    io.err(`tree: ${config.tree} (${SOURCE_TEXT[config.treeSource]})`)
    io.err(`target: ${config.target}${config.place ? ` at ${config.place}` : ''}`)
    return 0
  },
}
