// The gh and git work of `land`: the file of a run, the facts of each pull request and the
// commands that move a branch to the trunk. It reads only: an agent runs the commands.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { flag, required, type Args } from '../core/args'
import { UsageError, type IO } from '../core/command'
import type { Exec } from '../polish/exec'
import { ownDiff } from '../polish/own-diff'
import { text } from '../quality/report-types'
import { git, isAncestor, sha, stackOf } from '../polish/wave'
import {
  landState,
  METHODS,
  type Check,
  type LandPr,
  type LandRun,
  type LandState,
  type Method,
  type PrFacts,
  type Verdict,
} from './plan'

const FILE = 'skillsaw/land.json'
const short = (s: string) => s.slice(0, 9)

/** The file of the run. Each worktree of the repo has the same one, and git never shares it. */
function runFile(exec: Exec, cwd: string): string {
  const dir = git(exec, cwd, ['rev-parse', '--git-common-dir'])
  if (!dir) throw new UsageError('land needs a git repo')
  return resolve(cwd, dir, FILE)
}

function readRun(exec: Exec, cwd: string): { file: string; run: LandRun } {
  const file = runFile(exec, cwd)
  if (!existsSync(file)) throw new UsageError('no landing is open: run `land start`')
  return { file, run: JSON.parse(readFileSync(file, 'utf8')) as LandRun }
}

function writeRun(file: string, run: LandRun): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`)
}

/** The full SHA of a branch on the remote, as the last fetch gave it. */
function remoteHead(exec: Exec, cwd: string, branch: string): string {
  const head = sha(exec, cwd, `refs/remotes/origin/${branch}`)
  if (!head) throw new UsageError(`origin/${branch} is not there: run \`git fetch origin\``)
  return head
}

const mergeBase = (exec: Exec, cwd: string, a: string, b: string): string => {
  const base = git(exec, cwd, ['merge-base', a, b])
  if (!base) throw new UsageError(`${short(a)} and ${short(b)} have no common commit`)
  return base
}

/** The method of `--method`, else of `land.method` of the config, else squash. */
function methodOf(args: Args, config: Record<string, unknown>): Method {
  const given = flag(args, 'method') ?? (config.land as { method?: unknown } | undefined)?.method
  const method = given ?? 'squash'
  if (METHODS.includes(method as Method)) return method as Method
  throw new UsageError(`the merge method must be one of ${METHODS.join(', ')}`)
}

/** The pull requests of the stack, each with the commit where its own commits start. */
function landPrs(exec: Exec, args: Args, cwd: string): { trunk: string; prs: LandPr[] } {
  const stack = stackOf(exec, args, cwd)
  const trunk = stack[0]!.base
  let below = mergeBase(
    exec,
    cwd,
    remoteHead(exec, cwd, trunk),
    remoteHead(exec, cwd, stack[0]!.head),
  )
  const prs = stack.map((p, i) => {
    if (p.number === undefined) throw new UsageError(`${p.head} has no pull request`)
    const head = remoteHead(exec, cwd, p.head)
    if (i > 0 && !isAncestor(exec, cwd, below, head))
      throw new UsageError(
        `${p.head} is not on the head of ${p.base}: restack the stack (\`polish stack status\`), then push it`,
      )
    const pr = { pr: p.number, branch: p.head, below }
    below = head
    return pr
  })
  return { trunk, prs }
}

/** The run of the repo, when one of its pull requests is not merged. */
function openRun(exec: Exec, cwd: string, repo: string | undefined): LandRun | undefined {
  if (!existsSync(runFile(exec, cwd))) return undefined
  const { run } = readRun(exec, cwd)
  return run.prs.some(p => prView(exec, p.pr, repo).state === 'OPEN') ? run : undefined
}

/**
 * True when the open run has each pull request of the stack. Another open run stops the start.
 * This reads only the numbers: after a move, the upper branches are not on the branch below them.
 */
function isOpen(exec: Exec, args: Args, cwd: string): boolean {
  const old = openRun(exec, cwd, flag(args, 'repo'))
  if (!old) return false
  const numbers = old.prs.map(p => p.pr)
  if (stackOf(exec, args, cwd).every(p => numbers.includes(p.number!))) return true
  throw new UsageError(
    `a landing of ${numbers.map(n => `#${n}`).join(', ')} is open: give --restart to replace it`,
  )
}

/**
 * `land start`: writes the run of the stack. It must run before the first merge, because it keeps
 * where the own commits of each branch start. An open run of the same stack stays.
 */
export function landStart(exec: Exec, args: Args, io: IO, config: Record<string, unknown>): number {
  const method = methodOf(args, config)
  if (!args.flags.restart && isOpen(exec, args, io.cwd)) {
    io.out('This landing is open already, and it did not change.')
    return 0
  }
  const { trunk, prs } = landPrs(exec, args, io.cwd)
  const needsChecks = !args.flags['no-checks']
  const run: LandRun = { version: 1, trunk, method, needsChecks, prs, verdicts: {} }
  writeRun(runFile(exec, io.cwd), run)
  prs.forEach((p, i) => io.out(`${i + 1}. #${p.pr} ${p.branch}`))
  io.out(`Lands on ${trunk}, method ${method}.`)
  return 0
}

