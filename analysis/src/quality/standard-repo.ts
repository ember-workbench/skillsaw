// Which packages of a repo have a standard linter. The files of the repo decide it: a linter that
// only this machine has does not run for the team.
import { join, posix } from 'node:path'
import { existsSync } from 'node:fs'
import { cached } from './measure-lint'
import { foldersAbove } from './sources'
import { hasFile, isTest, type Standard } from './spec'

/** The packages of the repo that need a linter. */
export interface Coverage {
  /**
   * The files of the repo whose config can show the rules: of a package with the linter, if one
   * has it. There is more than one because a linter can ignore a file, such as a copied file.
   */
  samples: [string, ...string[]]
  /** True when a package has the linter. */
  inRepo: boolean
  /** The folders of the packages that do not have it. `.`: the root of the repo. */
  without: string[]
}

/** True for a file that the linter must read: product code, in no folder with a dot at its start. */
const isCode = (file: string, { ext }: Standard) =>
  ext.some(e => file.endsWith(e)) &&
  !file.endsWith('.d.ts') &&
  !/(^|\/)\./.test(file) &&
  !isTest(file)

/** True for a file of the framework of the entry, and of no framework with its own entry. */
function needs(root: string, { when, unless }: Standard): (file: string) => boolean {
  // Each folder one time: a repo can have thousands of files.
  const uses = cached(dir => !when || hasFile(root, dir, [when]))
  const other = cached(dir => unless !== undefined && hasFile(root, dir, [unless]))
  return file => {
    const above = foldersAbove(file)
    return above.some(uses) && !above.some(other)
  }
}

/** The folder of each package that needs the linter, with its files. */
function homesOf(root: string, files: string[], s: Standard): Map<string, [string, ...string[]]> {
  const needed = needs(root, s)
  const isHome = cached(dir => dir === '.' || existsSync(join(root, dir, s.home)))
  const homes = new Map<string, [string, ...string[]]>()
  for (const file of files.filter(f => isCode(f, s) && needed(f))) {
    const home = foldersAbove(file).find(isHome)!
    const own = homes.get(home)
    if (own) own.push(file)
    else homes.set(home, [file])
  }
  return homes
}

const SAMPLES = 8

const isComponent = (file: string) => /\.g[jt]s$/.test(file)

/**
 * The first file, and then files at equal steps: one folder of ignored files cannot fill them. A
 * component is first: a config file at the root is not Ember code, so it can have other rules.
 */
function samplesOf(files: [string, ...string[]]): [string, ...string[]] {
  const components = files.filter(isComponent)
  const [first = files[0], ...rest] = [...components, ...files.filter(f => !isComponent(f))]
  const step = Math.max(1, Math.ceil(rest.length / (SAMPLES - 1)))
  return [first, ...rest.filter((_, i) => (i + 1) % step === 0)]
}

/**
 * The packages that need the linter, or `undefined` when no file of the repo needs it. `skipped`:
 * the folders of the packages that the team skips for this linter.
 */
export function coverageOf(
  root: string,
  files: string[],
  s: Standard,
  skipped: (home: string) => boolean,
): Coverage | undefined {
  const has = cached(dir => hasFile(root, dir, [...s.has, ...(s.or?.has ?? [])]))
  const covered = (home: string) => foldersAbove(posix.join(home, 'x')).some(has)
  const homes = homesOf(root, files, s)
  const folders = [...homes.keys()].filter(home => !skipped(home)).sort()
  if (!folders.length) return undefined
  const own = folders.filter(covered)
  const first = own.find(home => homes.get(home)!.some(isComponent)) ?? own[0]
  return {
    samples: samplesOf(homes.get(first ?? folders[0]!)!),
    inRepo: first !== undefined,
    without: folders.filter(home => !covered(home)),
  }
}
