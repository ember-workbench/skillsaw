// The import graph of the Solidity files of a project, with the remappings of Foundry.
import { posix } from 'node:path'
import type { Graph } from './parse'
import { foldersAbove, sourceFiles, textOf } from './sources'
import type { TestCheck } from './product'
import { isTest as usualTest } from './spec'

const { dirname, join } = posix

const SKIP = new Set(['node_modules', 'out', 'artifacts', 'cache'])
const CONFIG = /^(?:foundry\.toml|remappings\.txt|hardhat\.config\.[cm]?[jt]s|truffle-config\.js)$/
const COMMENT = /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\/\/[^\n]*|\/\*[\s\S]*?\*\//g
const IMPORT = /\bimport\b[^;"']*["']([^"']+)["']/g

/** A folder with the config of a build tool, and the prefixes that it maps to other folders. */
interface Project {
  dir: string
  remaps: [prefix: string, target: string][]
}

/** The remappings of `remappings.txt` and of the `remappings` list of `foundry.toml`. */
function readProject(root: string, dir: string): Project {
  const list = /^\s*remappings\s*=\s*\[([^\]]*)\]/m.exec(textOf(root, join(dir, 'foundry.toml')))
  const lines = [
    ...textOf(root, join(dir, 'remappings.txt')).split('\n'),
    ...[...(list?.[1] ?? '').matchAll(/["']([^"']+)["']/g)].map(m => m[1]!),
  ]
  const remaps = lines.flatMap((line): Project['remaps'] => {
    // The form is `context:prefix=target`. The context is optional.
    const m = /^(?:[^:=]*:)?([^=]+)=(.+)$/.exec(line.trim())
    return m ? [[m[1]!, m[2]!]] : []
  })
  // The compiler uses the longest prefix that fits.
  return { dir, remaps: remaps.sort((a, b) => b[0].length - a[0].length) }
}

/** The path that an import means, from the root of the repo. */
function target(spec: string, file: string, project: Project): string {
  if (spec.startsWith('.')) return join(dirname(file), spec)
  const remap = project.remaps.find(([prefix]) => spec.startsWith(prefix))
  return join(project.dir, remap ? remap[1] + spec.slice(remap[0].length) : spec)
}

/** Each Solidity file below `root` that is not a test, with the project files that it imports. */
export function solidityGraph(root: string, isTest: TestCheck = usualTest): Graph {
  const match = (name: string) => name.endsWith('.sol') || CONFIG.test(name)
  const all = sourceFiles(root, { match, skip: SKIP })
  const configs = new Set(all.filter(f => !f.endsWith('.sol')).map(f => dirname(f)))
  const projects = new Map([...configs, '.'].map(dir => [dir, readProject(root, dir)]))
  const files = all.filter(f => f.endsWith('.sol') && !isTest(f))
  const known = new Set(files)
  const deps: Graph['deps'] = {}
  for (const file of files) {
    const project = projects.get(foldersAbove(file).find(d => projects.has(d))!)!
    const code = textOf(root, file).replace(COMMENT, (_, text?: string) => text ?? ' ')
    const to = [...code.matchAll(IMPORT)].map(m => target(m[1]!, file, project))
    deps[file] = [...new Set(to)].filter(t => t !== file && known.has(t))
  }
  return { byFolder: false, deps }
}
