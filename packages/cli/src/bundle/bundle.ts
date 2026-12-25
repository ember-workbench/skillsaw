// The bundle of the knowledge base: one artifact for each page of the knowledge base. `publish tree`
// writes it to .skillsaw/publish/tree/ (or --out):
//   index.html             the viewer: the tree, the crumbs, the search and the frames of the pages
//   tree.json              the data of the viewer: groups, projects, pages, sections and links
//   index.md, llms.txt     the Markdown map, for an agent
//   overview.html          the knowledge base page, which the viewer shows as its overview
//   <kind>/<folder>/       each page at its path under the docs folder, with index.md, items/<id>.md
//                          and the files of the page folder that the page uses
//   <kind>/index.html      each kind index
//   assets/                each style and script one time, named by its hash (or jsDelivr links)
// A page in the bundle has no crumbs block: the viewer gives the tree and the links. The pages in
// the repo do not change.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { escapeHtml } from '../core/html'
import { KINDS, type Kind } from '../core/kinds'
import { assetDir } from '../core/paths'
import { buildText, inlineJson } from '../core/runtime'
import { PUBLISH_DIR } from '../publish/publish'
import { pageLink } from '../share/links'
import { maintenanceReports, techTree, TREE_KEY, type Page, type TreeNode } from '../tree/core'
import {
  kbPath,
  MAINTENANCE,
  overviewText,
  readRepo,
  readTree,
  treeGroups,
  viewerLadders,
  type Repo,
} from '../tree/tree'
import { Assets, cliVersion, type AssetMode } from './assets'
import { docsOf, type ViewerData, type ViewerDoc, type ViewerIndex } from './data'
import { mapText } from './map'
import {
  addOwnFiles,
  addPage,
  bundlePath,
  externalize,
  OVERVIEW,
  readSource,
  type Site,
  type SourcePage,
} from './pages'
import { precheck } from './precheck'

export { OVERVIEW } from './pages'

type Tree = ReturnType<typeof readTree>
type TreeGroup = ReturnType<typeof treeGroups>[number]

/** The mark of a bundle viewer: `tree publish-record tree` reads only a folder that has it. */
export const BUNDLE_MARK = '<meta name="skillsaw:bundle" content="1">'
export const BUNDLE_DIR = `${PUBLISH_DIR}/tree`

const HTTP = /^https?:\/\//
const DATE = /^\d{4}-\d{2}-\d{2}$/

export interface BundleOptions {
  /** Where the runtime comes from. Default: `bundle.assets` of tree.json, else `cdn`. */
  assets?: AssetMode
  /** The folder to write, relative to the root or absolute. Default: .skillsaw/publish/tree. */
  out?: string
}

export interface Plan {
  /** The absolute path of the folder of the bundle. */
  dir: string
  mode: AssetMode
  cli: string
  /** Each file of the bundle by its path in the bundle, in the order of the build. */
  files: Map<string, string | Buffer>
  data: ViewerData
  warnings: string[]
}

/** The date of the last change of a page, else its date. */
const lastDate = (p: Page) =>
  p.changes
    .map(c => c.date)
    .filter(d => DATE.test(d))
    .sort()
    .at(-1) ?? p.date

/** One bundle that is in the works: its pages, and what the viewer needs. */
interface Build extends Site {
  tree: Tree
  exclude: Set<string>
  files: Map<string, string | Buffer>
  /** `tracker.pagesUrl` with no slash at its end, or ''. */
  base: string
}

