import { runTests } from '../tests/run'
import { targetName } from '../tests/targets'
import { prdRunItems, prdTestWarnings } from './tests'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type IO } from '../core/command'
import { updateIndex } from '../core/index-page'
import { buildPage, syncVendor, type PageKind } from './build'

/** The value of a flag that the command needs. */
export function need(args: Args, name: string): string {
  const value = args.flags[name]
  if (typeof value !== 'string' || !value) throw new UsageError(`--${name} is necessary`)
  return value
}

/** What differs between the page kinds: how `new` makes a page, how `check` checks it, and the boolean flags. */
export interface PageHooks {
  create: (args: Args) => string
  check: (path: string, root: string) => string[]
  booleans?: string[]
}

function readArgs(argv: string[], booleans: string[]): Args {
  try {
    return parseArgs(argv, { booleans })
  } catch (e) {
    throw new UsageError((e as Error).message)
  }
}

/** The page file of an argument: a page, or a folder with an `index.html`. */
export function pagePath(root: string, file: string): string {
  let path = resolve(root, file)
  if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html')
  if (!existsSync(path)) throw new UsageError(`${file} does not exist`)
  return path
}

/** Throws unless the action is `build` or `check` and the command has a file. */
function requireFiles(kind: PageKind, action: string | undefined, files: string[]): void {
  if (action !== 'build' && action !== 'check')
    throw new UsageError(`use \`${kind} new\`, \`${kind} build\` or \`${kind} check\``)
  if (!files.length) throw new UsageError(`${kind} ${action} needs one file or more`)
}

/** The name of the portable copy that `build --inline` writes next to the page. */
export const INLINE_NAME = 'index.inline.html'

/** Builds one page and its Mermaid asset. With `inline`, also writes the portable copy. */
function buildOne(page: { file: string; path: string }, kind: PageKind, inline: boolean, io: IO) {
  const { file, path } = page
  const text = readFileSync(path, 'utf8')
  writeFileSync(path, buildPage(text, io.cwd, kind, false, dirname(path)))
  syncVendor(path)
  io.out(`built ${file}`)
  if (!inline) return
  const copy = join(dirname(path), INLINE_NAME)
  writeFileSync(copy, buildPage(text, io.cwd, kind, true, dirname(path)))
  io.out(`built ${relative(io.cwd, copy)}`)
}

/** `prd build --run`: runs the tests of the criteria before the build reads their results. */
function runPageTests(root: string, path: string, args: Args, io: IO): void {
  const items = prdRunItems(readFileSync(path, 'utf8'))
  const target = targetName(flag(args, 'target'))
  runTests(root, dirname(path), items, m => io.err(`warning: ${m}`), target)
}

/** What `build` and `check` do with one page. True: the check found a problem. */
type PageAction = (page: { file: string; path: string }) => boolean

function buildAction(kind: PageKind, args: Args, io: IO): PageAction {
  return page => {
    if (args.flags.run === true && kind === 'prd') runPageTests(io.cwd, page.path, args, io)
    buildOne(page, kind, args.flags.inline === true, io)
    return false
  }
}

function checkAction(kind: PageKind, hooks: PageHooks, io: IO): PageAction {
  return ({ file, path }) => {
    const warnings = kind === 'prd' ? prdTestWarnings(readFileSync(path, 'utf8')) : []
    return printCheck(io, file, hooks.check(path, io.cwd), warnings)
  }
}

/**
 * Runs `new`, `build` or `check` for the PRD or ADR pages of the repo at `io.cwd`.
 * A file argument is a page or its folder, relative to the repo root. `build` also writes the
 * Mermaid asset and the index of the kind again; `build --inline` also writes `index.inline.html`.
 * Returns the exit code: 1 when a check finds a problem.
 */
export function runPages(kind: PageKind, argv: string[], io: IO, hooks: PageHooks): number {
  const args = readArgs(argv, ['inline', 'run', ...(hooks.booleans ?? [])])
  const [action, ...rest] = args.positionals
  if (action === 'new') {
    if (!rest[0]) throw new UsageError(`${kind} new needs a slug`)
    io.out(relative(io.cwd, hooks.create(args)))
    return 0
  }
  requireFiles(kind, action, rest)
  const isBuild = action === 'build'
  const run = isBuild ? buildAction(kind, args, io) : checkAction(kind, hooks, io)
  let failed = false
  for (const file of rest) failed = run({ file, path: pagePath(io.cwd, file) }) || failed
  if (isBuild) updateIndex(io.cwd, kind)
  return failed ? 1 : 0
}
