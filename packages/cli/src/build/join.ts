// `build join`: the git commands that put the branches of a wave on one stack (ADR-0002). Each
// branch starts from the same top. The first one stays there, and each later one goes on the one
// before it. The CLI prints the commands and changes nothing.
import { resolve } from 'node:path'
import { UsageError } from '../core/command'
import type { Exec } from '../polish/exec'
import { git, isAncestor, sha } from '../polish/wave'

export interface Join {
  /** True: each branch is on the one before it. */
  joined: boolean
  /** The commands that are left, in order. */
  commands: string[]
  /** After the join: the commands that remove the worktrees of the wave. */
  clean: string[]
  /** The branch that is the top of the stack after the join. */
  top: string
}

/** The folder of each branch that a different worktree has. Git refuses to rebase it from here. */
function worktrees(exec: Exec, cwd: string): Map<string, string> {
  const here = git(exec, cwd, ['rev-parse', '--show-toplevel'])
  const found = new Map<string, string>()
  for (const block of (git(exec, cwd, ['worktree', 'list', '--porcelain']) ?? '').split('\n\n')) {
    const dir = /^worktree (.+)$/m.exec(block)?.[1]
    const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1]
    if (dir && branch && (!here || resolve(dir) !== resolve(here))) found.set(branch, dir)
  }
  return found
}

const SAFE = /^[\w./@+-]+$/
/** An argument of a POSIX shell. */
const quote = (s: string) => (SAFE.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

function headOf(exec: Exec, cwd: string, ref: string): string {
  const head = sha(exec, cwd, ref)
  if (!head) throw new UsageError(`${ref} is not in the local repo`)
  return head
}

/** The command that puts a branch on the one below it. */
function rebase(at: { branch: string; below: string; from: string; dir: string | undefined }) {
  const { branch, below, from, dir } = at
  const onto = `rebase --onto ${quote(below)} ${from.slice(0, 12)}`
  return dir ? `git -C ${quote(dir)} ${onto}` : `git ${onto} ${quote(branch)}`
}

/**
 * The join of the branches of a wave on `top`, in the given order. Run it again after each stop: it
 * gives only the commands that are left.
 *
 * @throws UsageError when a branch is absent, is there two times or does not start from `top`.
 */
export function joinWave(exec: Exec, cwd: string, top: string, branches: string[]): Join {
  const start = headOf(exec, cwd, top)
  const twice = branches.find((b, i) => b === top || branches.indexOf(b) !== i)
  if (twice) throw new UsageError(`${twice} is there two times: give each branch one time`)
  const dirs = worktrees(exec, cwd)
  const commands: string[] = []
  branches.forEach((branch, i) => {
    const head = headOf(exec, cwd, branch)
    if (!isAncestor(exec, cwd, start, head))
      throw new UsageError(`${branch} does not start from ${top}: a wave starts from one top`)
    const below = branches[i - 1]
    if (below === undefined) return
    // After a command for the branch below, its head is new, so this branch also needs one.
    if (!commands.length && isAncestor(exec, cwd, headOf(exec, cwd, below), head)) return
    // The own commits of the branch start where it leaves the branch below it.
    const from = git(exec, cwd, ['merge-base', below, branch])!
    commands.push(rebase({ branch, below, from, dir: dirs.get(branch) }))
  })
  const joined = !commands.length
  const clean = branches.flatMap(b => (joined && dirs.has(b) ? [dirs.get(b)!] : []))
  return {
    joined,
    commands,
    clean: clean.map(dir => `git worktree remove ${quote(dir)}`),
    top: branches.at(-1)!,
  }
}
