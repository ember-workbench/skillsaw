// The pure logic of the knowledge base: the types of tree.json, the parent of each page, the
// groups, the checks, the feed of changes and the publish order. This file has no import, like
// the core of a triage run, so a test can use it with no files.

/** One changelog row of a page. */
export interface Change {
  date: string
  author: string
  change: string
}

/** What the tree needs from one page. The key is `<kind>/<folder name>`. */
export interface Page {
  key: string
  kind: string
  title: string
  /** The status as text ("Draft") and as a state name ("draft"). */
  status: string
  state: string
  owner: string
  summary: string
  /** The `created` or `date` header cell, or '' when the page has none. */
  date: string
  changes: Change[]
  /** The keys of the pages that the header cells link. */
  cites: string[]
  /** An idea: the keys of the pages that its Needs cell links (`dd[data-meta="needs"]`). */
  needs?: string[]
  /** The href of the link in the status cell, when the page has one. */
  replacedBy?: string
  /** What the document holds, such as "12 FRs · 1 work item" (`factsOf`), or ''. */
  facts?: string
  /** The tracker project of the header (`data-tracker="project"`), when the page has one. */
  project?: { title: string; url: string }
  /** The work item cards of a PRD, in the order of the page. */
  workItems?: WorkItem[]
}

/** One work item card of a PRD (`article.work`). */
export interface WorkItem {
  /** `WI-n`. */
  id: string
  title: string
  /** The `data-issue` URL of the card, or ''. */
  issue: string
}

/** The state of the pull request of a ladder. */
export type LadderState = 'open' | 'merged' | 'closed'

/** Where the parent of a ladder came from. */
export type ParentFrom = 'flag' | 'pr-body' | 'ticket'

/** One polish round in the tree: the report artifact of the round. */
export interface Rung {
  round: number
  /** The most rounds of the loop, when the loop gave it. */
  rounds?: number
  date: string
  author: string
  /**
   * The claude.ai link of the report artifact of the round, or with `report=repo` the page key of
   * its report page in the quality folder (`quality/<folder>`).
   */
  url: string
  /** The short SHA of the head after the round. */
  head: string
  /** The health before and after the round. */
  health: [number | null, number | null]
  /** The count of the open findings (state not-fixed) by severity. */
  open: Record<string, number>
  /** A short copy of each finding of the round, in record order. A rung from before 2026-12 has none. */
  findings?: RungFinding[]
}

/** A short copy of one finding of a round record: no remediation, no reason and no author. */
export interface RungFinding {
  pass: string
  severity: string
  /** A metric ID, for example `CQ-CC`. */
  id?: string
  file: string
  line?: number
  state: string
  /** The finding text, with one space for each run of white space, cut at `FINDING_CHARS`. */
  finding: string
}

/** The rungs of one branch, with the state of its pull request. The CLI writes it. */
export interface Ladder {
  /** The title of the pull request, else the branch name. */
  title: string
  branch: string
  pr?: number
  /** The URL of the pull request. */
  prUrl?: string
  state: LadderState
  /** The date of the merge or the close. */
  closed?: string
  /** A page key, or a PRD key and `#WI-n`. No parent: the Maintenance group. */
  parent?: string
  parentFrom?: ParentFrom
  rungs: Rung[]
}

export interface Group {
  id: string
  title: string
  summary?: string
}

export interface Place {
  group?: string
  parent?: string
  order?: number
}

export interface Published {
  url: string
  hash: string
  /** The bundle of the knowledge base (key `tree`): the digest of each page in it, by key. */
  pages?: Record<string, string>
  /** The bundle: the names of the files in `assets/`. A name has the hash of the file in it. */
  assets?: string[]
  /** The bundle: the digest of its root files (the viewer, tree.json, index.md, llms.txt). */
  root?: string
  /** The bundle: the version of the CLI that wrote it, and where its runtime came from. */
  cli?: string
  mode?: string
}

/** The Linear document of a page: its URL and the sha256 of the page when it was published. */
export interface LinearDoc {
  url: string
  hash: string
}

