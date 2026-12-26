// The import graph of the Go packages of a project. skillsaw reads the imports itself, so the
// coupling needs no Go toolchain, no download and no code that compiles. A repo can have more than
// one module, in any folder.
import { posix } from 'node:path'
import type { Graph } from './parse'
import { foldersAbove, sourceFiles, textOf } from './sources'

const { dirname, join } = posix

const SKIP = new Set(['vendor', 'testdata', 'node_modules'])
const IMPORT = /\bimport\s*(?:\(([^)]*)\)|([\w.]*\s*["`][^"`]+["`]))/g

/** Go reads no file and no folder with a name that starts with `_`. A test is not product code. */
const isSource = (name: string) =>
  name === 'go.mod' || (name.endsWith('.go') && !name.startsWith('_') && !name.endsWith('_test.go'))
const isHidden = (file: string) =>
  dirname(file)
    .split('/')
    .some(part => part.startsWith('_'))

interface Module {
  dir: string
  path: string
}

// shortcut: a `replace` line is not read; read it when a repo replaces a module with a folder
// whose go.mod has a different module path.
function readModule(root: string, file: string): Module | undefined {
  const path = /^\s*module\s+"?([^\s"]+)/m.exec(textOf(root, file))?.[1]
  return path ? { dir: dirname(file), path } : undefined
}

/** The import paths of one Go file. `undefined` for a file that is in no build. */
function importsOf(source: string): string[] | undefined {
  if (/^\/\/go:build ignore\s*$/m.test(source)) return undefined
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
  // The imports come before the first declaration.
  const end = /^\s*(?:func|type|var|const)\b/m.exec(code)?.index ?? code.length
  return [...code.slice(0, end).matchAll(IMPORT)].flatMap(m =>
    [...(m[1] ?? m[2]!).matchAll(/["`]([^"`]+)["`]/g)].map(s => s[1]!),
  )
}

/** The folder of an import path: the module with the longest path that fits, then the rest of it. */
function folderOf(path: string, modules: Module[]): string | undefined {
  const fits = modules.filter(m => path === m.path || path.startsWith(m.path + '/'))
  const best = fits.reduce<Module | undefined>(
    (a, b) => (a && a.path.length >= b.path.length ? a : b),
    undefined,
  )
  return best && join(best.dir, path.slice(best.path.length))
}

/** One package folder: its module, and the import paths of its files. */
interface Package {
  own: Module
  paths: Set<string>
}

/** The package folders of the Go files, with their import paths. */
function packagesOf(root: string, files: string[], modules: Module[]): Map<string, Package> {
  const packages = new Map<string, Package>()
  for (const file of files) {
    const own = foldersAbove(file).flatMap(d => modules.find(m => m.dir === d) ?? [])[0]
    const paths = own && importsOf(textOf(root, file))
    if (!paths) continue
    const dir = dirname(file)
    if (!packages.has(dir)) packages.set(dir, { own, paths: new Set() })
    for (const path of paths) packages.get(dir)!.paths.add(path)
  }
  return packages
}

/** Each package folder below `root`, with the package folders of the project that it imports. */
export function goGraph(root: string): Graph {
  const files = sourceFiles(root, { match: isSource, skip: SKIP }).filter(f => !isHidden(f))
  const modules = files.filter(f => f.endsWith('go.mod')).flatMap(f => readModule(root, f) ?? [])
  const packages = packagesOf(
    root,
    files.filter(f => f.endsWith('.go')),
    modules,
  )
  const deps: Graph['deps'] = {}
  for (const [dir, { own, paths }] of packages) {
    // With two modules of one name, for example in two examples, the module of the package wins.
    const known = [own, ...modules]
    const to = [...paths].flatMap(p => folderOf(p, known) ?? [])
    deps[dir] = [...new Set(to)].filter(d => d !== dir && packages.has(d))
  }
  return { byFolder: true, deps }
}
