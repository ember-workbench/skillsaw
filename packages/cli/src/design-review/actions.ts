// `review status` and `review round`: the life of a design review.
//   draft -> open (round 1 opens) -> closed -> applied (the results are in the PRD)
//   closed or open -> open, with `review round`: a new round with the changed steps only
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { updateIndex } from '../core/index-page'
import { today } from '../core/repo'
import { buildPageText } from '../one-pager/one-pager'
import { buildPage } from '../prd/build'
import { buildReview } from './build'
import type { Review, Step } from './core'
import { removeCardReview, removeOnePagerReview, reviewHrefs, type Target } from './links'
import { linkedFile } from '../prd/links'
import { hashes, readResponses, readReview, STATUS_TEXT, writeReview } from './review'

const NEXT: Record<string, string[]> = {
  draft: ['open'],
  open: ['closed'],
  closed: ['applied'],
  applied: [],
}

function save(root: string, dir: string, review: Review, change: string): void {
  review.changelog.push({ date: today(), author: review.owner, change })
  writeReview(dir, review)
  buildReview(root, dir)
}

/** Moves the review to the next status. `open` from `draft` opens round 1 with the step hashes. */
export function setStatus(root: string, dir: string, status: string): void {
  const review = readReview(dir)
  if (!NEXT[review.status]?.includes(status)) {
    throw new UsageError(
      `the review cannot go from ${review.status} to ${status}; the order is draft, open, closed, applied (use \`review round\` to open it again)`,
    )
  }
  if (status === 'applied' && !readResponses(dir)?.length) {
    throw new UsageError(
      'the status applied needs responses.json with answers; run `review merge` first',
    )
  }
  if (status === 'open' && !review.rounds.length)
    review.rounds.push({ n: 1, opened: today(), hashes: hashes(review, root, dir) })
  review.status = status
  save(root, dir, review, `${STATUS_TEXT[status]}.`)
}

/** Opens a new round with the steps that changed since the last round. Returns their ids. */
export function newRound(root: string, dir: string): string[] {
  const review = readReview(dir)
  const last = review.rounds.at(-1)
  if (!last || (review.status !== 'open' && review.status !== 'closed')) {
    throw new UsageError('a new round needs an open or closed review with a round')
  }
  const now = hashes(review, root, dir)
  const changed = Object.keys(now).filter(id => last.hashes[id] !== now[id])
  if (!changed.length)
    throw new UsageError('no step changed since the last round; edit review.json first')
  review.rounds.push({ n: last.n + 1, opened: today(), hashes: now })
  review.status = 'open'
  save(root, dir, review, `Opened round ${last.n + 1} for ${changed.join(', ')}.`)
  return changed
}

/** Writes the claude.ai link of the published page into review.json, with a changelog row. */
export function publishRecord(root: string, dir: string, url: string, date = today()): void {
  if (!/^https:\/\/[^\s"'<>]+$/.test(url))
    throw new UsageError(`--url "${url}" must be an https URL`)
  const review = readReview(dir)
  review.published = { url, date }
  save(root, dir, review, `Published on claude.ai: ${url}.`)
}

/** The href in the page at `file` that links the review page, as the page writes it. */
function hrefIn(root: string, file: string, target: Target, page: string): string | undefined {
  return reviewHrefs(readFileSync(file, 'utf8'), target).find(
    h => linkedFile(h, file, root) === page,
  )
}

/** Writes the page at `at.file` again with `edit` on its text, when it links the review page. */
function editPage(
  root: string,
  page: string,
  at: { file: string; target: Target },
  edit: (text: string, href: string) => string,
): void {
  const href = hrefIn(root, at.file, at.target, page)
  if (!href) return
  const text = edit(readFileSync(at.file, 'utf8'), href)
  writeFileSync(
    at.file,
    at.target === 'prd' ? buildPage(text, root, 'prd') : buildPageText(text, root),
  )
  updateIndex(root, at.target === 'prd' ? 'prd' : 'one-pager')
}

/**
 * Takes the link to the review out of the PRD card of the step, and out of the one-pager when no
 * other step comes from it. A page with no link left loses its entry in `links`.
 */
function unlink(root: string, dir: string, review: Review, step: Step): void {
  const page = join(dir, 'index.html')
  const links = review.links
  if (!links) return
  const left = (key: string) => review.steps.some(s => s.source?.[key])
  const card = step.source?.prd
  if (links.prd && card) {
    const file = resolve(root, links.prd, 'index.html')
    editPage(root, page, { file, target: 'prd' }, (t, h) => removeCardReview(t, card, h))
    if (!left('prd')) delete links.prd
  }
  if (links.onePager && step.source?.onePager && !left('onePager')) {
    const file = resolve(root, links.onePager, 'index.html')
    editPage(root, page, { file, target: 'onePager' }, removeOnePagerReview)
    delete links.onePager
  }
  if (!Object.keys(links).length) delete review.links
}

/** Removes a step of a draft review, and its link from the PRD card or the one-pager. */
export function removeStep(root: string, dir: string, id: string): void {
  const review = readReview(dir)
  const step = review.steps.find(s => s.id === id)
  if (!step) throw new UsageError(`the review has no step ${id}`)
  if (review.status !== 'draft')
    throw new UsageError(
      `the review is ${review.status}; remove a step only from a draft (use \`review round\` to change an open review)`,
    )
  review.steps = review.steps.filter(s => s !== step)
  unlink(root, dir, review, step)
  save(root, dir, review, `Removed the step ${id}.`)
}
