// The graph of the Rust modules of a project, one node for each file. cargo gives only the graph
// of the crates, so skillsaw reads the module paths itself. A Solana program with Anchor is a
// normal crate here.
import { posix } from 'node:path'
import type { Graph } from './parse'
import { rustPaths, type RustPath } from './rust-paths'
import { foldersAbove, sourceFiles, textOf } from './sources'
import type { TestCheck } from './product'
import { isTest as usualTest } from './spec'

const { dirname, join, relative } = posix

const SKIP = new Set(['target', 'node_modules'])

interface Crate {
  dir: string
  /** The name in a path: `-` is `_`. */
  name: string
  lib: string
  /** The module path, such as `state::vault`, to its file. The files of `src/` only. */
  modules: Map<string, string>
}

/** One file, with its place in the module tree of its crate. */
interface Place {
  crate: Crate
  /** The file that `crate` means: the library or the program that the file is a part of. */
  root: string
  path: string[]
}

/** The value of `key` in one section of a Cargo.toml. */
function cargoValue(toml: string, section: string, key: string): string | undefined {
  const body = new RegExp(`^\\s*\\[${section}\\]([^]*?)(?=^\\s*\\[|$(?![^]))`, 'm').exec(toml)?.[1]
  return new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, 'm').exec(body ?? '')?.[1]
}

function readCrate(root: string, file: string): Crate | undefined {
  const toml = textOf(root, file)
  const name = cargoValue(toml, 'package', 'name')
  if (!name) return undefined // a workspace with no package
  const dir = dirname(file)
  return {
    dir,
    name: (cargoValue(toml, 'lib', 'name') ?? name).replaceAll('-', '_'),
    lib: join(dir, cargoValue(toml, 'lib', 'path') ?? 'src/lib.rs'),
    modules: new Map(),
  }
}

// shortcut: `#[path = "…"]` on a module is not read; read it when a repo uses it.
function placeOf(file: string, crate: Crate, known: Set<string>): Place {
  const src = dirname(crate.lib)
  const inner = relative(src, file)
  // A program in `src/bin/`, an example and a build script are each the root of their own tree.
  if (file === crate.lib || inner.startsWith('..') || inner.startsWith('bin/'))
    return { crate, root: file, path: [] }
  if (inner === 'main.rs') return { crate, root: file, path: [] }
  const path = inner.replace(/(?:\/mod)?\.rs$/, '').split('/')
  return { crate, root: known.has(crate.lib) ? crate.lib : join(src, 'main.rs'), path }
}

/** The place of each file, and the module map of each crate. */
function placesOf(files: string[], crates: Crate[]): Map<string, Place> {
  const known = new Set(files)
  const byDir = new Map(crates.map(c => [c.dir, c]))
  const places = new Map<string, Place>()
  for (const file of files) {
    const crate = byDir.get(foldersAbove(file).find(d => byDir.has(d)) ?? '')
    if (!crate) continue
    const place = placeOf(file, crate, known)
    places.set(file, place)
    if (place.path.length) crate.modules.set(place.path.join('::'), file)
  }
  return places
}

/** The file of a path from the root of a crate: the longest start of the path that is a module. */
function fileAt({ crate, root }: Pick<Place, 'crate' | 'root'>, path: string[]): string {
  for (let n = path.length; n > 0; n--) {
    const hit = crate.modules.get(path.slice(0, n).join('::'))
    if (hit) return hit
  }
  return root
}

/** The file that a path of `place` means, or `undefined` for a path out of the project. */
function resolve(place: Place, p: RustPath, crates: Crate[]): string | undefined {
  const here = [...place.path, ...p.inside]
  const [first, ...rest] = p.segments
  if (first === 'crate') return fileAt(place, rest)
  if (first === 'self' || first === 'super') {
    const ups = p.segments.filter(s => s === 'super').length
    const names = p.segments.filter(s => s !== 'super' && s !== 'self')
    return fileAt(place, [...here.slice(0, Math.max(0, here.length - ups)), ...names])
  }
  if (place.crate.modules.has([...here, first].join('::')))
    return fileAt(place, [...here, ...p.segments])
  // Two crates of one name, for example in two examples: the path does not tell which one.
  const named = crates.filter(c => c.name === first)
  return named.length === 1 ? fileAt({ crate: named[0]!, root: named[0]!.lib }, rest) : undefined
}

/** Each Rust file of a crate below `root` that is not a test, with the project files that it uses. */
export function rustGraph(root: string, isTest: TestCheck = usualTest): Graph {
  const match = (name: string) => name === 'Cargo.toml' || name.endsWith('.rs')
  const all = sourceFiles(root, { match, skip: SKIP })
  const crates = all.filter(f => f.endsWith('.toml')).flatMap(f => readCrate(root, f) ?? [])
  const files = all.filter(f => f.endsWith('.rs') && !isTest(f))
  const places = placesOf(files, crates)
  const deps: Graph['deps'] = {}
  for (const [file, place] of places) {
    const to = rustPaths(textOf(root, file)).flatMap(p => resolve(place, p, crates) ?? [])
    deps[file] = [...new Set(to)].filter(t => t !== file && places.has(t))
  }
  return { byFolder: false, deps }
}
