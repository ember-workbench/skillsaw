/**
 * A glob of repo paths as a RegExp: `**` matches any folders, `*` matches in one folder, and `?`
 * matches one character. Each other character matches itself, so a brace list matches only its
 * own text, as in the release checklist format.
 */
export function globToRegExp(glob: string): RegExp {
  const out = glob.replace(/\*\*\/|\*\*|[*?.+^${}()|[\]\\]/g, part => {
    switch (part) {
      case '**/':
        return '(?:.*/)?'
      case '**':
        return '.*'
      case '*':
        return '[^/]*'
      case '?':
        return '[^/]'
      default:
        return `\\${part}`
    }
  })
  return new RegExp(`^${out}$`)
}

/** True when `file` matches one of the globs. */
export const matchesAny = (file: string, globs: readonly string[]): boolean =>
  globs.some(glob => globToRegExp(glob).test(file))
