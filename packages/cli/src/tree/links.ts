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
  if (
    url.hostname === 'github.com' &&
    /^(issues|pull)$/.test(parts[2] ?? '') &&
    /^\d+$/.test(parts[3] ?? '')
  )
    return `${parts[0]}/${parts[1]}#${parts[3]}`
  return parts.find(part => ISSUE_ID.test(part)) ?? value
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

/**
 * The links of the plan pages of a repo. `keyOf(from, href)` gives the page key of a relative
 * link in the page at the repo path `from`.
 */
export function linksOf(
  sources: PlanSource[],
  raw: Record<string, unknown>,
  keyOf: (from: string, href: string) => string | undefined,
): Links {
  const links: Links = {
    version: LINKS_VERSION,
    tracker: trackerOf(raw),
    issues: {},
    items: {},
    pages: {},
  }
  // A map and not an object: an issue can have a name such as `constructor`.
  const issues = new Map<string, string[]>()
  for (const { page, path, doc } of sources) {
    if (!PLAN_KINDS.has(page.kind)) continue
    const cell = (name: string) => doc.findAll('dd').find(d => d.attrs['data-meta'] === name)
    const onePager =
      page.kind === 'prd'
        ? (cell('one-pager')
            ?.findAll('a')
            .map(a => keyOf(path, a.attrs.href ?? ''))
            .find(Boolean) ?? null)
        : null
    links.pages[page.key] = {
      title: page.title,
      kind: page.kind,
      path,
      onePager,
      tracker: headerTracker(doc),
    }
    if (page.kind !== 'prd') continue

    const decisions = doc.findAll('article', 'decision').map(card => ({
      id: card.attrs.id ?? '',
      reqs: words(card.attrs['data-reqs']),
      adrs: card
        .findAll('p', 'adr')
        .flatMap(p => p.findAll('a'))
        .map(a => keyOf(path, a.attrs.href ?? ''))
        .filter((key): key is string => key !== undefined),
    }))
    for (const card of doc.findAll('article', 'work')) {
      const id = card.attrs.id ?? ''
      const heading = cardTitle(card.findAll('h3')[0])
      const reqs = words(card.attrs['data-reqs'])
      const shared = decisions.filter(d => d.reqs.some(r => reqs.includes(r)))
      const issue = flat(card.attrs['data-issue'] ?? '') || null
      const key = `${page.key}#${id}`
      links.items[key] = {
        title: heading.startsWith(id) ? heading.slice(id.length).trim() : heading,
        issue,
        reqs,
        decisions: shared.map(d => d.id),
        adrs: [...new Set(shared.flatMap(d => d.adrs))],
        depends: words(card.attrs['data-depends']),
        min: days(card.attrs['data-estimate-min']),
        median: days(card.attrs['data-estimate']) ?? 0,
        max: days(card.attrs['data-estimate-max']),
        team: flat(card.attrs['data-team'] ?? ''),
        state: flat(card.attrs['data-state'] ?? '') || null,
      }
      if (issue !== null) {
        const issueKey = issueId(issue)
        issues.set(issueKey, [...(issues.get(issueKey) ?? []), key])
      }
    }
  }
  links.issues = Object.fromEntries([...issues].map(([id, keys]) => [id, keys.sort()]))
  return links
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
