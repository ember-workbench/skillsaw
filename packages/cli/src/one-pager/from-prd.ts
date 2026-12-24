// A release one-pager starts from a finished PRD: an approved PRD whose decisions are all closed.
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { parse, type Node } from '../core/html'
import type { TrackerTarget } from '../core/tracker'
import { buildPage } from '../prd/build'
import { addCellLink, backLink } from '../prd/links'
import { pageLink } from '../prd/new'
import { buildPageText, newOnePager } from './one-pager'

/** The statuses of a PRD that is finished enough for a release one-pager. */
const FINISHED = ['approved', 'building', 'shipped']

const statusOf = (doc: Node) =>
  doc.findAll('dd').find(dd => dd.attrs['data-meta'] === 'status')?.attrs['data-status'] ?? ''

/** The ADRs that link the PRD at `prdFile` in their PRD cell, and that are still proposed. */
function openAdrs(root: string, prdFile: string): string[] {
  const dir = join(root, docsDir(loadConfig(root), 'adr'))
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(name => existsSync(join(dir, name, 'index.html')))
    .filter(name => {
      const file = join(dir, name, 'index.html')
      const doc = parse(readFileSync(file, 'utf8'))
      const linked = doc
        .findAll('dd')
        .filter(dd => dd.attrs['data-meta'] === 'prd')
        .flatMap(dd => dd.findAll('a'))
        .some(a => resolve(join(dir, name), (a.attrs.href ?? '').split(/[?#]/)[0]!) === prdFile)
      return linked && statusOf(doc) === 'proposed'
    })
}

/**
 * Refuses a PRD that is not finished: its status is not approved, building or shipped, or an ADR
 * of one of its decisions is still proposed.
 *
 * @throws UsageError with the reason.
 */
export function checkFinishedPrd(root: string, dir: string): void {
  const file = resolve(root, dir, 'index.html')
  if (!existsSync(file)) throw new UsageError(`no PRD at ${join(dir, 'index.html')}`)
  const status = statusOf(parse(readFileSync(file, 'utf8')))
  if (!FINISHED.includes(status)) {
    throw new UsageError(
      `the PRD ${dir} has the status ${status || '(none)'}: it is not approved. A release one-pager starts from an approved PRD.`,
    )
  }
  const open = openAdrs(root, file)
  if (open.length) {
    throw new UsageError(
      `the ADR ${open.join(', ')} is proposed: accept or reject each ADR of the PRD before the release one-pager`,
    )
  }
}

/**
 * Makes a release one-pager from a finished PRD, and links the two pages in the two directions.
 * Returns the path of the new page.
 */
export function newFromPrd(
  root: string,
  opts: {
    slug: string
    title: string
    owner: string
    date?: string
    tracker?: TrackerTarget
    prd: string
  },
): string {
  checkFinishedPrd(root, opts.prd)
  const prdFile = resolve(root, opts.prd, 'index.html')
  const file = newOnePager(root, opts)
  try {
    linkPages(root, opts, file)
  } catch (e) {
    removePage(file)
    if (e instanceof UsageError) throw new UsageError(`${prdFile}: ${e.message}`)
    throw e
  }
  return file
}

/** Writes the link of each page in the other page. An error writes nothing. */
function linkPages(root: string, opts: { prd: string; title: string }, file: string): void {
  const link = pageLink(root, opts.prd, file, 'PRD')
  const text = buildPageText(addCellLink(readFileSync(file, 'utf8'), 'prd', link), root)
  const linkBack = backLink(root, {
    dir: opts.prd,
    cell: 'one-pager',
    to: file,
    label: opts.title,
    build: page => buildPage(page, root),
  })
  writeFileSync(file, text)
  linkBack()
}

/** Removes a new page, and its folder when nothing else is in it, so that a second try can run. */
function removePage(file: string): void {
  rmSync(file)
  if (!readdirSync(dirname(file)).length) rmdirSync(dirname(file))
}
