// The files of the knowledge base: `tree.json` (groups, places and published links, written by the
// agent), `index.html` (output only) and the breadcrumb block of each page and kind index.
// `updateIndex` calls `refreshTree`, so each `new` and `build` of a kind updates them.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, posix, relative, resolve } from 'node:path'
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
  type GroupNodes,
  type Ladder,
  type Page,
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
  let to = posix.normalize(posix.join(posix.dirname(from), path))
  if (to.endsWith('/')) to += 'index.html'
  else if (!to.endsWith('.html')) to += '/index.html'
  return byPath.get(to)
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

/** Reads each page of each kind. A file that is not a skillsaw page is left out. */
export function readRepo(root: string): Repo {
  const config = loadConfig(root)
  const files = new Map<string, string>()
  const read: { key: string; kind: Kind; path: string; doc: Node }[] = []
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const dir = join(root, config.docs[kind])
    if (!existsSync(dir)) continue
    if (existsSync(join(dir, 'index.html')))
      files.set(`${kind}/index`, repoPath(root, join(dir, 'index.html')))
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const file = join(dir, entry.name, 'index.html')
      if (!entry.isDirectory() || !existsSync(file)) continue
      const key = `${kind}/${entry.name}`
      read.push({ key, kind, path: repoPath(root, file), doc: parse(readFileSync(file, 'utf8')) })
    }
  }
  const pages: Page[] = []
  const docs = new Map<string, Node>()
  const byPath = new Map(read.map(r => [r.path, r.key]))
  for (const r of read) {
    let row
    try {
      row = docRow(r.path, r.key, r.doc)
    } catch (e) {
      if (!(e instanceof UsageError)) throw e
      continue
    }
    files.set(r.key, r.path)
    docs.set(r.key, r.doc)
    const cells = r.doc.findAll('dd').filter(dd => dd.attrs['data-meta'])
    const cell = (name: string) => cells.find(dd => dd.attrs['data-meta'] === name)
    const date = flat(cell('created')?.text() ?? cell('date')?.text() ?? '')
    const cites = cells
      .filter(dd => dd.attrs['data-meta'] !== 'status')
      .flatMap(dd => dd.findAll('a').map(a => linkedKey(r.path, a.attrs.href ?? '', byPath)))
      .filter((k): k is string => !!k && k !== r.key)
    pages.push({
      key: r.key,
      kind: r.kind,
      title: row.title,
      status: row.status,
      state: row.state,
      owner: row.author,
      summary: row.summary,
      date: DATE.test(date) ? date : '',
      changes: changesOf(r.doc),
      cites,
      ...(r.kind === 'idea'
        ? {
            needs: (cell('needs')?.findAll('a') ?? [])
              .map(a => linkedKey(r.path, a.attrs.href ?? '', byPath))
              .filter((k): k is string => !!k),
          }
        : {}),
      replacedBy: cell('status')?.findAll('a')[0]?.attrs.href,
      project: projectOf(cells),
      facts: factsOf(r.kind, r.doc),
      ...(r.kind === 'prd' ? { workItems: workItemsOf(r.doc) } : {}),
    })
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

const goodRung = (r: unknown) =>
  isObject(r) &&
  Number.isInteger(r.round) &&
  ['date', 'author', 'url', 'head'].every(k => typeof r[k] === 'string') &&
  isHealth(r.health) &&
  isObject(r.open) &&
  (r.findings === undefined || Array.isArray(r.findings))

const goodLadder = (l: unknown) =>
  isObject(l) &&
  typeof l.title === 'string' &&
  typeof l.branch === 'string' &&
  ['open', 'merged', 'closed'].includes(l.state as string) &&
  Array.isArray(l.rungs) &&
  l.rungs.every(goodRung)

/** Reads tree.json, or gives the empty tree when the file is absent. */
export function readTree(root: string, dir: string): TreeFile {
  const file = join(root, dir, TREE_FILE)
  if (!existsSync(file)) return emptyTree()
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new UsageError(`${posix.join(dir, TREE_FILE)} is not valid JSON: ${(e as Error).message}`)
  }
  const fail = (why: string) => new UsageError(`${posix.join(dir, TREE_FILE)}: ${why}`)
  if (!isObject(value)) throw fail('must be a JSON object')
  const t = { ...emptyTree(), ...value } as TreeFile
  if (typeof t.title !== 'string' || typeof t.owner !== 'string')
    throw fail('title and owner must be strings')
  if (
    !Array.isArray(t.groups) ||
    !t.groups.every(g => isObject(g) && typeof g.id === 'string' && typeof g.title === 'string')
  )
    throw fail('groups must be a list of { id, title }')
  if (!isObject(t.place) || !Object.values(t.place).every(isObject))
    throw fail('place must be an object of { group, parent, order }')
  if (!isObject(t.published) || !Object.values(t.published).every(isObject))
    throw fail('published must be an object of { url, hash }')
  if (
    t.up !== undefined &&
    !(isObject(t.up) && typeof t.up.title === 'string' && typeof t.up.url === 'string')
  )
    throw fail('up must be { title, url }')
  const b = t.bundle
  if (
    b !== undefined &&
    !(
      isObject(b) &&
      (b.assets === undefined || b.assets === 'cdn' || b.assets === 'files') &&
      (b.exclude === undefined ||
        (Array.isArray(b.exclude) && b.exclude.every(k => typeof k === 'string')))
    )
  )
    throw fail('bundle must be { assets: "cdn" | "files", exclude: [page keys] }')
  if (
    t.artifacts !== undefined &&
    !(isObject(t.artifacts) && Object.values(t.artifacts).every(goodLadder))
  )
    throw fail(
      'artifacts must be an object of ladders { title, branch, state, rungs }; `polish ladder add` writes it',
    )
  return t
}

