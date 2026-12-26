// The files of the knowledge base: `tree.json` (groups, places and published links, written by the
// agent), `index.html` (output only) and the breadcrumb block of each page and kind index.
// `updateIndex` calls `refreshTree`, so each `new` and `build` of a kind updates them.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { loadConfig, type Config } from '../core/config'
import { setCrumbs } from '../core/crumbs'
import { cardTitle, escapeHtml, parse, type Node } from '../core/html'
import { docRow } from '../core/index-page'
import { KINDS, type Kind } from '../core/kinds'
import { assetDir } from '../core/paths'
import { buildText, inlineJson } from '../core/runtime'
import { pageUrl } from '../core/tracker'
import { pageLink, withPart, type ShareData } from '../share/links'
import { factsOf } from './facts'
import { nextStep, stepsOf, type Step } from './steps'
import { LINKS_FILE, linksOf, linksText } from './links'
import {
  CLAUDE_URL,
  LINEAR_URL,
  dateOf,
  emptyTree,
  layout,
  MAINTENANCE,
  maintenanceReports,
  OLD_STATES,
  projectName,
  RANK,
  publishOrder,
  TREE_KEY,
  techTree,
  treeErrors,
  whatsNew,
  type Change,
  type FeedRow,
  type GroupNodes,
  type Ladder,
  type Page,
  type Rung,
  type TechNode,
  type TreeFile,
  type TreeNode,
  type WorkItem,
  splitParent,
} from './core'
import {
  ladderKey,
  ladderFacts,
  ladderFeed,
  ladderLabel,
  ladderTag,
  ladderTree,
  noPullRequest,
  rollText,
  rollUp,
  roundWords,
  rungLabel,
  type LadderBlock,
  type LadderNode,
  type PageRef,
  type ReviewPlace,
} from './ladders'

const TREE_FILE = 'tree.json'
/** The mark of a knowledge base page. The build never writes over an index.html with no mark. */
const MARK = '<meta name="skillsaw:tree" content="1">'
const HTTP = /^https?:\/\/[^\s"'<>]+$/
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const DATE = /^\d{4}-\d{2}-\d{2}$/

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const esc = (v: unknown) => escapeHtml(String(v ?? ''))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A repo path with forward slashes. */
const repoPath = (root: string, path: string) => relative(root, path).split('\\').join('/')

/** The pages of the repo and the files that the tree reads and writes. */
export interface Repo {
  root: string
  config: Config
  /** The folder of the knowledge base, relative to the root. */
  dir: string
  pages: Page[]
  /** The repo path of each page and kind index, by key. A kind index has the key `<kind>/index`. */
  files: Map<string, string>
  /** The parsed document of each page, by key. */
  docs: Map<string, Node>
}

export const kbPath = (dir: string) => posix.join(dir, 'index.html')

/** The changelog rows of a page, in the order of the page. */
function changesOf(doc: Node): Change[] {
  return (doc.byId('changelog')?.findAll('tr') ?? [])
    .map(tr => tr.findAll('td').map(td => flat(td.text())))
    .filter(c => c.length >= 3)
    .map(c => ({ date: c[0]!, author: c[1]!, change: c[2]! }))
}

/** The key of the page that a relative link in the page at `from` opens, or undefined. */
export function linkedKey(
  from: string,
  href: string,
  byPath: Map<string, string>,
): string | undefined {
  if (SCHEME.test(href) || href.startsWith('/')) return undefined
  const path = href.split('#')[0]!.split('?')[0]!
  if (!path) return undefined
  const to = posix.normalize(posix.join(posix.dirname(from), path))
  const page = to.endsWith('/') ? 'index.html' : '/index.html'
  return byPath.get(to.endsWith('.html') ? to : to + page)
}

/** The work item cards of a PRD, in the order of the page. */
function workItemsOf(doc: Node): WorkItem[] {
  return doc
    .findAll('article', 'work')
    .filter(a => /^WI-\d+$/.test(a.attrs.id ?? ''))
    .map(a => ({
      id: a.attrs.id!,
      title: cardTitle(a.findAll('h3')[0]).replace(/^WI-\d+\s*/, ''),
      issue: a.attrs['data-issue'] ?? '',
    }))
}

/** One `index.html` of a page folder, before the check that it is a skillsaw page. */
interface PageFile {
  key: string
  kind: Kind
  path: string
  doc: Node
}

/** Each page folder of a kind that has an `index.html`, by name. */
function pageFiles(root: string, kind: Kind, dir: string): PageFile[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(entry => ({ key: `${kind}/${entry.name}`, file: join(dir, entry.name, 'index.html') }))
    .filter(({ file }) => existsSync(file))
    .map(({ key, file }) => ({
      key,
      kind,
      path: repoPath(root, file),
      doc: parse(readFileSync(file, 'utf8')),
    }))
}

/** The index row of a page, or undefined for a file that is not a skillsaw page. */
function rowOf({ path, key, doc }: PageFile): ReturnType<typeof docRow> | undefined {
  try {
    return docRow(path, key, doc)
  } catch (e) {
    if (e instanceof UsageError) return undefined
    throw e
  }
}

/** The keys of the pages that the links of some cells open. */
const cellKeys = (cells: Node[], from: string, byPath: Map<string, string>): string[] =>
  cells
    .flatMap(dd => dd.findAll('a'))
    .map(a => linkedKey(from, a.attrs.href ?? '', byPath))
    .filter((k): k is string => !!k)

/** The page as the tree reads it, from its document and its index row. */
function pageOf(f: PageFile, row: ReturnType<typeof docRow>, byPath: Map<string, string>): Page {
  const { key, kind, path, doc } = f
  const cells = doc.findAll('dd').filter(dd => dd.attrs['data-meta'])
  const cellsOf = (name: string) => cells.filter(dd => dd.attrs['data-meta'] === name).slice(0, 1)
  const [made] = [...cellsOf('created'), ...cellsOf('date')]
  const date = flat(made?.text() ?? '')
  const cites = cells.filter(dd => dd.attrs['data-meta'] !== 'status')
  return {
    key,
    kind,
    title: row.title,
    status: row.status,
    state: row.state,
    owner: row.author,
    summary: row.summary,
    date: DATE.test(date) ? date : '',
    changes: changesOf(doc),
    cites: cellKeys(cites, path, byPath).filter(k => k !== key),
    ...(kind === 'idea' ? { needs: cellKeys(cellsOf('needs'), path, byPath) } : {}),
    replacedBy: cellsOf('status')[0]?.findAll('a')[0]?.attrs.href,
    project: projectOf(cells),
    facts: factsOf(kind, doc),
    ...(kind === 'prd' ? { workItems: workItemsOf(doc) } : {}),
  }
}

/** Reads each page of each kind. A file that is not a skillsaw page is left out. */
export function readRepo(root: string): Repo {
  const config = loadConfig(root)
  const files = new Map<string, string>()
  const read: PageFile[] = []
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const dir = join(root, config.docs[kind])
    if (!existsSync(dir)) continue
    const index = join(dir, 'index.html')
    if (existsSync(index)) files.set(`${kind}/index`, repoPath(root, index))
    read.push(...pageFiles(root, kind, dir))
  }
  const pages: Page[] = []
  const docs = new Map<string, Node>()
  const byPath = new Map(read.map(r => [r.path, r.key]))
  for (const file of read) {
    const row = rowOf(file)
    if (!row) continue
    files.set(file.key, file.path)
    docs.set(file.key, file.doc)
    pages.push(pageOf(file, row, byPath))
  }
  return { root, config, dir: config.tree, pages, files, docs }
}

