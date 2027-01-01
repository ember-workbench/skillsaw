// The review guides that match a file. This is the one copy of the rule of
// skills/review-guide/reference/guide-format.md: the chain of the four folders, the globs of
// `paths`, the nearest folder that wins by name, `paths: []`, and the nested REVIEW.md.
// `hints` and `polish guides --areas` use it.
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { assetDir } from '../core/paths'
import { cached } from '../quality/measure-lint'
import { foldersAbove } from '../quality/sources'
import { reviewGuides } from './nested'

/** Where a guide comes from. `plugin`: it ships with skillsaw. */
export const GUIDE_LEVELS = ['repo', 'user', 'plugin'] as const
export type GuideLevel = (typeof GUIDE_LEVELS)[number]

/** One review guide: a file of the chain, or a nested `REVIEW.md`. */
export interface Guide {
  name: string
  level: GuideLevel
  /** The path for a person: from the repo root, from `~`, or absolute for the plugin. */
  path: string
  /** The path to read the file. */
  file: string
  /** The globs from the repo root. An empty list: the guide is off. */
  paths: string[]
  /** An npm package. The guide matches a file only when its nearest `package.json` names it. */
  needs?: string
}

/** The folders outside the repo that can have guides. Absent: that level has no guide. */
export interface GuideHomes {
  /** The home folder of the user. */
  home?: string
  /** The folder with the guides that ship with skillsaw (`pluginHome`). */
  plugin?: string
}

/**
 * The folder with the guides that ship with skillsaw. It is always the copy of this package, and not
 * the folder of the plugin: the hook and the shell of an agent then give the same guides.
 */
export const pluginHome = assetDir

/** A guide with the files that it matches. */
export interface GuideMatch {
  guide: Guide
  files: string[]
}

const FOLDER = 'review-guides'
const SPECIAL = /[.+^${}()|\\]/

/** One `[…]` class of a glob as regex source and its length, or null when it does not close. */
function charClass(glob: string, at: number): { source: string; length: number } | null {
  const negated = glob[at + 1] === '!' || glob[at + 1] === '^'
  const first = at + (negated ? 2 : 1)
  // A `]` that is the first character of the class is a literal.
  const close = glob.indexOf(']', first + 1)
  if (close < 0) return null
  const body = glob.slice(first, close).replace(/[\\\]^]/g, '\\$&')
  return { source: `(?!/)[${negated ? '^' : ''}${body}]`, length: close - at + 1 }
}

/** The regex source of a glob, with the rules of a `:(glob)` pathspec of git. */
function globSource(glob: string): string {
  let out = ''
  let i = 0
  while (i < glob.length) {
    const c = glob[i]!
    const atStart = i === 0 || glob[i - 1] === '/'
    const cls = c === '[' ? charClass(glob, i) : null
    if (c === '*' && glob[i + 1] === '*' && atStart && glob[i + 2] === '/') {
      out += '(?:.*/)?' // `**/`: each number of folders, also zero
      i += 3
    } else if (c === '*' && glob[i + 1] === '*' && atStart && i + 2 === glob.length) {
      out += '.*' // `**` at the end: all that is below
      i += 2
    } else if (c === '*') {
      out += '[^/]*'
      while (glob[i] === '*') i++
    } else if (c === '?') {
      out += '[^/]'
      i++
    } else if (cls) {
      out += cls.source
      i += cls.length
    } else if (c === '\\' && i + 1 < glob.length) {
      const escaped = glob[i + 1]!
      out += SPECIAL.test(escaped) || '*?[]'.includes(escaped) ? `\\${escaped}` : escaped
      i += 2
    } else {
      out += SPECIAL.test(c) || c === ']' ? `\\${c}` : c
      i++
    }
  }
  return out
}

/**
 * True when the glob of a guide matches the file. The rules are those of a `:(glob)` pathspec of
 * git: `*` and `?` stay in one folder, `**` between two `/` matches each number of folders, a
 * brace list is plain text, and the path of a folder matches each file below it.
 */
export function globMatch(glob: string, file: string): boolean {
  if (!glob) return false
  if (file === glob || file.startsWith(glob.endsWith('/') ? glob : `${glob}/`)) return true
  try {
    return new RegExp(`^${globSource(glob)}$`, 's').test(file)
  } catch {
    return false
  }
}

