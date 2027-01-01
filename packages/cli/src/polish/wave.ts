// The git work of a stack round (a wave) of `polish-stack`: the ledger file, the saved head of
// each branch, the restore, the state of the round and the owner of a line.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, posix } from 'node:path'
import { flag, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type IO } from '../core/command'
import type { Exec } from './exec'
import { sameWork, sharedFiles, type Range } from './own-diff'
import {
  ledgerPath,
  ledgerProblems,
  newLedger,
  type Ledger,
  type StackBranch,
  type Wave,
} from './ledger'
import { readStack, type StackPr } from './stack'
import { stackSummary } from './summary'
import { reportPage } from '../tree/tree'

const POLISH = '.skillsaw/polish'
const short = (sha: string) => sha.slice(0, 9)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The output of a git command in the repo, trimmed, or undefined when it fails. */
export function git(exec: Exec, cwd: string, args: string[]): string | undefined {
  const r = exec('git', ['-C', cwd, '-c', 'core.quotePath=false', ...args])
  return r && r.code === 0 ? r.stdout.trim() : undefined
}

/** The full SHA of a ref, or undefined when the repo does not have it. */
export const sha = (exec: Exec, cwd: string, ref: string) =>
  git(exec, cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])

export const isAncestor = (exec: Exec, cwd: string, a: string, b: string) =>
  git(exec, cwd, ['merge-base', '--is-ancestor', a, b]) !== undefined

/** The line of one pull request of a stack, as `polish stack` prints it. */
export const stackLine = (p: StackPr, i: number) =>
  `${i + 1}. ${p.number === undefined ? '(no pull request)' : `#${p.number}`} ${p.head} on ${p.base}`

/** The stack that the flags `--pr`, `--branch` and `--top` select. */
export const stackOf = (exec: Exec, args: Args, cwd: string) =>
  readStack(exec, cwd, flag(args, 'repo'), {
    ...(flag(args, 'pr') === undefined ? {} : { pr: flag(args, 'pr')! }),
    ...(flag(args, 'branch') === undefined ? {} : { branch: flag(args, 'branch')! }),
    ...(flag(args, 'top') === undefined ? {} : { top: flag(args, 'top')! }),
  })

/** True when the file is a ledger with the branch. With no branch, each ledger is correct. */
function hasBranch(path: string, branch: string): boolean {
  try {
    const l = JSON.parse(readFileSync(path, 'utf8')) as Partial<Ledger>
    return Array.isArray(l.branches) && (!branch || l.branches.some(b => b?.branch === branch))
  } catch {
    return false
  }
}

/** The path of the ledger from the repo root: of `--ledger`, else the one with the current branch. */
function findLedger(exec: Exec, args: Args, cwd: string): string {
  const given = flag(args, 'ledger')
  if (given !== undefined) return given
  // A rebase that stopped has no current branch: then each ledger of the repo can be the one.
  const branch = git(exec, cwd, ['branch', '--show-current']) ?? ''
  const dirs = existsSync(join(cwd, POLISH)) ? readdirSync(join(cwd, POLISH)) : []
  const found = dirs
    .map(d => `${POLISH}/${d}/ledger.json`)
    .filter(p => existsSync(join(cwd, p)) && hasBranch(join(cwd, p), branch))
  if (found.length === 1) return found[0]!
  const name = branch || '(none)'
  throw new UsageError(
    found.length
      ? `${found.length} ledgers have the branch ${name}: give --ledger FILE`
      : `no ledger has the branch ${name}: run \`polish stack init\`, or give --ledger FILE`,
  )
}

export interface Opened {
  /** The path as the user gave it, or from the repo root. */
  file: string
  path: string
  /** The JSON of the file, with each field that the validator does not know. */
  raw: unknown
  problems: string[]
}

