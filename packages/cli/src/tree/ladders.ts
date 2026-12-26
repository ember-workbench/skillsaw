// The pure logic of the ladders of polish rounds: the rung of a round record, the key of a branch
// and the parent of a ladder. Like core.ts, it reads no file and runs no program.
import { UsageError } from '../core/command'
import type { RoundFinding } from '../polish/record'
import {
  splitParent,
  workItemRange,
  type FeedRow,
  type Ladder,
  type Page,
  type ParentFrom,
  type Rung,
  type RungFinding,
  type TreeFile,
  type WorkItem,
} from './core'

/** What a rung needs from a round record (`polish/record.ts`). */
export interface RoundLike {
  round: number
  rounds?: number
  head: string
  report?: string
  score?: { before: number | null; after: number | null }
  findings: RoundFinding[]
}

/** What the parent finder needs from one page: its key, its repo path and its work items. */
export interface PageRef {
  key: string
  /** The repo path of the page file, such as `docs/prd/2026-12-02-slug/index.html`. */
  path: string
  workItems: WorkItem[]
}

/** The order of the severities in the open counts of a rung. */
const SEVERITY_ORDER = ['Critical', 'Important', 'Nit']

/** The key of the ladder of a branch in `artifacts`: `polish/` and the branch as a slug. */
export const ladderKey = (branch: string) =>
  `polish/${
    branch
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'head'
  }`

/** The most characters of the finding text in a rung (NFR-4). */
export const FINDING_CHARS = 160

/** The text with one space for each run of white space, cut at `FINDING_CHARS` code points. */
function cut(text: string): string {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length <= FINDING_CHARS
    ? chars.join('')
    : `${chars.slice(0, FINDING_CHARS - 1).join('')}…`
}

/** A short copy of each finding of a record, in record order: the evidence of an insight refers to it. */
export function rungFindings(r: Pick<RoundLike, 'findings'>): RungFinding[] {
  return r.findings.map(f => ({
    pass: f.pass,
    severity: f.severity,
    ...(f.id === undefined ? {} : { id: f.id }),
    file: f.file,
    ...(f.line === undefined ? {} : { line: f.line }),
    state: f.state,
    finding: cut(f.finding),
  }))
}

/** The rung of one round record, on a date and by an author. */
export function rungOf(r: RoundLike, at: { date: string; author: string }): Rung {
  return {
    round: r.round,
    ...(r.rounds === undefined ? {} : { rounds: r.rounds }),
    date: at.date,
    author: at.author,
    url: r.report ?? '',
    head: r.head.slice(0, 7),
    health: [r.score?.before ?? null, r.score?.after ?? null],
    open: openCounts(r.findings),
    findings: rungFindings(r),
  }
}

/** The count of the findings that are not fixed, by severity, the most severe first. */
function openCounts(findings: RoundFinding[]): Record<string, number> {
  const counts = new Map<string, number>()
  for (const f of findings)
    if (f.state === 'not-fixed') counts.set(f.severity, (counts.get(f.severity) ?? 0) + 1)
  // A severity that is not in the order is the last.
  const rank = (s: string) => [...SEVERITY_ORDER, s].indexOf(s)
  return Object.fromEntries([...counts].sort((a, b) => rank(a[0]) - rank(b[0])))
}

/** "health 71 → 74", "health 74", or "no health". */
export function healthText([before, after]: Rung['health']): string {
  if (before !== null && after !== null) return `health ${before} → ${after}`
  const one = after ?? before
  return one === null ? 'no health' : `health ${one}`
}

/** The ladder with its keys in the order of the data model, and no key with no value. */
export function orderLadder(l: Ladder): Ladder {
  return {
    title: l.title,
    branch: l.branch,
    ...(l.pr === undefined ? {} : { pr: l.pr }),
    ...(l.prUrl ? { prUrl: l.prUrl } : {}),
    state: l.state,
    ...(l.closed ? { closed: l.closed } : {}),
    ...(l.parent === undefined ? {} : { parent: l.parent }),
    ...(l.parentFrom === undefined ? {} : { parentFrom: l.parentFrom }),
    rungs: l.rungs,
  }
}

