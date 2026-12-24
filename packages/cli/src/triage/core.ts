// The pure logic of a triage run: the types of triage.json, the score of an item, the rank, the
// summary and the rules that `triage check` applies. This file has no import, like the core of a
// design review, so a test can use it with no files.

export type ItemType = 'project' | 'epic'
export type ItemState = 'pending' | 'decided' | 'applied' | 'skipped'
export type VerdictKind = 'prd' | 'describe' | 'close' | 'keep' | 'merge' | 'split' | 'defer'
export type AppliedAction = 'comment' | 'status' | 'description' | 'move' | 'create' | 'label'

export const ITEM_TYPES: ItemType[] = ['project', 'epic']
export const STATES: ItemState[] = ['pending', 'decided', 'applied', 'skipped']
export const VERDICTS: VerdictKind[] = [
  'prd',
  'describe',
  'close',
  'keep',
  'merge',
  'split',
  'defer',
]
export const ACTIONS: AppliedAction[] = [
  'comment',
  'status',
  'description',
  'move',
  'create',
  'label',
]
export const RUN_STATUSES = ['open', 'done'] as const

/** What the tracker tells about an item when the agent reads it. */
export interface Signals {
  /** The date of the last update in the tracker. */
  updated: string
  description: 'none' | 'short' | 'ok'
  /** The owner in the tracker. '' is no owner. */
  owner: string
  targetDate?: string
  openIssues: number
  doneIssues: number
}

export interface Verdict {
  kind: VerdictKind
  reason: string
  /** prd: write the PRD later, or now in the run. */
  prd?: 'later' | 'inline'
  /** prd inline: the repo path of the PRD or one-pager folder. */
  prdPage?: string
  /** describe: the new interim description, in markdown. */
  description?: string
  /** merge: the item that gets the work. */
  into?: { id: string; url: string }
  /** split: the titles of the new items. */
  parts?: string[]
  /** defer: the date to look again. */
  until?: string
}

/** One write to the tracker. The agent records it right after the write, so a run never writes twice. */
export interface Applied {
  action: AppliedAction
  date: string
  detail: string
  url?: string
}

export interface InterviewRow {
  question: string
  answer: string
  /** User, Code, Tracker, Assumption, or the name of a document. */
  source: string
}

/** A project or an epic of the tracker. */
export interface Item {
  /** The key in the tracker. It is unique in the run. */
  id: string
  type: ItemType
  title: string
  url: string
  signals: Signals
  state: ItemState
  verdict?: Verdict
  interview?: InterviewRow[]
  applied?: Applied[]
}

export interface ChangeRow {
  date: string
  author: string
  change: string
}

