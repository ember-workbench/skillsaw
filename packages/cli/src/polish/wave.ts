// The git work of a stack round (a wave) of `polish-stack`: the ledger file, the saved head of
// each branch, the restore, the state of the round and the owner of a line.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, posix } from 'node:path'
import { flag, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type IO } from '../core/command'
import type { Exec } from './exec'
import { ledgerPath, ledgerProblems, newLedger, type Ledger, type StackBranch } from './ledger'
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
const sha = (exec: Exec, cwd: string, ref: string) =>
  git(exec, cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])

const isAncestor = (exec: Exec, cwd: string, a: string, b: string) =>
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

/** The path of the ledger from the repo root: of `--ledger`, else the one with the current branch. */
function findLedger(exec: Exec, args: Args, cwd: string): string {
  const given = flag(args, 'ledger')
  if (given !== undefined) return given
  // A rebase that stopped has no current branch: then each ledger of the repo can be the one.
  const branch = git(exec, cwd, ['branch', '--show-current']) ?? ''
  const dirs = existsSync(join(cwd, POLISH)) ? readdirSync(join(cwd, POLISH)) : []
  const found = dirs
    .map(d => `${POLISH}/${d}/ledger.json`)
    .filter(p => existsSync(join(cwd, p)))
    .filter(p => {
      try {
        const l = JSON.parse(readFileSync(join(cwd, p), 'utf8')) as Partial<Ledger>
        return Array.isArray(l.branches) && (!branch || l.branches.some(b => b?.branch === branch))
      } catch {
        return false
      }
    })
  if (found.length === 1) return found[0]!
  throw new UsageError(
    found.length
      ? `${found.length} ledgers have the branch ${branch || '(none)'}: give --ledger FILE`
      : `no ledger has the branch ${branch || '(none)'}: run \`polish stack init\`, or give --ledger FILE`,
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

/** `polish stack init`: writes the ledger of a new stack run. A ledger that is there stays. */
export function stackInit(exec: Exec, args: Args, io: IO): number {
  const stack = stackOf(exec, args, io.cwd)
  const rounds = flag(args, 'rounds')
  if (rounds !== undefined && !/^[1-9]\d*$/.test(rounds))
    throw new UsageError('--rounds must be a number, 1 or more')
  for (const p of stack)
    if (!sha(exec, io.cwd, `refs/heads/${p.head}`))
      throw new UsageError(
        `the branch ${p.head} is not in the local repo: run \`git fetch\`, then \`git branch ${p.head} origin/${p.head}\``,
      )
  const file = ledgerPath(stack.at(-1)!.head)
  if (existsSync(join(io.cwd, file))) {
    io.out(`Ledger: ${file} (it is there already, and it did not change)`)
    return 0
  }
  mkdirSync(dirname(join(io.cwd, file)), { recursive: true })
  write(join(io.cwd, file), newLedger(stack, rounds === undefined ? undefined : Number(rounds)))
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
  if (!finish && ledger.rounds !== undefined && ledger.round >= ledger.rounds)
    throw new UsageError(`round ${ledger.round} is the round limit`)
  const start = heads(exec, io.cwd, ledger)
  const round = finish ? ledger.round : ledger.round + 1
  ledger.round = round
  ledger.waves.push({ round, ...(finish ? { finish: true as const } : {}), start })
  write(path, ledger)
  const n = plural(ledger.branches.length, 'branch', 'branches')
  io.out(
    finish
      ? `Saved the heads of ${n} for the report pass.`
      : `Round ${round}: saved the heads of ${n}.`,
  )
  for (const b of ledger.branches) io.out(`${b.branch} ${short(start[b.branch]!)}`)
  return 0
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

/**
 * `polish stack restore`: puts each branch back to its last saved head, so the stack never has
 * branches from different rounds. The changes of tracked files that are not committed go too.
 */
export function stackRestore(exec: Exec, args: Args, io: IO): number {
  const { ledger, path } = readLedger(exec, args, io.cwd)
  const wave = ledger.waves.at(-1)
  if (!wave) throw new UsageError('the ledger has no saved heads: `polish stack save` writes them')
  // Before the first move: a stop in the middle leaves branches from different rounds.
  const lost = ledger.branches.find(b => !wave.start[b.branch])
  if (lost) throw new UsageError(`the saved heads do not have the branch ${lost.branch}`)
  stopOperation(exec, io.cwd)
  const current = git(exec, io.cwd, ['branch', '--show-current'])
  const failed: string[] = []
  for (const b of ledger.branches) {
    const to = wave.start[b.branch]!
    const from = sha(exec, io.cwd, `refs/heads/${b.branch}`)
    const here = b.branch === current
    // The current branch also gets its files back. `branch -f` refuses a branch of a different worktree.
    const done = here
      ? git(exec, io.cwd, ['reset', '--hard', '--quiet', to])
      : from === to || git(exec, io.cwd, ['branch', '--force', b.branch, to])
    if (done === undefined) failed.push(b.branch)
    io.out(
      done === undefined
        ? `${b.branch}: cannot move it to ${short(to)}`
        : from === to
          ? `${b.branch}: no change`
          : `${b.branch}: ${from ? short(from) : 'absent'} -> ${short(to)}`,
    )
  }
  if (failed.length) {
    io.err(
      `error: ${plural(failed.length, 'branch', 'branches')} did not move: ${failed.join(', ')}`,
    )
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
  /** True: the head is different from the saved head, from a fix or from the restack. */
  changed: boolean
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
    if (remote && !isAncestor(exec, cwd, remote, b.head))
      leases.push(`--force-with-lease=${b.branch}`)
  }
  return names.length ? ['git push --atomic origin', ...names, ...leases].join(' ') : undefined
}

/** The state of the round: which branch changed, which loop reviews again, and if the stack is stable. */
export function stackState(exec: Exec, cwd: string, ledger: Ledger): StackState {
  const now = heads(exec, cwd, ledger)
  const wave = ledger.waves.filter(w => !w.finish).at(-1)
  const last = ledger.waves.at(-1)
  // A branch needs the restack when its parent has a new head, or when its parent needs it.
  let moved = false
  const branches = ledger.branches.map((b, i): BranchState => {
    const head = now[b.branch]!
    const start = wave?.start[b.branch]
    const changed = start !== undefined && start !== head
    const open = ledger.messages.filter(m => m.state === 'open' && m.to.includes(b.branch)).length
    const parent = ledger.branches[i - 1]
    moved = parent !== undefined && (moved || !isAncestor(exec, cwd, now[parent.branch]!, head))
    // The commits of the branch start after the saved head of its parent, else where the two part.
    const saved = parent && last?.start[parent.branch]
    const from =
      parent && moved
        ? saved && isAncestor(exec, cwd, saved, head)
          ? saved
          : git(exec, cwd, ['merge-base', parent.branch, b.branch])
        : undefined
    return {
      ...b,
      ...(start === undefined ? {} : { start }),
      head,
      changed,
      open,
      review: !wave || changed || open > 0,
      ...(parent && from
        ? { restack: `git rebase --onto ${parent.branch} ${from} ${b.branch}` }
        : {}),
    }
  })
  const pending = ledger.decisions.filter(d => d.state === 'pending').length
  const push = pushCommand(exec, cwd, branches)
  return {
    round: ledger.round,
    ...(ledger.rounds === undefined ? {} : { rounds: ledger.rounds }),
    stable:
      wave !== undefined &&
      !branches.some(b => b.changed) &&
      !ledger.messages.some(m => m.state === 'open') &&
      pending === 0,
    branches,
    ...(push ? { push } : {}),
  }
}

function changeText(b: BranchState): string {
  if (b.start === undefined) return 'no saved head'
  return b.changed ? `changed (${short(b.start)} -> ${short(b.head)})` : 'no change'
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
  s.branches.forEach((b, i) =>
    io.out(
      `${i + 1}. ${b.branch}${b.pr === undefined ? '' : ` #${b.pr}`} on ${b.base}: ${changeText(b)}, ${plural(b.open, 'open message')}, review: ${b.review ? 'yes' : 'no'}`,
    ),
  )
  for (const b of s.branches) if (b.restack) io.out(`Restack: ${b.restack}`)
  const open = ledger.messages.filter(m => m.state === 'open').length
  const pending = ledger.decisions.filter(d => d.state === 'pending').length
  const why = s.branches.some(b => b.start !== undefined)
    ? `${plural(s.branches.filter(b => b.changed).length, 'branch', 'branches')} changed, ${plural(open, 'open message')}, ${plural(pending, 'pending decision')}`
    : 'no round is complete'
  io.out(`Stable: ${s.stable ? 'yes' : `no (${why})`}`)
  io.out(`Push: ${s.push ?? 'nothing to push'}`)
  return 0
}

/**
 * `polish stack owner PATH:LINE [--at BRANCH]`: the pull request whose commit range last changed
 * the line. The line is a line of the file at the saved head of `--at` (default: the top branch).
 */
export function stackOwner(exec: Exec, args: Args, io: IO): number {
  const { ledger } = readLedger(exec, args, io.cwd)
  const place = /^(.+):([1-9]\d*)$/.exec(args.positionals[2] ?? '')
  if (!place) throw new UsageError('give the place as PATH:LINE, for example src/api.ts:42')
  const [, path, line] = place as unknown as [string, string, string]
  const at = flag(args, 'at') ?? ledger.branches.at(-1)!.branch
  if (!ledger.branches.some(b => b.branch === at))
    throw new UsageError(`${at} is not a branch of the stack`)
  const start = ledger.waves.at(-1)?.start ?? heads(exec, io.cwd, ledger)
  const blame = git(exec, io.cwd, [
    'blame',
    '--porcelain',
    '-L',
    `${line},${line}`,
    start[at]!,
    '--',
    path,
  ])
  const commit = blame?.split(/\s/)[0]
  if (!commit) throw new UsageError(`cannot find ${path}:${line} at ${at}`)
  const bottom = start[ledger.branches[0]!.branch]!
  // The stack starts where the bottom branch leaves the trunk: of the remote, else the local one.
  const trunk = [`refs/remotes/origin/${ledger.trunk}`, `refs/heads/${ledger.trunk}`]
    .map(ref => git(exec, io.cwd, ['merge-base', ref, bottom]))
    .find(Boolean)
  const owner =
    trunk && isAncestor(exec, io.cwd, commit, trunk)
      ? undefined
      : ledger.branches.find(b => isAncestor(exec, io.cwd, commit, start[b.branch]!))
  const name = owner
    ? `${owner.branch}${owner.pr === undefined ? '' : ` (#${owner.pr})`}`
    : `${ledger.trunk} (not in the stack)`
  io.out(`Owner: ${name}, commit ${short(commit)}`)
  return 0
}

/** The problem of a page key whose folder has no stack report page. The folder comes before it. */
const NO_STACK_REPORT =
  '"report" names this folder, and it has no stack report page. Run `polish stack report` with no --out.'

/**
 * `polish stack summary`: the stack summary of the ledger, for the top pull request. It prints
 * the text or writes it to `--out`. With `--post`, `post` gets the text, as a comment by the user
 * or by the app (`byUser`).
 *
 * @throws UsageError when `--post` is given and the remote does not have the local head of the top.
 */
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
  // A page key must name a stack report page, so the link of the summary opens.
  const page = ledger.report?.startsWith('quality/') ? reportPage(io.cwd, ledger.report) : undefined
  if (page && !existsSync(join(io.cwd, page.path)))
    return printCheck(io, o.file, [`${posix.dirname(page.path)}: ${NO_STACK_REPORT}`]) ? 1 : 0
  const report = page ?? (ledger.report ? { url: ledger.report } : undefined)
  if (!args.flags.post) {
    const text = stackSummary(ledger, now, { report })
    const out = flag(args, 'out')
    if (!out) {
      io.out(text)
      return 0
    }
    const path = isAbsolute(out) ? out : join(io.cwd, out)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${text}\n`)
    io.out(`Summary: ${out}`)
    return 0
  }
  const top = ledger.branches.at(-1)!
  if (top.pr === undefined) throw new UsageError(`the top branch ${top.branch} has no pull request`)
  if (!repo) throw new UsageError('cannot find the GitHub repo: give --repo OWNER/NAME')
  const r = exec('gh', ['api', `repos/${repo}/pulls/${top.pr}`, '--jq', '.head.sha'])
  if (!r || r.code !== 0)
    throw new UsageError(
      `cannot read pull request ${top.pr}: ${r?.stderr.trim() || 'gh is not installed'}`,
    )
  if (r.stdout.trim() !== now[top.branch])
    throw new UsageError(
      `the head of pull request ${top.pr} is not the local head of ${top.branch}. Push the stack, then post again.`,
    )
  io.out(
    `Summary: ${await post(repo, top.pr, byUser => stackSummary(ledger, now, { byUser, report }))}`,
  )
  return 0
}

/** Prints the problems of a ledger that has one or more. Returns true when it has a problem. */
export const printCheckProblems = (io: IO, o: Opened) =>
  o.problems.length > 0 && printCheck(io, o.file, o.problems)
