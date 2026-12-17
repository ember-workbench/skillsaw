// `polish ladder open`, `polish ladder add` and `polish ladder sync`: the pull requests and the
// rungs of their polish rounds in tree.json. The pure logic is in tree/ladders.ts; this file reads
// the record, runs git and gh, and writes.
import { existsSync } from 'node:fs'
import { isAbsolute, join, posix } from 'node:path'
import { flag, required, type Args } from '../core/args'
import { UsageError, type IO } from '../core/command'
import { today } from '../core/repo'
import { CLAUDE_URL, type Ladder, type ParentFrom } from '../tree/core'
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
import { NO_REPORT_PAGE, STATES, readRecord, reportKey } from './record'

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

/** The pull request of a number or of the branch, or undefined with no gh or no pull request. */
function prView(exec: Exec, target: string, repo: string | undefined): PrView | undefined {
  const fields = ['--json', 'number,title,body,url']
  const r = exec('gh', ['pr', 'view', target, ...fields, ...(repo ? ['--repo', repo] : [])])
  if (!r || r.code !== 0) return undefined
  try {
    const v = JSON.parse(r.stdout) as Partial<PrView>
    if (!Number.isInteger(v.number)) return undefined
    return {
      number: v.number!,
      title: typeof v.title === 'string' ? v.title : '',
      body: typeof v.body === 'string' ? v.body : '',
      url: typeof v.url === 'string' ? v.url : '',
    }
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
  if (old)
    return old.parent === undefined
      ? undefined
      : { parent: old.parent, from: old.parentFrom ?? 'flag' }
  return findParent({
    ...pull,
    pages: ctx.pages,
    ...(ctx.pagesUrl ? { pagesUrl: ctx.pagesUrl } : {}),
    published: ctx.tree.published,
  })
}

/** The facts of the pull request: from gh, else from `--pr`, else from the ladder that is there. */
function pullFacts(view: PrView | undefined, pr: string | undefined, old: Ladder | undefined) {
  const number = view?.number ?? (pr ? Number(pr) : old?.pr)
  // The title and the link of the old ladder are of its own pull request only.
  const same = old?.pr === undefined || old.pr === number ? old : undefined
  const prUrl = view?.url || same?.prUrl
  return {
    title: view?.title || same?.title || undefined,
    ...(number === undefined ? {} : { pr: number }),
    ...(prUrl ? { prUrl } : {}),
  }
}

/** The state and the rounds that a ladder keeps. A new ladder is open and has no round. */
const history = (old: Ladder | undefined): Pick<Ladder, 'state' | 'closed' | 'rungs'> =>
  old
    ? { state: old.state, ...(old.closed ? { closed: old.closed } : {}), rungs: old.rungs }
    : { state: 'open', rungs: [] }

/**
 * The ladder of the branch, with its key: the old one with the facts of the pull request now.
 * `open` reads the pull request that the branch has now. `add` reads the one of the ladder.
 */
function branchLadder(exec: Exec, args: Args, io: IO, action: 'open' | 'add') {
  const pr = flag(args, 'pr')
  checkPr(pr)
  const branch = git(exec, io.cwd, ['branch', '--show-current'])
  if (!branch) throw new UsageError(`polish ladder ${action} needs a branch: HEAD is detached`)
  const ctx = ladderContext(io.cwd)
  const given = flag(args, 'parent')
  // A bad --parent stops here, before the first call of gh.
  const forced = given === undefined ? undefined : resolveParent(given, ctx.pages)
  const key = ladderKey(branch)
  const old = ctx.tree.artifacts?.[key]
  const repo = flag(args, 'repo') ?? resolveRepo(exec, io.cwd)
  const known = action === 'add' && old?.pr ? String(old.pr) : branch
  const view = prView(exec, pr ?? known, repo)
  const found = parentOf(forced, ctx, old, {
    branch,
    ...(view ? { body: view.body } : {}),
    ...(repo ? { repo } : {}),
  })
  const { title = branch, ...pull } = pullFacts(view, pr, old)
  const ladder: Ladder = {
    title,
    branch,
    ...pull,
    ...(found ? { parent: found.parent, parentFrom: found.from } : {}),
    ...history(old),
  }
  return { key, ladder, old }
}

/**
 * Records the pull request of the branch as a ladder with no rung, before its first polish round.
 * So the steps of a feature know each layer of its stack. A ladder that is there keeps its rungs.
 * A new pull request on the branch of a closed one opens the ladder again.
 */
export function ladderOpen(exec: Exec, args: Args, io: IO): number {
  const { key, ladder, old } = branchLadder(exec, args, io, 'open')
  const again = old !== undefined && old.pr !== ladder.pr
  const { closed, ...rest } = ladder
  const next: Ladder = again ? { ...rest, state: 'open' } : ladder
  const paths = writeLadders(io.cwd, ladders => ({ ...ladders, [key]: orderLadder(next) }))
  io.out(`${key}: ${next.pr === undefined ? 'no pull request' : `#${next.pr}`}`)
  io.out(parentLine(next))
  written(io, paths)
  return 0
}

/**
 * Records the round of `--record` as a rung of the ladder of the branch. At the first rung, or with
 * `--parent`, it sets the parent; a later rung keeps it. The rung has the claude.ai URL of the
 * report, or the page key of its report page in the quality folder (`report=repo`). Nothing is
 * written when an input is bad.
 */
export function ladderAdd(exec: Exec, args: Args, io: IO, now: () => number): number {
  const file = required(args, 'record')
  const record = readRecord(isAbsolute(file) ? file : join(io.cwd, file))
  const report = reportKey(record)
  if (!report && !(record.report && CLAUDE_URL.test(record.report)))
    throw new UsageError(
      `${file}: "report" must be the https://claude.ai/ URL of the published report, or the page key of a report in the quality folder: publish the report first, or run \`quality report\` with no --out`,
    )
  const page = report ? reportPage(io.cwd, report) : undefined
  if (page && !existsSync(join(io.cwd, page.path)))
    throw new UsageError(`${file}: ${posix.dirname(page.path)}: ${NO_REPORT_PAGE}`)
  const { key, ladder } = branchLadder(exec, args, io, 'add')
  const author = `${git(exec, io.cwd, ['config', 'user.name']) || 'unknown'} (agent)`
  const rung = rungOf(record, { date: today(new Date(now())), author })
  const paths = writeLadders(io.cwd, ladders => ({ ...ladders, [key]: putRung(ladder, rung) }))
  const of = rung.rounds ? ` of ${rung.rounds}` : ''
  io.out(`${key}: round ${rung.round}${of}, ${healthText(rung.health)}`)
  io.out(parentLine(ladder))
  io.out(findingsLine(rung.findings ?? []))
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

/** The state of a pull request from `gh pr view --json state,mergedAt,closedAt`. */
function prState(out: string): { state: Ladder['state']; closed?: string } | undefined {
  try {
    const v = JSON.parse(out) as {
      state?: string
      mergedAt?: string | null
      closedAt?: string | null
    }
    const day = (t: string | null | undefined) =>
      typeof t === 'string' ? t.slice(0, 10) : undefined
    if (v.state === 'OPEN') return { state: 'open' }
    if (v.state === 'MERGED') return { state: 'merged', ...dated(day(v.mergedAt ?? v.closedAt)) }
    if (v.state === 'CLOSED') return { state: 'closed', ...dated(day(v.closedAt)) }
  } catch {
    // Not JSON: the caller reports it.
  }
  return undefined
}

const dated = (closed: string | undefined) => (closed ? { closed } : {})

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
  const changes = new Map<string, Pick<Ladder, 'state' | 'closed'>>()
  let failed = false
  for (const [key, l] of Object.entries(tree.artifacts ?? {})) {
    if (l.state !== 'open' || l.pr === undefined) continue
    const fields = ['--json', 'state,mergedAt,closedAt']
    const r = exec('gh', ['pr', 'view', String(l.pr), ...fields, ...(repo ? ['--repo', repo] : [])])
    const s = r && r.code === 0 ? prState(r.stdout) : undefined
    if (!s) {
      io.err(
        `#${l.pr}: cannot read the pull request: ${r?.stderr.trim() || 'no state in the answer'}`,
      )
      failed = true
      continue
    }
    io.out(`#${l.pr} ${s.state}${s.closed ? ` ${s.closed}` : ''}`)
    changes.set(key, s)
  }
  const paths = writeLadders(io.cwd, ladders => {
    for (const [key, s] of changes)
      ladders[key] = orderLadder({ ...ladders[key]!, closed: s.closed, state: s.state })
    return ladders
  })
  written(io, paths)
  return failed ? 1 : 0
}
