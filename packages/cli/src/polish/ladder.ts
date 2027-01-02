// `polish ladder open`, `polish ladder add` and `polish ladder sync`: the pull requests and the
// rungs of their polish rounds in tree.json. The pure logic is in tree/ladders.ts; this file reads
// the record, runs git and gh, and writes.
import { existsSync } from 'node:fs'
import { isAbsolute, join, posix } from 'node:path'
import { flag, required, type Args } from '../core/args'
import { UsageError, type IO } from '../core/command'
import { today } from '../core/repo'
import { CLAUDE_URL, type Ladder, type ParentFrom, type Rung } from '../tree/core'
import {
  findParent,
  ladderKey,
  orderLadder,
  putRung,
  resolveParent,
  rungOf,
  healthText,
} from '../tree/ladders'
import { ladderContext, reportPage, writeLadders } from '../tree/tree'
import type { Exec } from './exec'
import { resolveRepo } from './post'
import { NO_REPORT_PAGE, STATES, readRecord, reportKey, type RoundRecord } from './record'
import { readStack } from './stack'

/** The pull request of `gh pr view`. */
interface PrView {
  number: number
  title: string
  body: string
  url: string
}

/** The output of a git command in the repo, trimmed, or '' when it fails. */
function git(exec: Exec, cwd: string, args: string[]): string {
  const r = exec('git', ['-C', cwd, ...args])
  return r && r.code === 0 ? r.stdout.trim() : ''
}

const viewArgs = (target: string, fields: string, repo: string | undefined): string[] => [
  'pr',
  'view',
  target,
  '--json',
  fields,
  ...(repo ? ['--repo', repo] : []),
]

const textOr = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The pull request of a number or of the branch, or undefined with no gh or no pull request. */
function prView(exec: Exec, target: string, repo: string | undefined): PrView | undefined {
  const r = exec('gh', viewArgs(target, 'number,title,body,url', repo))
  if (!r || r.code !== 0) return undefined
  try {
    const { number, title, body, url } = JSON.parse(r.stdout) as Partial<PrView>
    if (!Number.isInteger(number)) return undefined
    return { number: number!, title: textOr(title), body: textOr(body), url: textOr(url) }
  } catch {
    return undefined
  }
}

const checkPr = (pr: string | undefined) => {
  if (pr !== undefined && !/^[1-9]\d*$/.test(pr))
    throw new UsageError('--pr must be a pull request number')
}

const FROM: Record<ParentFrom, (pr: string) => string> = {
  flag: () => 'from --parent',
  'pr-body': pr => `from the PR body of ${pr}`,
  ticket: pr => `from the ticket of ${pr}`,
}

/** The parent line of the output. */
function parentLine(l: Ladder): string {
  if (!l.parent) return 'parent: none: the ladder goes to the Maintenance group'
  const pr = l.pr ? `#${l.pr}` : 'the pull request'
  return `parent: ${l.parent} (${FROM[l.parentFrom ?? 'flag'](pr)})`
}

/** The parent: the one of `--parent`, else the one that the ladder has, else the one of the body. */
function parentOf(
  forced: string | undefined,
  ctx: ReturnType<typeof ladderContext>,
  old: Ladder | undefined,
  pull: { branch: string; body?: string; repo?: string },
): { parent: string; from: ParentFrom } | undefined {
  if (forced !== undefined) return { parent: forced, from: 'flag' }
  if (old) return old.parent === undefined ? undefined : parentOfLadder(old, old.parent)
  return findParent({
    ...pull,
    pages: ctx.pages,
    ...(ctx.pagesUrl ? { pagesUrl: ctx.pagesUrl } : {}),
    published: ctx.tree.published,
  })
}

const parentOfLadder = (l: Ladder, parent: string): { parent: string; from: ParentFrom } => ({
  parent,
  from: l.parentFrom ?? 'flag',
})

/** The facts of the pull request: from gh, else from `--pr`, else from the ladder that is there. */
function pullFacts(view: PrView | undefined, pr: string | undefined, old: Ladder | undefined) {
  const number = view?.number ?? (pr ? Number(pr) : old?.pr)
  // The title and the link of the old ladder are of its own pull request only.
  const same = old?.pr === undefined || old.pr === number ? old : undefined
  const { title, prUrl } = sameFacts(view, same)
  return {
    title,
    ...(number === undefined ? {} : { pr: number }),
    ...(prUrl ? { prUrl } : {}),
  }
}

/** The title and the link of the pull request, or the ones of its ladder. */
const sameFacts = (view: PrView | undefined, same: Ladder | undefined) => ({
  title: view?.title || same?.title || undefined,
  prUrl: view?.url || same?.prUrl,
})

/** The state and the rounds that a ladder keeps. A new ladder is open and has no round. */
const history = (old: Ladder | undefined): Pick<Ladder, 'state' | 'closed' | 'rungs'> =>
  old
    ? { state: old.state, ...(old.closed ? { closed: old.closed } : {}), rungs: old.rungs }
    : { state: 'open', rungs: [] }

