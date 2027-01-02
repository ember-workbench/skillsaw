// What a branch of a stack changes itself, without the branches below it. A restack gives a branch a
// new head also when its own work is the same, so the SHA does not tell if its loop must review again.
import type { Exec } from './exec'

/** Two commits: the head of the branch below, and the head of the branch. */
export interface Range {
  below: string
  head: string
}

const FLAGS = ['--no-color', '--no-ext-diff', '--no-textconv']

/** The output of `git diff`, not trimmed: a change of white space at the end counts. */
function diff(exec: Exec, cwd: string, args: string[]): string | undefined {
  const r = exec('git', ['-C', cwd, '-c', 'core.quotePath=false', 'diff', ...args])
  return r?.code === 0 ? r.stdout : undefined
}

/**
 * The diff of the branch with no place in it: no blob ID and no line number. The lines next to a
 * change are in it, so a change below that touches them gives a different diff.
 */
export function ownDiff(exec: Exec, cwd: string, r: Range): string | undefined {
  return diff(exec, cwd, ['--binary', ...FLAGS, `${r.below}...${r.head}`])
    ?.split('\n')
    .filter(l => !l.startsWith('index '))
    .map(l => (l.startsWith('@@ ') ? '@@' : l))
    .join('\n')
}

/** True when a branch changes the same lines at two times. With no diff from git, false. */
export function sameWork(exec: Exec, cwd: string, before: Range, now: Range): boolean {
  const work = ownDiff(exec, cwd, before)
  return work !== undefined && work === ownDiff(exec, cwd, now)
}

const names = (exec: Exec, cwd: string, range: string): string[] =>
  diff(exec, cwd, ['--name-only', '--no-renames', range])?.split('\n').filter(Boolean) ?? []

/** The files that the branch changes and that also changed below it, from one time to the next. */
export function sharedFiles(exec: Exec, cwd: string, before: Range, now: Range): string[] {
  const below = new Set(names(exec, cwd, `${before.below}..${now.below}`))
  return names(exec, cwd, `${now.below}...${now.head}`).filter(f => below.has(f))
}
