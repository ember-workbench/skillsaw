// The pure logic of Coder insights: the record of a group, its evidence and its recurrence before
// and after its merge. Like ladders.ts, it reads no file and runs no program.
import { UsageError } from '../core/command'
import {
  INSIGHT_KINDS,
  INSIGHT_STATES,
  type Evidence,
  type Insight,
  type InsightKind,
  type Ladder,
  type TreeFile,
} from './core'

/** What `insights add --record` reads. The skill writes it. */
export interface InsightRecord {
  id: string
  title?: string
  kind?: InsightKind
  /** A run records a group as listed or open. sync and dismiss give the other states. */
  state?: 'listed' | 'open'
  pr?: number
  prUrl?: string
  evidence: Evidence[]
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/
const HTTPS = /^https:\/\/[^\s"<>]+$/
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isCount = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min

/**
 * Reads a record from JSON. It copies only the known fields, so an author in the file never goes
 * into tree.json (NFR-3).
 * @throws UsageError for a bad field, with its name.
 */
export function insightRecord(v: unknown): InsightRecord {
  const bad = (why: string) => new UsageError(`the insight record: ${why}`)
  if (!isObject(v)) throw bad('must be a JSON object')
  // The id is also the branch name insights/<id>.
  if (typeof v.id !== 'string' || !SLUG.test(v.id))
    throw bad('id must be a slug of a-z, 0-9 and -, such as console-log-in-src')
  if (v.title !== undefined && (typeof v.title !== 'string' || !v.title.trim()))
    throw bad('title must be text')
  if (v.kind !== undefined && !INSIGHT_KINDS.includes(v.kind as InsightKind))
    throw bad(`kind must be ${INSIGHT_KINDS.join(', ')}`)
  if (v.state !== undefined && v.state !== 'listed' && v.state !== 'open')
    throw bad('state must be listed or open')
  if (v.pr !== undefined && !isCount(v.pr, 1)) throw bad('pr must be a pull request number')
  if (v.prUrl !== undefined && (typeof v.prUrl !== 'string' || !HTTPS.test(v.prUrl)))
    throw bad('prUrl must be an https URL')
  const good = (e: unknown): e is Evidence =>
    isObject(e) &&
    typeof e.ladder === 'string' &&
    isCount(e.round, 1) &&
    isCount(e.index, 0) &&
    (e.after === undefined || typeof e.after === 'boolean')
  if (!Array.isArray(v.evidence) || !v.evidence.every(good))
    throw bad('evidence must be a list of { ladder, round, index, after }')
  return {
    id: v.id,
    ...(v.title === undefined ? {} : { title: v.title as string }),
    ...(v.kind === undefined ? {} : { kind: v.kind as InsightKind }),
    ...(v.state === undefined ? {} : { state: v.state }),
    ...(v.pr === undefined ? {} : { pr: v.pr as number }),
    ...(v.prUrl === undefined ? {} : { prUrl: v.prUrl as string }),
    evidence: v.evidence.map(e => ({
      ladder: e.ladder,
      round: e.round,
      index: e.index,
      ...(e.after ? { after: true } : {}),
    })),
  }
}

const evidenceKey = (e: Evidence) => `${e.ladder} round ${e.round} finding ${e.index}`

/** True when the evidence is a finding of a rung of the tree. */
export function isFinding(tree: TreeFile, e: Evidence): boolean {
  const rung = tree.artifacts?.[e.ladder]?.rungs.find(r => r.round === e.round)
  if (!rung) return false
  // shortcut: a rung from before 2026-12 has no findings list, so any index passes; WI-6 reads its report page.
  return rung.findings ? e.index < rung.findings.length : true
}

/** The group in a fixed field order, with no empty field. */
function ordered(g: Insight): Insight {
  return {
    title: g.title,
    ...(g.kind ? { kind: g.kind } : {}),
    state: g.state,
    ...(g.pr === undefined ? {} : { pr: g.pr }),
    ...(g.prUrl ? { prUrl: g.prUrl } : {}),
    dates: Object.fromEntries(INSIGHT_STATES.filter(s => g.dates[s]).map(s => [s, g.dates[s]])),
    ...(g.reason ? { reason: g.reason } : {}),
    evidence: g.evidence,
    ...(g.recurrence ? { recurrence: g.recurrence } : {}),
  }
}

/** Sets the state of a group and stamps its date. */
export const withState = (g: Insight, state: Insight['state'], day: string): Insight =>
  ordered({ ...g, state, dates: g.state === state ? g.dates : { ...g.dates, [state]: day } })

/**
 * The group of `record` in `tree`: a new group, or the group that exists with the new evidence,
 * state and pull request. The title and the kind of a group that exists stay. A record state
 * before the state of the group does not move the group back.
 * @throws UsageError for a dismissed group, or for evidence that is not a finding of a rung.
 */
export function putInsight(
  tree: TreeFile,
  record: InsightRecord,
  day: string,
  resolve: (e: Evidence) => boolean = e => isFinding(tree, e),
): Insight {
  const old = tree.insights?.[record.id]
  if (old?.state === 'dismissed')
    throw new UsageError(
      `${record.id} is dismissed (${old.reason ?? 'no reason'}), so a run does not record it again`,
    )
  const missing = record.evidence.find(e => !resolve(e))
  if (missing) throw new UsageError(`${evidenceKey(missing)} is not a finding of a rung`)
  if (!old && !(record.title && record.kind && record.state))
    throw new UsageError(`${record.id} is a new group: the record needs a title, kind and state`)
  const base: Insight = old ?? {
    title: record.title!,
    kind: record.kind!,
    state: record.state!,
    dates: { [record.state!]: day },
    evidence: [],
  }
  const seen = new Set(base.evidence.map(evidenceKey))
  const evidence = [...base.evidence, ...record.evidence.filter(e => !seen.has(evidenceKey(e)))]
  const g: Insight = {
    ...base,
    ...(record.pr === undefined ? {} : { pr: record.pr }),
    ...(record.prUrl ? { prUrl: record.prUrl } : {}),
    evidence,
  }
  // A group never moves back: listed, open, merged, measured is the order of INSIGHT_STATES.
  const rank = (s: Insight['state']) => INSIGHT_STATES.indexOf(s)
  const forward = record.state && rank(record.state) > rank(g.state)
  return withState(g, forward ? record.state! : g.state, day)
}

/** The keys of the polished PRs: ladders with a PR and a rung, not of an insights branch, by first round. */
function polished(ladders: Record<string, Ladder>): { key: string; date: string }[] {
  return Object.entries(ladders)
    .filter(
      ([, l]) => l.pr !== undefined && l.rungs.length > 0 && !l.branch.startsWith('insights/'),
    )
    .map(([key, l]) => ({ key, date: l.rungs.map(r => r.date).sort()[0]! }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))
}

/**
 * The count of the group in the 10 polished PRs up to `at`, and in the first 10 after it. A PR
 * first polished on the day `at` counts as before.
 */
export function recurrence(
  g: Insight,
  ladders: Record<string, Ladder>,
  at: string,
  withAfter = true,
): NonNullable<Insight['recurrence']> {
  const inGroup = new Set(g.evidence.map(e => e.ladder))
  const all = polished(ladders)
  const count = (prs: { key: string }[]): [number, number] => [
    prs.filter(p => inGroup.has(p.key)).length,
    prs.length,
  ]
  const before = count(all.filter(p => p.date <= at).slice(-10))
  if (!withAfter) return { before }
  return { before, after: count(all.filter(p => p.date > at).slice(0, 10)) }
}

/**
 * The group with its recurrence: before `today` for a group that is not merged, else before and
 * after its merge. A merged group with 10 polished PRs after its merge is measured.
 */
export function measure(g: Insight, ladders: Record<string, Ladder>, today: string): Insight {
  const merged = g.state === 'merged' || g.state === 'measured'
  const r = recurrence(g, ladders, (merged && g.dates.merged) || today, merged)
  const next = ordered({ ...g, recurrence: r })
  return g.state === 'merged' && r.after![1] >= 10 ? withState(next, 'measured', today) : next
}

/** "2 of 10", "3 of 10 → 1 of 6 so far" or "3 → 1 of 10 (−67%)". */
export function recurrenceText(g: Insight): string {
  const r = g.recurrence
  if (!r) return 'none'
  const [b, bt] = r.before
  if (!r.after) return `${b} of ${bt}`
  const [a, at] = r.after
  if (g.state !== 'measured') return `${b} of ${bt} → ${a} of ${at} so far`
  const head = bt === at ? `${b} → ${a} of ${at}` : `${b} of ${bt} → ${a} of ${at}`
  if (!b || !bt || !at) return head
  const pct = Math.round(((a / at - b / bt) / (b / bt)) * 100)
  return `${head} (${pct < 0 ? '−' : '+'}${Math.abs(pct)}%)`
}
