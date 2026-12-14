// The queue of `remediate threads`: the review comments of a pull request that need an answer.
// Pure: no I/O.

export const FROM = ['people', 'bots', 'all'] as const
export type From = (typeof FROM)[number]

export const STATES = ['fixed', 'declined', 'ticket', 'answered'] as const
export type State = (typeof STATES)[number]

export interface Comment {
  id: number | string
  author: string
  bot: boolean
  body: string
  /** The relation of the author to the repo on GitHub, for example `MEMBER` or `NONE`. */
  association?: string
  at?: string
  url?: string
}

/** One thread, review body or top-level comment, before the queue rules. */
export interface RawThread {
  id: string
  type: 'thread' | 'review' | 'comment'
  path?: string
  line?: number
  /** `null`: not known, because the source does not give it. */
  resolved: boolean | null
  outdated: boolean
  /** The GraphQL id of the thread, for `resolve`. */
  node?: string
  url?: string
  comments: Comment[]
}

export interface QueueItem extends RawThread {
  /** Who asks: a person, a bot, or a polish round whose finding is open. */
  from: 'person' | 'bot' | 'polish'
  /** The author of the first comment. */
  author: string
}

/** The counts of the comments that are not in the queue, by reason. */
export interface Skipped {
  resolved: number
  answered: number
  closed: number
  filtered: number
}

export interface Queue {
  pr?: number
  repo?: string
  source: 'graphql' | 'rest' | 'file'
  author?: string
  head?: string
  base?: string
  threads: QueueItem[]
  skipped: Skipped
  warnings: string[]
}

export interface Marker {
  skill?: string
  round?: number
  thread?: string
  state?: State
  authors?: string[]
  reviewer?: string
}

const SKILL = 'remediate-comments'
const MARKER = /<!-- skillsaw:review (\{.*?\}) -->/s

/**
 * The marker of a reply: an HTML comment with the round, the thread, the state, the author labs
 * and the reviewer as JSON (`cross-lab-review.md`). GitHub does not show it. Each `<` and `>` of
 * the JSON is an escape, so the comment cannot close early.
 */
export function replyMarker(data: Omit<Marker, 'skill'>): string {
  const json = JSON.stringify({ skill: SKILL, ...data })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
  return `<!-- skillsaw:review ${json} -->`
}

/** The marker of a comment, or undefined when it has none. */
export function markerOf(body: string): Marker | undefined {
  const m = MARKER.exec(body)
  if (!m) return undefined
  try {
    return JSON.parse(m[1]!) as Marker
  } catch {
    return undefined
  }
}

const WRITERS = ['OWNER', 'MEMBER', 'COLLABORATOR']

/**
 * True when a hidden marker of the comment counts: the author is a bot, the author of the pull
 * request, or a person with write access. A different person can write the same HTML comment, and
 * must not remove a thread from the queue with it. With no `author` (a comments file), each
 * comment counts.
 */
export const trusted = (c: Comment, author: string | undefined) =>
  author === undefined || c.bot || c.author === author || WRITERS.includes(c.association ?? '')

/** True for a reply that this skill wrote. */
export const isReply = (c: Comment, author: string | undefined) =>
  markerOf(c.body)?.skill === SKILL && trusted(c, author)

const BY_USER = /^🪚 skillsaw review\n+/
const SEVERITY = '(?:Critical|Important|Nit)'
const PASS = '(?:Simplify|Code quality|Code review|Security review)'
/** The first line of a polish finding: of `polish review` now, and of its earlier version. */
const FINDING = new RegExp(
  `^(?:\\S+ \\*\\*${SEVERITY}\\*\\* · .*round \\d+|\\*\\*${PASS}\\*\\* · ${SEVERITY})`,
)
const POLISH_STATE = /(?:^|\n)(?:\*\*State\*\* \S+ )?(Fixed in|Accepted|Not fixed)\b/

const polishText = (body: string) => body.replace(BY_USER, '')
const isFinding = (c: Comment) => FINDING.test(polishText(c.body))
/** The state of the reply of a polish round to its finding, or undefined for other text. */
const polishState = (c: Comment) => POLISH_STATE.exec(polishText(c.body))?.[1]

/** True when a polish finding is closed: its last comment is a state reply of Fixed or Accepted. */
function closedFinding(t: RawThread): boolean {
  const last = t.comments.at(-1)!
  if (t.comments.length === 1) return false
  const state = polishState(last)
  return state !== undefined && state !== 'Not fixed'
}

/** True for a comment of a skillsaw skill: a polish review, a stack summary or a reply. */
const isSkillsaw = (c: Comment) => /<!-- skillsaw:/.test(c.body) || BY_USER.test(c.body)

export interface QueueOptions {
  /** The author of the pull request. */
  author?: string
  from: From
}

type Verdict = Exclude<keyof Skipped, 'filtered'> | QueueItem['from']

/** Why a thread is not in the queue, or who asks. */
function verdict(t: RawThread, named: Set<string>, author: string | undefined): Verdict {
  const [first, last] = [t.comments[0]!, t.comments.at(-1)!]
  if (t.resolved === true) return 'resolved'
  // A reply in a thread is its last comment. A reply to a top-level comment names it.
  if (isReply(last, author) || (t.type !== 'thread' && named.has(t.id))) return 'answered'
  const polish = isFinding(first)
  const stateLast = polish && (t.comments.length === 1 || polishState(last) !== undefined)
  if (stateLast) return closedFinding(t) ? 'closed' : 'polish'
  if (t.comments.length > 1 && !last.bot && last.author === author) return 'answered'
  if (polish) return 'polish'
  return first.bot ? 'bot' : 'person'
}

const wanted = (from: QueueItem['from'], want: From) =>
  want === 'all' || (want === 'people' ? from === 'person' : from !== 'person')

/**
 * The queue: each thread that is not resolved, not answered and not a closed polish finding, from
 * the people or the bots that `from` selects. A review body or a top-level comment of the author
 * of the pull request, or of a skillsaw skill, is not a request: it is not counted.
 */
export function buildQueue(
  raw: RawThread[],
  { author, from }: QueueOptions,
): Pick<Queue, 'threads' | 'skipped'> {
  const skipped: Skipped = { resolved: 0, answered: 0, closed: 0, filtered: 0 }
  // A reply to a review body or a top-level comment names it in its marker.
  const named = new Set(
    raw.flatMap(t =>
      t.comments.map(c => (isReply(c, author) ? markerOf(c.body)!.thread : undefined)),
    ),
  )
  const threads: QueueItem[] = []
  for (const t of raw) {
    const first = t.comments[0]
    if (!first?.body.trim()) continue
    const own = first.author === author || (isSkillsaw(first) && trusted(first, author))
    if (t.type !== 'thread' && own) continue
    const v = verdict(t, named as Set<string>, author)
    if (v === 'resolved' || v === 'answered' || v === 'closed') skipped[v]++
    else if (!wanted(v, from)) skipped.filtered++
    else threads.push({ ...t, from: v, author: first.author })
  }
  return { threads, skipped }
}