export function open(exec: Exec, args: Args, cwd: string): Opened {
  const file = findLedger(exec, args, cwd)
  const path = isAbsolute(file) ? file : join(cwd, file)
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new UsageError(`cannot read the ledger ${file}: ${(e as Error).message}`)
  }
  return { file, path, raw, problems: ledgerProblems(raw) }
}

/**
 * The ledger of the stack, checked.
 *
 * @throws UsageError when the ledger has a problem: `polish stack check` prints each one.
 */
export function readLedger(exec: Exec, args: Args, cwd: string): Opened & { ledger: Ledger } {
  const o = open(exec, args, cwd)
  if (o.problems.length)
    throw new UsageError(
      `${o.file} has ${plural(o.problems.length, 'problem')}: run \`polish stack check\``,
    )
  return { ...o, ledger: o.raw as Ledger }
}

export const write = (path: string, ledger: Ledger) =>
  writeFileSync(path, `${JSON.stringify(ledger, null, 2)}\n`)

/** The round limit of `--rounds`, or undefined with no limit. */
function roundLimit(args: Args): number | undefined {
  const rounds = flag(args, 'rounds')
  if (rounds === undefined) return undefined
  if (!/^[1-9]\d*$/.test(rounds)) throw new UsageError('--rounds must be a number, 1 or more')
  return Number(rounds)
}

/** `polish stack init`: writes the ledger of a new stack run. A ledger that is there stays. */
export function stackInit(exec: Exec, args: Args, io: IO): number {
  const stack = stackOf(exec, args, io.cwd)
  const rounds = roundLimit(args)
  const absent = stack.find(p => !sha(exec, io.cwd, `refs/heads/${p.head}`))?.head
  if (absent !== undefined)
    throw new UsageError(
      `the branch ${absent} is not in the local repo: run \`git fetch\`, then \`git branch ${absent} origin/${absent}\``,
    )
  const file = ledgerPath(stack.at(-1)!.head)
  if (existsSync(join(io.cwd, file))) {
    io.out(`Ledger: ${file} (it is there already, and it did not change)`)
    return 0
  }
  mkdirSync(dirname(join(io.cwd, file)), { recursive: true })
  write(join(io.cwd, file), newLedger(stack, rounds))
  io.out(`Ledger: ${file}`)
  stack.forEach((p, i) => io.out(stackLine(p, i)))
  return 0
}

/** `polish stack check`: prints the problems of the ledger. Exit code 1 with a problem. */
export function stackCheck(exec: Exec, args: Args, io: IO): number {
  const o = open(exec, args, io.cwd)
  return printCheck(io, o.file, o.problems) ? 1 : 0
}

/** The head of each branch of the stack. */
export function heads(exec: Exec, cwd: string, ledger: Ledger): Record<string, string> {
  return Object.fromEntries(
    ledger.branches.map(b => {
      const head = sha(exec, cwd, `refs/heads/${b.branch}`)
      if (!head) throw new UsageError(`the branch ${b.branch} is not in the local repo`)
      return [b.branch, head]
    }),
  )
}

/** `polish stack save`: saves the head of each branch, as the start of the next round or of the report pass. */
export function stackSave(exec: Exec, args: Args, io: IO): number {
  const { ledger, path } = readLedger(exec, args, io.cwd)
  if (git(exec, io.cwd, ['status', '--porcelain', '--untracked-files=no']) !== '')
    throw new UsageError('the working tree has changes: commit or stash them before a round')
  const finish = args.flags.finish === true
  // Before the save: after it, no branch is different from its saved head.
  const { branches } = stackState(exec, io.cwd, ledger)
  const text = (finish ? saveFinish : saveRound)(ledger, () => heads(exec, io.cwd, ledger))
  write(path, ledger)
  io.out(text)
  for (const b of branches)
    io.out(`${b.branch} ${short(b.head)}${finish ? '' : ` ${reviewText(b)}`}`)
  return 0
}

const branchCount = (n: number) => plural(n, 'branch', 'branches')