/** What `polish ladder add` reads: the tree folder, the pages, tree.json and the pages URL. */
export function ladderContext(root: string): {
  dir: string
  pages: PageRef[]
  tree: TreeFile
  pagesUrl?: string
} {
  const repo = readRepo(root)
  const pagesUrl = (repo.config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  return {
    dir: repo.dir,
    pages: repo.pages.map(p => ({
      key: p.key,
      path: repo.files.get(p.key)!,
      workItems: p.workItems ?? [],
    })),
    tree: readTree(root, repo.dir),
    ...(typeof pagesUrl === 'string' && HTTP.test(pagesUrl) ? { pagesUrl } : {}),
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
  if (href && (HTTP.test(href) || (!SCHEME.test(href) && !href.startsWith('//'))))
    return `<a href="${esc(href)}">${esc(label)}</a>`
  return href ? `${esc(label)} <code>${esc(href)}</code>` : esc(label)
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
  const target = key === TREE_KEY ? kbPath(repo.dir) : repo.files.get(key)!
  // The bundle of the knowledge base has each page in it: a relative link opens it in the viewer.
  if (local) return posix.relative(posix.dirname(from), target)
  return absHref(repo, tree, key) ?? posix.relative(posix.dirname(from), target)
}

/** The URL of a page that opens from outside the repo: published, else under the pages URL. */
function absHref(repo: Repo, tree: TreeFile, key: string): string | undefined {
  const target = key === TREE_KEY ? kbPath(repo.dir) : repo.files.get(key)!
  const published = tree.published[key]?.url
  if (published && HTTP.test(published)) return published
  const pagesUrl = (repo.config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  if (typeof pagesUrl === 'string' && HTTP.test(pagesUrl))
    return pageUrl(repo.root, target, pagesUrl)
  return undefined
}

const groupAnchor = (id: string) =>
  id === MAINTENANCE.id ? MAINTENANCE.id : `group-${id || 'not-placed'}`

/** `tracker.pagesUrl` with no slash at its end, when it is an http(s) URL. */
function publicBase(repo: Repo): string | undefined {
  const pagesUrl = (repo.config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  return typeof pagesUrl === 'string' && HTTP.test(pagesUrl)
    ? pagesUrl.replace(/\/+$/, '')
    : undefined
}

/**
 * The share links of a page, a kind index or the knowledge base: its URL under `tracker.pagesUrl`
 * (public). The Share button of the page reads them. The own claude.ai link of a page is not in
 * them: a publish must not change the page that it published. On claude.ai, the Share panel points
 * to Copy link of the claude.ai menu, and the knowledge base viewer gives its team link.
 */
export function shareData(repo: Repo, tree: TreeFile, key: string): ShareData {
  const kind = key.endsWith('/index') ? (key.slice(0, -'/index'.length) as Kind) : undefined
  const title =
    key === TREE_KEY
      ? tree.title
      : kind && KINDS[kind]
        ? KINDS[kind].title
        : (repo.pages.find(p => p.key === key)?.title ?? key)
  const base = publicBase(repo)
  const links: ShareData['links'] = []
  const target = key === TREE_KEY ? kbPath(repo.dir) : repo.files.get(key)
  if (base && target) links.push({ kind: 'public', url: pageUrl(repo.root, target, base) })
  return { key, title, ...(base ? { publicBase: base } : {}), links }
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

/**
 * The side tree of one page. With `ladders`, each project lists its pull requests, and the
 * Maintenance group comes last. Only the knowledge base and the report of a round have them
 * (DEC-6): a new round then changes no other page. For the same reason, only the knowledge base
 * lists the quality reports; a report lists itself. A project or a group with no entry goes.
 * `rung` gives the link of the report of a rung; the default is the link in the page `from`.
 */
function navData(
  repo: Repo,
  tree: TreeFile,
  groups: GroupNodes[],
  from: string | ((key: string) => string),
  key: string,
  ladders?: Ladders,
  rung: RungLink = typeof from === 'string' ? rungLinkIn(repo, tree, from) : () => undefined,
): Nav {
  const href = typeof from === 'string' ? (k: string) => hrefOf(repo, tree, k, from) : from
  const kb = href(TREE_KEY)
  const onKb = key === TREE_KEY
  // Only the knowledge base lists the quality reports. Another page lists only its own entry, so a
  // new report changes no other page (DEC-4 of the Kiln links PRD).
  const listed = (d: TreeNode) => onKb || d.page.kind !== 'quality' || d.key === key
  const docOf = (d: TreeNode) => ({
    key: d.key,
    label: KINDS[d.page.kind as Kind]?.label ?? d.page.kind,
    title: d.page.title,
    // The own entry links to the page itself, so its publish does not change it again.
    href: d.key === key ? '#' : href(d.key),
    // The feature toolbar of base.js shows the status of each document of a project. A quality
    // report is not a document of a feature, so it gets none.
    ...(d.page.kind === 'quality' ? {} : { status: d.page.status, state: d.page.state }),
  })
  // The Maintenance group: each ladder with no parent, then its report pages.
  const reports = maintenanceDocs(groups).filter(listed)
  const ladderOf = maintenanceReports(repo.pages, tree)
  const near = new Set((ladders?.maintenance ?? []).map(n => n.key))
  const docs = [
    ...(ladders?.maintenance ?? []).flatMap(n => [
      ...ladderDocs([n], key, rung),
      ...reports.filter(d => ladderOf.get(d.key) === n.key).map(docOf),
    ]),
    ...reports.filter(d => !near.has(ladderOf.get(d.key) ?? '')).map(docOf),
  ]
  const maintenance = docs.length
    ? [
        {
          title: MAINTENANCE.title,
          projects: [
            { title: MAINTENANCE.pane, href: `${onKb ? '' : kb}#${MAINTENANCE.id}`, docs },
          ],
        },
      ]
    : []
  return {
    here: key,
    kb: onKb ? '#' : kb,
    ...(techTree(repo.pages).tiers.length ? { techTree: true as const } : {}),
    groups: [
      ...groups
        .filter(g => g.id !== MAINTENANCE.id)
        .map(g => ({
          title: g.title,
          projects: g.nodes
            .map(n => ({
              title: n.page.title,
              href: `${onKb ? '' : kb}#${paneId(n.key)}`,
              docs: [
                ...flatten(n).filter(listed).map(docOf),
                ...(ladders ? ladderDocs(projectLadders(n, ladders), key, rung) : []),
              ],
            }))
            .filter(p => p.docs.length),
        }))
        .filter(g => g.projects.length),
      ...maintenance,
    ],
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

function writeCrumbs(repo: Repo, tree: TreeFile, groups: GroupNodes[]): void {
  const top = tree.up ? [link(tree.up.url, tree.up.title)] : []
  // With a livery name, the wordmark of the top bar links the knowledge base, so no crumb does.
  const named = Boolean(repo.config.livery.name)
  const kb = (from: string) =>
    named ? [] : [link(hrefOf(repo, tree, TREE_KEY, from), 'Knowledge base')]
  const label = crumbLabel
  const walk = (g: GroupNodes, nodes: TreeNode[], up: TreeNode[]) => {
    for (const n of nodes) {
      const from = repo.files.get(n.key)!
      const group = link(`${hrefOf(repo, tree, TREE_KEY, from)}#${groupAnchor(g.id)}`, g.title)
      const ancestors = up.map((a, i) =>
        link(hrefOf(repo, tree, a.key, from), label(a, up.slice(0, i))),
      )
      const file = join(repo.root, from)
      writeIfChanged(
        file,
        setCrumbs(
          readFileSync(file, 'utf8'),
          crumbBlock(
            [...top, ...kb(from), group, ...ancestors, here(label(n, up))],
            { ...navData(repo, tree, groups, from, n.key), ...stepData(repo, tree, n, from) },
            shareData(repo, tree, n.key),
          ),
        ),
      )
      walk(g, n.children, [...up, n])
    }
  }
  for (const g of groups) walk(g, g.nodes, [])
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const from = repo.files.get(`${kind}/index`)
    if (!from) continue
    const file = join(repo.root, from)
    writeIfChanged(
      file,
      setCrumbs(
        readFileSync(file, 'utf8'),
        crumbBlock(
          [...top, ...kb(from), here(KINDS[kind].title)],
          navData(repo, tree, groups, from, `${kind}/index`),
          shareData(repo, tree, `${kind}/index`),
        ),
      ),
    )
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

/** The Polish row: one block for each page or work item with its ladders, and the work items with none. */
function polishRow(
  blocks: { page: Page; href: string; blocks: LadderBlock[] }[],
  rung: RungLink,
): string {
  const parts = blocks.flatMap(({ page, href, blocks: list }) => [
    ...list.map(b => {
      const head = b.wi
        ? `${link(`${href}#${b.wi.id}`, b.wi.id)} ${esc(b.wi.title)}`
        : link(href, page.title)
      const roll =
        b.ladders.length > 1
          ? ` <span class="kb-roll">${esc(rollText(rollUp(b.ladders.map(x => x.ladder)), true))}</span>`
          : ''
      return `<div class="kb-wi"><p class="kb-wi-h">${head}${roll}</p><ul>${b.ladders.map(x => ladderHtml(x, rung)).join('')}</ul></div>`
    }),
    ...(noPullRequest(page, list)
      ? [`<p class="kb-none">${esc(noPullRequest(page, list))}</p>`]
      : []),
  ])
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

/**
 * One page in a row of a pane: its link and tag, its lead when it is not `lead` (the lead of the
 * project), its facts, the page that replaces it, and the roll-up of its ladders.
 */
function docItem(
  repo: Repo,
  tree: TreeFile,
  q: Page,
  from: string,
  local: boolean,
  ladders: Ladders,
  lead: string,
): string {
  const byPath = new Map([...repo.files].map(([k, v]) => [v, k]))
  const title = (key: string) => repo.pages.find(x => x.key === key)?.title ?? key
  const old = OLD_STATES.includes(q.state)
  const by =
    old && q.replacedBy ? linkedKey(repo.files.get(q.key)!, q.replacedBy, byPath) : undefined
  const replaced =
    old && q.replacedBy
      ? ` Replaced by ${by ? link(hrefOf(repo, tree, by, from, local), title(by)) : link(q.replacedBy, q.replacedBy)}.`
      : ''
  // The lead of a page often repeats the lead of its project: show it only when it differs.
  const own = q.summary && q.summary !== lead ? q.summary : ''
  const facts = [q.facts, lastChange(q) && `changed ${lastChange(q)}`].filter(Boolean).join(' · ')
  const sub = [own, facts && `${facts[0]!.toUpperCase()}${facts.slice(1)}.`]
    .filter(Boolean)
    .join(' ')
  const mine = (ladders.byPage.get(q.key) ?? []).flatMap(b => b.ladders.map(x => x.ladder))
  const roll = mine.length
    ? `<p class="kb-roll-line">${esc(`Polish: ${rollText(rollUp(mine), true)}.`)}</p>`
    : ''
  return `<li${old ? ' data-old' : ''}>${link(hrefOf(repo, tree, q.key, from, local), q.title)} <span data-status="${esc(q.state)}"><span class="tag">${esc(q.status)}</span></span>${sub || replaced ? `<p>${esc(sub)}${replaced}</p>` : ''}${roll}</li>`
}

/** The row of one kind in a pane, with "None yet" when it has no page. */
const kindRow = (kind: Kind, items: string[]) =>
  `<div class="kb-row" data-kind="${esc(kind)}"><h3>${esc(KINDS[kind].title)}</h3>${items.length ? `<ul>${items.join('')}</ul>` : '<p class="kb-none">None yet</p>'}</div>`

/** The right column: one pane for each project, with its documents in one row for each kind. */
function paneHtml(
  repo: Repo,
  tree: TreeFile,
  g: GroupNodes,
  n: TreeNode,
  from: string,
  ladders: Ladders,
  local: boolean,
): string {
  const p = n.page
  const docs = flatten(n)
  const all = projectLadders(n, ladders).map(x => x.ladder)
  const tags = [
    `<span data-status="${esc(p.state)}"><span class="tag">${esc(p.status)}</span></span>`,
    p.owner && `<span>${esc(p.owner)}</span>`,
    p.project && `<span>${link(p.project.url, projectName(p.project))}</span>`,
    lastChange(p) && `<span>Changed ${esc(lastChange(p))}</span>`,
    all.length && `<span class="kb-roll">${esc(rollText(rollUp(all), false))}</span>`,
  ].filter(Boolean)
  const rows = kindOrder
    .map(kind => {
      const of = docs.filter(d => d.page.kind === kind)
      if (!of.length && !CORE_KINDS.includes(kind)) return ''
      const items = of.map(d => docItem(repo, tree, d.page, from, local, ladders, p.summary))
      const row = kindRow(kind, items)
      // A project with a ladder gets the Polish row after Walkthroughs (FR-5).
      if (kind !== 'walkthrough' || !all.length) return row
      const blocks = docs
        .filter(d => ladders.byPage.has(d.key))
        .map(d => ({
          page: d.page,
          href: hrefOf(repo, tree, d.key, from, local),
          blocks: ladders.byPage.get(d.key)!,
        }))
      return `${row}\n${polishRow(blocks, rungLinkIn(repo, tree, from, local))}`
    })
    .filter(Boolean)
    .join('\n')
  const id = paneId(n.key)
  return `<section class="kb-pane" id="${esc(id)}" aria-labelledby="${esc(id)}-h">
<p class="kb-path">${esc(g.title)}</p>
<h2 id="${esc(id)}-h">${esc(p.title)}</h2>
<p class="kb-tags">${tags.join('')}</p>${p.summary ? `\n<p class="kb-lead">${esc(p.summary)}</p>` : ''}
${rows}
</section>`
}

const TT = { w: 220, h: 56, dx: 72, dy: 20 }

// shortcut: a line that goes over two tiers or more can go behind a box between them; route
// such lines when a real tree shows the problem.
/**
 * The tech tree pane: one box for each idea, in one column for each tier, and one line from each
 * idea to an idea that needs it. The build gives each position, so the pane needs no script.
 */
function techTreePane(repo: Repo, tree: TreeFile, from: string, local: boolean): string {
  const { tiers } = techTree(repo.pages)
  if (!tiers.length) return ''
  const at = new Map<string, { x: number; y: number }>()
  tiers.forEach((tier, col) =>
    tier.forEach((n, row) =>
      at.set(n.page.key, { x: col * (TT.w + TT.dx), y: row * (TT.h + TT.dy) }),
    ),
  )
  // By character: a cut in an emoji makes a character that is not valid.
  const cut = (text: string) => {
    const chars = [...text]
    return chars.length > 28 ? `${chars.slice(0, 27).join('')}…` : text
  }
  const nodes = tiers.flat()
  const edges = nodes.flatMap(n =>
    n.needs.map(need => {
      const a = at.get(need.key)!
      const b = at.get(n.page.key)!
      const [x1, y1, x2, y2] = [a.x + TT.w, a.y + TT.h / 2, b.x, b.y + TT.h / 2]
      return `<path class="kb-tt-edge" d="M${x1} ${y1}C${x1 + TT.dx / 2} ${y1} ${x2 - TT.dx / 2} ${y2} ${x2} ${y2}"/>`
    }),
  )
  const boxes = nodes.map(n => {
    const { x, y } = at.get(n.page.key)!
    const label = [
      n.page.title,
      n.page.status,
      ...(n.needs.length ? [`needs ${n.needs.map(p => p.title).join(', ')}`] : []),
    ].join(', ')
    const href = hrefOf(repo, tree, n.page.key, from, local)
    return `<a class="kb-tt-node" href="${esc(href ?? '#')}" aria-label="${esc(label)}" data-state="${esc(n.page.state)}"${n.locked ? ' data-locked' : ''}><title>${esc(n.page.title)}</title><rect x="${x}" y="${y}" width="${TT.w}" height="${TT.h}" rx="8"/><text x="${x + 12}" y="${y + 23}">${esc(cut(n.page.title))}</text><text class="kb-tt-status" x="${x + 12}" y="${y + 42}">${esc(n.locked ? `${n.page.status} · locked` : n.page.status)}</text></a>`
  })
  const list = tiers
    .map(
      (tier, i) =>
        `<li>Tier ${i + 1}: ${tier
          .map(n =>
            [
              esc(n.page.title),
              ` (${esc(n.page.status)}${n.locked ? ', locked' : ''}`,
              n.needs.length ? `, needs ${esc(n.needs.map(p => p.title).join(', '))})` : ')',
            ].join(''),
          )
          .join('; ')}</li>`,
    )
    .join('')
  const width = tiers.length * (TT.w + TT.dx) - TT.dx
  const height = Math.max(...tiers.map(t => t.length)) * (TT.h + TT.dy) - TT.dy
  return `<section class="kb-pane" id="tech-tree" aria-labelledby="tech-tree-h">
          <h2 id="tech-tree-h">Tech tree</h2>
          <p class="kb-note">Each idea, after the ideas that it needs. An idea is locked until each idea that it needs is accepted.</p>
          <ol class="kb-tt-list">${list}</ol>
          <div class="kb-tt"><svg viewBox="-2 -2 ${width + 4} ${height + 4}" width="${width + 4}" height="${height + 4}" role="group" aria-labelledby="tech-tree-h">${edges.join('')}${boxes.join('')}</svg></div>
        </section>`
}

/**
 * The text of the knowledge base page. It writes nothing. `local`: each link to a page is relative,
 * for the bundle, which has each page in it.
 */
function renderKb(repo: Repo, tree: TreeFile, groups: GroupNodes[], local = false): string {
  const from = kbPath(repo.dir)
  const ladders = ladderTree(repo.pages, tree)
  const feed = whatsNew(repo.pages, 30, 50, ladderFeed(tree))
  const rung = rungLinkIn(repo, tree, from, local)
  const title = (key: string) => repo.pages.find(p => p.key === key)?.title ?? key
  // The report pages of the Maintenance group, in the order of their ladders.
  const ladderOf = maintenanceReports(repo.pages, tree)
  const order = ladders.maintenance.map(n => n.key)
  const reports = maintenanceDocs(groups)
    .map((d, i) => ({ d, at: order.indexOf(ladderOf.get(d.key) ?? ''), i }))
    .sort((a, b) => (a.at < 0 ? Infinity : a.at) - (b.at < 0 ? Infinity : b.at) || a.i - b.i)
    .map(({ d }) => docItem(repo, tree, d.page, from, local, ladders, ''))
  const values: Record<string, string> = {
    MARK,
    TITLE: esc(tree.title),
    LEAD: esc(`${plural(repo.pages.length, 'page')} in ${plural(groups.length, 'group')}.`),
    OWNER: esc(tree.owner),
    PANES: [
      techTreePane(repo, tree, from, local),
      ...groups
        .filter(g => g.id !== MAINTENANCE.id)
        .flatMap(g => g.nodes.map(n => paneHtml(repo, tree, g, n, from, ladders, local))),
      ...(ladders.maintenance.length ? [maintenancePane(ladders.maintenance, rung, reports)] : []),
    ]
      .filter(Boolean)
      .join('\n'),
    FEED: feed
      .map(
        r =>
          `<tr><td>${esc(r.date)}</td><td>${link(r.href === undefined ? hrefOf(repo, tree, r.key, from, local) : rung(r.href), r.title ?? title(r.key))}</td><td>${esc(r.author)}</td><td>${esc(r.change)}</td></tr>`,
      )
      .join('\n'),
    CHANGED: esc(feed[0]?.date ?? ''),
    COUNT: esc(plural(repo.pages.length, 'page')),
  }
  // One pass with a callback: a value that has `__X__` in it is not filled again.
  const text = asset('template.html').replace(/__([A-Z]+)__/g, (all, k: string) => values[k] ?? all)
  const page = buildText(text, {
    root: repo.root,
    css: [asset('tree.css')],
    js: [asset('tree.js')],
  })
  const top = tree.up ? [link(tree.up.url, tree.up.title)] : []
  return setCrumbs(
    page,
    crumbBlock(
      [...top, ...(repo.config.livery.name ? [] : [here(tree.title)])],
      navData(repo, tree, groups, from, TREE_KEY, ladders, rung),
      shareData(repo, tree, TREE_KEY),
    ),
  )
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
  const report = (url: string) =>
    !isReport(repo, url)
      ? HTTP.test(url)
        ? url
        : undefined
      : exclude.has(url)
        ? absHref(repo, tree, url)
        : `#${pageLink(url)}`
  const links = (nodes: LadderNode[]) =>
    nodes.flatMap(({ key, ladder }) => {
      const href = report(ladder.rungs.at(-1)?.url ?? '')
      const reports = ladder.rungs.map(r => r.url).filter(u => isReport(repo, u))
      return href
        ? [
            {
              key,
              title: ladderLabel(ladder),
              state: ladder.state,
              href,
              ...(reports.length ? { reports } : {}),
            },
          ]
        : []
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
  const kb = join(root, kbPath(repo.dir))
  if (existsSync(kb) && !readFileSync(kb, 'utf8').includes(MARK))
    throw new UsageError(
      `${kbPath(repo.dir)} is not a knowledge base page of skillsaw; set a different folder with \`docs set --tree DIR\``,
    )
  const json = join(root, repo.dir, TREE_FILE)
  const tree = readTree(root, repo.dir)
  if (!existsSync(json)) writeFileSync(json, JSON.stringify(tree, null, 2) + '\n')
  const { groups } = layout(repo.pages, tree)
  writeIfChanged(kb, renderKb(repo, tree, groups))
  writeCrumbs(repo, tree, groups)
  const links = writeLinks(repo)
  return {
    path: kbPath(repo.dir),
    pages: repo.pages.length,
    groups: groups.length,
    ...(links ? { links } : {}),
  }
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

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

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
  return keys
    .map((key): [string, string] => [
      key,
      key === TREE_KEY ? kbPath(repo.dir) : repo.files.get(key)!,
    ])
    .filter(([key, path]) => {
      const file = join(root, path)
      if (!existsSync(file)) return false
      if (bundled && key !== TREE_KEY && !tree.published[key]) return false
      // A record of the bundle: tree is stale when a file of the bundle changed.
      if (key === TREE_KEY && bundled && bundleStale) return bundleStale(root)
      return tree.published[key]?.hash !== sha256(file)
    })
}

/** The key of a key, a page folder or a page file. */
export function keyOf(repo: Repo, target: string): string {
  if (target === TREE_KEY || repo.files.has(target)) return target
  const full = resolve(repo.root, target)
  const file = existsSync(full) && statSync(full).isDirectory() ? join(full, 'index.html') : full
  const path = repoPath(repo.root, file)
  if (path === kbPath(repo.dir)) return TREE_KEY
  for (const [key, p] of repo.files) if (p === path) return key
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
  const file = join(root, key === TREE_KEY ? kbPath(repo.dir) : repo.files.get(key)!)
  if (!existsSync(file))
    throw new UsageError(`${repoPath(root, file)} is not there; run \`tree build\``)
  const json = join(root, repo.dir, TREE_FILE)
  readTree(root, repo.dir)
  const raw = (existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : emptyTree()) as Record<
    string,
    unknown
  >
  raw.published = { ...(raw.published as object | undefined), [key]: { url, hash: sha256(file) } }
  writeFileSync(json, JSON.stringify(raw, null, 2) + '\n')
  buildTree(root)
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

/** The node of a page and the nodes above it, with its group, or undefined. */
function pathTo(
  groups: GroupNodes[],
  key: string,
): { g: GroupNodes; path: TreeNode[] } | undefined {
  const find = (nodes: TreeNode[], up: TreeNode[]): TreeNode[] | undefined => {
    for (const n of nodes) {
      if (n.key === key) return [...up, n]
      const below = find(n.children, [...up, n])
      if (below) return below
    }
    return undefined
  }
  for (const g of groups) {
    const path = find(g.nodes, [])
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

/**
 * The crumbs of a ladder from its group to its work item, or to the Maintenance group, with the
 * plan page, the work item and the pane of the ladder in the knowledge base. Links are absolute.
 */
function ladderPlace(repo: Repo, tree: TreeFile, groups: GroupNodes[], ladder: Ladder) {
  const abs = (k: string) => absHref(repo, tree, k)
  const kb = abs(TREE_KEY)
  const [pageKey, wi] = ladder.parent ? splitParent(ladder.parent) : ['', undefined]
  const at = pageKey ? pathTo(groups, pageKey) : undefined
  const page = at?.path.at(-1)
  const wiHref = page && wi ? (abs(page.key) ? `${abs(page.key)}#${wi}` : undefined) : undefined
  const crumbs: Crumb[] = at
    ? [
        { label: at.g.title, href: kb && `${kb}#${groupAnchor(at.g.id)}` },
        ...at.path.map((n, i) => ({ label: crumbLabel(n, at.path.slice(0, i)), href: abs(n.key) })),
        ...(wi ? [{ label: wi, href: wiHref }] : []),
      ]
    : [{ label: MAINTENANCE.title, href: kb && `${kb}#${MAINTENANCE.id}` }]
  const pane = at ? paneId(at.path[0]!.key) : MAINTENANCE.id
  const where = wi ?? page?.page.title ?? MAINTENANCE.title
  return {
    kb,
    page,
    wi,
    wiHref,
    crumbs,
    pane: { label: `Knowledge base: ${where}`, href: kb && `${kb}#${pane}` } as Crumb,
  }
}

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
function bundleUrl(config: Config, tree: TreeFile, key: string): string | undefined {
  const team = tree.published[TREE_KEY]?.url
  const pagesUrl = (config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  const base =
    team && CLAUDE_URL.test(team)
      ? team
      : typeof pagesUrl === 'string' && HTTP.test(pagesUrl)
        ? `${pagesUrl.replace(/\/+$/, '')}/${kbPath(config.tree)}`
        : undefined
  return base ? withPart(base, pageLink(key)) : undefined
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
  const short = ladder.pr === undefined ? ladder.title : `#${ladder.pr}`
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
  const ladders = ladderTree(repo.pages, tree)
  const { groups } = layout(repo.pages, tree)
  const abs = (k: string) => absHref(repo, tree, k)
  const { kb, page, wi, wiHref, crumbs } = ladderPlace(repo, tree, groups, ladder)
  const short = ladder.pr === undefined ? ladder.title : `#${ladder.pr}`
  const items = [
    ...(tree.up ? [link(tree.up.url, tree.up.title)] : []),
    ...(repo.config.livery.name ? [] : [link(kb, 'Knowledge base')]),
    ...crumbs.map(c => link(c.href, c.label)),
    link(ladder.prUrl, short),
    here(`Round ${round.round}`),
  ]
  const rung = rungLinkOut(repo, tree)
  const nav = navData(repo, tree, groups, k => abs(k) ?? '#', key, ladders, rung)
  const plan = page
    ? `${link(abs(page.key), page.page.title)}${wi ? ` · ${link(wiHref, wi)}` : ''}`
    : `None: the ${esc(MAINTENANCE.title)} group`
  const pr =
    ladder.pr === undefined
      ? 'None yet'
      : `${link(ladder.prUrl, `#${ladder.pr}`)} · ${STATE_LABEL[ladder.state]}`
  const score = round.score ?? { before: null, after: null }
  const now = {
    round: round.round,
    date: '',
    author: '',
    url: '',
    head: '',
    open: {},
    health: [score.before, score.after] as [number | null, number | null],
  }
  const rounds = round.rounds ?? ladder.rungs.at(-1)?.rounds
  const later =
    rounds && round.round < rounds
      ? `<li class="later"><span>Round ${round.round + 1} of ${rounds}</span></li>`
      : ''
  const strip =
    `<nav class="q-ladder" aria-label="${esc(`Rounds of ${short}`)}"><p class="overline">${esc(`Rounds of ${short}`)}</p><ol>` +
    ladder.rungs
      .filter(r => r.round < round.round)
      .map(r => stripItem(r, false, rung(r.url)))
      .join('') +
    stripItem(now, true) +
    later +
    `</ol><p>Each round is a report of its own. The ${link(kb, 'knowledge base')} shows the rounds after this one.</p></nav>`
  return {
    crumbs: crumbBlock(items, nav),
    overline: ` · Polish round ${round.round}${rounds ? ` of ${rounds}` : ''}`,
    meta:
      `<div><dt>Plan</dt><dd data-meta="plan">${plan}</dd></div>` +
      `<div><dt>Pull request</dt><dd data-meta="pr">${pr}</dd></div>`,
    strip,
    line: `Ladder: ${key}, round ${round.round}, under ${ladder.parent ?? 'the Maintenance group'}`,
  }
}
