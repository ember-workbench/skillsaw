import { cardTitle, type Node } from '../core/html'
import { GHERKIN, HTTPS, PRIMARY, REQ_ID, unknownReqErrors, words } from './check-base'

/** An estimate in calendar days to Live, for example 2 or 0.5 (no points). */
const DAYS = /^\d+(\.\d+)?$/

/**
 * The categories of a workflow state of the Kiln tracker (Kiln Tracker PRD FR-8). The optional
 * `data-state` of a work item takes one of them, and links.json version 2 copies it.
 */
export const WORK_STATES = [
  'triage',
  'backlog',
  'todo',
  'started',
  'review',
  'done',
  'in-release',
  'live',
  'canceled',
] as const

/**
 * The optional range of a work item (Kiln Tracker PRD FR-5), in days to Live: `data-estimate-min`
 * (optimistic) and `data-estimate-max` (pessimistic) come together, and they are in order with
 * the likely time (`data-estimate`).
 */
function rangeErrors(w: Node, wid: string): string[] {
  const min = w.attrs['data-estimate-min']
  const max = w.attrs['data-estimate-max']
  if (min === undefined && max === undefined) return []
  if (min === undefined || max === undefined)
    return [`${wid} needs data-estimate-min and data-estimate-max together`]
  const errors: string[] = []
  for (const [name, value] of [
    ['data-estimate-min', min],
    ['data-estimate-max', max],
  ] as const)
    if (!DAYS.test(value)) errors.push(`${wid} ${name} must be a number of days`)
  const median = w.attrs['data-estimate'] ?? ''
  if (errors.length || !DAYS.test(median)) return errors
  if (Number(min) > Number(median))
    errors.push(`${wid} data-estimate-min (${min}) must not be over data-estimate (${median})`)
  if (Number(median) > Number(max))
    errors.push(`${wid} data-estimate (${median}) must not be over data-estimate-max (${max})`)
  return errors
}

/** The optional estimate, its range, the state, the team and the issue link of a work item. */
export function workFieldErrors(w: Node, wid: string): string[] {
  const errors: string[] = []
  // A work item with no estimate is valid: it waits for an estimate in days (no points).
  const estimate = w.attrs['data-estimate']
  if (estimate !== undefined && !DAYS.test(estimate))
    errors.push(`${wid} data-estimate must be a number of days`)
  errors.push(...rangeErrors(w, wid))
  const state = w.attrs['data-state']
  if (state !== undefined && !(WORK_STATES as readonly string[]).includes(state))
    errors.push(`${wid} data-state must be one of: ${WORK_STATES.join(', ')}`)
  if (!(w.attrs['data-team'] ?? '').trim()) errors.push(`${wid} needs a data-team`)
  const issue = w.attrs['data-issue'] ?? ''
  if (issue && !HTTPS.test(issue))
    errors.push(`${wid} data-issue must be the https URL of its issue in your tracker`)
  return errors
}

export function workItemErrors(w: Node, ids: string[], reqIds: string[]): string[] {
  const errors: string[] = []
  const wid = w.attrs.id ?? ''
  if (!/^WI-\d+$/.test(wid)) errors.push(`work item id "${wid}" must look like WI-1`)
  if (ids.filter(x => x === wid).length > 1) errors.push(`duplicate work item id ${wid}`)
  const h3 = w.findAll('h3')[0]
  if (!cardTitle(h3).replace(wid, '').trim()) errors.push(`${wid} has no title (h3)`)
  // The days in the row are a copy of data-estimate, so the two must agree.
  const pts = h3?.findAll('span', 'pts')[0]
  const shown = pts?.text().match(/\d+(\.\d+)?/)?.[0]
  const estimate = w.attrs['data-estimate'] ?? ''
  if (pts && DAYS.test(estimate) && shown !== undefined && Number(shown) !== Number(estimate))
    errors.push(`${wid} shows ${shown} days, but its data-estimate is ${estimate}`)
  if (!words(w, 'data-reqs').length) errors.push(`${wid} covers no requirements (data-reqs)`)
  errors.push(...unknownReqErrors(w, wid, reqIds))
  errors.push(...workFieldErrors(w, wid))
  for (const d of words(w, 'data-depends'))
    if (!ids.includes(d)) errors.push(`${wid} depends on unknown work item ${d}`)
  return errors
}

/** Work items: correct ids, known requirements and dependencies, no cycle, and each requirement covered. */
export function checkWorkItems(doc: Node, reqIds: string[], alsoCovered: Set<string>): string[] {
  const items = doc.findAll('article', 'work')
  const ids = items.map(w => w.attrs.id ?? '')
  const errors = items.flatMap(w => workItemErrors(w, ids, reqIds))
  const deps = new Map(items.map((w, i) => [ids[i]!, words(w, 'data-depends')]))
  const covered = new Set([...alsoCovered, ...items.flatMap(w => words(w, 'data-reqs'))])
  for (const r of reqIds)
    if (!covered.has(r)) errors.push(`${r} is not covered by any work item or future work`)

  const state = new Map<string, 1 | 2>() // 1: in progress, 2: done
  const cyclic = (n: string): boolean => {
    if (state.get(n) === 1) return true
    if (state.get(n) === 2 || !deps.has(n)) return false
    state.set(n, 1)
    const found = deps.get(n)!.some(cyclic)
    state.set(n, 2)
    return found
  }
  if ([...deps.keys()].some(cyclic)) errors.push('work item dependencies form a cycle')
  return errors
}

/** Gherkin: Given, When, Then (And and But add a step), and each step ends in a <br>. */
export function criterionErrors(rid: string, li: Node): string[] {
  const errors: string[] = []
  const steps = li
    .findAll('b')
    .map(b => b.text().trim())
    .filter(s => GHERKIN.includes(s))
  const missing = PRIMARY.filter(w => !steps.includes(w))
  if (missing.length) errors.push(`${rid} acceptance criterion is missing ${missing.join('/')}`)
  if (steps.length && steps[0] !== 'Given')
    errors.push(`${rid} acceptance criterion must start with Given`)
  const primary = steps.filter(s => PRIMARY.includes(s))
  const ordered = [...primary].sort((a, b) => PRIMARY.indexOf(a) - PRIMARY.indexOf(b))
  if (!missing.length && primary.join() !== ordered.join()) {
    errors.push(
      `${rid} acceptance criterion steps are out of order; write Given, then When, then Then`,
    )
  }
  if (li.findAll('br').length < steps.length) {
    errors.push(
      `${rid} acceptance criterion: put each Given/When/Then/And/But step on its own line, with <br> at its end`,
    )
  }
  return errors
}

export function checkRequirements(doc: Node): { errors: string[]; reqIds: string[] } {
  const errors: string[] = []
  const reqIds: string[] = []
  for (const req of doc.findAll('article', 'req')) {
    const rid = req.attrs.id ?? ''
    if (!REQ_ID.test(rid)) errors.push(`requirement id "${rid}" must look like FR-1 or NFR-1`)
    if (reqIds.includes(rid)) errors.push(`duplicate requirement id ${rid}`)
    reqIds.push(rid)
    const items = req.findAll('ul', 'ac').flatMap(ul => ul.findAll('li'))
    if (!items.length) errors.push(`${rid} has no acceptance criteria (ul.ac)`)
    for (const li of items) errors.push(...criterionErrors(rid, li))
  }
  if (!reqIds.some(r => r.startsWith('FR-'))) errors.push('no functional requirements (FR-n)')
  return { errors, reqIds }
}
