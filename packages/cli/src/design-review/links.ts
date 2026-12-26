// The links between a design review and the pages that it reviews. A review names its PRD and its
// one-pager in `links` of review.json (the page shows them in `dd[data-meta="prd"]` and
// `dd[data-meta="one-pager"]`). The PRD links the review with `p.review` on each decision card in
// the review. The one-pager links it in its header cell `dd[data-meta="review"]`.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse } from '../core/html'
import { linkedFile } from '../prd/links'
import { readReview } from './review'

/** Which link of review.json points to a page of this kind. */
export type Target = 'prd' | 'onePager'

const hrefTo = (from: string, to: string) => relative(dirname(from), to).split(sep).join('/')

/** The `a` element that links the page at `from` to the review page `page`. */
export function reviewAnchor(from: string, page: string, title: string): string {
  return `<a href="${escapeHtml(hrefTo(from, page))}">${escapeHtml(title)}</a>`
}

/**
 * Returns the PRD text with `p.review` on the decision card `id`. A line that is there already
 * gets the new link. The state is `in-review` until the review is applied.
 *
 * @throws UsageError when the PRD has no decision card with that id.
 */
export function addCardReview(text: string, id: string, anchor: string): string {
  const card = cardMatch(text, id)
  if (!card || !/class="[^"]*\bdecision\b/.test(card[0])) {
    throw new UsageError(
      `the PRD has no decision card ${id} (article.decision) for the review link`,
    )
  }
  const line = `<p class="review" data-state="in-review">In review: ${anchor}.</p>`
  const old = /<p class="review"[^>]*>[\s\S]*?<\/p>/
  const next = old.test(card[0])
    ? card[0].replace(old, () => line)
    : card[0].replace(/<\/article>$/, () => `  ${line}\n  </article>`)
  return text.slice(0, card.index) + next + text.slice(card.index + card[0].length)
}

/**
 * Returns the one-pager text with the link in `dd[data-meta="review"]`. An older one-pager has no
 * such cell: the function adds it at the end of the header `dl.meta`.
 */
export function addOnePagerReview(text: string, anchor: string): string {
  const cell = /(<dd\b[^>]*\bdata-meta="review"[^>]*>)([\s\S]*?)(<\/dd>)/.exec(text)
  if (!cell) {
    const dl = /(<dl class="meta">[\s\S]*?)(\n?\s*<\/dl>)/.exec(text)
    if (!dl) throw new UsageError('the one-pager has no dl.meta in its header for the review link')
    const add = `\n    <div><dt>Design review</dt><dd data-meta="review">${anchor}</dd></div>`
    return text.slice(0, dl.index) + dl[1] + add + dl[2] + text.slice(dl.index + dl[0].length)
  }
  const href = /href="[^"]*"/.exec(anchor)![0]
  if (cell[2]!.includes(href)) return text
  const old = cell[2]!.trim()
  const filled = !old || old === 'None' ? anchor : `${old}, ${anchor}`
  return (
    text.slice(0, cell.index) + cell[1] + filled + cell[3] + text.slice(cell.index + cell[0].length)
  )
}

/** The text of the decision card `id`, with its start, or undefined. */
function cardMatch(text: string, id: string): RegExpExecArray | null {
  return new RegExp(
    `<article\\b[^>]*\\bid="${id.replace(/[^\w-]/g, '')}"[^>]*>[\\s\\S]*?</article>`,
  ).exec(text)
}

/** Returns the PRD text without the `p.review` line of card `id` that links `href`. */
export function removeCardReview(text: string, id: string, href: string): string {
  const card = cardMatch(text, id)
  if (!card) return text
  const line = new RegExp(
    `\\n?[ \\t]*<p class="review"[^>]*>(?:(?!</p>)[\\s\\S])*href="${escapeRe(href)}"[\\s\\S]*?</p>`,
  )
  const next = card[0].replace(line, '')
  return text.slice(0, card.index) + next + text.slice(card.index + card[0].length)
}