/** One branch, with the number of its pull request when it is known. */
interface Layer {
  branch: string
  pr?: string
}

/** The current branch, with the pull request of `--pr`. */
function currentLayer(exec: Exec, args: Args, io: IO, action: 'open' | 'add'): Layer {
  const pr = flag(args, 'pr')
  checkPr(pr)
  const branch = git(exec, io.cwd, ['branch', '--show-current'])
  if (!branch) throw new UsageError(`polish ladder ${action} needs a branch: HEAD is detached`)
  return { branch, ...(pr === undefined ? {} : { pr }) }
}

/**
 * The ladder of the branch, with its key: the old one with the facts of the pull request now.
 * `open` reads the pull request that the branch has now. `add` reads the one of the ladder.
 */
function branchLadder(
  exec: Exec,
  args: Args,
  io: IO,
  { action, branch, pr }: Layer & { action: 'open' | 'add' },
) {
  const ctx = ladderContext(io.cwd)
  const given = flag(args, 'parent')
  // A bad --parent stops here, before the first call of gh.
  const forced = given === undefined ? undefined : resolveParent(given, ctx.pages)
  const key = ladderKey(branch)
  const old = ctx.tree.artifacts?.[key]
  const repo = flag(args, 'repo') ?? resolveRepo(exec, io.cwd)
  const known = action === 'add' && old?.pr ? String(old.pr) : branch
  const view = prView(exec, pr ?? known, repo)
  const found = parentOf(forced, ctx, old, pullOf(branch, view, repo))
  const { title = branch, ...pull } = pullFacts(view, pr, old)
  const parent = found ? { parent: found.parent, parentFrom: found.from } : {}
  const ladder: Ladder = { title, branch, ...pull, ...parent, ...history(old) }
  return { key, ladder, old }
}

/** The pull request, for the parent finder. */
const pullOf = (branch: string, view: PrView | undefined, repo: string | undefined) => ({
  branch,
  ...(view ? { body: view.body } : {}),
  ...(repo ? { repo } : {}),
})

/**
 * Records the pull request of the branch as a ladder with no rung, before its first polish round.
 * So the steps of a feature know each layer of its stack. A ladder that is there keeps its rungs.
 * A new pull request on the branch of a closed one opens the ladder again. With `--stack`, it
 * records each pull request of the stack in one write, so the stack has one change of tree.json.
 */
