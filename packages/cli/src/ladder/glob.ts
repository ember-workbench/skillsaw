/**
 * A glob of repo paths as a RegExp: `**` matches any folders, `*` matches in one folder, and `?`
 * matches one character. Each other character matches itself, so a brace list matches only its
 * own text, as in the release checklist format.
 */
export function globToRegExp(glob: string): RegExp {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!
    if (c === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/'
      out += slash ? '(?:.*/)?' : '.*'
      i += slash ? 2 : 1
    } else if (c === '*') out += '[^/]*'
    else if (c === '?') out += '[^/]'
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`)
}

/** True when `file` matches one of the globs. */
export const matchesAny = (file: string, globs: readonly string[]): boolean =>
  globs.some(glob => globToRegExp(glob).test(file))