/** A Linear URL, such as the URL of a document or a project. */
export const LINEAR_URL = /^https:\/\/linear\.app\/[^\s"'<>]+$/

/** The settings of the bundle of the knowledge base (`publish tree`). */
export interface BundleSettings {
  /** Where the runtime comes from: jsDelivr (`cdn`, the default) or files in the bundle. */
  assets?: 'cdn' | 'files'
  /** The page keys that stay out of the bundle. */
  exclude?: string[]
}

/** A page above the knowledge base, such as the knowledge base of a family of repos. */
export interface Up {
  title: string
  url: string
}

/** The content of tree.json. */
export interface TreeFile {
  title: string
  owner: string
  groups: Group[]
  place: Record<string, Place>
  /** The claude.ai link of each published page, by key, and of the knowledge base page (`tree`). */
  published: Record<string, Published>
  /** The Linear document of each page that goes to Linear, by key (`tree publish-record --linear`). */
  linear?: Record<string, LinearDoc>
  /** The first crumb of each page, of each kind index and of the knowledge base page. */
  up?: Up
  bundle?: BundleSettings
  /** The ladders of the polish rounds, by `polish/<branch slug>`. The CLI writes them. */
  artifacts?: Record<string, Ladder>
}

export interface TreeNode {
  key: string
  page: Page
  children: TreeNode[]
  /** The keys of the pages that also cite this page, but have a different parent. */
  also: string[]
}

/** A group of the tree with its root nodes. The group of the pages with no group has the id ''. */
export interface GroupNodes extends Group {
  nodes: TreeNode[]
}

/** The key of the knowledge base page in `published`. */
export const TREE_KEY = 'tree'
export const NOT_PLACED = 'Not placed'

/**
 * The Maintenance group: the polish ladders with no parent page, and their report pages. Its id is
 * the id of its pane in the knowledge base page.
 */
export const MAINTENANCE = {
  title: 'Maintenance',
  pane: 'Pull requests with no plan',
  id: 'p-maintenance',
}

/** The rank of each kind. A parent always has a lower rank than its child, except a manual parent. */
export const RANK: Record<string, number> = {
  idea: 0,
  'one-pager': 0,
  prd: 1,
  'design-review': 2,
  adr: 2,
  walkthrough: 3,
  'qa-steps': 3,
  quality: 3,
  triage: 3,
  note: 3,
  bug: 3,
}

const NOUNS: Record<string, [string, string]> = {
  idea: ['idea', 'ideas'],
  'one-pager': ['one-pager', 'one-pagers'],
  prd: ['PRD', 'PRDs'],
  'design-review': ['design review', 'design reviews'],
  adr: ['ADR', 'ADRs'],
  walkthrough: ['walkthrough', 'walkthroughs'],
  quality: ['quality report', 'quality reports'],
  triage: ['triage run', 'triage runs'],
  note: ['note', 'notes'],
  'qa-steps': ['Q/A steps page', 'Q/A steps pages'],
  bug: ['bug report', 'bug reports'],
}

/** The statuses of a page that another page replaced or that the team does not use. */
export const OLD_STATES = ['superseded', 'rejected', 'deprecated']

export const CLAUDE_URL = /^https:\/\/claude\.ai\/[^\s"'<>]*$/
const HTTP_URL = /^https?:\/\/[^\s"'<>]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY = 86_400_000

/** True for a date of the calendar: a page can have a text such as 2026-13-01. */
const isDate = (d: string): boolean => DATE_RE.test(d) && !Number.isNaN(Date.parse(d))

/** The text of a part of a URL. A part that is not URL-encoded stays as it is. */
function decoded(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

export function emptyTree(): TreeFile {
  return { title: 'Knowledge base', owner: 'skillsaw', groups: [], place: {}, published: {} }
}

const rank = (p: Page) => RANK[p.kind] ?? 99

/** The date of a page: its header date, else its oldest changelog row. A page with none is last. */
export function dateOf(p: Page): string {
  if (DATE_RE.test(p.date)) return p.date
  const dates = p.changes.map(c => c.date).filter(d => DATE_RE.test(d))
  return dates.sort()[0] ?? '9999-12-31'
}

interface Parents {
  parent: Map<string, string>
  also: Map<string, string[]>
  loops: string[][]
}

/** The parent from the cites: the oldest candidate of a lower rank. The others "also cite". */
function citedParents(pages: Map<string, Page>, also: Map<string, string[]>): Map<string, string> {
  const parent = new Map<string, string>()
  for (const p of pages.values()) {
    const candidates = [...new Set(p.cites)]
      .map(k => pages.get(k))
      .filter((c): c is Page => !!c && c.key !== p.key && rank(c) < rank(p))
      .sort(
        (a, b) =>
          dateOf(a).localeCompare(dateOf(b)) || rank(a) - rank(b) || a.key.localeCompare(b.key),
      )
    if (!candidates.length) continue
    parent.set(p.key, candidates[0]!.key)
    for (const c of candidates.slice(1)) also.set(c.key, [...(also.get(c.key) ?? []), p.key])
  }
  return parent
}

/** The page of the parent of a ladder, or undefined: the ladder is then in the Maintenance group. */
const ladderUp = (pages: Map<string, Page>, l: Ladder) =>
  l.parent === undefined ? undefined : pages.get(splitParent(l.parent)[0])

/** The report pages of the rungs of a ladder (`report=repo`: the `url` of a rung is a page key). */
const reportsOf = (pages: Map<string, Page>, l: Ladder) =>
  l.rungs.flatMap(r => {
    const report = pages.get(r.url)
    return report?.kind === 'quality' ? [report] : []
  })

/**
 * The parent of each report page of a polish ladder: the page of the parent of the ladder, as for
 * the ladder itself. A rung with `report=repo` has the page key of its report in `url`. As a cited
 * parent, it has a lower rank than the report. A ladder with no parent page places no report here:
 * its reports go in the Maintenance group (`maintenanceReports`).
 */
function ladderParents(pages: Map<string, Page>, file: TreeFile): Map<string, string> {
  const parent = new Map<string, string>()
  for (const l of Object.values(file.artifacts ?? {})) {
    const up = ladderUp(pages, l)
    if (!up) continue
    for (const report of reportsOf(pages, l))
      if (rank(up) < rank(report)) parent.set(report.key, up.key)
  }
  return parent
}

/**
 * The ladder of each report page of a ladder with no parent page: the ladders of the Maintenance
 * group. The key is the page key of the report; the first ladder wins.
 */
export function maintenanceReports(list: Page[], file: TreeFile): Map<string, string> {
  const pages = new Map(list.map(p => [p.key, p]))
  const out = new Map<string, string>()
  for (const [key, l] of Object.entries(file.artifacts ?? {}))
    if (!ladderUp(pages, l))
      for (const report of reportsOf(pages, l)) if (!out.has(report.key)) out.set(report.key, key)
  return out
}

/** The manual parents of tree.json (`place[key].parent`) between two pages that are there. */
function manualParents(pages: Map<string, Page>, file: TreeFile): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, { parent }] of Object.entries(file.place))
    if (parent && pages.has(key) && pages.has(parent)) out.set(key, parent)
  return out
}

/** The loop that the walk up from a page comes to, or undefined when the walk ends at a root. */
function loopFrom(start: string, parent: Map<string, string>): string[] | undefined {
  const path: string[] = []
  let at: string | undefined = start
  while (at !== undefined && !path.includes(at)) {
    path.push(at)
    at = parent.get(at)
  }
  return at === undefined ? undefined : path.slice(path.indexOf(at))
}

/**
 * The parent of each page. A manual parent (`place[key].parent`) wins over the ladder of a report,
 * and the ladder wins over the cites. A loop is only possible through manual parents: the build
 * ignores the manual parent that closes it.
 */
function parentsOf(list: Page[], file: TreeFile): Parents {
  const pages = new Map(list.map(p => [p.key, p]))
  const also = new Map<string, string[]>()
  const cited = new Map([...citedParents(pages, also), ...ladderParents(pages, file)])
  const manual = manualParents(pages, file)
  const parent = new Map([...cited, ...manual])
  const loops: string[][] = []
  for (const start of [...pages.keys()].sort())
    for (let loop = loopFrom(start, parent); loop; loop = loopFrom(start, parent)) {
      loops.push([...loop, loop[0]!])
      // The last page of the walk closes the loop; with no manual parent there, an earlier one does.
      const close = [...loop].reverse().find(k => manual.has(k))!
      manual.delete(close)
      parent.delete(close)
      if (cited.has(close)) parent.set(close, cited.get(close)!)
    }
  return { parent, also, loops }
}

/**
 * The name of a tracker project: the link text, or for a link text that is a URL, the last part
 * of its path without the id at the end ("unified-viewer-chrome-0fc3c3aea6e8" → "Unified viewer chrome").
 */
export function projectName(p: { title: string; url: string }): string {
  if (!HTTP_URL.test(p.title)) return p.title
  const last =
    p.url
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .split('/')
      .at(-1) ?? ''
  const words = decoded(last)
    .replace(/-[0-9a-f]{6,}$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : p.title
}

const projectId = (name: string) =>
  `project-${name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')}`

const orderOf = (file: TreeFile, key: string) => {
  const o = file.place[key]?.order
  return typeof o === 'number' && Number.isFinite(o) ? o : Infinity
}

/** The roots of the tree, and the children of each page. */
function relatives(list: Page[], parent: Map<string, string>) {
  const children = new Map<string, Page[]>()
  const roots: Page[] = []
  for (const p of list) {
    const up = parent.get(p.key)
    if (up === undefined) roots.push(p)
    else children.set(up, [...(children.get(up) ?? []), p])
  }
  return { roots, children }
}

/** The pages in the order of tree.json, then by their date, then by their key. */
const inOrder = (file: TreeFile, pages: Page[]): Page[] =>
  [...pages].sort(
    (a, b) =>
      orderOf(file, a.key) - orderOf(file, b.key) ||
      dateOf(a).localeCompare(dateOf(b)) ||
      a.key.localeCompare(b.key),
  )

const projectGroup = (project: { title: string; url: string }): Group => {
  const title = projectName(project)
  return { id: projectId(title), title }
}

/** The groups of tree.json, and what gives a root its group. */
interface Grouping {
  /** The id of the manual group of a page, when it is in the list of the groups. */
  manual: (p: Page) => string | undefined
  /** The report pages of the Maintenance group. */
  maintenance: Map<string, string>
}

/** The id of the group of a root: its manual group, Maintenance, its tracker project, or ''. */
function groupOf(p: Page, g: Grouping): string {
  const manual = g.manual(p)
  if (manual) return manual
  if (g.maintenance.has(p.key)) return MAINTENANCE.id
  return p.project ? projectGroup(p.project).id : ''
}

/** The groups in their order, one for each id: the manual ones, the projects, then the last two. */
function groupList(file: TreeFile, roots: Page[], g: Grouping): Group[] {
  // A root with no manual group goes in the group of its tracker project: the initiative.
  const projects = roots
    .filter(p => !g.manual(p))
    .flatMap(p => (p.project ? [projectGroup(p.project)] : []))
  const auto = [...new Map(projects.map(a => [a.id, a])).values()]
  const seen = new Set<string>()
  return [
    ...file.groups,
    ...auto.sort((a, b) => a.title.localeCompare(b.title)),
    { id: '', title: NOT_PLACED },
    { id: MAINTENANCE.id, title: MAINTENANCE.title },
  ].filter(({ id }) => !seen.has(id) && seen.add(id))
}

/**
 * The groups of the tree, in the order of tree.json, then the group "Not placed", then the
 * Maintenance group: the report pages of the ladders with no parent page. A manual group wins over
 * the Maintenance group. Empty groups are left out.
 */
export function layout(list: Page[], file: TreeFile): { groups: GroupNodes[]; loops: string[][] } {
  const { parent, also, loops } = parentsOf(list, file)
  const { roots, children } = relatives(list, parent)
  const node = (p: Page): TreeNode => ({
    key: p.key,
    page: p,
    children: inOrder(file, children.get(p.key) ?? []).map(node),
    also: [...(also.get(p.key) ?? [])].sort(),
  })
  const known = new Set(file.groups.map(g => g.id))
  const grouping: Grouping = {
    manual: p => [file.place[p.key]?.group].find(id => id && known.has(id)),
    maintenance: maintenanceReports(list, file),
  }
  const groups = groupList(file, roots, grouping)
    .map(g => ({ ...g, nodes: roots.filter(p => groupOf(p, grouping) === g.id) }))
    .filter(g => g.nodes.length)
    .map(g => ({ ...g, nodes: inOrder(file, g.nodes).map(node) }))
  return { groups, loops }
}

/** The problems of one entry of `place`. */
function placeErrors(key: string, place: Place, keys: Set<string>, ids: Set<string>): string[] {
  if (!keys.has(key)) return [`place: ${key} names no page`]
  const { parent, group } = place
  const out: string[] = []
  if (parent !== undefined && !keys.has(parent))
    out.push(`place: the parent ${parent} of ${key} names no page`)
  if (group !== undefined && !ids.has(group))
    out.push(`place: the group ${group} of ${key} is not in groups`)
  return out
}

/** The problems of the links of tree.json: the published pages, and the page above. */
function urlErrors(file: TreeFile): string[] {
  const bad = Object.entries(file.published).filter(([, p]) => !CLAUDE_URL.test(p?.url ?? ''))
  const out = bad.map(([key]) => `published: the url of ${key} must be an https://claude.ai/ URL`)
  if (file.up && !HTTP_URL.test(file.up.url)) out.push('up: the url must be an http or https URL')
  return out
}

/** The problems of tree.json against the pages. With `strict`, a root with no group is one too. */
export function treeErrors(list: Page[], file: TreeFile, strict = false): string[] {
  const keys = new Set(list.map(p => p.key))
  const idList = file.groups.map(g => g.id)
  const ids = new Set(idList)
  const { groups, loops } = layout(list, file)
  const lost = strict ? (groups.find(g => g.id === '')?.nodes ?? []) : []
  return [
    ...idList
      .filter((id, i) => idList.indexOf(id) !== i)
      .map(id => `groups: the id ${id} is in the list two times or more`),
    ...Object.entries(file.place).flatMap(([key, place]) => placeErrors(key, place, keys, ids)),
    ...loops.map(loop => `place: a loop of parents: ${loop.join(' → ')}`),
    ...techTree(list).loops.map(loop => `needs: a loop of ideas: ${loop.join(' → ')}`),
    ...urlErrors(file),
    ...ladderErrors(list, file),
    ...lost.map(n => `${n.key} is not placed: give it a group`),
  ]
}

/** The page key and the work item of the parent of a ladder: `prd/x#WI-3` → [`prd/x`, `WI-3`]. */
export function splitParent(parent: string): [string, string | undefined] {
  const i = parent.indexOf('#')
  return i < 0 ? [parent, undefined] : [parent.slice(0, i), parent.slice(i + 1)]
}

/** "WI-1 to WI-5", "WI-1 and WI-2", "WI-1", or "no work item". */
export function workItemRange(items: WorkItem[]): string {
  const ids = items.map(w => w.id)
  if (ids.length > 2) return `${ids[0]} to ${ids.at(-1)}`
  return ids.length ? ids.join(' and ') : 'no work item'
}

/** The problem of the parent of a ladder: it is not a page, or not a work item of the page. */
function parentErrors(key: string, l: Ladder, pages: Map<string, Page>): string[] {
  if (l.parent === undefined) return []
  const [at, wi] = splitParent(l.parent)
  const p = pages.get(at)
  if (!p) return [`artifacts: the parent ${l.parent} of ${key} names no page`]
  const items = p.workItems ?? []
  if (wi === undefined || items.some(w => w.id === wi)) return []
  return [
    `artifacts: the parent ${l.parent} of ${key} names no work item of ${at}: it has ${workItemRange(items)}`,
  ]
}

/** The problem of the report of a round: a page key names a report page, and each URL is on claude.ai. */
function reportErrors(key: string, r: Rung, pages: Map<string, Page>): string[] {
  if (!r.url.startsWith('quality/'))
    return CLAUDE_URL.test(r.url)
      ? []
      : [`artifacts: the url of round ${r.round} of ${key} must be an https://claude.ai/ URL`]
  return pages.get(r.url)?.kind === 'quality'
    ? []
    : [
        `artifacts: the report ${r.url} of round ${r.round} of ${key} names no page of the quality folder`,
      ]
}

/**
 * The problems of the ladders: a parent that is not a page or a work item, a bad URL, a page key
 * that names no report page, a round two times.
 */
function ladderErrors(list: Page[], file: TreeFile): string[] {
  const pages = new Map(list.map(p => [p.key, p]))
  return Object.entries(file.artifacts ?? {}).flatMap(([key, l]) => {
    const rounds = l.rungs.map(r => r.round)
    const twice = new Set(rounds.filter((n, i) => rounds.indexOf(n) !== i))
    return [
      ...parentErrors(key, l, pages),
      ...l.rungs.flatMap(r => reportErrors(key, r, pages)),
      ...[...twice].map(n => `artifacts: ${key} has round ${n} two times or more`),
    ]
  })
}

/** The count of the children of a node by kind, such as "2 ADRs · 1 design review". */
export function childCounts(node: TreeNode): string {
  const n = new Map<string, number>()
  for (const c of node.children) n.set(c.page.kind, (n.get(c.page.kind) ?? 0) + 1)
  return [...n]
    .sort((a, b) => (RANK[a[0]] ?? 99) - (RANK[b[0]] ?? 99) || a[0].localeCompare(b[0]))
    .map(([kind, count]) => {
      const [one, many] = NOUNS[kind] ?? [kind, `${kind}s`]
      return `${count} ${count === 1 ? one : many}`
    })
    .join(' · ')
}

export interface FeedRow extends Change {
  key: string
  /** The text of the link, when the row is not of a page: a polish round. */
  title?: string
  /** The link of the row, when the row is not of a page. */
  href?: string
}

/**
 * The changelog rows of all pages and the `more` rows (one for each polish round) from the 30 days
 * up to the newest change, newest first, 50 at most. The window ends at the newest change, not today, so a build is the same on each day.
 */
export function whatsNew(list: Page[], days = 30, max = 50, more: FeedRow[] = []): FeedRow[] {
  const rows = [
    ...list.flatMap(p =>
      p.changes.filter(c => isDate(c.date)).map((c, i) => ({ row: { key: p.key, ...c }, i })),
    ),
    ...more.filter(r => isDate(r.date)).map((row, i) => ({ row, i })),
  ]
  const newest = rows
    .map(r => r.row.date)
    .sort()
    .at(-1)
  if (!newest) return []
  const from = new Date(Date.parse(newest) - days * DAY).toISOString().slice(0, 10)
  return rows
    .filter(r => r.row.date >= from)
    .sort(
      (a, b) =>
        b.row.date.localeCompare(a.row.date) || a.row.key.localeCompare(b.row.key) || a.i - b.i,
    )
    .slice(0, max)
    .map(r => r.row)
}

/**
 * The keys in publish order: each parent before its children, the knowledge base page last. A
 * crumb links only up and only the knowledge base links down, so a page published in this order
 * links pages that have their URL already.
 */
export function publishOrder(list: Page[], file: TreeFile): string[] {
  const out: string[] = []
  const walk = (nodes: TreeNode[]) => {
    for (const n of nodes) {
      out.push(n.key)
      walk(n.children)
    }
  }
  for (const g of layout(list, file).groups) walk(g.nodes)
  return [...out, TREE_KEY]
}

/** One idea in the tech tree. */
export interface TechNode {
  page: Page
  /** The ideas that this idea needs, without a need that closes a loop. */
  needs: Page[]
  /** An idea that it needs is not accepted. */
  locked: boolean
}

/** The tech tree: the ideas in tiers, and one edge `[need, idea]` for each need. */
export interface TechTree {
  tiers: TechNode[][]
  edges: [string, string][]
  loops: string[][]
}

/**
 * The tech tree of the ideas. An idea is one tier after the last idea that it needs. With no need
 * in the repo, there is no tree. A need that closes a loop is in `loops` and not in the tree.
 */
export function techTree(list: Page[]): TechTree {
  const ideas = list
    .filter(p => p.kind === 'idea')
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.key.localeCompare(b.key))
  const byKey = new Map(ideas.map(p => [p.key, p]))
  const needs = new Map(
    ideas.map(p => [
      p.key,
      [...new Set(p.needs ?? [])].filter(k => k !== p.key && byKey.has(k)).sort(),
    ]),
  )
  const loops: string[][] = []
  const tier = new Map<string, number>()
  const walk = (key: string, path: string[]): number => {
    const done = tier.get(key)
    if (done !== undefined) return done
    let at = 0
    for (const need of [...needs.get(key)!]) {
      const from = path.indexOf(need)
      if (from === -1) at = Math.max(at, walk(need, [...path, need]) + 1)
      else {
        loops.push([...path.slice(from), need])
        needs.set(
          key,
          needs.get(key)!.filter(k => k !== need),
        )
      }
    }
    tier.set(key, at)
    return at
  }
  for (const p of ideas) walk(p.key, [p.key])
  const edges = ideas
    .flatMap(p => needs.get(p.key)!.map((n): [string, string] => [n, p.key]))
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  if (!edges.length) return { tiers: [], edges, loops }
  const tiers: TechNode[][] = []
  for (const page of ideas) {
    const list = needs.get(page.key)!.map(k => byKey.get(k)!)
    ;(tiers[tier.get(page.key)!] ??= []).push({
      page,
      needs: list,
      locked: list.some(n => n.state !== 'accepted'),
    })
  }
  return { tiers, edges, loops }
}
