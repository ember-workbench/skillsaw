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

type Point = [points: number, reason: string]

const agePoints = (days: number): number => (days > 180 ? 4 : days > 90 ? 3 : days > 30 ? 1 : 0)

/** The points of a target date that is past, with work that is open. */
const targetPoints = ({ targetDate, openIssues }: Signals, runDate: string): Point[] =>
  targetDate && targetDate < runDate && openIssues > 0
    ? [[2, `Target date ${targetDate} is past, with ${plural(openIssues, 'open issue')}`]]
    : []

/** How bad an item looks on the run date: a higher score is worse. Each point has a reason. */
export function score(item: Item, runDate: string): { score: number; reasons: string[] } {
  const s = item.signals
  const days = daysBetween(s.updated, runDate)
  const parts: Point[] = [[agePoints(days), `No update for ${days} days`]]
  if (s.description === 'none') parts.push([3, 'No description'])
  if (s.description === 'short') parts.push([1, 'Short description'])
  if (!s.owner) parts.push([2, 'No owner'])
  parts.push(...targetPoints(s, runDate))
  if (s.openIssues === 0 && s.doneIssues === 0) parts.push([1, 'No issues'])
  const counted = parts.filter(([points]) => points > 0)
  return { score: counted.reduce((n, p) => n + p[0], 0), reasons: counted.map(p => p[1]) }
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

/** The messages of the rules that do not hold. */
const broken = (rules: [ok: boolean, message: string][]): string[] =>
  rules.filter(([ok]) => !ok).map(([, message]) => message)

const isDate = (v: unknown): boolean => DATE_RE.test(String(v ?? ''))
const isUrl = (v: unknown): boolean => HTTP_RE.test(String(v ?? ''))
const twoTitles = (v: Verdict) =>
  Array.isArray(v.parts) && v.parts.filter(p => !blank(p)).length >= 2

/** What a verdict needs for its kind, or none. */
function kindErrors(v: Verdict): string[] {
  switch (v.kind) {
    case 'prd':
      return broken([
        [v.prd === 'later' || v.prd === 'inline', 'a prd verdict needs prd: later or inline'],
      ])
    case 'describe':
      return broken([[!blank(v.description), 'a describe verdict needs a description']])
    case 'merge':
      return broken([
        [
          !blank(v.into?.id) && isUrl(v.into?.url),
          'a merge verdict needs into: an id and an http(s) url',
        ],
      ])
    case 'split':
      return broken([[twoTitles(v), 'a split verdict needs parts: two titles or more']])
    default:
      return []
  }
}

const verdictErrors = (v: Verdict): string[] => [
  ...broken([
    [VERDICTS.includes(v.kind), `the verdict kind must be one of ${VERDICTS.join(', ')}`],
    [!blank(v.reason), 'the verdict needs a reason'],
  ]),
  ...kindErrors(v),
  ...broken([[v.until === undefined || isDate(v.until), 'until must be YYYY-MM-DD']]),
]

const isCount = (n: number) => Number.isInteger(n) && n >= 0

function signalErrors(s: Signals | undefined): string[] {
  if (!s || typeof s !== 'object') return ['it needs signals']
  return broken([
    [isDate(s.updated), 'signals.updated must be YYYY-MM-DD'],
    [
      ['none', 'short', 'ok'].includes(s.description),
      'signals.description must be none, short or ok',
    ],
    [typeof s.owner === 'string', 'signals.owner must be a string ("" for no owner)'],
    [s.targetDate === undefined || isDate(s.targetDate), 'signals.targetDate must be YYYY-MM-DD'],
    [isCount(s.openIssues), 'signals.openIssues must be a whole number'],
    [isCount(s.doneIssues), 'signals.doneIssues must be a whole number'],
  ])
}

const appliedErrors = (list: Applied[]): string[] =>
  list.flatMap((a, n) =>
    broken([
      [ACTIONS.includes(a.action), `action must be one of ${ACTIONS.join(', ')}`],
      [isDate(a.date), 'date must be YYYY-MM-DD'],
      [!blank(a.detail), 'detail is empty'],
      [a.url === undefined || isUrl(a.url), 'url must be an absolute http(s) URL'],
    ]).map(e => `applied ${n + 1}: ${e}`),
  )

/** The state of an item is known, and the item has the parts that the state needs. */
function stateErrors({ state, verdict, applied: list }: Item): string[] {
  const applied = list ?? []
  const decided = state === 'decided' || state === 'applied'
  return [
    ...broken([
      [STATES.includes(state), `state must be one of ${STATES.join(', ')}`],
      [!decided || !!verdict, `the state ${state} needs a verdict`],
    ]),
    ...(verdict ? verdictErrors(verdict) : []),
    ...broken([
      [
        state !== 'applied' || applied.length > 0,
        'the state applied needs one applied entry or more',
      ],
    ]),
    ...appliedErrors(applied),
  ]
}

const itemErrors = (item: Item): string[] =>
  [
    ...broken([
      [ITEM_TYPES.includes(item.type), 'type must be project or epic'],
      [!blank(item.title), 'title is empty'],
      [isUrl(item.url), 'url must be an absolute http(s) URL'],
    ]),
    ...signalErrors(item.signals),
    ...stateErrors(item),
  ].map(e => `${item.id}: ${e}`)

const headerErrors = (run: Run): string[] =>
  broken([
    [!blank(run.title), 'title is empty'],
    [!blank(run.owner), 'owner is empty'],
    [isDate(run.date), 'date must be YYYY-MM-DD'],
    [RUN_STATUSES.includes(run.status), 'status must be open or done'],
    [!run.published || isUrl(run.published.url), 'published.url must be an http(s) URL'],
    [
      run.changelog.some(r => ![r.date, r.author, r.change].some(blank)),
      'changelog needs one row or more of date, author and change',
    ],
  ]).map(e => `triage.json: ${e}`)

/** The items of a run that are not done. A hand-written list can have a null in it. */
export const openItems = (run: Run): Item[] =>
  run.items.filter(i => i && (i.state === 'pending' || i.state === 'decided'))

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
  const open = openItems(run)
  if (run.status === 'done' && open.length)
    out.push(`the run is done but ${open.map(i => i.id).join(', ')} are pending or decided`)
  return out
}