/** The public link of the repo root, or '' when the config has no http(s) link. */
function publicBase({ config }: Site['repo']): string {
  const pagesUrl = (config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  return typeof pagesUrl === 'string' && HTTP.test(pagesUrl) ? pagesUrl.replace(/\/+$/, '') : ''
}

function startBuild(root: string, repo: Site['repo'], tree: Tree, mode: AssetMode): Build {
  const exclude = new Set(tree.bundle?.exclude ?? [])
  const files = new Map<string, string | Buffer>()
  const put = (as: string, data: string | Buffer) => void files.set(as, data)
  const base = publicBase(repo)
  return {
    root,
    repo,
    tree,
    exclude,
    files,
    put,
    base,
    assets: new Assets(mode, cliVersion(), put),
    byPath: new Map([...repo.files].map(([k, p]) => [p, k])),
    out: new Map(
      [...exclude]
        .filter(k => repo.files.has(k))
        .map(k => [k, base ? `${base}/${repo.files.get(k)}` : undefined]),
    ),
  }
}

/** The pages of the repo that go into the bundle. */
const shownPages = ({ repo, exclude }: Build): Page[] => repo.pages.filter(p => !exclude.has(p.key))

/** Adds a page and the pages under it, in the order of the tree. */
function addDocs(b: Build, n: TreeNode, depth: number): ViewerDoc[] {
  const doc = addDoc(b, n.page, depth)
  return [doc, ...n.children.flatMap(c => addDocs(b, c, depth + 1))]
}

/** Adds one page with its files, and gives its data for the viewer. */
function addDoc(b: Build, p: Page, depth: number): ViewerDoc {
  const from = b.repo.files.get(p.key)!
  const link = pageLink(p.key)
  const source: SourcePage = { key: p.key, from, html: readSource(b.root, p.key, from), link }
  const { md, sections } = addPage(b, source)
  addOwnFiles(b, source)
  return {
    key: p.key,
    kind: p.kind,
    label: KINDS[p.kind as Kind]?.label ?? p.kind,
    title: p.title,
    status: p.status,
    date: lastDate(p),
    lead: p.summary,
    path: bundlePath(b.repo, from),
    ...(md ? { md } : {}),
    link,
    depth,
    sections,
  }
}

type Ladders = ReturnType<typeof viewerLadders>

/** Adds the pages of each group, and gives the groups of the viewer. */
function addGroups(b: Build, groups: TreeGroup[], ladders: Ladders): ViewerData['groups'] {
  // A report page of the Maintenance group names its ladder, so the viewer puts it next to its
  // pull request.
  const ladderOf = maintenanceReports(shownPages(b), b.tree)
  const project = (n: TreeNode, maintenance: boolean) => {
    const prs = ladders.project(n)
    const ladder = maintenance ? ladderOf.get(n.key) : undefined
    return {
      key: n.key,
      title: n.page.title,
      pane: `p-${n.key.replace(/[^A-Za-z0-9-]+/g, '-')}`,
      docs: addDocs(b, n, 0),
      ...(prs.length ? { prs } : {}),
      ...(ladder ? { ladder } : {}),
    }
  }
  return groups.map(g => ({
    id: g.id,
    title: g.title,
    projects: g.nodes.map(n => project(n, g.id === MAINTENANCE.id)),
  }))
}

/** Adds each kind index of the repo. */
function addIndexes(b: Build): ViewerIndex[] {
  return (Object.keys(KINDS) as Kind[]).flatMap(kind => {
    const key = `${kind}/index`
    const from = b.repo.files.get(key)
    if (!from) return []
    const link = pageLink(key)
    const { md } = addPage(b, { key, from, html: readSource(b.root, key, from), link })
    const path = bundlePath(b.repo, from)
    return [{ key, kind, title: KINDS[kind].title, path, ...(md ? { md } : {}), link }]
  })
}

/** The Maintenance pane of the viewer: the pull requests with no plan. */
function maintenanceOf(groups: TreeGroup[], ladders: Ladders): Pick<ViewerData, 'maintenance'> {
  const prs = ladders.maintenance
  if (!prs.length && !groups.some(g => g.id === MAINTENANCE.id)) return {}
  const { title, pane: project, id: pane } = MAINTENANCE
  return { maintenance: { title, project, pane, prs } }
}

/** The links to the bundle: the claude.ai link of the last publish, and the public link. */
function linksOf({ tree, base, repo }: Build): Pick<ViewerData, 'team' | 'public' | 'publicBase'> {
  const team = tree.published[TREE_KEY]?.url
  return {
    ...(team && HTTP.test(team) ? { team } : {}),
    ...(base ? { public: `${base}/${kbPath(repo.dir)}`, publicBase: base } : {}),
  }
}

/** Adds each page, each kind index and the overview, and gives the data of the viewer. */
function addPages(b: Build): ViewerData {
  const { repo, tree, exclude, assets } = b
  const groups = treeGroups(repo, tree, exclude)
  // The pull requests of the polish ladders: each opens the report of its last round.
  const ladders = viewerLadders(repo, tree, exclude)
  const viewerGroups = addGroups(b, groups, ladders)
  const indexes = addIndexes(b)
  // The knowledge base page as the overview.
  const html = overviewText(repo, tree, exclude)
  addPage(b, { key: TREE_KEY, from: kbPath(repo.dir), html, link: '' })
  return {
    title: tree.title,
    owner: tree.owner,
    lead: `${repo.pages.length - b.out.size} pages in ${groups.filter(g => g.nodes.length).length} groups.`,
    ...(tree.up ? { up: tree.up } : {}),
    cli: assets.cli,
    mode: assets.mode,
    ...linksOf(b),
    overview: OVERVIEW,
    groups: viewerGroups,
    ...maintenanceOf(groups, ladders),
    ...(techTree(shownPages(b)).tiers.length ? { techTree: true as const } : {}),
    indexes,
  }
}

/** The page of the viewer, with its data in it. */
function viewerHtml(root: string, data: ViewerData): string {
  const asset = (kind: string, name: string) => readFileSync(assetDir(kind, name), 'utf8')
  const example = docsOf(data).find(d => d.md)?.md ?? 'adr/0001-slug/index.md'
  const viewer = asset('tree', 'viewer.html')
    .replace('__MARK__', () => BUNDLE_MARK)
    .replaceAll('__TITLE__', () => escapeHtml(data.title))
    .replace('__DATA__', () => inlineJson(data))
    .replace('__EXAMPLE__', () => escapeHtml(example))
  return buildText(viewer, {
    root,
    markdown: false,
    css: [asset('tree', 'viewer.css')],
    js: [asset('tree', 'viewer.js'), asset('runtime', 'share.js')],
  })
}

/**
 * The full link of a page link. The map links to the place of the bundle (DEC-8): the files bundle
 * is for the public site, where a reader cannot open the team link, and the CDN bundle is for
 * claude.ai.
 */
function placeLink(data: ViewerData): (link: string) => string {
  const [first, second] =
    data.mode === 'files' ? [data.public, data.team] : [data.team, data.public]
  const home = first ?? second ?? 'index.html'
  return link => `${home}#${link}`
}

/** The bundle in memory. It writes nothing. */
export function planBundle(root: string, opts: BundleOptions = {}): Plan {
  const repo = readRepo(root)
  if (!repo.pages.length)
    throw new UsageError('the repo has no pages: the bundle needs one or more')
  const tree = readTree(root, repo.dir)
  const mode = opts.assets ?? tree.bundle?.assets ?? 'cdn'
  const b = startBuild(root, repo, tree, mode)
  const warnings = [...b.exclude]
    .filter(key => !repo.files.has(key))
    .map(key => `tree.json: bundle.exclude names ${key}, which is not a page`)
  const data = addPages(b)
  const viewer = externalize(b, viewerHtml(root, data), 'index.html', join(root, repo.dir))
  b.put('index.html', viewer)
  b.put('tree.json', JSON.stringify(data, null, 2) + '\n')
  const map = mapText(data, placeLink(data))
  b.put('index.md', map)
  b.put('llms.txt', map)
  warnings.push(...precheck(b.files))
  const { cli } = b.assets
  return { dir: outDir(repo, opts.out), mode, cli, files: b.files, data, warnings }
}

/** The path with each link followed. A part that is not there stays as it is. */
const realPath = (path: string): string =>
  existsSync(path) ? realpathSync.native(path) : join(realPath(dirname(path)), basename(path))

/** True when `path` is the folder `dir` or is in it. */
function isIn(dir: string, path: string): boolean {
  const [top] = relative(dir, path).split(sep)
  return top !== '..' && !isAbsolute(relative(dir, path))
}

/**
 * The folder of each page, and the folder of each kind. A kind folder that has the knowledge base
 * in it is left out: the other folders of the knowledge base are next to its pages.
 */
function pageFolders(repo: Repo): string[] {
  const kinds = Object.values(repo.config.docs).filter(dir => !isIn(dir, repo.dir))
  return [...kinds, ...repo.pages.map(p => posix.dirname(repo.files.get(p.key)!))]
}

/**
 * The folder of the bundle. `writePlan` removes all that is in it, so it cannot have the knowledge
 * base or a page in it, and it cannot be in a folder of pages: the sources of the pages are there.
 */
function outDir(repo: Repo, out: string | undefined): string {
  const { root } = repo
  if (!out) return join(root, BUNDLE_DIR)
  const dir = resolve(root, out)
  const real = realPath(dir)
  const has = (path: string) => isIn(real, realPath(join(root, path)))
  const folders = pageFolders(repo).filter(folder => existsSync(join(root, folder)))
  if (
    has(repo.dir) ||
    folders.some(folder => has(folder) || isIn(realPath(join(root, folder)), real))
  )
    throw new UsageError(
      `--out ${out} has the pages of the repo in it or is in a folder of pages, and the bundle replaces the full folder: give a different folder`,
    )
  return dir
}

/** Each file under a folder, as a path in the folder with forward slashes. */
export function listFiles(dir: string, at = ''): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const rel = at ? `${at}/${e.name}` : e.name
    return e.isDirectory() ? listFiles(join(dir, e.name), rel) : [rel]
  })
}

/** Writes the plan: the folder again, with no old file in it. */
export function writePlan(root: string, plan: Plan): void {
  const publishDir = join(root, PUBLISH_DIR)
  if (!relative(publishDir, plan.dir).startsWith('..')) {
    mkdirSync(publishDir, { recursive: true })
    writeFileSync(join(publishDir, '.gitignore'), '*\n')
  }
  rmSync(plan.dir, { recursive: true, force: true })
  for (const [as, data] of plan.files) {
    const path = join(plan.dir, ...as.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
}

/** The size of the files of the plan, in bytes. */
export const planSize = (plan: Plan): number =>
  [...plan.files.values()].reduce((n, d) => n + Buffer.byteLength(d), 0)

/** The path of the folder, relative to the root, with forward slashes. */
export const shown = (root: string, dir: string): string =>
  relative(resolve(root), dir).split(sep).join('/')

/** True when the file is there and is a file. */
export const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile()
