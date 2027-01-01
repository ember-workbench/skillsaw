import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import type { Run } from './run'

export type Range = [first: number, last: number]

/** The standard output of a git command in the repo, or `undefined` when git fails. */
export function git(run: Run, root: string, ...args: string[]): string | undefined {
  const r = run('git', ['-C', root, ...args], { timeout: 60_000 })
  return r?.code === 0 ? r.stdout : undefined
}

const commit = (run: Run, root: string, ref: string) =>
  ref.startsWith('-')
    ? undefined
    : git(
        run,
        root,
        'rev-parse',
        '--verify',
        '--quiet',
        '--end-of-options',
        `${ref}^{commit}`,
      )?.trim()

/** The refs to try as the base, in order. Each one is a function, so that `gh` runs only when it is necessary. */
function candidates(root: string, run: Run, configured?: string): (() => string | undefined)[] {
  const pr = () => {
    const r = run('gh', ['pr', 'view', '--json', 'baseRefName', '--jq', '.baseRefName'], {
      cwd: root,
      timeout: 15_000,
    })
    return r?.code === 0 && /^[\w./-]+$/.test(r.stdout.trim())
      ? `origin/${r.stdout.trim()}`
      : undefined
  }
  return [
    () => configured,
    pr,
    () => 'origin/main',
    () => 'origin/master',
    () => 'main',
    () => 'master',
  ]
}

interface Base {
  ref: string
  sha: string
}

/** The ref with the merge base of the ref and HEAD, or `undefined` when git does not know the ref. */
function baseOf(root: string, run: Run, ref: string | undefined): Base | undefined {
  const tip = ref && commit(run, root, ref)
  return ref && tip
    ? { ref, sha: git(run, root, 'merge-base', tip, 'HEAD')?.trim() || tip }
    : undefined
}

/** @throws UsageError when the given base is not a ref that git knows. */
function checkGiven(root: string, run: Run, given: string | undefined): void {
  if (given?.startsWith('-')) throw new UsageError(`--base must be a git ref, not "${given}"`)
  if (given && !commit(run, root, given))
    throw new UsageError(`git does not know the base "${given}"`)
}

/**
 * The base of the change. With no `given` ref: the configured base, the base of the pull request
 * if `gh` gives one, `origin/main`, `origin/master`, `main`, then `master`.
 * `sha` is the merge base of that ref and HEAD. A candidate whose merge base is the commit of HEAD
 * has no commit to compare, so the next candidate is tried. When each candidate is at HEAD, the
 * first one is the base: the change is then the work that has no commit.
 */
export function resolveBase(root: string, run: Run, given?: string, configured?: string): Base {
  checkGiven(root, run, given)
  const head = commit(run, root, 'HEAD')
  const refs = given ? [() => given] : candidates(root, run, configured)
  let atHead: Base | undefined
  for (const candidate of refs) {
    const base = baseOf(root, run, candidate())
    if (!base) continue
    if (given || base.sha !== head) return base
    atHead ??= base
  }
  if (!atHead)
    throw new UsageError('no base found. Give one with --base, for example --base origin/main')
  return atHead
}

const list = (out: string | undefined) => (out ?? '').split('\0').filter(Boolean)

/** The files that are different from the commit `sha`: committed, not committed and not tracked. No deleted files. */
export function changedFiles(root: string, run: Run, sha: string): string[] {
  const tracked = list(
    git(run, root, 'diff', '--name-only', '--no-renames', '--diff-filter=ACMR', '-z', sha, '--'),
  )
  const untracked = list(git(run, root, 'ls-files', '--others', '--exclude-standard', '-z'))
  return [...new Set([...tracked, ...untracked])].sort()
}

/**
 * One warning when the work tree changed while the tools ran: a file of the list `before` is not
 * there now, or the list `after` has a file that `before` does not have. Else an empty list.
 */
export function treeWarning(root: string, before: string[], after: string[]): string[] {
  const gone = before.filter(f => !existsSync(join(root, f)))
  const came = after.filter(f => !before.includes(f))
  if (!gone.length && !came.length) return []
  const names = [...gone, ...came]
  const more = names.length > 5 ? `, and ${names.length - 5} more` : ''
  return [
    `The work tree changed while the measurement ran (${gone.length} went away, ${came.length} came): ` +
      `${names.slice(0, 5).join(', ')}${more}. The numbers are possibly not correct. ` +
      'Run the measurement again when no other tool writes files.',
  ]
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm

/** The lines of one side of a hunk. A side with a count of 0 has none. */
function linesOf(start: string, count = '1'): Range[] {
  return +count ? [[+start, +start + +count - 1]] : []
}

/** The changed lines of a file on each side, from the hunk headers of `git diff -U0 <rev>`. */
export function changedRanges(
  root: string,
  run: Run,
  rev: string,
  file: string,
): { base: Range[]; head: Range[] } {
  const plain = ['--no-ext-diff', '--no-color', '--no-renames', '-U0']
  const diff = git(run, root, 'diff', ...plain, rev, '--', `:(literal)${file}`) ?? ''
  const hunks = [...diff.matchAll(HUNK)]
  return {
    base: hunks.flatMap(h => linesOf(h[1]!, h[2])),
    head: hunks.flatMap(h => linesOf(h[3]!, h[4])),
  }
}

/**
 * Writes the files of the commit `sha` into a temporary folder, so that a tool can read the base.
 * The repo itself does not change. Call `remove` after use.
 */
export function baseTree(
  root: string,
  run: Run,
  sha: string,
): { dir: string | undefined; remove(): void } {
  const tmp = mkdtempSync(join(tmpdir(), 'skillsaw-base-'))
  const dir = join(tmp, 'tree')
  mkdirSync(dir)
  const ok =
    git(run, root, 'archive', '--format=tar', '-o', join(tmp, 'base.tar'), sha) !== undefined &&
    run('tar', ['-xf', join(tmp, 'base.tar'), '-C', dir])?.code === 0
  return { dir: ok ? dir : undefined, remove: () => rmSync(tmp, { recursive: true, force: true }) }
}

/** The lines `first` to `last` (1-based) of a file in the repo, or `[]` when it is not readable. */
export function fileLines(root: string, file: string, first: number, last: number): string[] {
  const path = join(root, file)
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .slice(Math.max(0, first - 1), last)
}