/** The first http(s) link of the tracker project cell of a header, when there is one. */
function projectOf(cells: Node[]): Page['project'] {
  const dd = cells.find(
    c => c.attrs['data-meta'] === 'tracker' && c.attrs['data-tracker'] === 'project',
  )
  const a = dd?.findAll('a').find(x => HTTP.test(x.attrs.href ?? ''))
  return a ? { title: flat(a.text()) || a.attrs.href!, url: a.attrs.href! } : undefined
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isHealth = (v: unknown) =>
  Array.isArray(v) && v.length === 2 && v.every(x => x === null || typeof x === 'number')

/** True when each key of the object has a string. */
const hasStrings = (v: Record<string, unknown>, ...keys: string[]) =>
  keys.every(k => typeof v[k] === 'string')

const isList = (v: unknown, good: (x: unknown) => boolean) => Array.isArray(v) && v.every(good)

const isObjectOf = (v: unknown, good: (x: unknown) => boolean) =>
  isObject(v) && Object.values(v).every(good)

const goodRung = (r: unknown) =>
  isObject(r) &&
  Number.isInteger(r.round) &&
  hasStrings(r, 'date', 'author', 'url', 'head') &&
  isHealth(r.health) &&
  isObject(r.open) &&
  (r.findings === undefined || Array.isArray(r.findings))

const goodLadder = (l: unknown) =>
  isObject(l) &&
  hasStrings(l, 'title', 'branch') &&
  ['open', 'merged', 'closed'].includes(l.state as string) &&
  isList(l.rungs, goodRung)

const goodBundle = (b: unknown) =>
  isObject(b) &&
  [undefined, 'cdn', 'files'].includes(b.assets as string | undefined) &&
  (b.exclude === undefined || isList(b.exclude, k => typeof k === 'string'))

const goodLinear = (d: unknown) => isObject(d) && hasStrings(d, 'url', 'hash')

/** The rules of tree.json: what must be true, and what the error says when it is not. */
const TREE_RULES: [ok: (t: Record<string, unknown>) => boolean, why: string][] = [
  [t => hasStrings(t, 'title', 'owner'), 'title and owner must be strings'],
  [
    t => isList(t.groups, g => isObject(g) && hasStrings(g, 'id', 'title')),
    'groups must be a list of { id, title }',
  ],
  [t => isObjectOf(t.place, isObject), 'place must be an object of { group, parent, order }'],
  [t => isObjectOf(t.published, isObject), 'published must be an object of { url, hash }'],
  [
    t => t.linear === undefined || isObjectOf(t.linear, goodLinear),
    'linear must be an object of { url, hash }',
  ],
  [
    t => t.up === undefined || (isObject(t.up) && hasStrings(t.up, 'title', 'url')),
    'up must be { title, url }',
  ],
  [
    t => t.bundle === undefined || goodBundle(t.bundle),
    'bundle must be { assets: "cdn" | "files", exclude: [page keys] }',
  ],
  [
    t => t.artifacts === undefined || isObjectOf(t.artifacts, goodLadder),
    'artifacts must be an object of ladders { title, branch, state, rungs }; `polish ladder add` writes it',
  ],
]

/** Reads tree.json, or gives the empty tree when the file is absent. */
export function readTree(root: string, dir: string): TreeFile {
  const file = join(root, dir, TREE_FILE)
  if (!existsSync(file)) return emptyTree()
  const name = posix.join(dir, TREE_FILE)
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new UsageError(`${name} is not valid JSON: ${(e as Error).message}`)
  }
  if (!isObject(value)) throw new UsageError(`${name}: must be a JSON object`)
  const tree = { ...emptyTree(), ...value }
  const broken = TREE_RULES.find(([ok]) => !ok(tree))
  if (broken) throw new UsageError(`${name}: ${broken[1]}`)
  return tree
}

