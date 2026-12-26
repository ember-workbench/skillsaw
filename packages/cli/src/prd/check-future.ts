import { cardTitle, type Node } from '../core/html'
import { broken, regimeKey, REQ_ID, unknownReqErrors, words } from './check-base'

/** The errors of the requirement links of a compliance row. A regime that applies needs one. */
export function regimeReqErrors(
  name: string,
  row: Node,
  applies: boolean,
  reqIds: string[],
): string[] {
  const reqs = row
    .findAll('a')
    .map(a => (a.attrs.href ?? '').replace(/^#/, ''))
    .filter(r => REQ_ID.test(r))
  const errors = reqs
    .filter(r => !reqIds.includes(r))
    .map(r => `${name} links unknown requirement ${r}`)
  if (applies && !reqs.length)
    errors.push(`${name} applies, so link the requirement that handles it (<a href="#NFR-1">)`)
  return errors
}

export function regimeErrors(
  name: string,
  row: Node | undefined,
  reqIds: string[],
  status: string,
): string[] {
  if (!row) return [`#compliance has no ${name} row (<tr data-regime="${regimeKey(name)}">)`]
  const applies = row.attrs['data-applies'] ?? ''
  return [
    ...broken([
      [
        ['yes', 'no', 'tbd'].includes(applies),
        `${name} data-applies must be yes, no or tbd, not "${applies}"`,
      ],
      [
        applies !== 'tbd' || ['draft', 'in-review'].includes(status),
        `${name} is still TBD; decide if it applies before the PRD is ${status}`,
      ],
      [row.findAll('td')[2]?.text().trim(), `${name} needs a reason in its third cell`],
    ]),
    ...regimeReqErrors(name, row, applies === 'yes', reqIds),
  ]
}

/** One row for each regime: if it applies, and why. A regime that applies links the requirement for it. */
export function checkCompliance(
  doc: Node,
  reqIds: string[],
  status: string,
  regimes: string[],
): string[] {
  const rows = new Map(
    doc
      .findAll('tr')
      .filter(r => 'data-regime' in r.attrs)
      .map(r => [r.attrs['data-regime']!, r]),
  )
  return regimes.flatMap(name => regimeErrors(name, rows.get(regimeKey(name)), reqIds, status))
}

/** The items that a future-work item can depend on, and the requirements that exist. */
export interface FutureCtx {
  ids: string[]
  known: Set<string>
  reqIds: string[]
}

export function spikeErrors(w: Node, fid: string): string[] {
  const errors: string[] = []
  if (!/^\d+(\.\d+)?[dw]$/.test(w.attrs['data-timebox'] ?? '')) {
    errors.push(`${fid} is a spike, so it needs data-timebox in days or weeks (5d, 2w)`)
  }
  if (!w.findAll('p', 'decides').some(p => p.text().replace('Decides:', '').trim())) {
    errors.push(`${fid} is a spike, so it needs <p class="decides"> that says what it decides`)
  }
  return errors
}

export function futureItemErrors(w: Node, ctx: FutureCtx): string[] {
  const fid = w.attrs.id ?? ''
  const kind = w.attrs['data-kind'] ?? ''
  const unknown = words(w, 'data-depends').filter(d => !ctx.known.has(d))
  return [
    ...broken([
      [/^FW-\d+$/.test(fid), `future work id "${fid}" must look like FW-1`],
      [ctx.ids.filter(x => x === fid).length <= 1, `duplicate future work id ${fid}`],
      [cardTitle(w.findAll('h3')[0]).replace(fid, '').trim(), `${fid} has no title (h3)`],
      [
        ['spike', 'stretch'].includes(kind),
        `${fid} data-kind must be spike (research) or stretch (a stretch goal), not "${kind}"`,
      ],
    ]),
    ...(kind === 'spike' ? spikeErrors(w, fid) : []),
    ...unknownReqErrors(w, fid, ctx.reqIds),
    ...unknown.map(d => `${fid} depends on unknown item ${d}`),
  ]
}

/**
 * Future work and research: spikes (with a time box and a decision) and stretch goals.
 * Returns the errors and the requirements that these items cover.
 */
export function checkFuture(
  doc: Node,
  reqIds: string[],
): { errors: string[]; covered: Set<string> } {
  const items = doc.findAll('article', 'future')
  const ids = items.map(w => w.attrs.id ?? '')
  const known = new Set([...ids, ...doc.findAll('article', 'work').map(w => w.attrs.id ?? '')])
  const ctx = { ids, known, reqIds }
  return {
    errors: items.flatMap(w => futureItemErrors(w, ctx)),
    covered: new Set(items.flatMap(w => words(w, 'data-reqs'))),
  }
}