export function ladderOpen(exec: Exec, args: Args, io: IO): number {
  const opened = args.flags.stack
    ? openStack(exec, args, io)
    : [openOne(exec, args, io, currentLayer(exec, args, io, 'open'))]
  const paths = writeLadders(io.cwd, ladders => ({ ...ladders, ...Object.fromEntries(opened) }))
  for (const [key, l] of opened) {
    io.out(`${key}: ${l.pr === undefined ? 'no pull request' : `#${l.pr}`}`)
    io.out(parentLine(l))
  }
  written(io, paths)
  return 0
}

/** The key and the open ladder of one branch. */
function openOne(exec: Exec, args: Args, io: IO, layer: Layer): [string, Ladder] {
  const { key, ladder, old } = branchLadder(exec, args, io, { action: 'open', ...layer })
  const again = old !== undefined && old.pr !== ladder.pr
  const { closed, ...rest } = ladder
  return [key, orderLadder(again ? { ...rest, state: 'open' } : ladder)]
}

/** The ladder of each pull request of the stack of the current branch, bottom up. */
function openStack(exec: Exec, args: Args, io: IO): [string, Ladder][] {
  const one = ['pr', 'parent'].find(name => flag(args, name) !== undefined)
  if (one)
    throw new UsageError(
      `--${one} is for one pull request: with --stack, the parent comes from the body of each one`,
    )
  return readStack(exec, io.cwd, flag(args, 'repo')).map(p =>
    openOne(exec, args, io, {
      branch: p.head,
      ...(p.number === undefined ? {} : { pr: String(p.number) }),
    }),
  )
}

/** "round 2 of 5", or "round 2" with no round limit. */
const roundText = (r: Rung) => `round ${r.round}${r.rounds ? ` of ${r.rounds}` : ''}`

/**
 * The record of the file, when its report is published: a claude.ai URL, or a page key whose page
 * is in the quality folder.
 */
function publishedRecord(cwd: string, file: string): RoundRecord {
  const record = readRecord(isAbsolute(file) ? file : join(cwd, file))
  const key = reportKey(record)
  if (!key) {
    if (record.report && CLAUDE_URL.test(record.report)) return record
    throw new UsageError(
      `${file}: "report" must be the https://claude.ai/ URL of the published report, or the page key of a report in the quality folder: publish the report first, or run \`quality report\` with no --out`,
    )
  }
  const { path } = reportPage(cwd, key)
  if (!existsSync(join(cwd, path)))
    throw new UsageError(`${file}: ${posix.dirname(path)}: ${NO_REPORT_PAGE}`)
  return record
}

/**
 * Records the round of `--record` as a rung of the ladder of the branch. At the first rung, or with
 * `--parent`, it sets the parent; a later rung keeps it. The rung has the claude.ai URL of the
 * report, or the page key of its report page in the quality folder (`report=repo`). Nothing is
 * written when an input is bad.
 */
export function ladderAdd(exec: Exec, args: Args, io: IO, now: () => number): number {
  const record = publishedRecord(io.cwd, required(args, 'record'))
  const { key, ladder } = branchLadder(exec, args, io, {
    action: 'add',
    ...currentLayer(exec, args, io, 'add'),
  })
  const author = `${git(exec, io.cwd, ['config', 'user.name']) || 'unknown'} (agent)`
  const rung = rungOf(record, { date: today(new Date(now())), author })
  const paths = writeLadders(io.cwd, ladders => ({ ...ladders, [key]: putRung(ladder, rung) }))
  io.out(`${key}: ${roundText(rung)}, ${healthText(rung.health)}`)
  io.out(parentLine(ladder))
  io.out(findingsLine(record.findings))
  written(io, paths)
  return 0
}

/** "findings: 3 (1 fixed, 1 accepted, 1 not-fixed)", or "findings: 0". */
function findingsLine(findings: { state: string }[]): string {
  const counts = STATES.map(s => [s, findings.filter(f => f.state === s).length] as const)
  const parts = counts.filter(([, n]) => n > 0).map(([s, n]) => `${n} ${s}`)
  return `findings: ${findings.length}${parts.length ? ` (${parts.join(', ')})` : ''}`
}

/** The files that a ladder command wrote: the round commit stages them. */
function written(io: IO, paths: ReturnType<typeof writeLadders>) {
  io.out(`${paths.json}: written`)
  if (paths.kb) io.out(`${paths.kb}: built`)
  for (const page of paths.pages) io.out(`${page}: built`)
}

/** What `gh pr view --json state,mergedAt,closedAt` gives. */
interface PrTimes {
  state?: string
  mergedAt?: string | null
  closedAt?: string | null
}

/** The state of a pull request from the answer of gh, or undefined for no JSON or another state. */
function prState(out: string): PrChange | undefined {
  try {
    const v = JSON.parse(out) as PrTimes
    if (v.state === 'OPEN') return { state: 'open' }
    if (v.state === 'MERGED') return { state: 'merged', ...dated(v.mergedAt ?? v.closedAt) }
    return v.state === 'CLOSED' ? { state: 'closed', ...dated(v.closedAt) } : undefined
  } catch {
    return undefined
  }
}

/** The day of a time of GitHub. */
const dated = (time: unknown) => (textOr(time) ? { closed: textOr(time).slice(0, 10) } : {})

type PrChange = Pick<Ladder, 'state' | 'closed'>

/** The state of one pull request now, or why gh cannot read it. */
function readState(exec: Exec, pr: number, repo: string | undefined): PrChange | string {
  const r = exec('gh', viewArgs(String(pr), 'state,mergedAt,closedAt', repo))
  const state = r?.code === 0 ? prState(r.stdout) : undefined
  return state ?? (r?.stderr.trim() || 'no state in the answer')
}

/** Reads the state of the pull request of each open ladder, and prints it. */
function readStates(
  exec: Exec,
  ladders: Record<string, Ladder>,
  repo: string | undefined,
  io: IO,
): { changes: Map<string, PrChange>; failed: boolean } {
  const changes = new Map<string, PrChange>()
  let failed = false
  for (const [key, { state, pr }] of Object.entries(ladders)) {
    if (state !== 'open' || pr === undefined) continue
    const s = readState(exec, pr, repo)
    if (typeof s === 'string') {
      io.err(`#${pr}: cannot read the pull request: ${s}`)
      failed = true
    } else {
      io.out(`#${pr} ${s.state}${s.closed ? ` ${s.closed}` : ''}`)
      changes.set(key, s)
    }
  }
  return { changes, failed }
}

/**
 * Writes the state of the pull request of each open ladder: one `gh pr view` for each. It changes
 * only `state` and `closed`. Exit code 1 with no gh, or when gh cannot read a pull request.
 */
export function ladderSync(exec: Exec, args: Args, io: IO): number {
  if (!exec('gh', ['--version'])) {
    io.err(
      'polish ladder sync: gh is not available, so no state changes. Install gh, then run it again.',
    )
    return 1
  }
  const { tree } = ladderContext(io.cwd)
  const repo = flag(args, 'repo') ?? resolveRepo(exec, io.cwd)
  const { changes, failed } = readStates(exec, tree.artifacts ?? {}, repo, io)
  const paths = writeLadders(io.cwd, ladders => {
    for (const [key, s] of changes)
      ladders[key] = orderLadder({ ...ladders[key]!, closed: s.closed, state: s.state })
    return ladders
  })
  written(io, paths)
  return failed ? 1 : 0
}
