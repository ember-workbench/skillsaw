// The review guides of a diff: each REVIEW.md in the root of the repo and in each folder above a
// changed file. The code review reads them, and the round record lists them in "guides".
import { posix } from 'node:path'
import { unquote } from './diff'

const HEADER = 'diff --git '

/** The two paths of a `diff --git` header, with no `a/` and `b/`. */
function headerPaths(rest: string): string[] {
  if (rest.startsWith('"') || rest.endsWith('"')) {
    const parts = rest.match(/"(?:[^"\\]|\\.)*"|\S+/g) ?? []
    return parts.map(p => (p.startsWith('"') ? unquote(p.slice(1, -1)) : p).replace(/^[ab]\//, ''))
  }
  // With no rename, the two halves are the same: this also finds a path with a space.
  const n = (rest.length - 5) / 2
  if (Number.isInteger(n) && rest.slice(2, 2 + n) === rest.slice(5 + n))
    return [rest.slice(2, 2 + n)]
  const split = rest.indexOf(' b/')
  return [rest.slice(2, split), rest.slice(split + 3)]
}

/**
 * Each path of a unified diff of git: the old and the new path of a changed, added, deleted,
 * renamed or binary file. A line of a hunk starts with a mark, so no hunk line is a header.
 */
export function changedFiles(diff: string): string[] {
  const out = new Set<string>()
  for (const line of diff.split('\n'))
    if (line.startsWith(HEADER)) for (const p of headerPaths(line.slice(HEADER.length))) out.add(p)
  return [...out].sort()
}

/** The guides of the diff that the round record does not list. */
export function missingGuides(guides: string[], listed: string[] = []): string[] {
  const have = new Set(listed.map(p => posix.normalize(p)))
  return guides.filter(g => !have.has(g))
}