/** Adds the heads of the report pass to the ledger. Returns the line to print. */
function saveFinish(ledger: Ledger, now: () => Record<string, string>): string {
  ledger.waves.push({ round: ledger.round, finish: true, start: now() })
  return `Saved the heads of ${branchCount(ledger.branches.length)} for the report pass.`
}

/** Adds the heads of the next round to the ledger. Returns the line to print. */
function saveRound(ledger: Ledger, now: () => Record<string, string>): string {
  if (ledger.rounds !== undefined && ledger.round >= ledger.rounds)
    throw new UsageError(`round ${ledger.round} is the round limit`)
  const start = now()
  ledger.round += 1
  ledger.waves.push({ round: ledger.round, start })
  return `Round ${ledger.round}: saved the heads of ${branchCount(ledger.branches.length)}.`
}

/** Stops a rebase, a merge or a cherry-pick that did not complete. */
function stopOperation(exec: Exec, cwd: string): void {
  const has = (name: string) => {
    const p = git(exec, cwd, ['rev-parse', '--git-path', name])
    return p !== undefined && existsSync(isAbsolute(p) ? p : join(cwd, p))
  }
  if (has('rebase-merge') || has('rebase-apply')) git(exec, cwd, ['rebase', '--abort'])
  if (has('MERGE_HEAD')) git(exec, cwd, ['merge', '--abort'])
  if (has('CHERRY_PICK_HEAD')) git(exec, cwd, ['cherry-pick', '--abort'])
}

/** The last saved heads of the ledger, with a head for each branch. */
function savedHeads(ledger: Ledger): Wave {
  const wave = ledger.waves.at(-1)
  if (!wave) throw new UsageError('the ledger has no saved heads: `polish stack save` writes them')
  const lost = ledger.branches.find(b => !wave.start[b.branch])
  if (lost) throw new UsageError(`the saved heads do not have the branch ${lost.branch}`)
  return wave
}

/** The line of a branch that is at its saved head. */
function movedLine(branch: string, from: string | undefined, to: string): string {
  if (from === to) return `${branch}: no change`
  return `${branch}: ${from ? short(from) : 'absent'} -> ${short(to)}`
}

/** Puts a branch back to a head and prints its line. Returns false when git cannot move it. */
function moveBranch(
  exec: Exec,
  io: IO,
  { branch, to, here }: { branch: string; to: string; here: boolean },
): boolean {
  const from = sha(exec, io.cwd, `refs/heads/${branch}`)
  // The current branch also gets its files back. `branch -f` refuses a branch of a different worktree.
  const move = here ? ['reset', '--hard', '--quiet', to] : ['branch', '--force', branch, to]
  const done = (!here && from === to) || git(exec, io.cwd, move) !== undefined
  io.out(done ? movedLine(branch, from, to) : `${branch}: cannot move it to ${short(to)}`)
  return done
}

/**
 * `polish stack restore`: puts each branch back to its last saved head, so the stack never has
 * branches from different rounds. The changes of tracked files that are not committed go too.
 */
export function stackRestore(exec: Exec, args: Args, io: IO): number {
  const { ledger, path } = readLedger(exec, args, io.cwd)
  // Before the first move: a stop in the middle leaves branches from different rounds.
  const wave = savedHeads(ledger)
  stopOperation(exec, io.cwd)
  const current = git(exec, io.cwd, ['branch', '--show-current'])
  const failed = ledger.branches
    .map(b => b.branch)
    .filter(b => !moveBranch(exec, io, { branch: b, to: wave.start[b]!, here: b === current }))
  if (failed.length) {
    io.err(`error: ${branchCount(failed.length)} did not move: ${failed.join(', ')}`)
    return 1
  }
  // The stack report shows the restore of the round.
  wave.restored = true
  write(path, ledger)
  io.out(
    `Each branch is at its head of the start of ${wave.finish ? 'the report pass' : `round ${wave.round}`}.`,
  )
  return 0
}