/** A GitHub check run or commit status, as `statusCheckRollup` gives it. */
interface RawCheck {
  name?: string
  context?: string
  workflowName?: string
  status?: string
  conclusion?: string
  state?: string
  startedAt?: string
}

const PASSED = ['SUCCESS', 'NEUTRAL', 'SKIPPED']

function checkState(c: RawCheck): Check['state'] {
  if (c.context !== undefined)
    return c.state === 'SUCCESS'
      ? 'pass'
      : ['PENDING', 'EXPECTED'].includes(c.state ?? '')
        ? 'wait'
        : 'fail'
  if (c.status !== 'COMPLETED') return 'wait'
  return PASSED.includes(c.conclusion ?? '') ? 'pass' : 'fail'
}

/** The checks of a head. A check that ran again counts one time, with its last run. */
export function checksOf(raw: RawCheck[]): Check[] {
  const last = new Map<string, { at: string; check: Check }>()
  for (const c of raw) {
    const name = c.context ?? c.name ?? 'check'
    const key = `${c.workflowName ?? ''}/${name}`
    const at = c.startedAt ?? ''
    const old = last.get(key)
    if (!old || at >= old.at) last.set(key, { at, check: { name, state: checkState(c) } })
  }
  return [...last.values()].map(v => v.check)
}

const FIELDS =
  'title,state,isDraft,baseRefName,headRefOid,reviewDecision,mergeable,mergeStateStatus,statusCheckRollup'

interface PrJson {
  title: string
  state: PrFacts['state']
  isDraft: boolean
  baseRefName: string
  headRefOid: string
  reviewDecision: string | null
  mergeable: string
  mergeStateStatus: string
  statusCheckRollup: RawCheck[] | null
}

function prView(exec: Exec, pr: number, repo: string | undefined): PrJson {
  const r = exec('gh', [
    'pr',
    'view',
    String(pr),
    '--json',
    FIELDS,
    ...(repo ? ['--repo', repo] : []),
  ])
  if (r?.code !== 0)
    throw new UsageError(
      `cannot read pull request ${pr}: ${r?.stderr.trim() || 'gh is not installed'}`,
    )
  return JSON.parse(r.stdout) as PrJson
}

/** Where the own commits of a pull request start at a head: after the branch below, else after the trunk. */
function startOf(exec: Exec, cwd: string, at: { p: LandPr; head: string; trunk: string }): string {
  const { p, head, trunk } = at
  const onOldBelow = isAncestor(exec, cwd, p.below, head) && !isAncestor(exec, cwd, p.below, trunk)
  return onOldBelow ? p.below : mergeBase(exec, cwd, trunk, head)
}

/** The digest of the own change of a pull request. A rebase with no conflict keeps it. */
function changeOf(exec: Exec, cwd: string, below: string, head: string): string {
  const diff = ownDiff(exec, cwd, { below, head })
  if (diff === undefined) throw new UsageError(`cannot read the diff of ${short(head)}`)
  return createHash('sha256').update(diff).digest('hex')
}

/** The commands that put the lowest open pull request on the trunk, or nothing when it is there. */
function moveCommands(
  exec: Exec,
  cwd: string,
  at: { p: LandPr; view: PrJson; trunkName: string; trunk: string; start: string },
): string[] {
  const { p, view, trunkName, trunk, start } = at
  const head = view.headRefOid
  const edit = view.baseRefName === trunkName ? [] : [`gh pr edit ${p.pr} --base ${trunkName}`]
  const stale = !isAncestor(exec, cwd, start, trunk)
  const late =
    (view.mergeStateStatus === 'BEHIND' || view.mergeable === 'CONFLICTING') && start !== trunk
  if (!stale && !late) return edit
  return [
    // The base first: a workflow for pull requests on the trunk then runs for the push.
    ...edit,
    // With no branch checked out, a local branch with its own commits does not change.
    `git checkout --detach ${head}`,
    `git rebase --onto origin/${trunkName} ${start}`,
    `git push --force-with-lease=${p.branch}:${head} origin HEAD:refs/heads/${p.branch}`,
  ]
}

