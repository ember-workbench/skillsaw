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

/** The stack of `gh stack view --json` with no merged branch, or undefined with no gh stack. */
function fromGhStack(exec: Exec): StackPr[] | undefined {
  const r = exec('gh', ['stack', 'view', '--json'])
  if (!r || r.code !== 0) return undefined
  let view: ViewJson
  try {
    view = JSON.parse(r.stdout) as ViewJson
  } catch {
    return undefined
  }
  if (!Array.isArray(view?.branches)) return undefined
  const branches = view.branches.filter(b => !b.isMerged)
  // Each branch is merged: this is not a stack to polish.
  if (!branches.length) return undefined
  let base = view.trunk
  return branches.map(b => {
    const pr = { number: b.pr?.number, head: b.name, base }
    base = b.name
    return pr
  })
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

/** The pull request where the chain starts: of `pr`, of `branch`, of `top`, else of the current branch. */
function startOf(exec: Exec, cwd: string, prs: ListPr[], at: StackStart): ListPr {
  if (at.pr !== undefined && at.branch !== undefined)
    throw new UsageError('give only one of --pr and --branch')
  if (at.pr !== undefined) {
    const byNumber = prs.find(p => String(p.number) === at.pr)
    if (!byNumber) throw new UsageError(`pull request ${at.pr} is not open`)
    return byNumber
  }
  const current = () => exec('git', ['-C', cwd, 'branch', '--show-current'])?.stdout.trim() ?? ''
  const branch = at.branch ?? at.top ?? current()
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

/** The chain of open pull requests through the start, by `baseRefName`. */
function fromBaseBranches(
  exec: Exec,
  cwd: string,
  repo: string | undefined,
  at: StackStart,
): StackPr[] {
  const fields = ['--json', 'number,headRefName,baseRefName,title']
  const args = ['pr', 'list', '--state', 'open', '--limit', '1000', ...fields]
  const r = exec('gh', [...args, ...(repo ? ['--repo', repo] : [])])
  if (!r || r.code !== 0)
    throw new UsageError(
      `cannot list the pull requests: ${r?.stderr.trim() || 'gh is not installed'}`,
    )
  const prs = JSON.parse(r.stdout) as ListPr[]
  const byHead = new Map(prs.map(p => [p.headRefName, p]))
  const start = startOf(exec, cwd, prs, at)
  const top = at.top === undefined ? undefined : byHead.get(at.top)
  if (at.top !== undefined && !top)
    throw new UsageError(`the branch ${at.top} has no open pull request`)
  // With a top, the chain goes down from the top: each pull request has one base, so no fork.
  const chain = [top ?? start]
  const seen = new Set([chain[0]!.headRefName])
  const visit = (p: ListPr) => {
    if (seen.has(p.headRefName))
      throw new UsageError(`the base branches make a loop at ${p.headRefName}`)
    seen.add(p.headRefName)
  }
  for (
    let below = byHead.get(chain[0]!.baseRefName);
    below;
    below = byHead.get(below.baseRefName)
  ) {
    visit(below)
    chain.unshift(below)
  }
  if (!chain.includes(start))
    throw new UsageError(`the branch ${start.headRefName} is not below the top ${at.top}`)
  for (; !top;) {
    const last = chain.at(-1)!
    const above = prs.filter(p => p.baseRefName === last.headRefName)
    if (above.length > 1)
      throw new UsageError(
        `${above.length} pull requests are on ${last.headRefName} (${above.map(p => `#${p.number}`).join(', ')}): the stack has a fork. Give --top with the top branch of one arm: ${above.flatMap(p => tops(prs, p)).join(', ')}`,
      )
    if (!above.length) break
    visit(above[0]!)
    chain.push(above[0]!)
  }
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
  const given = at.pr !== undefined || at.branch !== undefined || at.top !== undefined
  return (given ? undefined : fromGhStack(exec)) ?? fromBaseBranches(exec, cwd, repo, at)
}