export interface BranchState extends StackBranch {
  /** The saved head of the round, or undefined before round 1. */
  start?: string
  head: string
  /** True: the branch changes different lines than at its saved head. */
  changed: boolean
  /** True: only the head is new, from the restack. The branch changes the same lines. */
  restacked: boolean
  /** What changed below a restacked branch and has an effect on it: a file of its diff, a contract entry. */
  below: { files: string[]; contracts: string[] }
  /** The count of open messages for the loop of the branch. */
  open: number
  /** True: the loop reviews in the next round. */
  review: boolean
  /** The command that puts the branch on the new head of its parent. */
  restack?: string
}

export interface StackState {
  round: number
  rounds?: number
  stable: boolean
  branches: BranchState[]
  /** The one push command of the stack, or undefined with nothing to push. */
  push?: string
}

/** The command that pushes each branch with a new head, with a lease for each rebased branch. */
function pushCommand(exec: Exec, cwd: string, states: BranchState[]): string | undefined {
  const names: string[] = []
  const leases: string[] = []
  for (const b of states) {
    const remote = sha(exec, cwd, `refs/remotes/origin/${b.branch}`)
    if (remote === b.head) continue
    names.push(b.branch)
    const rebased = remote && !isAncestor(exec, cwd, remote, b.head)
    if (rebased) leases.push(`--force-with-lease=${b.branch}`)
  }
  return names.length ? ['git push --atomic origin', ...names, ...leases].join(' ') : undefined
}

/** The last round of the ledger that is not the report pass. */
const lastRound = (ledger: Ledger) => ledger.waves.filter(w => !w.finish).at(-1)
const openMessages = (ledger: Ledger) => ledger.messages.filter(m => m.state === 'open')
const pendingCount = (ledger: Ledger) => ledger.decisions.filter(d => d.state === 'pending').length

/** The place of a branch in the stack, now and at the saved heads of the round. */
interface Place {
  now: Range
  /** Undefined before round 1. */
  start?: Range
}

/** The commit that the bottom branch starts from: of the remote, else of the local trunk. */
const trunkRef = (exec: Exec, cwd: string, { trunk }: Ledger): string =>
  sha(exec, cwd, `refs/remotes/origin/${trunk}`) ?? `refs/heads/${trunk}`

/** The place of each branch, bottom up. */
function places(exec: Exec, cwd: string, ledger: Ledger): Place[] {
  const now = heads(exec, cwd, ledger)
  const start = lastRound(ledger)?.start
  const trunk = trunkRef(exec, cwd, ledger)
  return ledger.branches.map(({ branch }, i) => {
    const parent = ledger.branches[i - 1]?.branch
    const range = (at: Record<string, string>): Range | undefined => {
      const below = parent === undefined ? trunk : at[parent]
      const head = at[branch]
      return below && head ? { below, head } : undefined
    }
    const saved = start && range(start)
    return { now: range(now)!, ...(saved ? { start: saved } : {}) }
  })
}

/** The contract entries that the branch uses and that changed in this round. */
const changedContracts = (ledger: Ledger, branch: string): string[] =>
  ledger.contracts
    .filter(c => c.users.includes(branch) && c.changed?.includes(ledger.round))
    .map(c => c.id)

const hasEffect = (below: BranchState['below']) => below.files.length + below.contracts.length > 0

type Movement = Pick<BranchState, 'changed' | 'restacked' | 'below'>

const STILL: Movement = { changed: false, restacked: false, below: { files: [], contracts: [] } }

/** How a branch moved from its saved head: by its own work, or by the restack only. */
function movement(
  exec: Exec,
  cwd: string,
  { b, place, ledger }: { b: StackBranch; place: Place; ledger: Ledger },
): Movement {
  const { now, start } = place
  if (!start || start.head === now.head) return STILL
  if (!sameWork(exec, cwd, start, now)) return { ...STILL, changed: true }
  const files = sharedFiles(exec, cwd, start, now)
  const contracts = changedContracts(ledger, b.branch)
  return { ...STILL, restacked: true, below: { files, contracts } }
}

