// Reads the change of the branch from git: the commits since the base, the changes that are not
// committed, and the new files that git does not have yet.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import type { Exec } from '../polish/exec'
import type { FileChange } from './ladder'

/** The branches that `ladder check` tries, in order, when there is no `--base`. */
const BASES = ['origin/HEAD', 'origin/main', 'main', 'origin/master', 'master']

function git(exec: Exec, root: string, args: string[]): string | undefined {
  const r = exec('git', ['-C', root, '-c', 'core.quotePath=false', ...args])
  return r && r.code === 0 ? r.stdout : undefined
}

/** The merge base of HEAD and `base`, or of HEAD and the first branch of BASES that exists. */
export function mergeBase(exec: Exec, root: string, base: string | undefined): string {
  for (const ref of base ? [base] : BASES) {
    const sha = git(exec, root, ['merge-base', ref, 'HEAD'])?.trim()
    if (sha) return sha
  }
  throw new UsageError(
    base
      ? `git finds no merge base of ${base} and HEAD`
      : `skillsaw finds no base branch (${BASES.join(', ')}). Give --base <ref>.`,
  )
}

/** The lines of a new file. A binary file has 0 lines. */
function lineCount(root: string, path: string): number {
  let text: string
  try {
    text = readFileSync(join(root, path), 'latin1')
  } catch {
    return 0
  }
  if (!text || text.slice(0, 8000).includes('\0')) return 0
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

/** One record of `git diff --numstat -z`: the added lines, the removed lines and the path. */
function readRecord(record: string): FileChange {
  const [added, removed, ...rest] = record.split('\t')
  // A binary file shows `-` for its lines.
  return { path: rest.join('\t'), lines: (Number(added) || 0) + (Number(removed) || 0) }
}

/**
 * Each file that the branch changes since `base`, with its added and removed lines: the commits,
 * the changes in the working tree, and the files that git does not track yet.
 */
export function branchChange(exec: Exec, root: string, base: string): FileChange[] {
  const numstat = git(exec, root, ['diff', '--numstat', '--no-renames', '-z', base])
  if (numstat === undefined)
    throw new UsageError(`git cannot compare ${base} with the working tree`)
  const untracked = git(exec, root, ['ls-files', '--others', '--exclude-standard', '-z']) ?? ''
  return [
    ...numstat
      .split('\0')
      .filter(Boolean)
      .map(readRecord)
      .filter(f => f.path),
    ...untracked
      .split('\0')
      .filter(Boolean)
      .map(path => ({ path, lines: lineCount(root, path) })),
  ].sort((a, b) => a.path.localeCompare(b.path))
}