/** Returns the one-pager text without the link to `href` in `dd[data-meta="review"]`; None when it is the last. */
export function removeOnePagerReview(text: string, href: string): string {
  const cell = /(<dd\b[^>]*\bdata-meta="review"[^>]*>)([\s\S]*?)(<\/dd>)/.exec(text)
  if (!cell) return text
  const links = cell[2]!
    .split(/,\s*(?=<a\b)/)
    .map(l => l.trim())
    .filter(l => l && !l.includes(`href="${escapeHtml(href)}"`))
  const filled = links.join(', ') || 'None'
  return (
    text.slice(0, cell.index) + cell[1] + filled + cell[3] + text.slice(cell.index + cell[0].length)
  )
}

const escapeRe = (s: string) => escapeHtml(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The files that the review links in its PRD page or one-pager: `p.review a` or the review cell. */
export function reviewHrefs(text: string, target: Target): string[] {
  const doc = parse(text)
  const holders =
    target === 'prd'
      ? doc.findAll('p', 'review')
      : doc.findAll('dd').filter(dd => dd.attrs['data-meta'] === 'review')
  return holders.flatMap(n => n.findAll('a').map(a => a.attrs.href ?? ''))
}

/** The page folder that review.json names for the target, absolute, or undefined. */
function linkedDir(root: string, reviewDir: string, target: Target): string | undefined {
  try {
    const dir = readReview(reviewDir).links?.[target]
    return dir ? resolve(root, dir) : undefined
  } catch {
    return undefined
  }
}

const NAMES: Record<Target, string> = { prd: 'PRD', onePager: 'one-pager' }

/** True when the file is the page of a design review. */
const isReviewPage = (reviewsDir: string, file: string): boolean =>
  basename(file) === 'index.html' &&
  resolve(file).startsWith(reviewsDir + sep) &&
  existsSync(join(dirname(file), 'review.json'))

/** The reviews that name the page folder in their `links` and that the page does not link. */
function missingReviews(root: string, dir: string, target: Target, linked: string[]): string[] {
  const reviewsDir = reviewsOf(root)
  if (!existsSync(reviewsDir)) return []
  return readdirSync(reviewsDir)
    .map(name => join(reviewsDir, name))
    .filter(d => existsSync(join(d, 'review.json')) && !linked.includes(d))
    .filter(d => linkedDir(root, d, target) === dir)
}

const reviewsOf = (root: string): string => join(root, docsDir(loadConfig(root), 'design-review'))

/** The errors of the review links of a PRD or one-pager page at `path`, with the reviews of each link. */
export function inboundErrors(
  root: string,
  path: string,
  target: Target,
): { errors: string[]; reviews: string[] } {
  const reviewsDir = reviewsOf(root)
  const page = resolve(path)
  const errors: string[] = []
  const reviews: string[] = []
  for (const href of reviewHrefs(readFileSync(page, 'utf8'), target)) {
    const file = linkedFile(href, page, root)
    if (!file || !isReviewPage(reviewsDir, file))
      errors.push(`the review link ${href} does not point to the index.html of a design review`)
    else if (linkedDir(root, dirname(file), target) !== dirname(page))
      errors.push(
        `the design review at ${href} does not name this ${NAMES[target]} in links.${target} of its review.json`,
      )
    else reviews.push(dirname(file))
  }
  const from = target === 'prd' ? 'prd' : 'one-pager'
  for (const d of missingReviews(root, dirname(page), target, reviews))
    errors.push(
      `the design review ${basename(d)} names this ${NAMES[target]}, but the page does not link it; run \`review new\` with --from-${from}, or link it`,
    )
  return { errors, reviews }
}

/** The errors of the links of review.json: each linked page exists and links the review back. */
export function outboundErrors(root: string, dir: string): string[] {
  const review = readReview(dir)
  const page = join(dir, 'index.html')
  return (['prd', 'onePager'] as Target[]).flatMap(target => {
    const linked = review.links?.[target]
    if (!linked) return []
    const file = resolve(root, linked, 'index.html')
    if (!existsSync(file)) return [`links.${target}: no page at ${join(linked, 'index.html')}`]
    const back = reviewHrefs(readFileSync(file, 'utf8'), target).map(h => linkedFile(h, file, root))
    return back.includes(page)
      ? []
      : [`links.${target}: the ${NAMES[target]} at ${linked} does not link this review back`]
  })
}
