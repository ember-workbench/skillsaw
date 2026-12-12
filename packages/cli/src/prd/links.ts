// The links between two pages that name each other: a PRD and its one-pager, an ADR and its PRD.
// Each page has the link to the other page in one header cell, `dd[data-meta="<name>"]`.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse } from '../core/html'
import type { Kind } from '../core/kinds'
import { inside } from './diagrams'

/**
 * Returns the file that a relative link of a page points to, or undefined when the link has a
 * scheme, points outside the repo or points to no file. A `#fragment` or `?query` is ignored.
 */
export function linkedFile(href: string, path: string, root: string): string | undefined {
  const clean = href.split(/[?#]/)[0]!
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return undefined
  const target = resolve(dirname(path), clean)
  return inside(target, root) && existsSync(target) && statSync(target).isFile()
    ? target
    : undefined
}

const cellOf = (name: string) =>
  new RegExp(`(<dd\\b[^>]*\\bdata-meta="${name}"[^>]*>)([\\s\\S]*?)(</dd>)`)

/**
 * Returns the page text with `link` (an `a` element) in the cell `dd[data-meta="<name>"]`.
 * The link replaces `None`, or goes after the links that are there. All text outside the cell
 * stays the same, and a cell that has the `href` already does not change.
 *
 * @throws UsageError when the page has no cell of that name.
 */
export function addCellLink(text: string, name: string, link: string): string {
  const cell = cellOf(name).exec(text)
  if (!cell) throw new UsageError(`the page has no dd[data-meta="${name}"] for the link`)
  const [all, open, content, close] = cell as unknown as [string, string, string, string]
  const href = /href="[^"]*"/.exec(link)?.[0]
  if (href && content.includes(href)) return text
  const old = content.trim()
  const filled = old === '' || old === 'None' ? link : `${old}, ${link}`
  const at = cell.index
  return text.slice(0, at) + open + filled + close + text.slice(at + all.length)
}

/**
 * Returns the PRD text with the ADR link on one decision card: `<p class="adr">` in
 * `article.decision#<id>`. A line that is there already gets the new link.
 *
 * @throws UsageError when the PRD has no decision card with that id.
 */
export function addDecisionAdr(text: string, id: string, link: string): string {
  const card = new RegExp(
    `<article\\b[^>]*\\bid="${id.replace(/[^\w-]/g, '')}"[^>]*>[\\s\\S]*?</article>`,
  ).exec(text)
  if (!card || !/class="[^"]*\bdecision\b/.test(card[0])) {
    throw new UsageError(`the PRD has no decision card ${id} (article.decision) for the ADR link`)
  }
  const line = `<p class="adr">Recorded in ${link}.</p>`
  const old = /<p class="adr">[\s\S]*?<\/p>/
  const next = old.test(card[0])
    ? card[0].replace(old, () => line)
    : card[0].replace(/<\/article>$/, () => `  ${line}\n  </article>`)
  return text.slice(0, card.index) + next + text.slice(card.index + card[0].length)
}

/** The other page of a new link, the cell for the link back, and the page that the link names. */
export interface BackLink {
  /** The folder of the page that gets the link, relative to the repo root. */
  dir: string
  cell: string
  /** The path and the link text of the new page. */
  to: string
  label: string
  /** Builds the text of the page that gets the link. */
  build: (text: string) => string
}

/**
 * Makes the text of the other page with the link to the new page in its cell, and builds it.
 * It writes nothing: call the function that it returns after the new page is on the disk.
 *
 * @throws UsageError when the other page has no cell for the link, or does not build.
 */
export function backLink(root: string, o: BackLink): () => void {
  const file = resolve(root, o.dir, 'index.html')
  const href = relative(dirname(file), o.to).split(sep).join('/')
  const link = `<a href="${escapeHtml(href)}">${escapeHtml(o.label)}</a>`
  try {
    const text = o.build(addCellLink(readFileSync(file, 'utf8'), o.cell, link))
    return () => writeFileSync(file, text)
  } catch (e) {
    if (e instanceof UsageError) throw new UsageError(`${join(o.dir, 'index.html')}: ${e.message}`)
    throw e
  }
}

/** One end of a link in two directions: the kind of the page, and the cell with its links to the other end. */
export interface LinkEnd {
  kind: Kind
  cell: string
  /** The name of the kind in a message, for example `one-pager`. */
  name: string
}

/** The files that the links in one header cell of the page at `path` point to. */
function cellTargets(path: string, cell: string): string[] {
  return parse(readFileSync(path, 'utf8'))
    .findAll('dd')
    .filter(dd => dd.attrs['data-meta'] === cell)
    .flatMap(dd => dd.findAll('a'))
    .map(a => resolve(dirname(path), (a.attrs.href ?? '').split(/[?#]/)[0]!))
}

/** The `index.html` of each page folder in `dir`. */
function pagesIn(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map(name => join(dir, name, 'index.html'))
    .filter(page => existsSync(page))
}

/** The page to check, and the two ends of its link. `dir` is the folder of the pages of the other kind. */
interface LinkCheck {
  root: string
  path: string
  mine: LinkEnd
  theirs: LinkEnd
  dir: string
}

const BOTH = 'link the two pages in the two directions'

/** The error of one link of the page: it points to no page of the other kind, or that page does not link back. */
function hrefErrors(c: LinkCheck, href: string): string[] {
  const { mine, theirs } = c
  const target = linkedFile(href, c.path, c.root)
  if (!target || !inside(target, c.dir) || basename(target) !== 'index.html') {
    return [`the ${theirs.name} link ${href} does not point to the index.html of a ${theirs.name}`]
  }
  if (cellTargets(target, theirs.cell).includes(resolve(c.path))) return []
  return [
    `the ${theirs.name} at ${href} does not link this ${mine.name} in dd[data-meta="${theirs.cell}"]; ${BOTH}`,
  ]
}

/**
 * The errors of the links between a page and the pages of the other kind. Each link of the page
 * points to a page of the other kind that links back. Each page of the other kind that links
 * this page has a link from this page.
 *
 * @param page.hrefs - The links in the cell `mine.cell` of the page.
 */
export function linkErrors(
  root: string,
  page: { path: string; hrefs: string[] },
  mine: LinkEnd,
  theirs: LinkEnd,
): string[] {
  const dir = join(root, docsDir(loadConfig(root), theirs.kind))
  const c: LinkCheck = { root, path: page.path, mine, theirs, dir }
  const linked = new Set(page.hrefs.map(href => linkedFile(href, page.path, root)))
  const missing = pagesIn(dir)
    .filter(
      other => !linked.has(other) && cellTargets(other, theirs.cell).includes(resolve(page.path)),
    )
    .map(other => basename(dirname(other)))
    .map(
      id =>
        `the ${theirs.name} ${id} links this ${mine.name}, but dd[data-meta="${mine.cell}"] does not link it; ${BOTH}`,
    )
  return [...page.hrefs.flatMap(href => hrefErrors(c, href)), ...missing]
}

/** The two ends of the link between a PRD and its feature one-pager. */
export const PRD_END: LinkEnd = { kind: 'prd', cell: 'one-pager', name: 'PRD' }
export const ONE_PAGER_END: LinkEnd = { kind: 'one-pager', cell: 'prd', name: 'one-pager' }

/** The two ends of the link between an idea and each PRD that starts from it. */
export const IDEA_END: LinkEnd = { kind: 'idea', cell: 'prd', name: 'idea' }
export const PRD_IDEA_END: LinkEnd = { kind: 'prd', cell: 'idea', name: 'PRD' }