/** The state of a branch against its saved head of the round, with no restack command. */
function reviewState(
  exec: Exec,
  cwd: string,
  at: { b: StackBranch; place: Place; ledger: Ledger },
): BranchState {
  const { now, start } = at.place
  const moved = movement(exec, cwd, at)
  const open = openMessages(at.ledger).filter(m => m.to.includes(at.b.branch)).length
  return {
    ...at.b,
    ...(start ? { start: start.head } : {}),
    head: now.head,
    ...moved,
    open,
    review: !start || moved.changed || hasEffect(moved.below) || open > 0,
  }
}

/** The command that puts a branch on the new head of its parent, or undefined when git has no base. */
function restackOf(
  exec: Exec,
  cwd: string,
  { parent, saved, b }: { parent: string; saved: string | undefined; b: BranchState },
): string | undefined {
  // The commits of the branch start after the saved head of its parent, else where the two part.
  const from =
    saved && isAncestor(exec, cwd, saved, b.head)
      ? saved
      : git(exec, cwd, ['merge-base', parent, b.branch])
  return from ? `git rebase --onto ${parent} ${from} ${b.branch}` : undefined
}

/** The state of each branch, with the restack command of the branches that need it. */
function branchStates(exec: Exec, cwd: string, ledger: Ledger): BranchState[] {
  const at = places(exec, cwd, ledger)
  const last = ledger.waves.at(-1)
  // A branch needs the restack when its parent has a new head, or when its parent needs it.
  let moved = false
  return ledger.branches.map((it, i): BranchState => {
    const b = reviewState(exec, cwd, { b: it, place: at[i]!, ledger })
    const parent = ledger.branches[i - 1]?.branch
    if (parent === undefined) return b
    moved = moved || !isAncestor(exec, cwd, at[i]!.now.below, b.head)
    if (!moved) return b
    const restack = restackOf(exec, cwd, { parent, saved: last?.start[parent], b })
    return restack ? { ...b, restack } : b
  })
}

/** The state of the round: which branch changed, which loop reviews again, and if the stack is stable. */
export function stackState(exec: Exec, cwd: string, ledger: Ledger): StackState {
  const branches = branchStates(exec, cwd, ledger)
  const push = pushCommand(exec, cwd, branches)
  const waits = openMessages(ledger).length + pendingCount(ledger)
  return {
    round: ledger.round,
    ...(ledger.rounds === undefined ? {} : { rounds: ledger.rounds }),
    stable: lastRound(ledger) !== undefined && !branches.some(b => b.changed) && waits === 0,
    branches,
    ...(push ? { push } : {}),
  }
}

function changeText(b: BranchState): string {
  if (b.start === undefined) return 'no saved head'
  const moved = `(${short(b.start)} -> ${short(b.head)})`
  if (b.restacked) return `restacked ${moved}, its own diff is the same`
  return b.changed ? `changed ${moved}` : 'no change'
}

/** The first three files, and the count of the others. */
const fileList = (files: string[]) =>
  files.slice(0, 3).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : '')

/** If the loop reviews again, with what changed below its branch. */
function reviewText({ below, review }: BranchState): string {
  if (!hasEffect(below)) return `review: ${review ? 'yes' : 'no'}`
  const why = [
    ...(below.files.length ? [`${fileList(below.files)} changed below`] : []),
    ...(below.contracts.length ? [`${below.contracts.join(', ')} changed`] : []),
  ]
  return `review: yes (${why.join('; ')})`
}

