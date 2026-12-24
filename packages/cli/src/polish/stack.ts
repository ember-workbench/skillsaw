// The pull requests of a stack, bottom up: from `gh stack`, else from the base branch of each one.
// A stack can start at a given pull request or branch, and can follow one arm of a fork.
import { UsageError } from '../core/command'
import type { Exec } from './exec'

export interface StackPr {
  number: number | undefined
  head: string
  base: string
  /** The title of the pull request. `gh stack` does not give it. */
  title?: string
}

interface ViewJson {
  trunk: string
  branches: { name: string; isMerged?: boolean; pr?: { number: number } }[]
}

/** The JSON of `gh stack view`, or undefined for a text that is not JSON. */
function viewOf(text: string): ViewJson | null | undefined {
  try {
    return JSON.parse(text) as ViewJson | null
  } catch {
    return undefined
  }
}

/** The stack of `gh stack view --json` with no merged branch, or undefined with no gh stack. */
function fromGhStack(exec: Exec): StackPr[] | undefined {
  const r = exec('gh', ['stack', 'view', '--json'])
  if (r?.code !== 0) return undefined
  const view = viewOf(r.stdout)
  if (!Array.isArray(view?.branches)) return undefined
  const branches = view.branches.filter(b => !b.isMerged)
  let base = view.trunk
  const stack = branches.map(b => {
    const pr = { number: b.pr?.number, head: b.name, base }
    base = b.name
    return pr
  })
  // Each branch is merged: this is not a stack to polish.
  return stack.length ? stack : undefined
}

interface ListPr {
  number: number
  headRefName: string
  baseRefName: string
  title?: string
}

/** Where the stack starts, and which arm of a fork it follows. */
export interface StackStart {
  /** The number of a pull request of the stack. */
  pr?: string
  /** A branch of the stack. With no `pr` and no `branch`: `top`, else the current branch. */
  branch?: string
  /** The top branch of one arm, for a stack with a fork. */
  top?: string
}

/** The pull request with the number of `--pr`. */
function byNumber(prs: ListPr[], number: string): ListPr {
  const found = prs.find(p => String(p.number) === number)
  if (!found) throw new UsageError(`pull request ${number} is not open`)
  return found
}

const currentBranch = (exec: Exec, cwd: string) =>
  exec('git', ['-C', cwd, 'branch', '--show-current'])?.stdout.trim() ?? ''

/** The pull request where the chain starts: of `pr`, of `branch`, of `top`, else of the current branch. */
function startOf(exec: Exec, cwd: string, prs: ListPr[], at: StackStart): ListPr {
  if (at.pr !== undefined) {
    if (at.branch !== undefined) throw new UsageError('give only one of --pr and --branch')
    return byNumber(prs, at.pr)
  }
  const branch = at.branch ?? at.top ?? currentBranch(exec, cwd)
  const start = prs.find(p => p.headRefName === branch)
  if (!start) throw new UsageError(`the branch ${branch || '(none)'} has no open pull request`)
  return start
}

/** The top branch of each arm above `from`. */
function tops(prs: ListPr[], from: ListPr, seen = new Set<string>()): string[] {
  if (seen.has(from.headRefName)) return []
  seen.add(from.headRefName)
  const above = prs.filter(p => p.baseRefName === from.headRefName)
  return above.length ? above.flatMap(p => tops(prs, p, seen)) : [from.headRefName]
}

/** The open pull requests of the repo. */
function listPrs(exec: Exec, repo: string | undefined): ListPr[] {
  const fields = ['--json', 'number,headRefName,baseRefName,title']
  const args = ['pr', 'list', '--state', 'open', '--limit', '1000', ...fields]
  const r = exec('gh', [...args, ...(repo ? ['--repo', repo] : [])])
  if (r?.code === 0) return JSON.parse(r.stdout) as ListPr[]
  throw new UsageError(
    `cannot list the pull requests: ${r?.stderr.trim() || 'gh is not installed'}`,
  )
}

/** Adds a pull request to the ones of the chain. A second time is a loop. */
function visit(seen: Set<string>, p: ListPr): void {
  if (seen.has(p.headRefName))
    throw new UsageError(`the base branches make a loop at ${p.headRefName}`)
  seen.add(p.headRefName)
}

/** Puts each pull request below the chain at its start. */
function addBelow(prs: ListPr[], chain: ListPr[], seen: Set<string>): void {
  const byHead = new Map(prs.map(p => [p.headRefName, p]))
  let below = byHead.get(chain[0]!.baseRefName)
  while (below) {
    visit(seen, below)
    chain.unshift(below)
    below = byHead.get(below.baseRefName)
  }
}

/** The error of a fork above a branch: two or more pull requests have it as the base. */
function forkError(prs: ListPr[], branch: string, above: ListPr[]): UsageError {
  const numbers = above.map(p => `#${p.number}`).join(', ')
  const arms = above.flatMap(p => tops(prs, p)).join(', ')
  return new UsageError(
    `${above.length} pull requests are on ${branch} (${numbers}): the stack has a fork. Give --top with the top branch of one arm: ${arms}`,
  )
}

/** Puts each pull request above the chain at its end. */
function addAbove(prs: ListPr[], chain: ListPr[], seen: Set<string>): void {
  const next = () => {
    const branch = chain.at(-1)!.headRefName
    const above = prs.filter(p => p.baseRefName === branch)
    if (above.length > 1) throw forkError(prs, branch, above)
    return above[0]
  }
  for (let above = next(); above; above = next()) {
    visit(seen, above)
    chain.push(above)
  }
}

/** The pull request of `--top`, or undefined with no `--top`. */
function topOf(prs: ListPr[], branch: string | undefined): ListPr | undefined {
  if (branch === undefined) return undefined
  // The last one of the list, as in a map by branch.
  const top = prs.findLast(p => p.headRefName === branch)
  if (!top) throw new UsageError(`the branch ${branch} has no open pull request`)
  return top
}

/** The chain of open pull requests through the start, by `baseRefName`. */
function fromBaseBranches(
  exec: Exec,
  cwd: string,
  repo: string | undefined,
  at: StackStart,
): StackPr[] {
  const prs = listPrs(exec, repo)
  const start = startOf(exec, cwd, prs, at)
  const top = topOf(prs, at.top)
  // With a top, the chain goes down from the top: each pull request has one base, so no fork.
  const chain = [top ?? start]
  const seen = new Set([chain[0]!.headRefName])
  addBelow(prs, chain, seen)
  if (!chain.includes(start))
    throw new UsageError(`the branch ${start.headRefName} is not below the top ${at.top}`)
  if (!top) addAbove(prs, chain, seen)
  return chain.map(p => ({
    number: p.number,
    head: p.headRefName,
    base: p.baseRefName,
    ...(p.title ? { title: p.title } : {}),
  }))
}

/**
 * The pull requests of a stack, bottom up. With no start, the stack of the current branch: from
 * `gh stack`, else from the base branches. With a start, from the base branches.
 */
export function readStack(
  exec: Exec,
  cwd: string,
  repo: string | undefined,
  at: StackStart = {},
): StackPr[] {
  const given = [at.pr, at.branch, at.top].some(v => v !== undefined)
  return (given ? undefined : fromGhStack(exec)) ?? fromBaseBranches(exec, cwd, repo, at)
}