/** `tracker.pagesUrl` of the config, when it is an http(s) URL. */
function pagesUrlOf(config: Config): string | undefined {
  const pagesUrl = (config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  return typeof pagesUrl === 'string' && HTTP.test(pagesUrl) ? pagesUrl : undefined
}

/** What `polish ladder add` reads: the tree folder, the pages, tree.json and the pages URL. */
export function ladderContext(root: string): {
  dir: string
  pages: PageRef[]
  tree: TreeFile
  pagesUrl?: string
} {
  const repo = readRepo(root)
  const pagesUrl = pagesUrlOf(repo.config)
  return {
    dir: repo.dir,
    pages: repo.pages.map(p => ({
      key: p.key,
      path: repo.files.get(p.key)!,
      workItems: p.workItems ?? [],
    })),
    tree: readTree(root, repo.dir),
    ...(pagesUrl ? { pagesUrl } : {}),
  }
}

/**
 * Writes the ladders that `change` gives into `artifacts` of tree.json, in key order, then builds
 * the tree again. The other keys of tree.json stay as they are. Returns the repo paths of the files
 * that changed: tree.json, the knowledge base, and each page whose row of steps or frame changed.
 */
export function writeLadders(
  root: string,
  change: (ladders: Record<string, Ladder>) => Record<string, Ladder>,
): { json: string; kb?: string; pages: string[] } {
  const dir = loadConfig(root).tree
  const json = join(root, dir, TREE_FILE)
  const tree = readTree(root, dir)
  const raw = (existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : tree) as Record<
    string,
    unknown
  >
  const ladders = change({ ...(tree.artifacts ?? {}) })
  raw.artifacts = Object.fromEntries(Object.entries(ladders).sort(([a], [b]) => a.localeCompare(b)))
  mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(json, JSON.stringify(raw, null, 2) + '\n')
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  const before = [...readRepo(root).files.values()].map(path => [path, read(path)] as const)
  refreshTree(root)
  const kb = kbPath(dir)
  return {
    json: posix.join(dir, TREE_FILE),
    ...(existsSync(join(root, kb)) ? { kb } : {}),
    pages: before
      .filter(([path, text]) => path !== kb && read(path) !== text)
      .map(([path]) => path),
  }
}

// ---- links ----

/** A link for an http(s) or a relative URL. Any other URL shows as code text, so it cannot run. */
function link(href: string | undefined, label: string): string {
  if (!href) return esc(label)
  const isRelative = !SCHEME.test(href) && !href.startsWith('//')
  return isRelative || HTTP.test(href)
    ? `<a href="${esc(href)}">${esc(label)}</a>`
    : `${esc(label)} <code>${esc(href)}</code>`
}

/**
 * The URL of a page, of a kind index or of the knowledge base (`tree`), for a link in the file
 * `from`: the published claude.ai link, else a URL under `tracker.pagesUrl`, else a relative path.
 * Never the GitHub blob URL of `tracker url`: it shows the HTML source, not the page.
 */
export function hrefOf(
  repo: Repo,
  tree: TreeFile,
  key: string,
  from: string,
  local = false,
): string {
  const relative = () => posix.relative(posix.dirname(from), fileOf(repo, key)!)
  // The bundle of the knowledge base has each page in it: a relative link opens it in the viewer.
  return local ? relative() : (absHref(repo, tree, key) ?? relative())
}

/** The repo path of a page, of a kind index or of the knowledge base, or undefined. */
const fileOf = (repo: Repo, key: string): string | undefined =>
  key === TREE_KEY ? kbPath(repo.dir) : repo.files.get(key)

/** The URL of a page that opens from outside the repo: published, else under the pages URL. */
export function absHref(repo: Repo, tree: TreeFile, key: string): string | undefined {
  const published = tree.published[key]?.url
  if (published && HTTP.test(published)) return published
  const pagesUrl = pagesUrlOf(repo.config)
  return pagesUrl && pageUrl(repo.root, fileOf(repo, key)!, pagesUrl)
}

const groupAnchor = (id: string) =>
  id === MAINTENANCE.id ? MAINTENANCE.id : `group-${id || 'not-placed'}`

/** `tracker.pagesUrl` with no slash at its end, when it is an http(s) URL. */
const publicBase = (config: Config): string | undefined => pagesUrlOf(config)?.replace(/\/+$/, '')

/** The title of a page, of a kind index or of the knowledge base, else the key. */
function titleOf(repo: Repo, tree: TreeFile, key: string): string {
  if (key === TREE_KEY) return tree.title
  const kind = key.endsWith('/index') ? KINDS[key.slice(0, -'/index'.length) as Kind] : undefined
  return kind?.title ?? pageTitle(repo, key)
}

const pageTitle = (repo: Repo, key: string): string =>
  repo.pages.find(p => p.key === key)?.title ?? key

/**
 * The share links of a page, a kind index or the knowledge base: its URL under `tracker.pagesUrl`
 * (public). The Share button of the page reads them. The own claude.ai link of a page is not in
 * them: a publish must not change the page that it published. On claude.ai, the Share panel points
 * to Copy link of the claude.ai menu, and the knowledge base viewer gives its team link.
 */
export function shareData(repo: Repo, tree: TreeFile, key: string): ShareData {
  const base = publicBase(repo.config)
  const target = fileOf(repo, key)
  const links: ShareData['links'] =
    base && target ? [{ kind: 'public', url: pageUrl(repo.root, target, base) }] : []
  return { key, title: titleOf(repo, tree, key), ...(base ? { publicBase: base } : {}), links }
}

// ---- the breadcrumbs ----

const CRUMB_CSS =
  '.sk-crumbs{max-width:1180px;margin:0 auto;padding:12px max(16px,env(safe-area-inset-left,0px)) 0;font-size:13px;color:var(--muted)}' +
  '.sk-crumbs ol{display:flex;flex-wrap:wrap;gap:4px;list-style:none;margin:0;padding:0}' +
  '.sk-crumbs li+li::before{content:"\\203A";margin-right:4px;color:var(--muted)}' +
  '.sk-crumbs a{color:var(--accent);text-decoration:none}.sk-crumbs a:hover{text-decoration:underline}' +
  '.sk-crumbs [aria-current]{color:var(--muted)}'

/** The tree of the frame for one page: the runtime draws it as the side column (`nav.toc`). */
interface Nav {
  /** The key of this page, `tree` for the knowledge base, or `<kind>/index`. */
  here: string
  /** The knowledge base, relative to this page. */
  kb: string
  /** The knowledge base has a tech tree pane (`#tech-tree`). */
  techTree?: true
  groups: {
    title: string
    projects: {
      title: string
      href: string
      docs: {
        key: string
        label: string
        title: string
        href: string
        status?: string
        state?: string
      }[]
    }[]
  }[]
  /** An idea or a bug report: the steps of its process, which the runtime shows as a row. */
  steps?: { id: string; title: string; state: string; note: string; href?: string }[]
  /** The id of the step to do next, and the skill that does it. */
  next?: string
  nextSkill?: string
}

/** The ladders of the polish rounds: by page, and the ones with no parent. */
type Ladders = ReturnType<typeof ladderTree>

/** The link of the report of a rung (its `url`), or undefined when it has none. */
type RungLink = (url: string) => string | undefined

/** True when the `url` of a rung is the page key of a report page of the repo (`report=repo`). */
const isReport = (repo: Repo, url: string) =>
  repo.pages.some(p => p.key === url && p.kind === 'quality')

/**
 * The link of the report of a rung in a page of the repo: the link of its report page (`hrefOf`),
 * or its claude.ai URL.
 */
const rungLinkIn =
  (repo: Repo, tree: TreeFile, from: string, local = false): RungLink =>
  url =>
    isReport(repo, url) ? hrefOf(repo, tree, url, from, local) : HTTPS.test(url) ? url : undefined

/** The side tree entry of each ladder: it links the report of the last round. */
const ladderDocs = (nodes: LadderNode[], here: string, rung: RungLink) =>
  nodes.map(({ key, ladder }) => ({
    key,
    label: 'PR',
    title: ladderLabel(ladder),
    href: key === here ? '#' : (rung(ladder.rungs.at(-1)?.url ?? '') ?? '#'),
  }))

/** The pages of the Maintenance group, in tree order: the report pages of the ladders with no parent. */
const maintenanceDocs = (groups: GroupNodes[]) =>
  (groups.find(g => g.id === MAINTENANCE.id)?.nodes ?? []).flatMap(flatten)

/** The ladders of the pages of a project, in tree order. */
const projectLadders = (n: TreeNode, ladders: Ladders) =>
  flatten(n).flatMap(d => (ladders.byPage.get(d.key) ?? []).flatMap(b => b.ladders))

export { MAINTENANCE }

/** What the side tree of one page reads. */
interface NavInput {
  repo: Repo
  tree: TreeFile
  groups: GroupNodes[]
  /** The key of the page. */
  key: string
  /** The link of a page, in this page. */
  href: (key: string) => string
  /** The ladders, and the link of the report of a rung: only for the pages that list them. */
  polish?: { ladders: Ladders; rung: RungLink }
}

type NavGroup = Nav['groups'][number]
type NavDoc = NavGroup['projects'][number]['docs'][number]

/** The input of a page of the repo, with the links of the page. */
const navIn = (repo: Repo, tree: TreeFile, groups: GroupNodes[], key: string): NavInput => ({
  repo,
  tree,
  groups,
  key,
  href: k => hrefOf(repo, tree, k, fileOf(repo, key)!),
})

/** The entry of one page in the side tree. */
function navDoc({ page, key }: TreeNode, nav: NavInput): NavDoc {
  return {
    key,
    label: KINDS[page.kind as Kind]?.label ?? page.kind,
    title: page.title,
    // The own entry links to the page itself, so its publish does not change it again.
    href: key === nav.key ? '#' : nav.href(key),
    // The feature toolbar of base.js shows the status of each document of a project. A quality
    // report is not a document of a feature, so it gets none.
    ...(page.kind === 'quality' ? {} : { status: page.status, state: page.state }),
  }
}

/**
 * The entries of the pages that this page lists. Only the knowledge base lists the quality
 * reports. Another page lists only its own entry, so a new report changes no other page (DEC-4 of
 * the Kiln links PRD).
 */
const navDocs = (nodes: TreeNode[], nav: NavInput): NavDoc[] =>
  nodes
    .filter(d => nav.key === TREE_KEY || d.page.kind !== 'quality' || d.key === nav.key)
    .map(d => navDoc(d, nav))

/** The Maintenance group: each ladder with no parent, then its report pages. */
function maintenanceNav(nav: NavInput, anchor: string): NavGroup[] {
  const { repo, tree, groups, key, polish } = nav
  const reports = maintenanceDocs(groups)
  const ladderOf = maintenanceReports(repo.pages, tree)
  const nodes = polish?.ladders.maintenance ?? []
  const near = new Set(nodes.map(n => n.key))
  const docs = [
    ...nodes.flatMap(n => [
      ...ladderDocs([n], key, polish!.rung),
      ...navDocs(
        reports.filter(d => ladderOf.get(d.key) === n.key),
        nav,
      ),
    ]),
    ...navDocs(
      reports.filter(d => !near.has(ladderOf.get(d.key) ?? '')),
      nav,
    ),
  ]
  if (!docs.length) return []
  const project = { title: MAINTENANCE.pane, href: `${anchor}#${MAINTENANCE.id}`, docs }
  return [{ title: MAINTENANCE.title, projects: [project] }]
}

/**
 * The side tree of one page. With `polish`, each project lists its pull requests, and the
 * Maintenance group comes last. Only the knowledge base and the report of a round have them
 * (DEC-6): a new round then changes no other page. For the same reason, only the knowledge base
 * lists the quality reports; a report lists itself. A project or a group with no entry goes.
 */
function navData(nav: NavInput): Nav {
  const { repo, groups, key, polish } = nav
  const kb = nav.href(TREE_KEY)
  const onKb = key === TREE_KEY
  const anchor = onKb ? '' : kb
  const project = (n: TreeNode) => ({
    title: n.page.title,
    href: `${anchor}#${paneId(n.key)}`,
    docs: [
      ...navDocs(flatten(n), nav),
      ...(polish ? ladderDocs(projectLadders(n, polish.ladders), key, polish.rung) : []),
    ],
  })
  const plans = groups
    .filter(g => g.id !== MAINTENANCE.id)
    .map(g => ({ title: g.title, projects: g.nodes.map(project).filter(p => p.docs.length) }))
  return {
    here: key,
    kb: onKb ? '#' : kb,
    ...(techTree(repo.pages).tiers.length ? { techTree: true as const } : {}),
    groups: [...plans.filter(g => g.projects.length), ...maintenanceNav(nav, anchor)],
  }
}

/** The ladders of the polish rounds, which give the state of each pull request. */
const laddersOf = (tree: TreeFile) => Object.values(tree.artifacts ?? {})

/** The step row of an idea or a bug report, for its page data. Each other page gets nothing. */
function stepData(repo: Repo, tree: TreeFile, n: TreeNode, from: string): Partial<Nav> {
  const steps = stepsOf(n, laddersOf(tree), repo.pages)
  if (!steps.length) return {}
  const next = nextStep(steps)
  return {
    steps: steps.map(({ id, title, state, note, key }) => ({
      id,
      title,
      state,
      note,
      ...(key && key !== n.key ? { href: hrefOf(repo, tree, key, from) } : {}),
    })),
    ...(next ? { next: next.id, nextSkill: next.skill } : {}),
  }
}

function crumbBlock(items: string[], nav?: Nav, share?: ShareData): string {
  const data =
    (nav ? `<script type="application/json" class="sk-nav">${inlineJson(nav)}</script>` : '') +
    (share ? `<script type="application/json" class="sk-share">${inlineJson(share)}</script>` : '')
  return (
    '<!-- skillsaw:crumbs --><nav class="sk-crumbs" aria-label="Breadcrumb"><ol>' +
    items.map(i => `<li>${i}</li>`).join('') +
    `</ol></nav><style>${CRUMB_CSS}</style>${data}<!-- /skillsaw:crumbs -->`
  )
}

const here = (title: string) => `<span aria-current="page">${esc(title)}</span>`

/** Writes the file only when its text changes. Returns true when it wrote. */
function writeIfChanged(file: string, text: string): boolean {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false
  writeFileSync(file, text)
  return true
}

/** A page with the title of a page above it shows its kind, so a crumb never repeats. */
const crumbLabel = (n: TreeNode, up: TreeNode[]) =>
  up.some(a => a.page.title === n.page.title)
    ? (KINDS[n.page.kind as Kind]?.label ?? n.page.title)
    : n.page.title

/** The crumbs above the page at `from`: the page above the tree, and the knowledge base. */
function topCrumbs(repo: Repo, tree: TreeFile, from: string): string[] {
  return [
    ...(tree.up ? [link(tree.up.url, tree.up.title)] : []),
    // With a livery name, the wordmark of the top bar links the knowledge base, so no crumb does.
    ...(repo.config.livery.name
      ? []
      : [link(hrefOf(repo, tree, TREE_KEY, from), 'Knowledge base')]),
  ]
}

/** Writes the crumb block of the page or the kind index into its file. */
function writeCrumb(nav: NavInput, crumbs: string[], steps: Partial<Nav> = {}): void {
  const { repo, tree, key } = nav
  const from = fileOf(repo, key)!
  const file = join(repo.root, from)
  const block = crumbBlock(
    [...topCrumbs(repo, tree, from), ...crumbs],
    { ...navData(nav), ...steps },
    shareData(repo, tree, key),
  )
  writeIfChanged(file, setCrumbs(readFileSync(file, 'utf8'), block))
}

function writeCrumbs(repo: Repo, tree: TreeFile, groups: GroupNodes[]): void {
  const walk = (g: GroupNodes, nodes: TreeNode[], up: TreeNode[]) => {
    for (const n of nodes) {
      const from = repo.files.get(n.key)!
      const href = (key: string) => hrefOf(repo, tree, key, from)
      const crumbs = [
        link(`${href(TREE_KEY)}#${groupAnchor(g.id)}`, g.title),
        ...up.map((a, i) => link(href(a.key), crumbLabel(a, up.slice(0, i)))),
        here(crumbLabel(n, up)),
      ]
      writeCrumb(navIn(repo, tree, groups, n.key), crumbs, stepData(repo, tree, n, from))
      walk(g, n.children, [...up, n])
    }
  }
  for (const g of groups) walk(g, g.nodes, [])
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const key = `${kind}/index`
    if (repo.files.has(key)) writeCrumb(navIn(repo, tree, groups, key), [here(KINDS[kind].title)])
  }
}

