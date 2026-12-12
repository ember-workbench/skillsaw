// The import graph of the TypeScript and JavaScript files of a project. skillsaw reads the
// imports itself, so the coupling needs no tool, and `.gts` files and tsconfig aliases are in it.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import type { Graph } from './parse'

/** The name of skillsaw as the tool of a metric. */
export const OWN = 'skillsaw'

const EXT = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.gts', '.gjs']
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage'])
// shortcut: an import in a comment or a string counts as an import; use a parser if a report
// shows a wrong edge.
const IMPORT =
  /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g
const { dirname, join } = posix

const isSource = (name: string) => EXT.some(e => name.endsWith(e)) && !/\.d\.[cm]?ts$/.test(name)

/** The source files below `dir`, as paths from the root. */
function walk(root: string, dir: string, out: string[]): string[] {
  let entries
  try {
    entries = readdirSync(join(root, dir), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const path = join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP.has(e.name) && !e.name.startsWith('.')) walk(root, path, out)
    } else if (e.isFile() && isSource(e.name)) out.push(path)
  }
  return out
}

interface Aliases {
  base: string
  paths: Record<string, string[]>
}

/** `compilerOptions.paths` of a tsconfig. The file can have comments and a comma before a bracket. */
function readAliases(root: string, dir: string): Aliases | undefined {
  try {
    const json = readFileSync(join(root, dir, 'tsconfig.json'), 'utf8')
      .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, text) => text ?? '')
      .replace(/,(\s*[}\]])/g, '$1')
    const options = (JSON.parse(json) as { compilerOptions?: Record<string, unknown> })
      .compilerOptions
    return {
      base: join(dir, (options?.baseUrl as string) ?? '.'),
      paths: (options?.paths as Record<string, string[]>) ?? {},
    }
  } catch {
    return undefined
  }
}

/**
 * The aliases of the nearest `tsconfig.json` at or above a folder.
 * shortcut: `extends` of a tsconfig is not read; read it when an app keeps its paths in a base file.
 */
function aliasFinder(root: string): (dir: string) => Aliases | undefined {
  const found = new Map<string, Aliases | undefined>()
  const find = (dir: string): Aliases | undefined => {
    if (found.has(dir)) return found.get(dir)
    const here = existsSync(join(root, dir, 'tsconfig.json')) ? readAliases(root, dir) : undefined
    const aliases = here ?? (dir === '.' ? undefined : find(dirname(dir)))
    found.set(dir, aliases)
    return aliases
  }
  return find
}

/** The paths that an import can mean, with no extension yet. An import of a package gives none. */
function targets(spec: string, file: string, aliases: Aliases | undefined): string[] {
  if (spec.startsWith('.')) return [join(dirname(file), spec)]
  return Object.entries(aliases?.paths ?? {}).flatMap(([pattern, to]) => {
    const [prefix, star] = pattern.split('*')
    if (star === undefined) return pattern === spec ? to.map(t => join(aliases!.base, t)) : []
    if (!spec.startsWith(prefix!)) return []
    return to.map(t => join(aliases!.base, t.replace('*', spec.slice(prefix!.length))))
  })
}

/** The file of a path: the path itself, with an extension, or its index file. */
function resolve(known: Set<string>, path: string): string | undefined {
  // TypeScript code can import `./x.js` for the file `x.ts`.
  const bare = path.replace(/\.[cm]?jsx?$/, '')
  return [path, ...[path, bare, join(path, 'index')].flatMap(p => EXT.map(e => p + e))].find(p =>
    known.has(p),
  )
}

/** Each source file below `root`, with the project files that it imports. */
export function importGraph(root: string): Graph {
  const files = walk(root, '.', []).sort()
  const known = new Set(files)
  const aliasesOf = aliasFinder(root)
  const deps: Graph['deps'] = {}
  for (const file of files) {
    const out = new Set<string>()
    let source = ''
    try {
      source = readFileSync(join(root, file), 'utf8')
    } catch {
      // The file went away while the tools ran: it has no imports.
    }
    for (const m of source.matchAll(IMPORT)) {
      const hit = targets((m[1] ?? m[2] ?? m[3])!, file, aliasesOf(dirname(file)))
        .map(t => resolve(known, t))
        .find(Boolean)
      if (hit && hit !== file) out.add(hit)
    }
    deps[file] = [...out]
  }
  return { byFolder: false, deps }
}
