// The record of the bundle in `published.tree` of tree.json, and the change list of a publish. The
// record keeps one digest for each page, one for the root files and the names of the assets, so
// `publish tree` can tell which files changed since the last publish and which files to remove.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { UsageError } from '../core/command'
import { CLAUDE_URL, emptyTree, TREE_KEY, type Published } from '../tree/core'
import { buildTree, readRepo, readTree } from '../tree/tree'
import { sha256 } from './assets'
import {
  BUNDLE_DIR,
  BUNDLE_MARK,
  listFiles,
  planBundle,
  planSize,
  writePlan,
  type Plan,
} from './bundle'
import { ASSET_OWNER, ownerOf, ROOT_OWNER, type ViewerData } from './data'

export interface Digest {
  /** The digest of the files of each page, kind index and of the overview (`tree`), by key. */
  pages: Record<string, string>
  /** The digest of the root files. */
  root: string
  /** The names of the files in `assets/`. */
  assets: string[]
  /** The digest of all the files. */
  hash: string
}

/** The digest of a list of files: one `<path> <sha256>` line for each, in the order of the paths. */
const digest = (files: [string, string | Buffer][]): string =>
  sha256(
    files
      .map(([as, data]) => `${as} ${sha256(data)}`)
      .sort()
      .join('\n'),
  )

type Bytes = string | Buffer

/** The files of each owner: a page, the assets or the root. */
function byOwner(files: Map<string, Bytes>, data: ViewerData): Map<string, [string, Bytes][]> {
  const owner = ownerOf(data)
  const parts = new Map<string, [string, Bytes][]>()
  for (const [as, bytes] of files) {
    const part = parts.get(owner(as))
    if (part) part.push([as, bytes])
    else parts.set(owner(as), [[as, bytes]])
  }
  return parts
}

/** The digest of each part of a bundle. */
export function digestOf(files: Map<string, string | Buffer>, data: ViewerData): Digest {
  const parts = byOwner(files, data)
  const keys = [...parts.keys()].filter(o => o !== ASSET_OWNER && o !== ROOT_OWNER).sort()
  return {
    pages: Object.fromEntries(keys.map(o => [o, digest(parts.get(o)!)])),
    root: digest(parts.get(ROOT_OWNER) ?? []),
    assets: (parts.get(ASSET_OWNER) ?? []).map(([as]) => as.slice('assets/'.length)).sort(),
    hash: digest([...files]),
  }
}

export interface BundleFile {
  /** The path of the file in the artifact. */
  as: string
  /** The absolute path of the file on the disk. */
  path: string
  /** True when the file is new or changed since the last publish that tree.json records. */
  changed: boolean
}

export interface BundleResult {
  key: typeof TREE_KEY
  /** The absolute path of the folder of the bundle. */
  dir: string
  pages: number
  /** The size of the files, in bytes. */
  size: number
  mode: string
  /**
   * True when the record has no digest of each page: an old record of the knowledge base page
   * alone, or no record. Publish with the mode `replace`, so no old file stays.
   */
  replace: boolean
  /** The root files first, then the other files in the order of their path. */
  files: BundleFile[]
  /** The files of the last publish that the bundle no longer has. */
  remove: string[]
  warnings: string[]
}

const FIRST = ['index.html', 'index.md', 'llms.txt', 'tree.json']

const rank = (as: string) => (FIRST.includes(as) ? FIRST.indexOf(as) : FIRST.length)

/** The root files first, then the other files in the order of their path. */
function byPath(a: string, b: string): number {
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  return a < b ? -1 : 1
}

/** The old data of the folder, when the folder has a bundle. */
function oldData(dir: string): ViewerData | undefined {
  const viewer = join(dir, 'index.html')
  const json = join(dir, 'tree.json')
  if (!existsSync(viewer) || !existsSync(json)) return undefined
  if (!readFileSync(viewer, 'utf8').includes(BUNDLE_MARK)) return undefined
  try {
    return JSON.parse(readFileSync(json, 'utf8')) as ViewerData
  } catch {
    return undefined
  }
}

/** The folder of the bundle before this publish. */
interface OldBundle {
  data?: ViewerData
  files: string[]
  /** The path of a page in the bundle, from its key. */
  guess?: (key: string) => string | undefined
}

/** A record that has a digest for each page. */
type Recorded = Published & { pages: Record<string, string> }

/** The files of the plan that are new or changed since the record. */
function changedFiles(plan: Plan, record: Recorded, now: Digest): Set<string> {
  const owner = ownerOf(plan.data)
  const assets = new Set(record.assets ?? [])
  const isChanged = (as: string) => {
    const o = owner(as)
    if (o === ASSET_OWNER) return !assets.has(as.slice('assets/'.length))
    if (o === ROOT_OWNER) return record.root !== now.root
    return record.pages[o] !== now.pages[o]
  }
  return new Set([...plan.files.keys()].filter(isChanged))
}

/**
 * The page file and the Markdown of each page of the record that the old folder does not have, such
 * as in a new clone, at the path that its key gives.
 */
function lostPages(record: Recorded, old: OldBundle, now: Digest): string[] {
  const owner = old.data ? ownerOf(old.data) : undefined
  const shown = new Set(old.files.map(as => owner?.(as)))
  return Object.keys(record.pages)
    .filter(key => !(key in now.pages) && !shown.has(key))
    .map(key => old.guess?.(key))
    .filter(at => at !== undefined)
    .flatMap(at => ['index.html', 'index.md'].map(f => posix.join(posix.dirname(at), f)))
}

