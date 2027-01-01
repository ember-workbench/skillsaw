// The `REVIEW.md` files of a repo.
import { readdirSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'

const GUIDE = /^review\.md$/i

const isFile = (path: string) => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** The names of the review guides in one folder of the repo. */
function guidesIn(root: string, dir: string): string[] {
  let names: string[]
  try {
    names = readdirSync(join(root, dir))
  } catch {
    return []
  }
  return names
    .filter(n => GUIDE.test(n) && isFile(join(root, dir, n)))
    .map(n => (dir ? `${dir}/${n}` : n))
}

/**
 * The review guides of the changed files: each `REVIEW.md` (in any case) in the root of the repo
 * and in each folder above a changed file. The root guide is first, then the others by path.
 */
export function reviewGuides(root: string, files: string[]): string[] {
  const dirs = new Set([''])
  for (const file of files) {
    const parts = posix.normalize(file).split('/').slice(0, -1)
    parts.forEach((_, i) => dirs.add(parts.slice(0, i + 1).join('/')))
  }
  const depth = (p: string) => p.split('/').length
  return [...dirs]
    .flatMap(d => guidesIn(root, d))
    .sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1))
}