/** The line of one branch of the status. */
function statusLine(b: BranchState, i: number): string {
  const pr = b.pr === undefined ? '' : ` #${b.pr}`
  const name = `${i + 1}. ${b.branch}${pr} on ${b.base}`
  return `${name}: ${changeText(b)}, ${plural(b.open, 'open message')}, ${reviewText(b)}`
}

/** Why a stack is not stable: the counts of what is open. */
function whyNot(s: StackState, ledger: Ledger): string {
  if (s.branches.every(b => b.start === undefined)) return 'no round is complete'
  const changed = branchCount(s.branches.filter(b => b.changed).length)
  return `${changed} changed, ${plural(openMessages(ledger).length, 'open message')}, ${plural(pendingCount(ledger), 'pending decision')}`
}

/** `polish stack status`: the state of the round, the restack commands and the push command. */
export function stackStatus(exec: Exec, args: Args, io: IO): number {
  const { ledger } = readLedger(exec, args, io.cwd)
  const s = stackState(exec, io.cwd, ledger)
  if (args.flags.json) {
    io.out(JSON.stringify(s, null, 2))
    return 0
  }
  io.out(`Round ${s.round}${s.rounds === undefined ? '' : ` of ${s.rounds}`}`)
  s.branches.forEach((b, i) => io.out(statusLine(b, i)))
  for (const b of s.branches) if (b.restack) io.out(`Restack: ${b.restack}`)
  io.out(`Stable: ${s.stable ? 'yes' : `no (${whyNot(s, ledger)})`}`)
  io.out(`Push: ${s.push ?? 'nothing to push'}`)
  return 0
}

/** The path and the line of PATH:LINE. */
function placeOf(text: string | undefined): { path: string; line: string } {
  const place = /^(.+):([1-9]\d*)$/.exec(text ?? '')
  if (!place) throw new UsageError('give the place as PATH:LINE, for example src/api.ts:42')
  return { path: place[1]!, line: place[2]! }
}

/** The commit that last changed a line of a file at a head. */
function blamed(
  exec: Exec,
  cwd: string,
  head: string,
  { path, line }: { path: string; line: string },
): string | undefined {
  const range = ['-L', `${line},${line}`]
  return git(exec, cwd, ['blame', '--porcelain', ...range, head, '--', path])?.split(/\s/)[0]
}

/** The branch whose commit range has the commit, or undefined for a commit of the trunk. */
function ownerOf(
  exec: Exec,
  cwd: string,
  { ledger, start, commit }: { ledger: Ledger; start: Record<string, string>; commit: string },
): StackBranch | undefined {
  const bottom = start[ledger.branches[0]!.branch]!
  // The stack starts where the bottom branch leaves the trunk: of the remote, else the local one.
  const trunk = [`refs/remotes/origin/${ledger.trunk}`, `refs/heads/${ledger.trunk}`]
    .map(ref => git(exec, cwd, ['merge-base', ref, bottom]))
    .find(Boolean)
  if (trunk && isAncestor(exec, cwd, commit, trunk)) return undefined
  return ledger.branches.find(b => isAncestor(exec, cwd, commit, start[b.branch]!))
}

