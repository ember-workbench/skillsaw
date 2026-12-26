// A test ref: `data-test="<path>#<test name>"` on a Q/A check, or `test` on a walkthrough step. The
// path is relative to the repo root. These functions find the test in its file, and sort the
// harnesses that it drives: a harness that a dependency ships, a custom harness of the app, or a
// suggested harness that is not in the repo yet.
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'

export interface TestRef {
  path: string
  name: string
}

export interface FoundTest {
  /** The absolute path of the file. */
  file: string
  /** The line of the test call, from 1. */
  line: number
  /** The test call, from its first line to its last line, with no common indent. */
  source: string
}

export type HarnessKind = 'shipped' | 'custom' | 'suggested'

export interface Harness {
  name: string
  kind: HarnessKind
  /** The package, the import or the repo path of the harness. Empty for a suggested harness. */
  from: string
}

/** True when `path` is inside the repo root, with no `..` out of it. */
function inside(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Parses a ref. `manual` is a check that stays manual.
 *
 * @throws UsageError when the ref has no `#` and name, or its path is not inside the repo.
 */
export function parseRef(ref: string): TestRef | 'manual' {
  if (ref.trim() === 'manual') return 'manual'
  const at = ref.indexOf('#')
  const path = ref.slice(0, at).trim()
  const name = ref.slice(at + 1).trim()
  if (at < 1 || !path || !name)
    throw new UsageError(`the test ref "${ref}" is not path#test name, or manual`)
  if (isAbsolute(path) || path.split(/[\\/]/).includes('..'))
    throw new UsageError(`the test ref "${ref}" must name a file inside the repo`)
  return { path, name }
}

/** The real path of a file of the repo, or undefined when it is not there or a link takes it out. */
export function repoFile(root: string, path: string): string | undefined {
  const file = resolve(root, path)
  if (!inside(root, file) || !existsSync(file)) return undefined
  const real = realpathSync(file)
  return inside(realpathSync(root), real) ? real : undefined
}

const quoted = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Finds the test `name` in its file: a `test(`, `it(` or `test.only(`-style call with the name as a
 * string. Returns undefined when the file or the test is not there.
 */
export function findTest(root: string, ref: TestRef): FoundTest | undefined {
  const call = new RegExp(`^\\s*(?:test|it)(?:\\.\\w+)?\\(\\s*(['"\`])${quoted(ref.name)}\\1`)
  return findBlock(root, ref.path, call)
}

/** The source of `export class <name>` in a file of the repo, or undefined. */
export function findClass(root: string, path: string, name: string): FoundTest | undefined {
  return findBlock(root, path, new RegExp(`^\\s*(?:export\\s+)?class\\s+${quoted(name)}\\b`))
}

/** The first block of a file whose first line matches `head`, to the line that closes it. */
function findBlock(root: string, path: string, head: RegExp): FoundTest | undefined {
  const file = repoFile(root, path)
  if (!file) return undefined
  const lines = readFileSync(file, 'utf8').split('\n')
  const start = lines.findIndex(l => head.test(l))
  return start < 0 ? undefined : { file, ...blockAt(lines, start) }
}

/** The code block that starts at line `start` (from 0), to the line that closes it. */
export function blockAt(lines: string[], start: number): { line: number; source: string } {
  const indent = /^\s*/.exec(lines[start]!)![0]
  // shortcut: the block ends at the next line with the same indent that closes it, as prettier
  // writes it; a block on one line, or code with other formatting, can end at the wrong line.
  let end = start
  if (!/\)\s*;?\s*$/.test(lines[start]!) || /\{\s*$/.test(lines[start]!)) {
    end = lines.findIndex(
      (l, i) =>
        i > start &&
        l.startsWith(indent) &&
        /^\s*[)}\]]/.test(l) &&
        !/\s/.test(l.slice(indent.length, indent.length + 1)),
    )
    if (end < 0) end = lines.length - 1
  }
  const source = lines
    .slice(start, end + 1)
    .map(l => (l.startsWith(indent) ? l.slice(indent.length) : l))
    .join('\n')
  return { line: start + 1, source }
}

/** The imports of a file: each imported name and its source. */
function importsOf(text: string): Map<string, string> {
  const out = new Map<string, string>()
  const statement =
    /import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\}\s*)?from\s+['"]([^'"]+)['"]/g
  for (const [, whole, names = '', source] of text.matchAll(statement)) {
    if (whole) out.set(whole, source!)
    for (const part of names.split(','))
      out.set(
        part
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)
          .at(-1)!,
        source!,
      )
  }
  return out
}

/** The names of the dependencies in the package.json files from `dir` up to the root. */
function dependencies(root: string, dir: string): Set<string> {
  const out = new Set<string>()
  for (let d = dir; inside(root, d) || d === root; d = dirname(d)) {
    const pkg = join(d, 'package.json')
    if (existsSync(pkg)) {
      const json = JSON.parse(readFileSync(pkg, 'utf8')) as Record<string, Record<string, string>>
      for (const key of ['dependencies', 'devDependencies', 'peerDependencies'])
        for (const name of Object.keys(json[key] ?? {})) out.add(name)
    }
    if (d === root) break
  }
  return out
}

const packageOf = (source: string) =>
  source
    .split('/')
    .slice(0, source.startsWith('@') ? 2 : 1)
    .join('/')

const EXTENSIONS = ['', '.ts', '.gts', '.js', '.gjs', '/index.ts', '/index.js']

/** Sorts one harness by its import in the test file. */
function sortHarness(
  root: string,
  file: string,
  name: string,
  from: string | undefined,
  deps: Set<string>,
  defined: boolean,
): Harness {
  if (from === undefined)
    return defined
      ? { name, kind: 'custom', from: relative(root, file).split(sep).join('/') }
      : { name, kind: 'suggested', from: '' }
  if (from.startsWith('.')) {
    const hit = EXTENSIONS.map(e => resolve(dirname(file), from + e)).find(
      p => inside(root, p) && existsSync(p),
    )
    return hit
      ? { name, kind: 'custom', from: relative(root, hit).split(sep).join('/') }
      : { name, kind: 'suggested', from }
  }
  return { name, kind: deps.has(packageOf(from)) ? 'shipped' : 'custom', from }
}

/**
 * The harnesses that `source` drives, in the order of their names: each `<Name>Harness` in the
 * code, sorted by the imports of the test file and of the code.
 */
export function harnessesOf(repo: string, path: string, source: string): Harness[] {
  const root = existsSync(repo) ? realpathSync(repo) : repo
  const file = existsSync(path) ? realpathSync(path) : path
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const imports = new Map([...importsOf(text), ...importsOf(source)])
  const deps = dependencies(root, dirname(file))
  const names = [...new Set(source.match(/\b[A-Z]\w*Harness\b/g) ?? [])].sort()
  return names.map(name =>
    sortHarness(
      root,
      file,
      name,
      imports.get(name),
      deps,
      new RegExp(`class\\s+${name}\\b`).test(text),
    ),
  )
}
