// Finds and reads the source files of a project, for the readers of the import graph.
import { existsSync, readdirSync, readFileSync, type Dirent } from 'node:fs'
import { posix } from 'node:path'

const { dirname, join } = posix

/** The files that a reader of imports looks at. */
export interface Wanted {
  /** True for the name of a file that the reader wants. */
  match: (name: string) => boolean
  /** Folders with code that is not from the project: packages and build output. */
  skip: Set<string>
}

/** The entries of a folder, or none for a folder that is not readable. */
function entriesOf(path: string): Dirent[] {
  try {
    return readdirSync(path, { withFileTypes: true })
  } catch {
    return []
  }
}

/**
 * The wanted files below `root`, as sorted paths from the root. A folder with a name that starts
 * with a dot is not read. A folder with its own `.git` is also not read: it is a submodule, and
 * the tree of the base has no files for it, so each import of it would show as new.
 */
export function sourceFiles(root: string, wanted: Wanted): string[] {
  const out: string[] = []
  const isOpen = (e: Dirent, path: string) =>
    e.isDirectory() &&
    !e.name.startsWith('.') &&
    !wanted.skip.has(e.name) &&
    !existsSync(join(root, path, '.git'))
  const walk = (dir: string) => {
    for (const e of entriesOf(join(root, dir))) {
      const path = join(dir, e.name)
      if (e.isFile() && wanted.match(e.name)) out.push(path)
      if (isOpen(e, path)) walk(path)
    }
  }
  walk('.')
  return out.sort()
}

/** The text of a file, or an empty string for a file that went away while the tools ran. */
export function textOf(root: string, file: string): string {
  try {
    return readFileSync(join(root, file), 'utf8')
  } catch {
    return ''
  }
}

/** Each folder from the folder of `file` up to the root, the nearest first. */
export function foldersAbove(file: string): string[] {
  const out = [dirname(file)]
  while (out.at(-1) !== '.') out.push(dirname(out.at(-1)!))
  return out
}
