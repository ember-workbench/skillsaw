// The design reviews of a PRD: `p.review` on a decision card links a review. Each link points to a
// design review that names this PRD. The state of the line agrees with the review. A PRD goes to
// In review or later only when each linked review is applied.
import { basename, dirname } from 'node:path'
import type { Node } from '../core/html'
import { inboundErrors } from '../design-review/links'
import { readReview } from '../design-review/review'
import { linkedFile } from './links'

/** The PRD statuses that need each linked design review applied. */
const AFTER_REVIEW = ['in-review', 'approved', 'building', 'shipped']

const hasStepFor = (dir: string, card: string): boolean =>
  readReview(dir).steps.some(s => s.source?.prd === card)

/** A card with "In review" whose review has no step for the card: the step was taken out. */
function staleLines(doc: Node, path: string, root: string, reviews: string[]): string[] {
  return doc.findAll('article', 'decision').flatMap(card => {
    const id = card.attrs.id ?? ''
    return card
      .findAll('p', 'review')
      .filter(p => p.attrs['data-state'] === 'in-review')
      .flatMap(p => p.findAll('a'))
      .flatMap(a => {
        const file = linkedFile(a.attrs.href ?? '', path, root)
        const dir = file && dirname(file)
        if (!dir || !reviews.includes(dir) || hasStepFor(dir, id)) return []
        return [
          `${id} says "In review" with a link to ${basename(dir)}, but that review has no step for ${id}; run \`review remove-step\`, or remove the line`,
        ]
      })
  })
}

/** The state of a review line agrees with the status of its review. */
function lineStateErrors(p: Node, a: Node, review: string): string[] {
  const want = review === 'applied' ? 'applied' : 'in-review'
  if (p.attrs['data-state'] === want) return []
  return [
    `the p.review line of ${a.attrs.href} needs data-state="${want}": the design review is ${review}`,
  ]
}

/** One line for each problem of the design review links of the PRD at `path`. */
export function checkReviews(doc: Node, path: string, root: string, status: string): string[] {
  const { errors, reviews } = inboundErrors(root, path, 'prd')
  const statusOf = new Map(reviews.map(dir => [dir, readReview(dir).status]))
  const lines = doc.findAll('p', 'review').flatMap(p => p.findAll('a').map(a => ({ p, a })))
  for (const { p, a } of lines) {
    const file = linkedFile(a.attrs.href ?? '', path, root)
    const review = file && statusOf.get(dirname(file))
    if (review) errors.push(...lineStateErrors(p, a, review))
  }
  errors.push(...staleLines(doc, path, root, reviews))
  if (!AFTER_REVIEW.includes(status)) return errors
  const open = [...statusOf].filter(([, review]) => review !== 'applied')
  return errors.concat(
    open.map(
      ([dir, review]) =>
        `the design review ${basename(dir)} is ${review}; a PRD with the status ${status} needs it applied: close it, apply the results, then run \`review status <dir> applied\``,
    ),
  )
}
