// Finds and reads the source files of a project, for the readers of the import graph.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'

const { dirname, join } = posix

/** The files that a reader of imports looks at. */
export interface Wanted {
  /** True for the name of a file that the reader wants. */
  match: (name: string) => boolean
  /** Folders with code that is not from the project: packages and build output. */
  skip: Set<string>
}

/**
 * The wanted files below `root`, as sorted paths from the root. A folder with a name that starts
 * with a dot is not read. A folder with its own `.git` is also not read: it is a submodule, and
 * the tree of the base has no files for it, so each import of it would show as new.
 */
export function sourceFiles(root: string, wanted: Wanted): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    let entries
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const path = join(dir, e.name)
      if (e.isFile() && wanted.match(e.name)) out.push(path)
      const open = e.isDirectory() && !e.name.startsWith('.') && !wanted.skip.has(e.name)
      if (open && !existsSync(join(root, path, '.git'))) walk(path)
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