const unquote = (v: string) => v.trim().replace(/^(['"])(.*)\1$/, '$2')

/** The `name`, the `needs` and the `paths` of the frontmatter. null: the file has no frontmatter. */
function frontmatter(text: string): (Pick<Guide, 'paths' | 'needs'> & { name?: string }) | null {
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1]
  if (block === undefined) return null
  const meta: { name?: string; needs?: string } = {}
  const paths: string[] = []
  let inPaths = false
  for (const line of block.split(/\r?\n/)) {
    const key = /^([\w-]+):(.*)$/.exec(line)
    const item = /^\s*-\s+(.+)$/.exec(line)
    if (key) {
      inPaths = key[1] === 'paths'
      const value = unquote(key[2]!)
      const field = (['name', 'needs'] as const).find(f => f === key[1])
      if (field && value) meta[field] = value
      const inline = inPaths ? /^\s*\[(.*)\]\s*$/.exec(key[2]!) : null
      if (inline) paths.push(...inline[1]!.split(',').map(unquote).filter(Boolean))
    } else if (inPaths && item) paths.push(unquote(item[1]!))
  }
  return { ...meta, paths }
}

const read = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/** The guides of one folder of the chain, by file name. A folder that is absent has none. */
function guidesOf(dir: string, level: GuideLevel, shown: string): Guide[] {
  let names: string[]
  try {
    names = readdirSync(dir).sort()
  } catch {
    return []
  }
  return names
    .filter(n => n.endsWith('.md'))
    .flatMap(n => {
      const meta = frontmatter(read(join(dir, n)) ?? '')
      if (!meta) return []
      const name = n.slice(0, -'.md'.length)
      return [{ name, ...meta, level, path: `${shown}/${n}`, file: join(dir, n) }]
    })
}

/**
 * The guides of the chain, by name: for each name, the guide of the nearest folder. A guide
 * with no glob is in the list, because it switches a guide of a later folder off.
 */
export function listGuides(root: string, homes: GuideHomes = {}): Guide[] {
  const chain: Guide[] = [
    ...guidesOf(join(root, '.claude', FOLDER), 'repo', `.claude/${FOLDER}`),
    ...guidesOf(join(root, '.agents', FOLDER), 'repo', `.agents/${FOLDER}`),
    ...(homes.home
      ? guidesOf(join(homes.home, '.claude', FOLDER), 'user', `~/.claude/${FOLDER}`)
      : []),
    ...(homes.plugin
      ? guidesOf(join(homes.plugin, FOLDER), 'plugin', join(homes.plugin, FOLDER))
      : []),
  ]
  const byName = new Map<string, Guide>()
  for (const g of chain) if (!byName.has(g.name)) byName.set(g.name, g)
  return [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
}

/** A nested `REVIEW.md` as a guide: its name is the path of its folder. */
function nestedGuide(root: string, path: string): Guide {
  const dir = posix.dirname(path)
  const name = dir
    .split('/')
    .map(part => part.replace(/[^\w.-]/g, '-'))
    .join('/')
  return { name, level: 'repo', path, file: join(root, path), paths: [`${dir}/**`] }
}

/** The npm packages that the `package.json` of a folder names. null: the folder has no such file. */
function packagesOf(dir: string): Set<string> | null {
  const text = read(join(dir, 'package.json'))
  if (text === null) return null
  try {
    const { dependencies, devDependencies, peerDependencies } = JSON.parse(text)
    return new Set(Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies }))
  } catch {
    return new Set()
  }
}

/** A test for `needs`: true when the nearest `package.json` of a file names the npm package. */
function packageTest(root: string): (file: string, name: string) => boolean {
  const packages = cached(dir => packagesOf(join(root, dir)))
  return (file, name) => {
    const nearest = foldersAbove(file).find(dir => packages(dir) !== null)
    return nearest !== undefined && packages(nearest)!.has(name)
  }
}

/**
 * The guides that match one file or more, each with its matched files: the guides of the chain
 * by name, then each nested `REVIEW.md`. The files are paths from the repo root, with `/`.
 */
export function guidesFor(root: string, files: string[], homes: GuideHomes = {}): GuideMatch[] {
  const chain = listGuides(root, homes)
  const hasPackage = packageTest(root)
  const taken = new Set(chain.map(g => g.name))
  const nested = reviewGuides(root, files)
    .filter(path => path.includes('/')) // the REVIEW.md of the root is not a review guide
    .map(path => nestedGuide(root, path))
    .filter(g => !taken.has(g.name))
  return [...chain, ...nested]
    .map(guide => ({
      guide,
      files: files.filter(
        f =>
          guide.paths.some(glob => globMatch(glob, f)) &&
          (!guide.needs || hasPackage(f, guide.needs)),
      ),
    }))
    .filter(m => m.files.length > 0)
}

/** The `##` headings of a guide text, each with the severity that it ends with. */
export function sections(text: string): string[] {
  const out: string[] = []
  let fenced = false
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    else if (!fenced && line.startsWith('## ')) out.push(line.slice(3).trim())
  }
  return out
}

/** The section headings of a guide file. A file that is not readable has none. */
export const guideSections = (guide: Guide): string[] => sections(read(guide.file) ?? '')