/** The content of triage.json. */
export interface Run {
  title: string
  owner: string
  date: string
  status: (typeof RUN_STATUSES)[number]
  /** The filter of the run, as free text. */
  scope: string
  tracker: { kind: string; space: string }
  published?: { url: string; date: string }
  items: Item[]
  changelog: ChangeRow[]
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const HTTP_RE = /^https?:\/\/[^\s"<>]+$/
const DAY = 86_400_000

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// Date.parse reads YYYY-MM-DD as UTC, so the count of days does not change with the time zone.
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY)

/** How bad an item looks on the run date: a higher score is worse. Each point has a reason. */
export function score(item: Item, runDate: string): { score: number; reasons: string[] } {
  const s = item.signals
  const parts: [number, string][] = []
  const days = daysBetween(s.updated, runDate)
  const age = days > 180 ? 4 : days > 90 ? 3 : days > 30 ? 1 : 0
  if (age) parts.push([age, `No update for ${days} days`])
  if (s.description === 'none') parts.push([3, 'No description'])
  if (s.description === 'short') parts.push([1, 'Short description'])
  if (!s.owner) parts.push([2, 'No owner'])
  if (s.targetDate && s.targetDate < runDate && s.openIssues > 0)
    parts.push([
      2,
      `Target date ${s.targetDate} is past, with ${plural(s.openIssues, 'open issue')}`,
    ])
  if (s.openIssues === 0 && s.doneIssues === 0) parts.push([1, 'No issues'])
  return { score: parts.reduce((n, p) => n + p[0], 0), reasons: parts.map(p => p[1]) }
}

/** The items, worst first. A tie goes to the older update, then to the lower id. */
export function byScore(items: Item[], runDate: string): Item[] {
  // An update date that is not there sorts first: `runErrors` reports it, and the sort must not stop.
  const updated = (item: Item) => String(item.signals.updated ?? '')
  const scored = items.map(item => ({ item, n: score(item, runDate).score }))
  scored.sort(
    (a, b) =>
      b.n - a.n ||
      updated(a.item).localeCompare(updated(b.item)) ||
      a.item.id.localeCompare(b.item.id),
  )
  return scored.map(s => s.item)
}

/**
 * The items to do, in order. First the decided items: a run that stopped between two writes
 * continues there. Then the pending items, worst first.
 */
export function ranked(run: Run): Item[] {
  const of = (state: ItemState) =>
    byScore(
      run.items.filter(i => i.state === state),
      run.date,
    )
  return [...of('decided'), ...of('pending')]
}

/** The line that `next` shows first for a decided item. */
export const CONTINUE_REASON =
  'Decided, not applied: continue the writes that are not in the applied list'

/** The count of items by state and by verdict kind. */
export function summary(run: Run): {
  states: Record<ItemState, number>
  verdicts: Partial<Record<VerdictKind, number>>
} {
  const states = Object.fromEntries(STATES.map(s => [s, 0])) as Record<ItemState, number>
  const verdicts: Partial<Record<VerdictKind, number>> = {}
  for (const i of run.items) {
    states[i.state] = (states[i.state] ?? 0) + 1
    if (i.verdict) verdicts[i.verdict.kind] = (verdicts[i.verdict.kind] ?? 0) + 1
  }
  return { states, verdicts }
}

/** The element id of an item on the page: lower case, with a hyphen for each other character. */
export function itemSlug(id: string): string {
  return id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

const blank = (v: unknown) => typeof v !== 'string' || !v.trim()

function verdictErrors(v: Verdict): string[] {
  const out: string[] = []
  if (!VERDICTS.includes(v.kind)) out.push(`the verdict kind must be one of ${VERDICTS.join(', ')}`)
  if (blank(v.reason)) out.push('the verdict needs a reason')
  if (v.kind === 'prd' && v.prd !== 'later' && v.prd !== 'inline')
    out.push('a prd verdict needs prd: later or inline')
  if (v.kind === 'describe' && blank(v.description))
    out.push('a describe verdict needs a description')
  if (v.kind === 'merge' && (blank(v.into?.id) || !HTTP_RE.test(v.into?.url ?? '')))
    out.push('a merge verdict needs into: an id and an http(s) url')
  if (v.kind === 'split' && (!Array.isArray(v.parts) || v.parts.filter(p => !blank(p)).length < 2))
    out.push('a split verdict needs parts: two titles or more')
  if (v.until !== undefined && !DATE_RE.test(v.until)) out.push('until must be YYYY-MM-DD')
  return out
}

function signalErrors(s: Signals | undefined): string[] {
  if (!s || typeof s !== 'object') return ['it needs signals']
  const out: string[] = []
  if (!DATE_RE.test(s.updated ?? '')) out.push('signals.updated must be YYYY-MM-DD')
  if (!['none', 'short', 'ok'].includes(s.description))
    out.push('signals.description must be none, short or ok')
  if (typeof s.owner !== 'string') out.push('signals.owner must be a string ("" for no owner)')
  if (s.targetDate !== undefined && !DATE_RE.test(s.targetDate))
    out.push('signals.targetDate must be YYYY-MM-DD')
  for (const k of ['openIssues', 'doneIssues'] as const)
    if (!Number.isInteger(s[k]) || s[k] < 0) out.push(`signals.${k} must be a whole number`)
  return out
}

function appliedErrors(list: Applied[]): string[] {
  return list.flatMap((a, n) => {
    const at = `applied ${n + 1}`
    const out: string[] = []
    if (!ACTIONS.includes(a.action)) out.push(`${at}: action must be one of ${ACTIONS.join(', ')}`)
    if (!DATE_RE.test(a.date ?? '')) out.push(`${at}: date must be YYYY-MM-DD`)
    if (blank(a.detail)) out.push(`${at}: detail is empty`)
    if (a.url !== undefined && !HTTP_RE.test(a.url))
      out.push(`${at}: url must be an absolute http(s) URL`)
    return out
  })
}

function itemErrors(item: Item): string[] {
  const out: string[] = []
  if (!ITEM_TYPES.includes(item.type)) out.push('type must be project or epic')
  if (blank(item.title)) out.push('title is empty')
  if (!HTTP_RE.test(item.url ?? '')) out.push('url must be an absolute http(s) URL')
  out.push(...signalErrors(item.signals))
  if (!STATES.includes(item.state)) out.push(`state must be one of ${STATES.join(', ')}`)
  if ((item.state === 'decided' || item.state === 'applied') && !item.verdict)
    out.push(`the state ${item.state} needs a verdict`)
  if (item.verdict) out.push(...verdictErrors(item.verdict))
  const applied = item.applied ?? []
  if (item.state === 'applied' && !applied.length)
    out.push('the state applied needs one applied entry or more')
  out.push(...appliedErrors(applied))
  return out.map(e => `${item.id}: ${e}`)
}

function headerErrors(run: Run): string[] {
  const out: string[] = []
  for (const key of ['title', 'owner'] as const)
    if (blank(run[key])) out.push(`triage.json: ${key} is empty`)
  if (!DATE_RE.test(run.date ?? '')) out.push('triage.json: date must be YYYY-MM-DD')
  if (!RUN_STATUSES.includes(run.status)) out.push('triage.json: status must be open or done')
  if (run.published && !HTTP_RE.test(run.published.url ?? ''))
    out.push('triage.json: published.url must be an http(s) URL')
  if (!run.changelog.some(r => !blank(r.date) && !blank(r.author) && !blank(r.change)))
    out.push('triage.json: changelog needs one row or more of date, author and change')
  return out
}

/** The problems of a run. An empty list: the run is good. */
export function runErrors(run: Run): string[] {
  const out = headerErrors(run)
  const ids = new Set<string>()
  const slugs = new Set<string>()
  for (const item of run.items) {
    if (blank((item as Item | null)?.id)) {
      out.push('an item has no id')
      continue
    }
    if (ids.has(item.id)) out.push(`${item.id}: the id is in the run two times or more`)
    else if (slugs.has(itemSlug(item.id)))
      out.push(`${item.id}: the id gives the same element id as an other item`)
    ids.add(item.id)
    slugs.add(itemSlug(item.id))
    out.push(...itemErrors(item))
  }
  const open = run.items.filter(i => i && (i.state === 'pending' || i.state === 'decided'))
  if (run.status === 'done' && open.length)
    out.push(`the run is done but ${open.map(i => i.id).join(', ')} are pending or decided`)
  return out
}