/** The change list of a plan against the record of the last publish. */
export function changesOf(
  plan: Plan,
  record: Published | undefined,
  old: { data?: ViewerData; files: string[]; guess?: (key: string) => string | undefined },
): { changed: Set<string>; remove: string[]; replace: boolean } {
  const { pages } = record ?? {}
  if (!pages) return { changed: new Set(plan.files.keys()), remove: [], replace: true }
  const last: Recorded = { ...record!, pages }
  const now = digestOf(plan.files, plan.data)
  // The files to remove: each asset of the record and each file of the old folder that the bundle
  // does not have. A path that the artifact does not hold does no harm in the remove list.
  const gone = [...(last.assets ?? []).map(name => `assets/${name}`), ...old.files].filter(
    as => !plan.files.has(as),
  )
  const remove = new Set([...gone, ...lostPages(last, old, now)])
  return {
    changed: changedFiles(plan, last, now),
    remove: [...remove].sort(byPath),
    replace: false,
  }
}

/** The path of a page in the bundle, from its key: the folder of its kind, then its own folder. */
function pagePath(repo: ReturnType<typeof readRepo>, key: string): string | undefined {
  const [kind, folder] = key.split('/')
  const dir = repo.config.docs[kind as keyof typeof repo.config.docs]
  if (!dir || !folder) return undefined
  const rel = posix.relative(repo.dir, dir.split('\\').join('/'))
  return posix.join(rel, folder === 'index' ? '' : folder, 'index.html')
}

/**
 * Writes the bundle of the knowledge base, and tells which files changed since the last publish
 * that tree.json records, and which files to remove.
 */
export function writeBundle(
  root: string,
  opts: { assets?: 'cdn' | 'files'; out?: string } = {},
): BundleResult {
  const plan = planBundle(root, opts)
  const repo = readRepo(root)
  const record = readTree(root, repo.dir).published[TREE_KEY]
  const data = oldData(plan.dir)
  const guess = (key: string) => pagePath(repo, key)
  const old = { data, files: data ? listFiles(plan.dir) : [], guess }
  const { changed, remove, replace } = changesOf(plan, record, old)
  writePlan(root, plan)
  const files = [...plan.files.keys()].sort(byPath).map(as => ({
    as,
    path: join(plan.dir, ...as.split('/')),
    changed: changed.has(as),
  }))
  const pages = plan.data.groups.reduce(
    (n, g) => n + g.projects.reduce((m, p) => m + p.docs.length, 0),
    0,
  )
  return {
    key: TREE_KEY,
    dir: plan.dir,
    pages,
    size: planSize(plan),
    mode: plan.mode,
    replace,
    files,
    remove,
    warnings: plan.warnings,
  }
}

/**
 * Writes the record of the bundle in the default folder into `published.tree` of tree.json: the
 * link, the digest of each page, the asset names, the CLI version and the mode. Then it builds the
 * tree again. Returns the number of pages and of assets.
 *
 * @throws UsageError when the URL is not a claude.ai link, or when the folder has no bundle.
 */
export function recordBundle(root: string, url: string): { pages: number; assets: number } {
  if (!CLAUDE_URL.test(url))
    throw new UsageError(`--url "${url}" must be an https://claude.ai/ URL`)
  const repo = readRepo(root)
  const dir = join(root, BUNDLE_DIR)
  const data = oldData(dir)
  if (!data)
    throw new UsageError(`${BUNDLE_DIR} has no bundle: run \`skillsaw publish tree\` first`)
  const files = new Map<string, Buffer>(
    listFiles(dir)
      .filter(as => as !== '.gitignore')
      .map(as => [as, readFileSync(join(dir, ...as.split('/')))]),
  )
  const d = digestOf(files, data)
  const { cli, mode } = data
  const { hash, pages, assets, root: rootDigest } = d
  writeRecord(root, repo.dir, { url, hash, pages, assets, root: rootDigest, cli, mode })
  buildTree(root)
  const count = Object.keys(pages).filter(k => k !== TREE_KEY && !k.endsWith('/index')).length
  return { pages: count, assets: assets.length }
}

/** Writes the record into `published.tree` of tree.json. The other keys stay as they are. */
function writeRecord(root: string, dir: string, record: Published): void {
  const json = join(root, dir, 'tree.json')
  readTree(root, dir)
  const raw = (existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : emptyTree()) as Record<
    string,
    unknown
  >
  raw.published = { ...(raw.published as object | undefined), [TREE_KEY]: record }
  writeFileSync(json, JSON.stringify(raw, null, 2) + '\n')
}

/**
 * True when the bundle now differs from the record: a page, an asset or a root file changed. A
 * page that is not built makes the bundle stale too: `publish tree` tells what to build.
 */
export function bundleStale(root: string): boolean {
  const repo = readRepo(root)
  const record = readTree(root, repo.dir).published[TREE_KEY]
  if (!record?.pages) return true
  const mode = record.mode === 'files' ? 'files' : 'cdn'
  let plan: Plan
  try {
    plan = planBundle(root, { assets: mode })
  } catch (e) {
    if (e instanceof UsageError) return true
    throw e
  }
  return digestOf(plan.files, plan.data).hash !== record.hash
}
