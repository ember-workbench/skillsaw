// links.json of the knowledge base (FR-1 and NFR-2 of the Kiln links PRD): one file next to
// tree.json that maps each issue to its work items, with the requirements, decisions and ADRs of
// each item, and the title and path of each PRD, ADR and one-pager. A reader such as Kiln gets the
// plan of an issue with one read, and the CLI never calls a tracker.
//
// Version 2 (FR-7 of the Kiln Tracker PRD) adds the three estimates, the team and the state of
// each work item, so the story stick of Kiln draws a plan with no server. Version 3 (2026-12-14)
// has the estimates in calendar days to Live, not in points: optimistic, likely and pessimistic.
//
// The file has sorted keys and no time, so a build with no change to a plan page writes nothing.
import { cardTitle, type Node } from '../core/html'
import type { Page } from './core'

export const LINKS_FILE = 'links.json'
export const LINKS_VERSION = 3

/** The kinds of the plan. A quality report or a walkthrough does not change the file. */
const PLAN_KINDS = new Set(['prd', 'adr', 'one-pager'])
/** The tracker keys that the file copies. pagesUrl stays out: a page link is not a plan fact. */
const TRACKER_KEYS = ['kind', 'space', 'issueUrl'] as const

const HTTP = /^https?:\/\/[^\s"'<>]+$/
/** An issue ID as Linear and Jira write it: the key of the team or project, a hyphen, a number. */
const ISSUE_ID = /^[A-Z][A-Z0-9_]*-\d+$/

export interface LinkedItem {
  title: string
  /** The data-issue of the card, or null. */
  issue: string | null
  reqs: string[]
  /** The decision cards that share a requirement with the item. */
  decisions: string[]
  /** The page keys of the p.adr links of those decision cards. */
  adrs: string[]
  depends: string[]
  /** The optimistic days to Live, the 10th percentile (data-estimate-min), or null. */
  min: number | null
  /** The likely days to Live (data-estimate). */
  median: number
  /** The pessimistic days to Live, the 90th percentile (data-estimate-max), or null. */
  max: number | null
  /** The data-team of the card. */
  team: string
  /** The data-state of the card, a state category of the Kiln tracker, or null. */
  state: string | null
}

export interface LinkedPage {
  title: string
  kind: string
  /** The repo path of the page, so a reader opens it with no config. */
  path: string
  /** The page key of the one-pager of a PRD, or null. */
  onePager: string | null
  /** The epic or project link of the header, or null. */
  tracker: { kind: string; url: string } | null
}

export interface Links {
  version: typeof LINKS_VERSION
  tracker: Partial<Record<(typeof TRACKER_KEYS)[number], string>> | null
  issues: Record<string, string[]>
  items: Record<string, LinkedItem>
  pages: Record<string, LinkedPage>
}

/** One page of the repo with its parsed document. */
export interface PlanSource {
  page: Page
  path: string
  doc: Node
}

/**
 * The issue ID of a data-issue value: the first part of its path with the form ABC-123, as
 * Linear and Jira use, or owner/name#123 for a GitHub issue or pull request. Any other value is
 * its own ID.
 */
export function issueId(value: string): string {
  if (ISSUE_ID.test(value)) return value
  if (!HTTP.test(value) || !URL.canParse(value)) return value
  const url = new URL(value)
  const parts = url.pathname.split('/').filter(Boolean)
  const github = url.hostname === 'github.com' ? githubIssue(parts) : undefined
  return github ?? parts.find(part => ISSUE_ID.test(part)) ?? value
}

/** `owner/name#123` from the path of a GitHub issue or pull request, or undefined. */
function githubIssue([owner, name, type = '', number = '']: string[]): string | undefined {
  return /^(issues|pull)$/.test(type) && /^\d+$/.test(number)
    ? `${owner}/${name}#${number}`
    : undefined
}

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
/** The days of an estimate attribute, or null when the card has none. */
const days = (value: string | undefined) =>
  value === undefined || value.trim() === '' ? null : Number(value)
const words = (value: string | undefined) => (value ?? '').split(/\s+/).filter(Boolean)

/** The tracker section of the config, with the keys that the file copies, or null. */
function trackerOf(raw: Record<string, unknown>): Links['tracker'] {
  const section = raw.tracker
  if (typeof section !== 'object' || section === null) return null
  const values = section as Record<string, unknown>
  const picked = Object.fromEntries(
    TRACKER_KEYS.filter(key => typeof values[key] === 'string').map(key => [key, values[key]]),
  )
  return Object.keys(picked).length ? picked : null
}

/** The first http(s) link of the tracker cell of a header, with its kind, or null. */
function headerTracker(doc: Node): LinkedPage['tracker'] {
  const dd = doc.findAll('dd').find(d => d.attrs['data-meta'] === 'tracker')
  const href = dd?.findAll('a').find(a => HTTP.test(a.attrs.href ?? ''))?.attrs.href
  return dd && href ? { kind: dd.attrs['data-tracker'] ?? '', url: href } : null
}

/** Gives the page key of a relative link in the page at the repo path `from`. */
type KeyOf = (from: string, href: string) => string | undefined

/** The page keys of the links of some elements. */
const linkKeys = (els: Node[], path: string, keyOf: KeyOf): string[] =>
  els
    .flatMap(el => el.findAll('a'))
    .map(a => keyOf(path, a.attrs.href ?? ''))
    .filter((key): key is string => key !== undefined)

function linkedPage({ page, path, doc }: PlanSource, keyOf: KeyOf): LinkedPage {
  const cell = doc.findAll('dd').find(d => d.attrs['data-meta'] === 'one-pager')
  const onePager = cell && page.kind === 'prd' ? linkKeys([cell], path, keyOf).find(Boolean) : null
  return {
    title: page.title,
    kind: page.kind,
    path,
    onePager: onePager ?? null,
    tracker: headerTracker(doc),
  }
}

interface Decision {
  id: string
  reqs: string[]
  adrs: string[]
}

const decisionsOf = ({ path, doc }: PlanSource, keyOf: KeyOf): Decision[] =>
  doc.findAll('article', 'decision').map(card => ({
    id: card.attrs.id ?? '',
    reqs: words(card.attrs['data-reqs']),
    adrs: linkKeys(card.findAll('p', 'adr'), path, keyOf),
  }))

/** The estimates of a card, in days to Live. */
const estimatesOf = ({ attrs }: Node): Pick<LinkedItem, 'min' | 'median' | 'max'> => ({
  min: days(attrs['data-estimate-min']),
  median: days(attrs['data-estimate']) ?? 0,
  max: days(attrs['data-estimate-max']),
})

/** The title of a card with no id at its start. */
function itemTitle(card: Node, id: string): string {
  const heading = cardTitle(card.findAll('h3')[0])
  return heading.startsWith(id) ? heading.slice(id.length).trim() : heading
}

/** One work item card, with the decisions of its PRD that share a requirement with it. */
function linkedItem(card: Node, decisions: Decision[]): LinkedItem {
  const text = (name: string) => flat(card.attrs[`data-${name}`] ?? '')
  const reqs = words(card.attrs['data-reqs'])
  const shared = decisions.filter(d => d.reqs.some(r => reqs.includes(r)))
  return {
    title: itemTitle(card, card.attrs.id ?? ''),
    issue: text('issue') || null,
    reqs,
    decisions: shared.map(d => d.id),
    adrs: [...new Set(shared.flatMap(d => d.adrs))],
    depends: words(card.attrs['data-depends']),
    ...estimatesOf(card),
    team: text('team'),
    state: text('state') || null,
  }
}

/** The work items of each issue. A map: an issue can have a name such as `constructor`. */
function issuesOf(items: [key: string, item: LinkedItem][]): Links['issues'] {
  const issues = new Map<string, string[]>()
  for (const [key, { issue }] of items) {
    if (issue === null) continue
    const id = issueId(issue)
    issues.set(id, [...(issues.get(id) ?? []), key])
  }
  return Object.fromEntries([...issues].map(([id, keys]) => [id, keys.sort()]))
}

/**
 * The links of the plan pages of a repo. `keyOf(from, href)` gives the page key of a relative
 * link in the page at the repo path `from`.
 */
export function linksOf(sources: PlanSource[], raw: Record<string, unknown>, keyOf: KeyOf): Links {
  const pages: Links['pages'] = {}
  const items: [key: string, item: LinkedItem][] = []
  for (const source of sources.filter(s => PLAN_KINDS.has(s.page.kind))) {
    const { key, kind } = source.page
    pages[key] = linkedPage(source, keyOf)
    if (kind !== 'prd') continue
    const decisions = decisionsOf(source, keyOf)
    for (const card of source.doc.findAll('article', 'work'))
      items.push([`${key}#${card.attrs.id ?? ''}`, linkedItem(card, decisions)])
  }
  return {
    version: LINKS_VERSION,
    tracker: trackerOf(raw),
    issues: issuesOf(items),
    items: Object.fromEntries(items),
    pages,
  }
}

/** A copy of a value with the keys of each object in sorted order. Arrays keep their order. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(key => [key, sortKeys((value as Record<string, unknown>)[key])]),
  )
}

/** The text of links.json: sorted keys, two spaces, and a new line at the end. */
export function linksText(links: Links): string {
  return `${JSON.stringify(sortKeys(links), null, 2)}\n`
}