// ---- the knowledge base page ----

const asset = (name: string) => readFileSync(assetDir('tree', name), 'utf8')

/** The id of the pane of a project: `p-` and its key, with each `/` as `-`. */
const paneId = (key: string) => `p-${key.replace(/[^A-Za-z0-9-]+/g, '-')}`

/** The kinds that each project pane always shows, with "None yet" when it has no page of the kind. */
const CORE_KINDS: Kind[] = ['one-pager', 'prd', 'adr', 'walkthrough']

/** The node and each node below it, in tree order. */
const flatten = (n: TreeNode): TreeNode[] => [n, ...n.children.flatMap(flatten)]

const kindOrder = (Object.keys(KINDS) as Kind[]).sort(
  (a, b) => (RANK[a] ?? 99) - (RANK[b] ?? 99) || CORE_KINDS.indexOf(b) - CORE_KINDS.indexOf(a),
)

const lastChange = (p: Page) =>
  p.changes
    .map(c => c.date)
    .filter(d => DATE.test(d))
    .sort()
    .at(-1)

// ---- the ladders of the polish rounds ----

const HTTPS = /^https:\/\/[^\s"'<>]+$/

/** One rung link: "R2 <b>74</b> ▲", with the direction in words in its title (NFR-4). */
function rungHtml(r: LadderNode['ladder']['rungs'][number], rung: RungLink): string {
  const { text, title } = rungLabel(r)
  const [round, health, ...rest] = text.split(' ')
  const body = [esc(round), health && `<b>${esc(health)}</b>`, ...rest.map(esc)]
    .filter(Boolean)
    .join(' ')
  const to = rung(r.url)
  const href = to ? ` href="${esc(to)}"` : ''
  return `<li><a${href} title="${esc(title)}">${body}</a></li>`
}

/** One ladder: the PR link (else the report of the last round), the tag, the rungs and the facts line. */
function ladderHtml({ ladder: l }: LadderNode, rung: RungLink): string {
  const tag = ladderTag(l)
  const label = ladderLabel(l)
  const short = l.pr === undefined ? l.title : `#${l.pr}`
  const status = tag.status ? ` data-status="${esc(tag.status)}"` : ''
  const last = l.rungs.at(-1)
  return (
    `<li class="kb-pr"${status}>${link(l.prUrl ?? (last && rung(last.url)), label)} <span class="tag">${esc(tag.text)}</span>` +
    `<ol class="kb-rungs" aria-label="${esc(`Polish rounds of ${short}`)}">${l.rungs.map(r => rungHtml(r, rung)).join('')}</ol>` +
    `<p>${esc(ladderFacts(l))}</p></li>`
  )
}

/** The ladders of one page or one work item, with their roll-up when there are two or more. */
function blockHtml(b: LadderBlock, page: Page, href: string, rung: RungLink): string {
  const head = b.wi
    ? `${link(`${href}#${b.wi.id}`, b.wi.id)} ${esc(b.wi.title)}`
    : link(href, page.title)
  const text = rollText(rollUp(b.ladders.map(x => x.ladder)), true)
  const roll = b.ladders.length > 1 ? ` <span class="kb-roll">${esc(text)}</span>` : ''
  return `<div class="kb-wi"><p class="kb-wi-h">${head}${roll}</p><ul>${b.ladders.map(x => ladderHtml(x, rung)).join('')}</ul></div>`
}

/** The Polish row: one block for each page or work item with its ladders, and the work items with none. */
function polishRow(docs: TreeNode[], view: View): string {
  const rung = rungLinkIn(view.repo, view.tree, view.from, view.local)
  const parts = docs.flatMap(({ key, page }) => {
    const blocks = view.ladders.byPage.get(key)
    if (!blocks) return []
    const href = hrefIn(view, key)
    const none = noPullRequest(page, blocks)
    return [
      ...blocks.map(b => blockHtml(b, page, href, rung)),
      none && `<p class="kb-none">${esc(none)}</p>`,
    ]
  })
  return `<div class="kb-row" data-kind="polish"><h3>Polish</h3><div class="kb-ladders">${parts.join('')}</div></div>`
}

/**
 * The pane of the Maintenance group: the ladders with no parent, newest first, then the row of
 * their report pages (`reports`, the items of the row), when they have some.
 */
function maintenancePane(nodes: LadderNode[], rung: RungLink, reports: string[]): string {
  const ladders = nodes.map(x => x.ladder)
  const changed = nodes[0]?.ladder.rungs.at(-1)?.date
  const tags = [
    '<span class="tag">Auto group</span>',
    `<span class="kb-roll">${esc(rollText(rollUp(ladders), false))}</span>`,
    changed ? `<span>Changed ${esc(changed)}</span>` : '',
  ].join('')
  const id = MAINTENANCE.id
  return `<section class="kb-pane" id="${id}" aria-labelledby="${id}-h">
<p class="kb-path">${esc(MAINTENANCE.title)}</p>
<h2 id="${id}-h">${esc(MAINTENANCE.pane)}</h2>
<p class="kb-tags">${tags}</p>
<p class="kb-lead">The polish rounds of the branches that link no page of the plans, newest first. To move a branch, run <code>polish ladder add</code> with <code>--parent</code>.</p>
<div class="kb-row" data-kind="polish"><h3>Polish</h3><div class="kb-ladders"><div class="kb-wi"><ul>${nodes.map(x => ladderHtml(x, rung)).join('')}</ul></div></div></div>${reports.length ? `\n${kindRow('quality', reports)}` : ''}
</section>`
}

/** What the panes of the knowledge base page read. */
interface View {
  repo: Repo
  tree: TreeFile
  /** The repo path of the page. */
  from: string
  /** Each link to a page is relative. */
  local: boolean
  ladders: Ladders
}

const hrefIn = (v: View, key: string): string => hrefOf(v.repo, v.tree, key, v.from, v.local)

/** " Replaced by …." for a page that another page replaced, or ''. */
function replacedText(q: Page, view: View): string {
  if (!OLD_STATES.includes(q.state) || !q.replacedBy) return ''
  const { repo } = view
  const byPath = new Map([...repo.files].map(([k, v]) => [v, k]))
  const by = linkedKey(repo.files.get(q.key)!, q.replacedBy, byPath)
  const to = by ? link(hrefIn(view, by), pageTitle(repo, by)) : link(q.replacedBy, q.replacedBy)
  return ` Replaced by ${to}.`
}

/** The lead of a page when it is not `lead`, then its facts and its last change as a sentence. */
function subText(q: Page, lead: string): string {
  // The lead of a page often repeats the lead of its project: show it only when it differs.
  const own = q.summary === lead ? '' : q.summary
  const changed = lastChange(q)
  const facts = [q.facts, changed && `changed ${changed}`].filter(Boolean).join(' · ')
  const sentence = facts && `${facts[0]!.toUpperCase()}${facts.slice(1)}.`
  return [own, sentence].filter(Boolean).join(' ')
}

/**
 * One page in a row of a pane: its link and tag, its lead when it is not `lead` (the lead of the
 * project), its facts, the page that replaces it, and the roll-up of its ladders.
 */
function docItem(q: Page, view: View, lead: string): string {
  const old = OLD_STATES.includes(q.state) ? ' data-old' : ''
  const text = `${esc(subText(q, lead))}${replacedText(q, view)}`
  const mine = (view.ladders.byPage.get(q.key) ?? []).flatMap(b => b.ladders.map(x => x.ladder))
  const roll = mine.length
    ? `<p class="kb-roll-line">${esc(`Polish: ${rollText(rollUp(mine), true)}.`)}</p>`
    : ''
  return `<li${old}>${link(hrefIn(view, q.key), q.title)} <span data-status="${esc(q.state)}"><span class="tag">${esc(q.status)}</span></span>${text && `<p>${text}</p>`}${roll}</li>`
}

/** The row of one kind in a pane, with "None yet" when it has no page. */
const kindRow = (kind: Kind, items: string[]) =>
  `<div class="kb-row" data-kind="${esc(kind)}"><h3>${esc(KINDS[kind].title)}</h3>${items.length ? `<ul>${items.join('')}</ul>` : '<p class="kb-none">None yet</p>'}</div>`

/** The tags of a project: its status, its owner, its tracker project, its last change and its ladders. */
function paneTags(p: Page, ladders: Ladder[]): string {
  const changed = lastChange(p)
  return [
    `<span data-status="${esc(p.state)}"><span class="tag">${esc(p.status)}</span></span>`,
    p.owner && `<span>${esc(p.owner)}</span>`,
    p.project && `<span>${link(p.project.url, projectName(p.project))}</span>`,
    changed && `<span>Changed ${esc(changed)}</span>`,
    ladders.length && `<span class="kb-roll">${esc(rollText(rollUp(ladders), false))}</span>`,
  ]
    .filter(Boolean)
    .join('')
}

/** The rows of a project: one for each kind, and the Polish row after Walkthroughs (FR-5). */
function paneRows(n: TreeNode, view: View, hasLadders: boolean): string[] {
  const docs = flatten(n)
  return kindOrder.flatMap(kind => {
    const of = docs.filter(d => d.page.kind === kind)
    if (!of.length && !CORE_KINDS.includes(kind)) return []
    const row = kindRow(
      kind,
      of.map(d => docItem(d.page, view, n.page.summary)),
    )
    return kind === 'walkthrough' && hasLadders ? [row, polishRow(docs, view)] : [row]
  })
}

/** The right column: one pane for each project, with its documents in one row for each kind. */
function paneHtml(g: GroupNodes, n: TreeNode, view: View): string {
  const p = n.page
  const all = projectLadders(n, view.ladders).map(x => x.ladder)
  const id = esc(paneId(n.key))
  return `<section class="kb-pane" id="${id}" aria-labelledby="${id}-h">
<p class="kb-path">${esc(g.title)}</p>
<h2 id="${id}-h">${esc(p.title)}</h2>
<p class="kb-tags">${paneTags(p, all)}</p>${p.summary ? `\n<p class="kb-lead">${esc(p.summary)}</p>` : ''}
${paneRows(n, view, all.length > 0).join('\n')}
</section>`
}

const TT = { w: 220, h: 56, dx: 72, dy: 20 }

// shortcut: a line that goes over two tiers or more can go behind a box between them; route
// such lines when a real tree shows the problem.
/**
 * The tech tree pane: one box for each idea, in one column for each tier, and one line from each
 * idea to an idea that needs it. The build gives each position, so the pane needs no script.
 */
function techTreePane(view: View): string {
  const { tiers } = techTree(view.repo.pages)
  if (!tiers.length) return ''
  const at: Places = new Map()
  tiers.forEach((tier, col) =>
    tier.forEach((n, row) =>
      at.set(n.page.key, { x: col * (TT.w + TT.dx), y: row * (TT.h + TT.dy) }),
    ),
  )
  const nodes = tiers.flat()
  const drawing = [
    ...nodes.flatMap(n => techEdges(n, at)),
    ...nodes.map(n => techBox(n, at.get(n.page.key)!, hrefIn(view, n.page.key))),
  ]
  const list = tiers.map((tier, i) => `<li>Tier ${i + 1}: ${tier.map(techLine).join('; ')}</li>`)
  const width = tiers.length * (TT.w + TT.dx) - TT.dx
  const height = Math.max(...tiers.map(t => t.length)) * (TT.h + TT.dy) - TT.dy
  return `<section class="kb-pane" id="tech-tree" aria-labelledby="tech-tree-h">
          <h2 id="tech-tree-h">Tech tree</h2>
          <p class="kb-note">Each idea, after the ideas that it needs. An idea is locked until each idea that it needs is accepted.</p>
          <ol class="kb-tt-list">${list.join('')}</ol>
          <div class="kb-tt"><svg viewBox="-2 -2 ${width + 4} ${height + 4}" width="${width + 4}" height="${height + 4}" role="group" aria-labelledby="tech-tree-h">${drawing.join('')}</svg></div>
        </section>`
}

/** The place of the box of each idea, by key. */
type Places = Map<string, { x: number; y: number }>

/** The titles of the ideas that an idea needs, with a comma between them, or ''. */
const needsText = (n: TechNode) => n.needs.map(p => p.title).join(', ')

/** One line from each idea that an idea needs to its box. */
const techEdges = (n: TechNode, at: Places): string[] =>
  n.needs.map(need => {
    const a = at.get(need.key)!
    const b = at.get(n.page.key)!
    const [x1, y1, x2, y2] = [a.x + TT.w, a.y + TT.h / 2, b.x, b.y + TT.h / 2]
    return `<path class="kb-tt-edge" d="M${x1} ${y1}C${x1 + TT.dx / 2} ${y1} ${x2 - TT.dx / 2} ${y2} ${x2} ${y2}"/>`
  })

/** A title that fits in a box. By character: a cut in an emoji makes a character that is not valid. */
function cut(text: string): string {
  const chars = [...text]
  return chars.length > 28 ? `${chars.slice(0, 27).join('')}…` : text
}

/** The box of one idea. */
function techBox(n: TechNode, { x, y }: { x: number; y: number }, href: string): string {
  const { title, status, state } = n.page
  const needs = n.needs.length ? `, needs ${needsText(n)}` : ''
  const label = `${title}, ${status}${needs}`
  const shown = n.locked ? `${status} · locked` : status
  return `<a class="kb-tt-node" href="${esc(href)}" aria-label="${esc(label)}" data-state="${esc(state)}"${n.locked ? ' data-locked' : ''}><title>${esc(title)}</title><rect x="${x}" y="${y}" width="${TT.w}" height="${TT.h}" rx="8"/><text x="${x + 12}" y="${y + 23}">${esc(cut(title))}</text><text class="kb-tt-status" x="${x + 12}" y="${y + 42}">${esc(shown)}</text></a>`
}

/** One idea in the list of its tier. */
function techLine(n: TechNode): string {
  const needs = n.needs.length ? `, needs ${esc(needsText(n))}` : ''
  return `${esc(n.page.title)} (${esc(n.page.status)}${n.locked ? ', locked' : ''}${needs})`
}

/**
 * The text of the knowledge base page. It writes nothing. `local`: each link to a page is relative,
 * for the bundle, which has each page in it.
 */
function renderKb(repo: Repo, tree: TreeFile, groups: GroupNodes[], local = false): string {
  const from = kbPath(repo.dir)
  const ladders = ladderTree(repo.pages, tree)
  const view: View = { repo, tree, from, local, ladders }
  const rung = rungLinkIn(repo, tree, from, local)
  const feed = whatsNew(repo.pages, 30, 50, ladderFeed(tree))
  const values: Record<string, string> = {
    MARK,
    TITLE: esc(tree.title),
    LEAD: esc(`${plural(repo.pages.length, 'page')} in ${plural(groups.length, 'group')}.`),
    OWNER: esc(tree.owner),
    PANES: panesHtml(view, groups, rung),
    FEED: feed.map(r => feedRow(r, view, rung)).join('\n'),
    CHANGED: esc(feed[0]?.date),
    COUNT: esc(plural(repo.pages.length, 'page')),
  }
  // One pass with a callback: a value that has `__X__` in it is not filled again.
  const text = asset('template.html').replace(/__([A-Z]+)__/g, (all, k: string) => values[k] ?? all)
  const page = buildText(text, {
    root: repo.root,
    css: [asset('tree.css')],
    js: [asset('tree.js')],
  })
  const crumbs = [
    ...(tree.up ? [link(tree.up.url, tree.up.title)] : []),
    ...(repo.config.livery.name ? [] : [here(tree.title)]),
  ]
  const href = (key: string) => hrefOf(repo, tree, key, from)
  const nav = navData({ repo, tree, groups, key: TREE_KEY, href, polish: { ladders, rung } })
  return setCrumbs(page, crumbBlock(crumbs, nav, shareData(repo, tree, TREE_KEY)))
}

/** The panes of the knowledge base: the tech tree, the projects and the Maintenance group. */
function panesHtml(view: View, groups: GroupNodes[], rung: RungLink): string {
  const nodes = view.ladders.maintenance
  return [
    techTreePane(view),
    ...groups
      .filter(g => g.id !== MAINTENANCE.id)
      .flatMap(g => g.nodes.map(n => paneHtml(g, n, view))),
    nodes.length ? maintenancePane(nodes, rung, maintenanceItems(view, groups)) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** The report pages of the Maintenance group, in the order of their ladders. */
function maintenanceItems(view: View, groups: GroupNodes[]): string[] {
  const ladderOf = maintenanceReports(view.repo.pages, view.tree)
  const order = view.ladders.maintenance.map(n => n.key)
  // A page with no ladder of its own is the last.
  const at = (d: TreeNode) => [...order, ladderOf.get(d.key)].indexOf(ladderOf.get(d.key))
  return maintenanceDocs(groups)
    .sort((a, b) => at(a) - at(b))
    .map(d => docItem(d.page, view, ''))
}

/** One row of What's new: a change of a page, or a round of a ladder. */
function feedRow(r: FeedRow, view: View, rung: RungLink): string {
  const href = r.href === undefined ? hrefIn(view, r.key) : rung(r.href)
  const title = r.title ?? pageTitle(view.repo, r.key)
  return `<tr><td>${esc(r.date)}</td><td>${link(href, title)}</td><td>${esc(r.author)}</td><td>${esc(r.change)}</td></tr>`
}

/**
 * The knowledge base page of the bundle: the overview of the viewer. It has no page of `exclude`,
 * and each link to a page is relative. The crumbs block stays: the bundle removes it.
 */
export function overviewText(repo: Repo, tree: TreeFile, exclude: Set<string>): string {
  const pages = repo.pages.filter(p => !exclude.has(p.key))
  const files = new Map([...repo.files].filter(([k]) => !exclude.has(k)))
  const shown: Repo = { ...repo, pages, files }
  return renderKb(shown, tree, layout(pages, tree).groups, true)
}

/** The groups of the tree, with the pages that `exclude` does not name. */
export function treeGroups(repo: Repo, tree: TreeFile, exclude: Set<string>): GroupNodes[] {
  return layout(
    repo.pages.filter(p => !exclude.has(p.key)),
    tree,
  ).groups
}

/** A pull request with a polish ladder, in the tree of the viewer: it opens its last report. */
export interface PrLink {
  key: string
  title: string
  state: string
  href: string
  /** The page keys of the report pages of the rounds (`report=repo`), when there are some. */
  reports?: string[]
}

/**
 * The pull requests of the ladders, for the tree of the viewer: by project, and the ones in
 * Maintenance. A ladder of a page that `exclude` names goes to Maintenance, as in the overview.
 * A report page in the bundle (`report=repo`) opens at its page link; an excluded one, at its
 * public link. A ladder with no link of its last report has no entry.
 */
export function viewerLadders(
  repo: Repo,
  tree: TreeFile,
  exclude: Set<string>,
): { project: (n: TreeNode) => PrLink[]; maintenance: PrLink[] } {
  const ladders = ladderTree(
    repo.pages.filter(p => !exclude.has(p.key)),
    tree,
  )
  const report = (url: string) => {
    if (!isReport(repo, url)) return HTTP.test(url) ? url : undefined
    return exclude.has(url) ? absHref(repo, tree, url) : `#${pageLink(url)}`
  }
  const links = (nodes: LadderNode[]) =>
    nodes.flatMap(({ key, ladder }): PrLink[] => {
      const href = report(ladder.rungs.at(-1)?.url ?? '')
      if (!href) return []
      const reports = ladder.rungs.map(r => r.url).filter(u => isReport(repo, u))
      const entry = { key, title: ladderLabel(ladder), state: ladder.state, href }
      return [reports.length ? { ...entry, reports } : entry]
    })
  return {
    project: n => links(projectLadders(n, ladders)),
    maintenance: links(ladders.maintenance),
  }
}

// ---- the actions ----

export interface Built {
  /** The knowledge base page, relative to the root. */
  path: string
  pages: number
  groups: number
  /** links.json, when the build wrote it: its path and its counts. */
  links?: { path: string; issues: number; items: number }
}

/** Writes links.json next to tree.json when its text changes. Returns its counts when it wrote. */
function writeLinks(repo: Repo): Built['links'] {
  const byPath = new Map([...repo.files].map(([key, path]) => [path, key]))
  const links = linksOf(
    repo.pages.map(page => ({
      page,
      path: repo.files.get(page.key)!,
      doc: repo.docs.get(page.key)!,
    })),
    repo.config.raw,
    (from, href) => linkedKey(from, href, byPath),
  )
  const path = posix.join(repo.dir, LINKS_FILE)
  if (!writeIfChanged(join(repo.root, path), linksText(links))) return undefined
  return { path, issues: Object.keys(links.issues).length, items: Object.keys(links.items).length }
}

/**
 * Writes the knowledge base page, tree.json when it is absent, the breadcrumbs of each page
 * and kind index, and links.json. A file that does not change is not written. In a repo with no pages it writes
 * nothing and returns undefined.
 *
 * @throws UsageError when the index.html of the tree folder is not a knowledge base page.
 */
export function buildTree(root: string): Built | undefined {
  const repo = readRepo(root)
  if (!repo.pages.length) return undefined
  const path = kbPath(repo.dir)
  const kb = join(root, path)
  if (existsSync(kb) && !readFileSync(kb, 'utf8').includes(MARK))
    throw new UsageError(
      `${path} is not a knowledge base page of skillsaw; set a different folder with \`docs set --tree DIR\``,
    )
  const json = join(root, repo.dir, TREE_FILE)
  const tree = readTree(root, repo.dir)
  if (!existsSync(json)) writeTreeFile(json, tree)
  const { groups } = layout(repo.pages, tree)
  writeIfChanged(kb, renderKb(repo, tree, groups))
  writeCrumbs(repo, tree, groups)
  const links = writeLinks(repo)
  const built = { path, pages: repo.pages.length, groups: groups.length }
  return links ? { ...built, links } : built
}

/** Writes tree.json. Its folder can be absent: `docs set --tree DIR` does not make it. */
function writeTreeFile(json: string, tree: object): void {
  mkdirSync(dirname(json), { recursive: true })
  writeFileSync(json, JSON.stringify(tree, null, 2) + '\n')
}

let building = false

/**
 * Builds the tree after an index. An error does not stop the command that wrote the page: it
 * prints one warning line. A build in a build does nothing.
 */
export function refreshTree(root: string): void {
  if (building) return
  building = true
  try {
    buildTree(root)
  } catch (e) {
    console.error(`warning: tree build: ${(e as Error).message}`)
  } finally {
    building = false
  }
}

/** The tree as indented lines: each group as a heading, then `<key>  <status>  <title>`. */
export function showTree(root: string): string[] {
  const repo = readRepo(root)
  const out: string[] = []
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const n of nodes) {
      out.push(`${'  '.repeat(depth)}${n.key}  ${n.page.state}  ${n.page.title}`)
      walk(n.children, depth + 1)
    }
  }
  for (const g of layout(repo.pages, readTree(root, repo.dir)).groups) {
    out.push(g.title)
    walk(g.nodes, 1)
  }
  return out
}

/** One feature or one bug of the repo, with the steps of its process. */
export interface Work {
  /** The key and the repo path of its idea page or its bug report: the page that shows the status. */
  key: string
  path: string
  title: string
  owner: string
  process: 'feature' | 'bug'
  steps: (Step & { path?: string })[]
  next?: Step & { path?: string }
}

const PROCESS: Record<string, Work['process']> = { idea: 'feature', bug: 'bug' }

function workOfNode(repo: Repo, tree: TreeFile, n: TreeNode): Work {
  const steps = stepsOf(n, laddersOf(tree), repo.pages).map(s => ({
    ...s,
    ...(s.key ? { path: repo.files.get(s.key) } : {}),
  }))
  const next = nextStep(steps)
  return {
    key: n.key,
    path: repo.files.get(n.key)!,
    title: n.page.title,
    owner: n.page.owner,
    process: PROCESS[n.page.kind]!,
    steps,
    ...(next ? { next } : {}),
  }
}

/** Each idea and bug report of the tree, with the pages above it. */
function workNodes(root: string): { repo: Repo; tree: TreeFile; nodes: [TreeNode, TreeNode[]][] } {
  const repo = readRepo(root)
  const tree = readTree(root, repo.dir)
  const nodes: [TreeNode, TreeNode[]][] = []
  const walk = (list: TreeNode[], up: TreeNode[]) => {
    for (const n of list) {
      nodes.push([n, up])
      walk(n.children, [...up, n])
    }
  }
  for (const g of layout(repo.pages, tree).groups) walk(g.nodes, [])
  return { repo, tree, nodes }
}

/**
 * The work of a page: the feature of its idea, or the bug of its bug report. `target` is a key, a
 * folder or a file of each page of the feature.
 *
 * @throws UsageError when the page is in no feature and no bug.
 */
export function workOf(root: string, target: string): Work {
  const { repo, tree, nodes } = workNodes(root)
  const key = keyOf(repo, target)
  const found = nodes.find(([n]) => n.key === key)
  const owner = found && [found[0], ...[...found[1]].reverse()].find(n => n.page.kind in PROCESS)
  if (!owner)
    throw new UsageError(`${target} is in no feature and no bug: give an idea page or a bug report`)
  return workOfNode(repo, tree, owner)
}

/** Each feature and each bug that has a next step, oldest first. */
export function openWork(root: string): Work[] {
  const { repo, tree, nodes } = workNodes(root)
  return nodes
    .filter(([n]) => n.page.kind in PROCESS && !OLD_STATES.includes(n.page.state))
    .sort(([a], [b]) => dateOf(a.page).localeCompare(dateOf(b.page)) || a.key.localeCompare(b.key))
    .map(([n]) => workOfNode(repo, tree, n))
    .filter(w => w.next)
}

/** The path of tree.json and its problems. */
export function checkTree(root: string, strict: boolean): { path: string; errors: string[] } {
  const repo = readRepo(root)
  return {
    path: posix.join(repo.dir, TREE_FILE),
    errors: treeErrors(repo.pages, readTree(root, repo.dir), strict),
  }
}

export const sha256 = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex')

/**
 * The pages, kind indexes and the knowledge base whose file differs from the published copy, or
 * that have no published link: as [key, path], parents before children, the knowledge base last.
 */
export function stalePages(
  root: string,
  bundleStale?: (root: string) => boolean,
): [string, string][] {
  const repo = readRepo(root)
  const tree = readTree(root, repo.dir)
  const indexes = (Object.keys(KINDS) as Kind[])
    .map(k => `${k}/index`)
    .filter(k => repo.files.has(k))
  const order = publishOrder(repo.pages, tree)
  const keys = [...order.slice(0, -1), ...indexes, TREE_KEY]
  // With a record of the bundle, the bundle has each page: a page with no own link is not stale.
  const bundled = !!tree.published[TREE_KEY]?.pages
  const isStale = (key: string, path: string): boolean => {
    const file = join(root, path)
    if (!existsSync(file)) return false
    // A record of the bundle: tree is stale when a file of the bundle changed.
    if (key === TREE_KEY && bundled && bundleStale) return bundleStale(root)
    if (bundled && key !== TREE_KEY && !tree.published[key]) return false
    return tree.published[key]?.hash !== sha256(file)
  }
  return keys
    .map((key): [string, string] => [key, fileOf(repo, key)!])
    .filter(([key, path]) => isStale(key, path))
}

/** The key of a key, a page folder or a page file. */
export function keyOf(repo: Repo, target: string): string {
  if (target === TREE_KEY || repo.files.has(target)) return target
  const full = resolve(repo.root, target)
  const file = existsSync(full) && statSync(full).isDirectory() ? join(full, 'index.html') : full
  const path = repoPath(repo.root, file)
  if (path === kbPath(repo.dir)) return TREE_KEY
  const found = [...repo.files].find(([, p]) => p === path)
  if (found) return found[0]
  throw new UsageError(
    `${target} is not a page of the tree: give a key, such as prd/2026-12-02-slug, a folder or an index.html`,
  )
}

/**
 * Writes the claude.ai link and the sha256 of the file now into `published` of tree.json, then
 * builds the tree again. The other keys of tree.json stay as they are. Returns the key.
 */
export function publishRecord(root: string, target: string, url: string): string {
  if (!CLAUDE_URL.test(url))
    throw new UsageError(`--url "${url}" must be an https://claude.ai/ URL`)
  const repo = readRepo(root)
  const key = keyOf(repo, target)
  const file = join(root, fileOf(repo, key)!)
  if (!existsSync(file))
    throw new UsageError(`${repoPath(root, file)} is not there; run \`tree build\``)
  const json = join(root, repo.dir, TREE_FILE)
  readTree(root, repo.dir)
  const raw = (existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : emptyTree()) as Record<
    string,
    unknown
  >
  raw.published = { ...(raw.published as object | undefined), [key]: { url, hash: sha256(file) } }
  writeTreeFile(json, raw)
  buildTree(root)
  return key
}

/**
 * Writes the Linear document of a page into `linear` of tree.json, with the sha256 of the page
 * now. The tree does not change: a crumb never links a Linear document.
 *
 * @returns the key of the page.
 * @throws UsageError when the URL is not a Linear URL, or the target is not a page.
 */
export function linearRecord(root: string, target: string, url: string): string {
  if (!LINEAR_URL.test(url))
    throw new UsageError(`--linear "${url}" must be an https://linear.app/ URL`)
  const repo = readRepo(root)
  const key = keyOf(repo, target)
  if (key === TREE_KEY || key.endsWith('/index'))
    throw new UsageError('only a page goes to Linear, not an index or the knowledge base')
  const file = join(root, repo.files.get(key)!)
  const json = join(root, repo.dir, TREE_FILE)
  readTree(root, repo.dir)
  const raw = (existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : emptyTree()) as Record<
    string,
    unknown
  >
  raw.linear = { ...(raw.linear as object | undefined), [key]: { url, hash: sha256(file) } }
  writeFileSync(json, JSON.stringify(raw, null, 2) + '\n')
  return key
}

// ---- the report of a polish round ----

/** What the report of a polish round gets from the tree (WI-6 of the polish ladder plan). */
export interface ReportFrame {
  /** The crumb block, with the side tree of the knowledge base. */
  crumbs: string
  /** The end of the overline: " · Polish round 2 of 5". */
  overline: string
  /** The Plan and Pull request header cells. */
  meta: string
  /** The strip of the rounds of the ladder (`nav.q-ladder`). */
  strip: string
  /** The line of the summary: "Ladder: polish/x, round 2, under prd/y#WI-3". */
  line: string
}

const STATE_LABEL = { open: 'Open', merged: 'Merged', closed: 'Closed' } as const

/** The node of a page, after the nodes above it, or undefined. */
function pathIn(nodes: TreeNode[], key: string, up: TreeNode[] = []): TreeNode[] | undefined {
  for (const n of nodes) {
    if (n.key === key) return [...up, n]
    const below = pathIn(n.children, key, [...up, n])
    if (below) return below
  }
  return undefined
}

/** The node of a page and the nodes above it, with its group, or undefined. */
function pathTo(
  groups: GroupNodes[],
  key: string,
): { g: GroupNodes; path: TreeNode[] } | undefined {
  for (const g of groups) {
    const path = pathIn(g.nodes, key)
    if (path) return { g, path }
  }
  return undefined
}

/**
 * One round of the strip: "Round 1 · 71 ▲", with the direction in words in its title. An earlier
 * round links its report, when `to` gives a link.
 */
function stripItem(r: Parameters<typeof rungLabel>[0], current: boolean, to?: string): string {
  const { title } = rungLabel(r)
  const words = roundWords(r)
  if (current)
    return `<li aria-current="page"><span title="${esc(title)}">${esc(words)}</span></li>`
  const href = to ? ` href="${esc(to)}"` : ''
  return `<li><a${href} title="${esc(title)}">${esc(words)}</a></li>`
}

type Crumb = { label: string; href?: string }

/** Where a ladder is: its page with the pages above it, and its work item. Undefined: Maintenance. */
interface LadderPlan {
  g: GroupNodes
  path: TreeNode[]
  page: TreeNode
  /** The absolute link of the page, when it has one. */
  pageHref?: string
  wi?: string
  wiHref?: string
}

/** The plan of a ladder, or undefined when its parent names no page. */
function ladderPlan(
  repo: Repo,
  tree: TreeFile,
  groups: GroupNodes[],
  ladder: Ladder,
): LadderPlan | undefined {
  if (!ladder.parent) return undefined
  const [key, wi] = splitParent(ladder.parent)
  const at = pathTo(groups, key)
  if (!at) return undefined
  const pageHref = absHref(repo, tree, key)
  const wiHref = pageHref && wi ? `${pageHref}#${wi}` : undefined
  return { ...at, page: at.path.at(-1)!, pageHref, wi, wiHref }
}

/**
 * The crumbs of a ladder from its group to its work item, or to the Maintenance group, with its
 * plan and its pane in the knowledge base. Links are absolute.
 */
function ladderPlace(repo: Repo, tree: TreeFile, groups: GroupNodes[], ladder: Ladder) {
  const kb = absHref(repo, tree, TREE_KEY)
  const onKb = (anchor: string) => kb && `${kb}#${anchor}`
  const plan = ladderPlan(repo, tree, groups, ladder)
  if (!plan) {
    const href = onKb(MAINTENANCE.id)
    const wi = ladder.parent && splitParent(ladder.parent)[1]
    const pane: Crumb = { label: `Knowledge base: ${wi ?? MAINTENANCE.title}`, href }
    return { kb, plan, crumbs: [{ label: MAINTENANCE.title, href }] as Crumb[], pane }
  }
  const { g, path, page, wi, wiHref } = plan
  const crumbs: Crumb[] = [
    { label: g.title, href: onKb(groupAnchor(g.id)) },
    ...path.map((n, i) => ({
      label: crumbLabel(n, path.slice(0, i)),
      href: absHref(repo, tree, n.key),
    })),
    ...(wi ? [{ label: wi, href: wiHref }] : []),
  ]
  const label = `Knowledge base: ${wi ?? page.page.title}`
  const pane: Crumb = { label, href: onKb(paneId(path[0]!.key)) }
  return { kb, plan, crumbs, pane }
}

/** The short name of a ladder: "#219", or its title with no pull request. */
const shortLabel = (l: Ladder) => (l.pr === undefined ? l.title : `#${l.pr}`)

/**
 * The report page of a page key in the quality folder, such as `quality/2026-12-04-feat-x`: its
 * path in the repo, and the link that opens it in the knowledge base bundle. The link is the team
 * link (the claude.ai link of the bundle), else the public link (the viewer under
 * `tracker.pagesUrl`), with the page link of the key. With neither, there is no link. The bundle
 * gets a new page at its next publish, so the link can open before the page is there.
 */
export function reportPage(root: string, key: string): { path: string; url?: string } {
  const config = loadConfig(root)
  const path = posix.join(config.docs.quality, key.slice(key.indexOf('/') + 1), 'index.html')
  const url = bundleUrl(config, readTree(root, config.tree), key)
  return { path, ...(url ? { url } : {}) }
}

/** The team link of a page key in the bundle, else its public link, else undefined (`reportPage`). */
export function bundleUrl(config: Config, tree: TreeFile, key: string): string | undefined {
  const team = tree.published[TREE_KEY]?.url
  if (team && CLAUDE_URL.test(team)) return withPart(team, pageLink(key))
  const base = publicBase(config)
  return base && withPart(`${base}/${kbPath(config.tree)}`, pageLink(key))
}

/**
 * The link of the report of a rung from outside the repo, as on the pull request: its claude.ai
 * URL, else for a report page in the quality folder the link of `reportPage`.
 */
const rungLinkOut =
  (repo: Repo, tree: TreeFile): RungLink =>
  url =>
    isReport(repo, url) ? bundleUrl(repo.config, tree, url) : HTTPS.test(url) ? url : undefined

/**
 * The place of a polish round for its review on the pull request: the crumbs, the earlier rounds
 * and the pane in the knowledge base. Undefined when tree.json has no ladder for the branch.
 */
export function reviewPlace(root: string, branch: string, round: number): ReviewPlace | undefined {
  const repo = readRepo(root)
  const tree = readTree(root, repo.dir)
  const ladder = tree.artifacts?.[ladderKey(branch)]
  if (!ladder) return undefined
  const { groups } = layout(repo.pages, tree)
  const place = ladderPlace(repo, tree, groups, ladder)
  const short = shortLabel(ladder)
  const date = ladder.rungs.find(r => r.round === round)?.date
  const rung = rungLinkOut(repo, tree)
  return {
    crumbs: [...place.crumbs, { label: short, href: ladder.prUrl }, { label: `Round ${round}` }],
    earlier: ladder.rungs
      .filter(r => r.round < round)
      .map(r => ({ round: r.round, health: r.health, url: rung(r.url) ?? '' })),
    kb: place.pane,
    ...(date ? { date } : {}),
  }
}

/** The round of a report, as `reportFrame` gets it. */
type RoundInput = Parameters<typeof reportFrame>[2]

/** The Plan and Pull request header cells of a report. */
function metaCells(ladder: Ladder, plan: LadderPlan | undefined): string {
  const wi = plan?.wi ? ` · ${link(plan.wiHref, plan.wi)}` : ''
  const page = plan
    ? `${link(plan.pageHref, plan.page.page.title)}${wi}`
    : `None: the ${esc(MAINTENANCE.title)} group`
  const pr =
    ladder.pr === undefined
      ? 'None yet'
      : `${link(ladder.prUrl, `#${ladder.pr}`)} · ${STATE_LABEL[ladder.state]}`
  return (
    `<div><dt>Plan</dt><dd data-meta="plan">${page}</dd></div>` +
    `<div><dt>Pull request</dt><dd data-meta="pr">${pr}</dd></div>`
  )
}

/** The most rounds of the loop: from the round of the report, else from the last rung. */
const roundsOf = (ladder: Ladder, round: RoundInput) => round.rounds ?? ladder.rungs.at(-1)?.rounds

/** The strip of the rounds of the ladder: the earlier rounds, this one, and the next one when there is one. */
function stripHtml(
  ladder: Ladder,
  round: RoundInput,
  kb: string | undefined,
  rung: RungLink,
): string {
  const { before = null, after = null } = round.score ?? {}
  const now: Rung = {
    round: round.round,
    date: '',
    author: '',
    url: '',
    head: '',
    open: {},
    health: [before, after],
  }
  const rounds = roundsOf(ladder, round)
  const later =
    rounds && round.round < rounds
      ? `<li class="later"><span>Round ${round.round + 1} of ${rounds}</span></li>`
      : ''
  const earlier = ladder.rungs.filter(r => r.round < round.round)
  const items = [...earlier.map(r => stripItem(r, false, rung(r.url))), stripItem(now, true), later]
  const label = esc(`Rounds of ${shortLabel(ladder)}`)
  return (
    `<nav class="q-ladder" aria-label="${label}"><p class="overline">${label}</p><ol>${items.join('')}` +
    `</ol><p>Each round is a report of its own. The ${link(kb, 'knowledge base')} shows the rounds after this one.</p></nav>`
  )
}

/**
 * The place of the report of a polish round in the tree: the crumbs, the side tree, the Plan and
 * Pull request cells and the strip of rounds. Undefined when tree.json has no ladder for the
 * branch: the report is then the page of today. The report lives outside the repo, so a link goes
 * to a published page or a page under the pages URL. A page with neither shows as text.
 */
export function reportFrame(
  root: string,
  branch: string,
  round: {
    round: number
    rounds?: number
    score?: { before: number | null; after: number | null }
  },
): ReportFrame | undefined {
  const repo = readRepo(root)
  const tree = readTree(root, repo.dir)
  const key = ladderKey(branch)
  const ladder = tree.artifacts?.[key]
  if (!ladder) return undefined
  const { groups } = layout(repo.pages, tree)
  const { kb, plan, crumbs } = ladderPlace(repo, tree, groups, ladder)
  const items = [
    ...(tree.up ? [link(tree.up.url, tree.up.title)] : []),
    ...(repo.config.livery.name ? [] : [link(kb, 'Knowledge base')]),
    ...crumbs.map(c => link(c.href, c.label)),
    link(ladder.prUrl, shortLabel(ladder)),
    here(`Round ${round.round}`),
  ]
  const rung = rungLinkOut(repo, tree)
  const href = (k: string) => absHref(repo, tree, k) ?? '#'
  const polish = { ladders: ladderTree(repo.pages, tree), rung }
  const rounds = roundsOf(ladder, round)
  return {
    crumbs: crumbBlock(items, navData({ repo, tree, groups, key, href, polish })),
    overline: ` · Polish round ${round.round}${rounds ? ` of ${rounds}` : ''}`,
    meta: metaCells(ladder, plan),
    strip: stripHtml(ladder, round, kb, rung),
    line: `Ladder: ${key}, round ${round.round}, under ${ladder.parent ?? 'the Maintenance group'}`,
  }
}
