// The state of a landing (`land`): what each pull request of a stack waits for, and the one next
// action. Pure: `land.ts` reads gh and git. A merge needs green checks on the head and a verdict
// for the same change, from a verifier that did not write the code.

export const METHODS = ['squash', 'merge', 'rebase'] as const
export type Method = (typeof METHODS)[number]

/** The result of a verifier that ran the change as a user does. */
export interface Verdict {
  result: 'pass' | 'fail'
  /** Who verified: an agent, a model or a person. */
  by: string
  /** False: the verifier also wrote the code. Then a person must accept the verdict. */
  independent: boolean
  /** The person who accepts a verdict that is not independent. */
  acceptedBy?: string
  /** What the verifier ran, and what it saw. */
  checks: { command: string; result: string }[]
  notes?: string
  /** The head that the verifier ran. */
  head: string
  /** The digest of the own change of the pull request at that head. */
  change: string
}

/** One pull request of the run, bottom up. */
export interface LandPr {
  pr: number
  branch: string
  /** The commit where the own commits of the branch start, when the run started. */
  below: string
}

/** The file of a run, in the git folder. */
export interface LandRun {
  version: 1
  trunk: string
  method: Method
  /** False: the repo has no CI, so a head with no check can merge. */
  needsChecks: boolean
  prs: LandPr[]
  /** The last verdict of each pull request, by its number. */
  verdicts: Record<string, Verdict>
}

export interface Check {
  name: string
  state: 'pass' | 'fail' | 'wait'
}

/** What GitHub and git say about one pull request now. */
export interface PrFacts {
  title: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  draft: boolean
  base: string
  head: string
  /** `APPROVED`, `CHANGES_REQUESTED`, `REVIEW_REQUIRED` or ''. */
  review: string
  /** `MERGEABLE`, `CONFLICTING` or `UNKNOWN`. */
  mergeable: string
  /** `CLEAN`, `BEHIND`, `BLOCKED` and more. */
  mergeState: string
  checks: Check[]
  /** The digest of the own change at `head`. */
  change: string
  /** The commands that put the branch on the trunk. Empty: it is there. */
  move: string[]
}

export type RowState = 'merged' | 'ready' | 'waiting' | 'blocked'
export interface Row {
  pr: number
  branch: string
  title: string
  state: RowState
  /** Why it is not ready. */
  reasons: string[]
}

export type Action = 'merge' | 'move' | 'verify' | 'wait' | 'stop' | 'done'
export interface LandState {
  rows: Row[]
  action: Action
  /** The pull request of the action. */
  pr?: number
  /** The commands of the action, in order. */
  commands: string[]
}

const named = (checks: Check[], state: Check['state']) =>
  checks.filter(c => c.state === state).map(c => c.name)

/** Why the change needs a verifier, or undefined when the verdict is for this change. */
function needsVerify(v: Verdict | undefined, change: string): string | undefined {
  if (!v) return 'no verdict: a verifier must run the change'
  return v.change === change
    ? undefined
    : 'the change is different from the one that the verdict is for'
}

/** Why a verdict for this change does not let it merge, or undefined when it does. */
function badVerdict(v: Verdict | undefined, change: string): string | undefined {
  if (!v || v.change !== change) return undefined
  if (v.result === 'fail') return `the verdict of ${v.by} is fail`
  if (!v.independent && !v.acceptedBy)
    return `the verifier (${v.by}) also wrote the code: a person must accept the verdict`
  return undefined
}

/** What a person or a fix must change before the pull request can merge. */
function blockers(f: PrFacts, v: Verdict | undefined): string[] {
  const failed = named(f.checks, 'fail')
  return [
    f.state === 'CLOSED' && 'it is closed, and it did not merge',
    f.draft && 'it is a draft',
    f.review === 'CHANGES_REQUESTED' && 'a reviewer asks for changes',
    f.review === 'REVIEW_REQUIRED' && 'it waits for the review of a person',
    failed.length > 0 && `failed checks: ${failed.join(', ')}`,
    badVerdict(v, f.change),
  ].filter((r): r is string => typeof r === 'string')
}

/** What needs a verifier, or only time. */
function waits(f: PrFacts, v: Verdict | undefined, needsChecks: boolean): string[] {
  const open = named(f.checks, 'wait')
  return [
    needsVerify(v, f.change),
    open.length > 0 && `checks that run: ${open.join(', ')}`,
    !f.checks.length && needsChecks && 'no check ran on this head',
  ].filter((r): r is string => typeof r === 'string')
}

function rowOf({ pr, branch }: LandPr, f: PrFacts, run: LandRun): Row {
  const row = { pr, branch, title: f.title }
  if (f.state === 'MERGED') return { ...row, state: 'merged', reasons: [] }
  const blocked = blockers(f, run.verdicts[pr])
  if (blocked.length) return { ...row, state: 'blocked', reasons: blocked }
  const waiting = waits(f, run.verdicts[pr], run.needsChecks)
  return { ...row, state: waiting.length ? 'waiting' : 'ready', reasons: waiting }
}

/** What GitHub says about the merge of the lowest pull request, when its own state is ready. */
function mergeProblem(f: PrFacts): { action: 'wait' | 'stop'; reason: string } | undefined {
  if (f.mergeable === 'CONFLICTING')
    return { action: 'stop', reason: 'it has a conflict with the trunk' }
  if (f.mergeable === 'UNKNOWN' || f.mergeState === 'UNKNOWN')
    return { action: 'wait', reason: 'GitHub has not computed the merge yet' }
  if (f.mergeState === 'BLOCKED')
    return { action: 'stop', reason: 'a rule of the branch blocks the merge' }
  return undefined
}

/** The command that merges the head that was verified, and no later one. */
const mergeCommand = (pr: number, head: string, method: Method) =>
  `gh pr merge ${pr} --${method} --match-head-commit ${head}`

/** The next action for the lowest pull request that is not merged. */
function nextOf(row: Row, f: PrFacts, run: LandRun): Omit<LandState, 'rows'> {
  const at = { pr: row.pr, commands: [] }
  if (row.state === 'blocked') return { ...at, action: 'stop' }
  // The move makes a new head and starts the checks again, so it comes before a verifier and a wait.
  if (f.move.length) return { ...at, action: 'move', commands: f.move }
  if (needsVerify(run.verdicts[row.pr], f.change)) return { ...at, action: 'verify' }
  if (row.state === 'waiting')
    return { ...at, action: 'wait', commands: [`gh pr checks ${row.pr} --watch`] }
  const problem = mergeProblem(f)
  if (problem) {
    row.state = problem.action === 'stop' ? 'blocked' : 'waiting'
    row.reasons = [problem.reason]
    return { ...at, action: problem.action }
  }
  return { ...at, action: 'merge', commands: [mergeCommand(row.pr, f.head, run.method)] }
}

/** The state of each pull request, bottom up, and the next action. */
export function landState(run: LandRun, facts: PrFacts[]): LandState {
  const rows = run.prs.map((p, i) => rowOf(p, facts[i]!, run))
  const i = rows.findIndex(r => r.state !== 'merged')
  if (i < 0) return { rows, action: 'done', commands: [] }
  return { rows, ...nextOf(rows[i]!, facts[i]!, run) }
}