/** The ladder with the rung: it replaces a rung of the same round. The rungs stay in round order. */
export function putRung(l: Ladder, rung: Rung): Ladder {
  const rungs = [...l.rungs.filter(r => r.round !== rung.round), rung]
  return { ...l, rungs: rungs.sort((a, b) => a.round - b.round) }
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const WI = /^WI-\d+$/

/** A repo path with no `./`, no `/index.html` and no `/` at the end. */
const bare = (path: string) =>
  path
    .replace(/^\.?\//, '')
    .replace(/[?].*$/, '')
    .replace(/\/index\.html$/, '')
    .replace(/\/+$/, '')

/** The page of a repo path, a page folder or a key. */
const pageAt = (pages: PageRef[], path: string) => {
  let target = path
  try {
    target = decodeURIComponent(path)
  } catch {
    // A path that is not URL-encoded stays as it is.
  }
  const want = bare(target)
  return pages.find(p => p.key === want || bare(p.path) === want)
}

/**
 * The parent of `--parent`: a page folder, a page file or a key, and an optional `#WI-n`.
 *
 * @throws UsageError when it names no page, or a work item that is not on the PRD.
 */
export function resolveParent(given: string, pages: PageRef[]): string {
  const [target, wi] = splitParent(given.trim())
  const ref = pageAt(pages, target)
  if (!ref)
    throw new UsageError(
      `--parent ${given}: ${target} is not a page of the tree: give a page folder, such as docs/prd/2026-12-02-slug, or its key`,
    )
  if (!wi) return ref.key
  if (!ref.workItems.some(w => w.id === wi))
    throw new UsageError(
      `--parent ${given}: ${wi} is not a work item of ${ref.key}: it has ${workItemRange(ref.workItems)}`,
    )
  return `${ref.key}#${wi}`
}

/** The input of the parent finder: the pull request, the pages and where the pages are published. */
export interface ParentInput {
  /** The body of the pull request. */
  body?: string
  branch: string
  pages: PageRef[]
  /** `tracker.pagesUrl` of the config. */
  pagesUrl?: string
  /** `published` of tree.json. */
  published: Record<string, { url: string }>
  /** The GitHub repo, `owner/name`: a GitHub link of a page counts only for this repo. */
  repo?: string
}

/** Each link of a Markdown text: link targets, http(s) URLs and repo paths, in text order. */
function linksOf(text: string): string[] {
  const re =
    /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|(https?:\/\/[^\s<>()[\]"'`]+)|((?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)+\/?(?:#WI-\d+)?)/g
  return [...text.matchAll(re)].map(m => (m[1] ?? m[2] ?? m[3]!).replace(/[.,;:!?]+$/, ''))
}

/** A URL with no fragment, no query and no `/` at the end, for a compare. */
const plainUrl = (url: string) =>
  url
    .replace(/[#?].*$/, '')
    .replace(/\/+$/, '')
    .toLowerCase()

/** The key of the published page with the URL, or undefined. */
function publishedKey(url: string, input: ParentInput): string | undefined {
  const same = (p: { url: string }) =>
    typeof p?.url === 'string' && plainUrl(p.url) === plainUrl(url)
  return Object.entries(input.published).find(([, p]) => same(p))?.[0]
}

/** The repo path of a page in a link to GitHub, or undefined for a link to another repo. */
function blobPath(url: string, repo: string | undefined): string | undefined {
  const blob = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/[^/]+\/(.+)$/.exec(url)
  if (!blob || (repo && blob[1]!.toLowerCase() !== repo.toLowerCase())) return undefined
  return blob[2]
}

/** The repo path that a link names: below `pagesUrl`, on GitHub, or a relative link. */
function pathOfLink(raw: string, input: ParentInput): string | undefined {
  const base = input.pagesUrl?.replace(/\/+$/, '')
  if (base && raw.startsWith(`${base}/`)) return raw.slice(base.length + 1)
  const isRelative = !SCHEME.test(raw) && !raw.startsWith('//')
  return blobPath(raw, input.repo) ?? (isRelative ? raw : undefined)
}

/** The page that a link names: a published page, or a page of the repo. */
function pageOfLink(raw: string, input: ParentInput): PageRef | undefined {
  const key = publishedKey(raw, input)
  if (key !== undefined) return input.pages.find(p => p.key === key)
  const path = pathOfLink(raw, input)
  return path === undefined ? undefined : pageAt(input.pages, path)
}

/** The parent that one link of the body names, or undefined. */
function parentOfLink(href: string, input: ParentInput): string | undefined {
  const [raw, frag] = splitParent(href)
  const ref = pageOfLink(raw, input)
  if (!ref) return undefined
  return frag && WI.test(frag) && ref.workItems.some(w => w.id === frag)
    ? `${ref.key}#${frag}`
    : ref.key
}

/** The work item whose `data-issue` is a ticket URL of the body, or has the ticket key of the branch. */
function parentOfTicket(input: ParentInput): string | undefined {
  const items = input.pages.flatMap(p =>
    p.workItems.filter(w => /^https?:\/\//.test(w.issue)).map(w => ({ key: p.key, w })),
  )
  const urls = linksOf(input.body ?? '')
    .filter(u => /^https?:\/\//.test(u))
    .map(plainUrl)
  const sameTicket = (issue: string) =>
    urls.some(u => u === issue || issue.startsWith(`${u}/`) || u.startsWith(`${issue}/`))
  const byUrl = items.find(i => sameTicket(plainUrl(i.w.issue)))
  if (byUrl) return `${byUrl.key}#${byUrl.w.id}`
  const keys = input.branch.match(/[a-z][a-z0-9]*-\d+/gi) ?? []
  const byKey = items.find(i => keys.some(k => new RegExp(`/${k}(?:[/#?]|$)`, 'i').test(i.w.issue)))
  return byKey ? `${byKey.key}#${byKey.w.id}` : undefined
}

/**
 * The parent of a new ladder: the first link of the pull request body to a page of this repo,
 * else the work item of the ticket. Undefined: the ladder goes to the Maintenance group.
 */
export function findParent(input: ParentInput): { parent: string; from: ParentFrom } | undefined {
  for (const href of linksOf(input.body ?? '')) {
    const parent = parentOfLink(href, input)
    if (parent) return { parent, from: 'pr-body' }
  }
  const ticket = parentOfTicket(input)
  return ticket ? { parent: ticket, from: 'ticket' } : undefined
}

// ---- the ladders in the knowledge base ----

/** One ladder of tree.json with its key. */
export interface LadderNode {
  key: string
  ladder: Ladder
}

/** The ladders of one page: with no work item, or under one work item of a PRD. */
export interface LadderBlock {
  page: string
  wi?: WorkItem
  ladders: LadderNode[]
}

const lastRung = (l: Ladder): Rung | undefined => l.rungs.at(-1)
const lastDate = (l: Ladder) => lastRung(l)?.date ?? ''
const firstDate = (l: Ladder) => l.rungs[0]?.date ?? ''

/** The page of a ladder and its work item, '' for no work item of the page. Undefined: no page. */
function placeOf(l: Ladder, pages: Map<string, Page>): { page: Page; wi: string } | undefined {
  if (l.parent === undefined) return undefined
  const [at, wi = ''] = splitParent(l.parent)
  const page = pages.get(at)
  return page && { page, wi: (page.workItems ?? []).some(w => w.id === wi) ? wi : '' }
}

const byKey = (a: LadderNode, b: LadderNode) => a.key.localeCompare(b.key)
const oldestFirst = (a: LadderNode, b: LadderNode) =>
  firstDate(a.ladder).localeCompare(firstDate(b.ladder)) || byKey(a, b)
const newestFirst = (a: LadderNode, b: LadderNode) =>
  lastDate(b.ladder).localeCompare(lastDate(a.ladder)) || byKey(a, b)

/** The blocks of a page: the block of the page itself, then one for each work item, in order. */
function blocksOf(page: Page, ladders: Map<string, LadderNode[]>): LadderBlock[] {
  const block = (id: string, wi: { wi?: WorkItem }): LadderBlock[] => {
    const nodes = ladders.get(id)
    return nodes ? [{ page: page.key, ...wi, ladders: nodes.sort(oldestFirst) }] : []
  }
  return [...block('', {}), ...(page.workItems ?? []).flatMap(wi => block(wi.id, { wi }))]
}

/**
 * The ladders by page, in blocks: the block of the page itself first, then one block for each
 * work item, in the order of the PRD. A parent that names no page puts the ladder with the ones
 * that have no parent: the Maintenance list, newest first. A work item that is not on its PRD puts
 * the ladder in the block of the page. `tree check` reports both.
 */
export function ladderTree(
  list: Page[],
  file: TreeFile,
): { byPage: Map<string, LadderBlock[]>; maintenance: LadderNode[] } {
  const pages = new Map(list.map(p => [p.key, p]))
  const placed = new Map<Page, Map<string, LadderNode[]>>()
  const maintenance: LadderNode[] = []
  for (const [key, ladder] of Object.entries(file.artifacts ?? {})) {
    const at = placeOf(ladder, pages)
    if (!at) {
      maintenance.push({ key, ladder })
      continue
    }
    const blocks = placed.get(at.page) ?? new Map<string, LadderNode[]>()
    blocks.set(at.wi, [...(blocks.get(at.wi) ?? []), { key, ladder }])
    placed.set(at.page, blocks)
  }
  return {
    byPage: new Map([...placed].map(([page, blocks]) => [page.key, blocksOf(page, blocks)])),
    maintenance: maintenance.sort(newestFirst),
  }
}

/** "WI-4", "WI-4 and WI-5" or "WI-1, WI-3 and WI-5". */
const listText = (ids: string[]) =>
  ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : (ids[0] ?? '')

/** The work items of a PRD that have no ladder, as a line, or '' when each has one. */
export function noPullRequest(p: Page, blocks: LadderBlock[]): string {
  const done = new Set(blocks.map(b => b.wi?.id))
  const idle = (p.workItems ?? []).filter(w => !done.has(w.id)).map(w => w.id)
  return idle.length ? `${listText(idle)}: no pull request yet.` : ''
}

/** The health after the last round of a ladder. */
const lastHealth = (l: Ladder) => {
  const r = lastRung(l)
  return r ? (r.health[1] ?? r.health[0]) : null
}

/** The roll-up of some ladders: the counts, the range of the last health and the open findings. */
export interface Roll {
  prs: number
  rounds: number
  low: number | null
  high: number | null
  open: Record<string, number>
}

export function rollUp(ladders: Ladder[]): Roll {
  const health = ladders.map(lastHealth).filter((h): h is number => h !== null)
  const open: Record<string, number> = {}
  for (const [sev, n] of ladders.flatMap(l => Object.entries(lastRung(l)?.open ?? {})))
    open[sev] = (open[sev] ?? 0) + n
  return {
    prs: ladders.length,
    rounds: ladders.reduce((n, l) => n + l.rungs.length, 0),
    low: health.length ? Math.min(...health) : null,
    high: health.length ? Math.max(...health) : null,
    open,
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "1 open Nit", "2 open Important · 1 open Nit", or '' with no open finding. */
const openText = (open: Record<string, number>) =>
  Object.entries(open)
    .filter(([, n]) => n > 0)
    .map(([sev, n]) => `${n} open ${sev}`)
    .join(' · ')

/** "3 PRs · 7 rounds · health 74–81 · 1 open Nit". With no `withOpen`, no open findings. */
export function rollText(r: Roll, withOpen: boolean): string {
  const health =
    r.low === null ? '' : r.low === r.high ? `health ${r.low}` : `health ${r.low}–${r.high}`
  return [count(r.prs, 'PR'), count(r.rounds, 'round'), health, withOpen ? openText(r.open) : '']
    .filter(Boolean)
    .join(' · ')
}

const STATE_LABEL: Record<Ladder['state'], string> = {
  open: 'Open',
  merged: 'Merged',
  closed: 'Closed',
}

/** The direction of a round: `up`, `down`, `same`, or '' when a health is missing. */
const direction = ([before, after]: Rung['health']) =>
  before === null || after === null ? '' : after > before ? 'up' : after < before ? 'down' : 'same'

/** The tag of a ladder: the PR state and the last health, and the direction of the last round. */
export function ladderTag(l: Ladder): { text: string; status: string } {
  const h = lastHealth(l)
  const r = lastRung(l)
  return {
    text: `${STATE_LABEL[l.state]}${h === null ? '' : ` · ${h}`}`,
    status: r ? direction(r.health) : '',
  }
}

/** "health 60 → 81" from the first round to the last, "health 81", or ''. */
function healthRange(l: Ladder): string {
  const last = lastHealth(l)
  if (last === null) return ''
  const first = l.rungs[0]?.health[0] ?? null
  return first === null ? `health ${last}` : `health ${first} → ${last}`
}

/** Where a ladder is in its loop and its last change, or when its pull request closed. */
function whenText(l: Ladder): string {
  if (l.state !== 'open') return l.closed ? `${l.state} ${l.closed}` : l.state
  const r = lastRung(l)
  if (!r) return ''
  return `${r.rounds ? `round ${r.round} of ${r.rounds} · ` : ''}changed ${r.date}`
}

/** "3 rounds · health 60 → 81 · 0 open · merged 2026-11-12." */
export function ladderFacts(l: Ladder): string {
  const open = openText(lastRung(l)?.open ?? {}) || '0 open'
  const parts = [count(l.rungs.length, 'round'), healthRange(l), open, whenText(l)]
  return `${parts.filter(Boolean).join(' · ')}.`
}

const ARROW: Record<string, string> = { up: '▲', down: '▼' }
const WORDS: Record<string, string> = { up: 'up', down: 'down', same: 'no change' }

/** The text of a rung link, such as "R2 74 ▲", and its title, such as "Round 2: health 74, up". */
export function rungLabel(r: Rung): { text: string; title: string } {
  const h = r.health[1] ?? r.health[0]
  const d = direction(r.health)
  if (h === null) return { text: `R${r.round}`, title: `Round ${r.round}: no health` }
  return {
    text: [`R${r.round}`, String(h), ARROW[d]].filter(Boolean).join(' '),
    title: `Round ${r.round}: health ${h}${WORDS[d] ? `, ${WORDS[d]}` : ''}`,
  }
}

/** The words of a round in a strip or a history line: "Round 2 · 74 ▲", or "Round 1" with no health. */
export function roundWords(r: Pick<Rung, 'round' | 'health'>): string {
  const h = r.health[1] ?? r.health[0]
  if (h === null) return `Round ${r.round}`
  return [`Round ${r.round} · ${h}`, ARROW[direction(r.health)]].filter(Boolean).join(' ')
}

/** The place of a round of a ladder, for the review of the round on the pull request. */
export interface ReviewPlace {
  /** From the group of the knowledge base to the round. The last crumb has no link. */
  crumbs: { label: string; href?: string }[]
  /** The rounds of the ladder before this one. */
  earlier: Pick<Rung, 'round' | 'health' | 'url'>[]
  /** The pane of the ladder in the knowledge base: "Knowledge base: WI-3". */
  kb: { label: string; href?: string }
  /** The date of the rung of the round, when tree.json has it. */
  date?: string
}

/** The label of a ladder: "#219 Export dialog with progress", or the title with no PR. */
export const ladderLabel = (l: Ladder) => (l.pr === undefined ? l.title : `#${l.pr} ${l.title}`)

/** One What's new row for each rung, newest first: the row links the report of the round. */
export function ladderFeed(file: TreeFile): FeedRow[] {
  const rows = Object.entries(file.artifacts ?? {}).flatMap(([key, l]) =>
    l.rungs.map(r => {
      const open = openText(r.open)
      const of = r.rounds ? ` of ${r.rounds}` : ''
      return {
        key,
        date: r.date,
        author: r.author,
        change: `Polish round ${r.round}${of}: ${healthText(r.health)}.${open ? ` ${open.replace(/ · /g, ', ')}.` : ''}`,
        title: ladderLabel(l),
        href: r.url,
      }
    }),
  )
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))
}
