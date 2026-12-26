// The git tree of the files as they are now: the changes that are not committed and the new files
// are in it. The same files give the same tree, before and after a commit.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

type Env = Record<string, string | undefined>

/** The environment with no GIT_DIR or GIT_INDEX_FILE: under a git hook they point at another repo. */
const cleanEnv = (): Env =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))

const git = (root: string, args: string[], env: Env = {}): string =>
  execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    env: { ...cleanEnv(), ...env },
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()

/** A path in the git folder of this work tree, for example `index`. Throws outside a git repo. */
export const gitPath = (root: string, name: string): string =>
  resolve(root, git(root, ['rev-parse', '--git-path', name]))

/** A tree has only the commit of a submodule, so a change in its files does not show. */
const hasDirtySubmodule = (root: string): boolean =>
  git(root, ['status', '--porcelain=v2', '--ignore-submodules=none'])
    .split('\n')
    .some(l => /^[12u] \S+ S.(M.|.U)/.test(l))

/** Writes the tree with an index and an object folder of its own, so the repo does not change. */
function writeTree(root: string, dir: string): string {
  const index = gitPath(root, 'index')
  // The copy has the times of the files, so git reads only the files that changed.
  if (existsSync(index)) copyFileSync(index, join(dir, 'index'))
  const env = {
    GIT_INDEX_FILE: join(dir, 'index'),
    GIT_OBJECT_DIRECTORY: dir,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: gitPath(root, 'objects'),
  }
  git(root, ['add', '-A'], env)
  return git(root, ['write-tree'], env)
}

/** The ID of the tree, or `undefined` when git cannot give one for all the files. */
export function treeOf(root: string): string | undefined {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-tree-'))
  try {
    return hasDirtySubmodule(root) ? undefined : writeTree(root, dir)
  } catch {
    return undefined
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
