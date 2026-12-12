import { cardTitle, type Node } from '../core/html'
import { regimeKey, REQ_ID, unknownReqErrors, words } from './check-base'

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
  const key = regimeKey(name)
  if (!row) return [`#compliance has no ${name} row (<tr data-regime="${key}">)`]
  const errors: string[] = []
  const applies = row.attrs['data-applies'] ?? ''
  if (!['yes', 'no', 'tbd'].includes(applies))
    errors.push(`${name} data-applies must be yes, no or tbd, not "${applies}"`)
  if (applies === 'tbd' && !['draft', 'in-review'].includes(status)) {
    errors.push(`${name} is still TBD; decide if it applies before the PRD is ${status}`)
  }
  const cells = row.findAll('td')
  if (cells.length < 3 || !cells[2]!.text().trim())
    errors.push(`${name} needs a reason in its third cell`)
  return [...errors, ...regimeReqErrors(name, row, applies === 'yes', reqIds)]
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
  const errors: string[] = []
  const fid = w.attrs.id ?? ''
  if (!/^FW-\d+$/.test(fid)) errors.push(`future work id "${fid}" must look like FW-1`)
  if (ctx.ids.filter(x => x === fid).length > 1) errors.push(`duplicate future work id ${fid}`)
  if (!cardTitle(w.findAll('h3')[0]).replace(fid, '').trim())
    errors.push(`${fid} has no title (h3)`)
  const kind = w.attrs['data-kind'] ?? ''
  if (!['spike', 'stretch'].includes(kind)) {
    errors.push(
      `${fid} data-kind must be spike (research) or stretch (a stretch goal), not "${kind}"`,
    )
  }
  if (kind === 'spike') errors.push(...spikeErrors(w, fid))
  errors.push(...unknownReqErrors(w, fid, ctx.reqIds))
  for (const d of words(w, 'data-depends'))
    if (!ctx.known.has(d)) errors.push(`${fid} depends on unknown item ${d}`)
  return errors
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