/** The facts of each pull request of the run. Only the lowest open one gets a move. */
function readFacts(exec: Exec, cwd: string, run: LandRun, repo: string | undefined): PrFacts[] {
  const trunk = remoteHead(exec, cwd, run.trunk)
  let lowest = true
  return run.prs.map(p => {
    const view = prView(exec, p.pr, repo)
    const { headRefOid: head, state } = view
    const facts = {
      title: view.title,
      state,
      draft: view.isDraft,
      base: view.baseRefName,
      head,
      review: view.reviewDecision ?? '',
      mergeable: view.mergeable,
      mergeState: view.mergeStateStatus,
      checks: checksOf(view.statusCheckRollup ?? []),
    }
    if (state === 'MERGED') {
      // A merge into the branch below is not a landing: the trunk does not have the code.
      if (view.baseRefName !== run.trunk)
        throw new UsageError(
          `#${p.pr} merged into ${view.baseRefName}, and not into ${run.trunk}: a person must correct this`,
        )
      return { ...facts, change: '', move: [] }
    }
    if (!sha(exec, cwd, head))
      throw new UsageError(
        `the head of #${p.pr} is not in the local repo: run \`git fetch origin\``,
      )
    const start = startOf(exec, cwd, { p, head, trunk })
    const at = { p, view, trunkName: run.trunk, trunk, start }
    const move = lowest ? moveCommands(exec, cwd, at) : []
    lowest = false
    return { ...facts, change: changeOf(exec, cwd, start, head), move }
  })
}

/** What to say about each action. */
const SAY: Record<LandState['action'], (pr: number | undefined) => string> = {
  merge: pr => `merge #${pr}`,
  move: pr => `move #${pr} to the trunk, then wait for its checks`,
  verify: pr => `verify #${pr}: a verifier that did not write the code runs it`,
  wait: pr => `wait for #${pr}`,
  stop: pr => `stop: #${pr} needs a person or a fix`,
  done: () => 'nothing: each pull request is merged',
}

/** `land status`: the state of each pull request, and the commands of the next action. */
export function landStatus(exec: Exec, args: Args, io: IO): number {
  const { run } = readRun(exec, io.cwd)
  const state = landState(run, readFacts(exec, io.cwd, run, flag(args, 'repo')))
  if (args.flags.json) {
    io.out(JSON.stringify(state, null, 2))
    return 0
  }
  state.rows.forEach((r, i) => {
    const why = r.reasons.length ? `: ${r.reasons.join('; ')}` : ''
    io.out(`${i + 1}. #${r.pr} ${r.branch}  ${r.state}${why}`)
  })
  io.out(`Next: ${SAY[state.action](state.pr)}`)
  for (const c of state.commands) io.out(`Run: ${c}`)
  return 0
}

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

const VERDICT_CHECKS: [(r: Raw) => boolean, string][] = [
  [r => !Number.isInteger(r.pr), '"pr" must be the number of the pull request'],
  [r => !/^[0-9a-f]{40}$/.test(String(r.head)), '"head" must be the full SHA that you ran'],
  [r => r.result !== 'pass' && r.result !== 'fail', '"result" must be pass or fail'],
  [r => !text(r.by), '"by" must name the verifier'],
  [r => typeof r.independent !== 'boolean', '"independent" must be true or false'],
  [r => r.acceptedBy !== undefined && !text(r.acceptedBy), '"acceptedBy" must name a person'],
  [r => r.notes !== undefined && !text(r.notes), '"notes" must be a text'],
  [
    r =>
      !Array.isArray(r.checks) ||
      !r.checks.length ||
      !r.checks.every(c => isObject(c) && text(c.command) && text(c.result)),
    '"checks" must be a list of {"command", "result"} with one entry or more: what you ran, and what you saw',
  ],
]

/** The verdict record of a verifier, checked. */
function readVerdict(path: string): Omit<Verdict, 'change'> & { pr: number } {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new UsageError(`cannot read the verdict file ${path}: ${(e as Error).message}`)
  }
  if (!isObject(raw)) throw new UsageError(`${path}: not an object`)
  const failed = VERDICT_CHECKS.find(([fails]) => fails(raw))
  if (failed) throw new UsageError(`${path}: ${failed[1]}`)
  return raw as unknown as ReturnType<typeof readVerdict>
}

/** `land verdict`: keeps the verdict of a verifier for the change that it ran. */
export function landVerdict(exec: Exec, args: Args, io: IO): number {
  const given = required(args, 'record')
  const { pr, ...verdict } = readVerdict(isAbsolute(given) ? given : join(io.cwd, given))
  const { file, run } = readRun(exec, io.cwd)
  const p = run.prs.find(x => x.pr === pr)
  if (!p) throw new UsageError(`#${pr} is not in this landing`)
  const trunk = remoteHead(exec, io.cwd, run.trunk)
  if (!sha(exec, io.cwd, verdict.head))
    throw new UsageError(`${short(verdict.head)} is not in the local repo`)
  const start = startOf(exec, io.cwd, { p, head: verdict.head, trunk })
  run.verdicts[pr] = { ...verdict, change: changeOf(exec, io.cwd, start, verdict.head) }
  writeRun(file, run)
  io.out(`#${pr}: ${verdict.result} by ${verdict.by}, at ${short(verdict.head)}`)
  return 0
}
