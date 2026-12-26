import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from './command'
import { docsDir, loadConfig } from './config'
import { parse, type Node } from './html'
import { KINDS, type Kind } from './kinds'
import { assetDir } from './paths'
import { buildText, inlineJson } from './runtime'
import { refreshTree } from '../tree/tree'

/** One row of an index page. */
export interface Row {
  id: string
  /** Link to the page, relative to the index. */
  href: string
  title: string
  /** The status as text ("Proposed") and as a state name ("proposed"). */
  status: string
  state: string
  summary: string
  author: string
  /** The date and text of the newest changelog row, or "" when there is no row. */
  updated: string
  change: string
}

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const ABBREV = /(?:(?<![\p{L}\p{N}_])\p{L}\.){2,}$/u

/**
 * Returns the first sentence of `text`, for an index row. An abbreviation such as "e.g." does not
 * end the sentence. A sentence longer than `limit` is cut at a word and ends with "…".
 */
export function shortSummary(text: string, limit = 200): string {
  let out = flat(text)
  for (const m of out.matchAll(/[.!?]["')\]”’»]*(?=\s)|[。！？][」』）]*(?=.)/g)) {
    if (!ABBREV.test(out.slice(0, m.index + 1))) {
      out = out.slice(0, m.index + m[0].length)
      break
    }
  }
  if (out.length <= limit) return out
  const cut = out.slice(0, limit - 1)
  const at = cut.lastIndexOf(' ')
  return (at > 0 ? cut.slice(0, at) : cut).replace(/[,;:]+$/, '') + '…'
}

/** The default summary of a page: its `p.lead`, else the first paragraph of `#summary`. */
export function leadSummary(doc: Node): string {
  const lead = doc.findAll('p', 'lead')[0]
  if (lead) return lead.text()
  return doc.byId('summary')?.findAll('p')[0]?.text() ?? ''
}

/** The cells of the newest row of `section#changelog`. The last row wins a tie. */
function newestChange(doc: Node): string[] | undefined {
  return (doc.byId('changelog')?.findAll('tr') ?? [])
    .map(tr => tr.findAll('td').map(td => flat(td.text())))
    .filter(c => c.length >= 3)
    .map((c, i) => ({ c, i }))
    .sort((a, b) => a.c[0]!.localeCompare(b.c[0]!) || a.i - b.i)
    .at(-1)?.c
}

/** The `h1`, the status and the owner of a page. Throws when one is absent. */
function pageParts(path: string, doc: Node): { h1: Node; status: Node; owner: Node } {
  const meta = new Map(
    doc
      .findAll('dd')
      .filter(n => n.attrs['data-meta'])
      .map(n => [n.attrs['data-meta']!, n]),
  )
  const h1 = doc.findAll('h1')[0]
  const status = meta.get('status')
  const owner = meta.get('owner')
  const missing = [!status && 'status', !owner && 'owner', !h1 && 'h1'].filter(Boolean)
  if (!h1 || !status || !owner)
    throw new UsageError(`${path} is not a skillsaw page: no ${missing.join(', ')}`)
  return { h1, status, owner }
}

/**
 * Returns the index row of a page. The page contract, for each artifact type:
 * an `h1`, `dd[data-meta="status"][data-status]` with a `span.tag`, `dd[data-meta="owner"]`,
 * a `p.lead`, and a `section#changelog` with rows of date, author, change.
 *
 * @throws UsageError when the page has no `h1`, status or owner.
 */
export function pageRow(
  path: string,
  id: string,
  summary: (doc: Node) => string = leadSummary,
): Row {
  return docRow(path, id, parse(readFileSync(path, 'utf8')), summary)
}

/** The index row of a page that is parsed already. `path` is for the error message. */
export function docRow(
  path: string,
  id: string,
  doc: Node,
  summary: (doc: Node) => string = leadSummary,
): Row {
  const { h1, status, owner } = pageParts(path, doc)
  const newest = newestChange(doc)
  return {
    id,
    href: `${id}/index.html`,
    title: flat(h1.text()),
    status: flat(status.findAll('span', 'tag')[0]?.text() ?? ''),
    state: status.attrs['data-status'] ?? '',
    summary: shortSummary(summary(doc)),
    author: flat(owner.text()),
    updated: newest?.[0] ?? '',
    change: newest?.[2] ?? '',
  }
}

/** The row of each page in `dir`, and the path of each page that is not a skillsaw page. */
function readRows(
  dir: string,
  summary?: (doc: Node) => string,
): { rows: Row[]; skipped: string[] } {
  const rows: Row[] = []
  const skipped: string[] = []
  const names = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []
  for (const entry of names) {
    const page = join(dir, entry.name, 'index.html')
    if (!entry.isDirectory() || !existsSync(page)) continue
    try {
      rows.push(pageRow(page, entry.name, summary))
    } catch (e) {
      if (!(e instanceof UsageError)) throw e
      skipped.push(page)
    }
  }
  return { rows: rows.sort((a, b) => b.id.localeCompare(a.id)), skipped }
}

/** The text of the index page of a kind, before the build. */
function indexText(kind: Kind, rows: Row[]): string {
  const type = KINDS[kind]
  // The writer of the pages: the skill of the kind, or the command of a kind that a person writes.
  const [writer, by] = 'skill' in type ? [type.skill, 'skill'] : [kind, 'command']
  return readFileSync(assetDir('runtime', 'index-page.html'), 'utf8')
    .replaceAll('__LABEL__', type.label)
    .replaceAll('__TITLE__', type.title)
    .replace('__EMOJI__', type.emoji)
    .replaceAll('__SKILL__', writer)
    .replaceAll('__BY__', by)
    .replaceAll('__KIND__', kind)
    .replace('__ROWS__', () => inlineJson(rows))
}

/**
 * Writes `<docs folder of the kind>/index.html` from all pages in that folder (`<id>/index.html`),
 * newest id first. Each skill runs this after it writes or changes a page. Then it builds the
 * knowledge base and the breadcrumbs again (`refreshTree`).
 * A page that is not a skillsaw page is left out, and its path comes back in `skipped`.
 */
export function updateIndex(
  root: string,
  kind: Kind,
  summary?: (doc: Node) => string,
): { path: string; rows: Row[]; skipped: string[] } {
  const dir = join(root, docsDir(loadConfig(root), kind))
  const { rows, skipped } = readRows(dir, summary)
  const text = indexText(kind, rows)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'index.html')
  writeFileSync(path, buildText(text, { root }))
  refreshTree(root)
  return { path, rows, skipped }
}
