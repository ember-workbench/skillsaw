import { type Node } from '../core/html'
import { ADR_HREF, DECISION_KINDS, sectionOf, unknownReqErrors } from './check-base'

export function chosenLinkErrors(
  did: string,
  chosen: Node[],
  ids: Set<string | undefined>,
): string[] {
  return chosen.flatMap(tr => {
    const links = tr
      .findAll('a')
      .map(a => a.attrs.href ?? '')
      .filter(h => h.startsWith('#'))
    if (!links.length)
      return [
        `${did}: the chosen option needs a link to where it is used (a section or requirement)`,
      ]
    return links
      .filter(href => !ids.has(href.slice(1)))
      .map(href => `${did}: the chosen option links ${href}, which is not in this PRD`)
  })
}

/** The errors of the option rows of a decision card. */
export function optionErrors(
  did: string,
  kind: string,
  rows: Node[],
  ids: Set<string | undefined>,
): string[] {
  const errors: string[] = []
  if (rows.length < 2) errors.push(`${did} needs at least two options in table.options`)
  const chosen = rows.filter(tr => tr.classes().has('chosen'))
  if (chosen.length !== 1)
    errors.push(`${did} needs exactly one tr.chosen option, not ${chosen.length}`)
  errors.push(...chosenLinkErrors(did, chosen, ids))
  if (
    rows.some(
      tr =>
        tr.findAll('td').length < 3 ||
        !tr
          .findAll('td')
          .slice(0, 3)
          .every(c => c.text().trim()),
    )
  ) {
    errors.push(`${did}: each option needs its name, cost and verdict`)
  }
  const doNothing = rows.some(tr => tr.classes().has('do-nothing'))
  if (kind === 'product' && !doNothing) {
    errors.push(`${did} is a product decision, so it needs a do nothing option (tr.do-nothing)`)
  }
  if (kind === 'technical' && doNothing)
    errors.push(`${did}: do nothing is an option for product decisions only`)
  return errors
}

export function decisionErrors(
  card: Node,
  ids: Set<string | undefined>,
  reqIds: string[],
): string[] {
  const errors: string[] = []
  const did = card.attrs.id ?? ''
  if (!/^DEC-\d+$/.test(did)) errors.push(`decision id "${did}" must look like DEC-1`)
  const kind = card.attrs['data-kind'] ?? ''
  if (!DECISION_KINDS.includes(kind))
    errors.push(`${did} needs data-kind: ${DECISION_KINDS.join(' or ')}`)
  errors.push(...unknownReqErrors(card, did, reqIds))
  const rows = card
    .findAll('table', 'options')
    .flatMap(t => t.findAll('tr'))
    .filter(tr => tr.findAll('td').length)
  errors.push(...optionErrors(did, kind, rows, ids))
  if (!card.findAll('p', 'revisit').some(p => p.text().replace('Revisit if:', '').trim())) {
    errors.push(`${did} needs p.revisit: the signal that opens the decision again`)
  }
  for (const a of card.findAll('p', 'adr').flatMap(p => p.findAll('a'))) {
    if (!ADR_HREF.test(a.attrs.href ?? ''))
      errors.push(`${did}: the ADR link must be a relative link to NNNN-slug/index.html of an ADR`)
  }
  return errors
}

/** Alternatives are decision cards: one question each, its options, and the chosen one with a link into the page. */
export function checkDecisions(doc: Node, reqIds: string[]): string[] {
  const errors: string[] = []
  const cards = doc.findAll('article', 'decision')
  if (!cards.length && sectionOf(doc, 'alternatives'))
    errors.push('#alternatives needs at least one article.decision (a question with its options)')
  const ids = new Set(
    doc
      .findAll()
      .map(el => el.attrs.id)
      .filter(Boolean),
  )
  for (const card of cards) errors.push(...decisionErrors(card, ids, reqIds))
  const kinds = cards
    .map(card => card.attrs['data-kind'] ?? '')
    .filter(kind => DECISION_KINDS.includes(kind))
  if (kinds.join() !== [...kinds].sort().join())
    errors.push('#alternatives: put product decisions first, then technical ones')
  return errors
}
