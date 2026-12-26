import { type Node } from '../core/html'
import { ADR_HREF, broken, DECISION_KINDS, sectionOf, unknownReqErrors } from './check-base'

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
  const chosen = rows.filter(tr => tr.classes().has('chosen'))
  const doNothing = rows.some(tr => tr.classes().has('do-nothing'))
  return [
    ...broken([
      [rows.length >= 2, `${did} needs at least two options in table.options`],
      [chosen.length === 1, `${did} needs exactly one tr.chosen option, not ${chosen.length}`],
    ]),
    ...chosenLinkErrors(did, chosen, ids),
    ...broken([
      [rows.every(hasOptionCells), `${did}: each option needs its name, cost and verdict`],
      [
        kind !== 'product' || doNothing,
        `${did} is a product decision, so it needs a do nothing option (tr.do-nothing)`,
      ],
      [
        kind !== 'technical' || !doNothing,
        `${did}: do nothing is an option for product decisions only`,
      ],
    ]),
  ]
}

/** True when the first three cells of an option have text. */
function hasOptionCells(tr: Node): boolean {
  const cells = tr.findAll('td').slice(0, 3)
  return cells.length === 3 && cells.every(c => c.text().trim())
}

export function decisionErrors(
  card: Node,
  ids: Set<string | undefined>,
  reqIds: string[],
): string[] {
  const did = card.attrs.id ?? ''
  const kind = card.attrs['data-kind'] ?? ''
  const rows = card
    .findAll('table', 'options')
    .flatMap(t => t.findAll('tr'))
    .filter(tr => tr.findAll('td').length)
  const signals = card.findAll('p', 'revisit').map(p => p.text().replace('Revisit if:', '').trim())
  return [
    ...broken([
      [/^DEC-\d+$/.test(did), `decision id "${did}" must look like DEC-1`],
      [DECISION_KINDS.includes(kind), `${did} needs data-kind: ${DECISION_KINDS.join(' or ')}`],
    ]),
    ...unknownReqErrors(card, did, reqIds),
    ...optionErrors(did, kind, rows, ids),
    ...broken([
      [signals.some(Boolean), `${did} needs p.revisit: the signal that opens the decision again`],
    ]),
    ...adrLinkErrors(card, did),
  ]
}

function adrLinkErrors(card: Node, did: string): string[] {
  const links = card.findAll('p', 'adr').flatMap(p => p.findAll('a'))
  return links
    .filter(a => !ADR_HREF.test(a.attrs.href ?? ''))
    .map(() => `${did}: the ADR link must be a relative link to NNNN-slug/index.html of an ADR`)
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