function ownerName(owner: StackBranch | undefined, trunk: string): string {
  if (!owner) return `${trunk} (not in the stack)`
  return `${owner.branch}${owner.pr === undefined ? '' : ` (#${owner.pr})`}`
}

/**
 * `polish stack owner PATH:LINE [--at BRANCH]`: the pull request whose commit range last changed
 * the line. The line is a line of the file at the saved head of `--at` (default: the top branch).
 */
export function stackOwner(exec: Exec, args: Args, io: IO): number {
  const { ledger } = readLedger(exec, args, io.cwd)
  const place = placeOf(args.positionals[2])
  const at = flag(args, 'at') ?? ledger.branches.at(-1)!.branch
  if (!ledger.branches.some(b => b.branch === at))
    throw new UsageError(`${at} is not a branch of the stack`)
  const start = ledger.waves.at(-1)?.start ?? heads(exec, io.cwd, ledger)
  const commit = blamed(exec, io.cwd, start[at]!, place)
  if (!commit) throw new UsageError(`cannot find ${place.path}:${place.line} at ${at}`)
  const owner = ownerOf(exec, io.cwd, { ledger, start, commit })
  io.out(`Owner: ${ownerName(owner, ledger.trunk)}, commit ${short(commit)}`)
  return 0
}

/** The problem of a page key whose folder has no stack report page. The folder comes before it. */
const NO_STACK_REPORT =
  '"report" names this folder, and it has no stack report page. Run `polish stack report` with no --out.'

/** The stack report that the ledger names: its page in the repo, else its link. */
function reportOfLedger(cwd: string, report: string | undefined): StackReportLink | undefined {
  if (report?.startsWith('quality/')) return reportPage(cwd, report)
  return report ? { url: report } : undefined
}
type StackReportLink = { url?: string; path?: string }

/** Writes a text to the file of `--out`, else prints it. */
function printOrWrite(io: IO, out: string | undefined, text: string): void {
  if (!out) return io.out(text)
  const path = isAbsolute(out) ? out : join(io.cwd, out)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${text}\n`)
  io.out(`Summary: ${out}`)
}

/** Refuses a pull request whose head on GitHub is not the local head of its branch. */
function checkHead(exec: Exec, repo: string, pr: number, top: { branch: string; head: string }) {
  const r = exec('gh', ['api', `repos/${repo}/pulls/${pr}`, '--jq', '.head.sha'])
  if (r?.code !== 0)
    throw new UsageError(
      `cannot read pull request ${pr}: ${r?.stderr.trim() || 'gh is not installed'}`,
    )
  if (r.stdout.trim() !== top.head)
    throw new UsageError(
      `the head of pull request ${pr} is not the local head of ${top.branch}. Push the stack, then post again.`,
    )
}

/**
 * `polish stack summary`: the stack summary of the ledger, for the top pull request. It prints
 * the text or writes it to `--out`. With `--post`, `post` gets the text, as a comment by the user
 * or by the app (`byUser`).
 *
 * @throws UsageError when `--post` is given and the remote does not have the local head of the top.
 */
// skillsaw-exempt CQ-PARAM: a public function; a change of its parameters breaks each caller
export async function stackSummaryCommand(
  exec: Exec,
  args: Args,
  io: IO,
  post: (repo: string, pr: number, body: (byUser: boolean) => string) => Promise<string>,
  repo: string | undefined,
): Promise<number> {
  const o = open(exec, args, io.cwd)
  if (printCheckProblems(io, o)) return 1
  const ledger = o.raw as Ledger
  const now = heads(exec, io.cwd, ledger)
  const report = reportOfLedger(io.cwd, ledger.report)
  // A page key must name a stack report page, so the link of the summary opens.
  if (report?.path && !existsSync(join(io.cwd, report.path))) {
    printCheck(io, o.file, [`${posix.dirname(report.path)}: ${NO_STACK_REPORT}`])
    return 1
  }
  if (!args.flags.post) {
    printOrWrite(io, flag(args, 'out'), stackSummary(ledger, now, { report }))
    return 0
  }
  const { branch, pr } = ledger.branches.at(-1)!
  if (pr === undefined) throw new UsageError(`the top branch ${branch} has no pull request`)
  if (!repo) throw new UsageError('cannot find the GitHub repo: give --repo OWNER/NAME')
  checkHead(exec, repo, pr, { branch, head: now[branch]! })
  const url = await post(repo, pr, byUser => stackSummary(ledger, now, { byUser, report }))
  io.out(`Summary: ${url}`)
  return 0
}

/** Prints the problems of a ledger that has one or more. Returns true when it has a problem. */
export const printCheckProblems = (io: IO, o: Opened) =>
  o.problems.length > 0 && printCheck(io, o.file, o.problems)
