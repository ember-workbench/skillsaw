import { cardTitle, type Node } from '../core/html'
import {
  attrText,
  broken,
  GHERKIN,
  HTTPS,
  PRIMARY,
  REQ_ID,
  unknownReqErrors,
  words,
} from './check-base'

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
  const errors = broken([
    [DAYS.test(min), `${wid} data-estimate-min must be a number of days`],
    [DAYS.test(max), `${wid} data-estimate-max must be a number of days`],
  ])
  const median = w.attrs['data-estimate'] ?? ''
  return errors.length || !DAYS.test(median) ? errors : orderErrors(wid, min, median, max)
}

/** The range is in order with the likely time. */
const orderErrors = (wid: string, min: string, median: string, max: string): string[] =>
  broken([
    [
      Number(min) <= Number(median),
      `${wid} data-estimate-min (${min}) must not be over data-estimate (${median})`,
    ],
    [
      Number(median) <= Number(max),
      `${wid} data-estimate (${median}) must not be over data-estimate-max (${max})`,
    ],
  ])

/** The optional estimate, its range, the state, the team and the issue link of a work item. */
export function workFieldErrors(w: Node, wid: string): string[] {
  // A work item with no estimate is valid: it waits for an estimate in days (no points).
  const estimate = w.attrs['data-estimate']
  const state = w.attrs['data-state']
  const states: readonly string[] = WORK_STATES
  const issue = w.attrs['data-issue']
  return [
    ...broken([
      [
        estimate === undefined || DAYS.test(estimate),
        `${wid} data-estimate must be a number of days`,
      ],
    ]),
    ...rangeErrors(w, wid),
    ...broken([
      [
        state === undefined || states.includes(state),
        `${wid} data-state must be one of: ${WORK_STATES.join(', ')}`,
      ],
      [attrText(w, 'data-team'), `${wid} needs a data-team`],
      [
        !issue || HTTPS.test(issue),
        `${wid} data-issue must be the https URL of its issue in your tracker`,
      ],
    ]),
  ]
}

/** The days in the row are a copy of data-estimate, so the two must agree. */
function shownDaysErrors(w: Node, wid: string): string[] {
  const shown = w
    .findAll('h3')[0]
    ?.findAll('span', 'pts')[0]
    ?.text()
    .match(/\d+(\.\d+)?/)?.[0]
  const estimate = w.attrs['data-estimate'] ?? ''
  if (shown === undefined || !DAYS.test(estimate) || Number(shown) === Number(estimate)) return []
  return [`${wid} shows ${shown} days, but its data-estimate is ${estimate}`]
}

export function workItemErrors(w: Node, ids: string[], reqIds: string[]): string[] {
  const wid = w.attrs.id ?? ''
  const unknown = words(w, 'data-depends').filter(d => !ids.includes(d))
  return [
    ...broken([
      [/^WI-\d+$/.test(wid), `work item id "${wid}" must look like WI-1`],
      [ids.filter(x => x === wid).length <= 1, `duplicate work item id ${wid}`],
      [cardTitle(w.findAll('h3')[0]).replace(wid, '').trim(), `${wid} has no title (h3)`],
    ]),
    ...shownDaysErrors(w, wid),
    ...broken([[words(w, 'data-reqs').length, `${wid} covers no requirements (data-reqs)`]]),
    ...unknownReqErrors(w, wid, reqIds),
    ...workFieldErrors(w, wid),
    ...unknown.map(d => `${wid} depends on unknown work item ${d}`),
  ]
}

/** True when a chain of dependencies comes back to an item that is in it. */
function hasCycle(deps: Map<string, string[]>): boolean {
  const state = new Map<string, 1 | 2>() // 1: in progress, 2: done
  const cyclic = (n: string): boolean => {
    if (state.get(n) === 1) return true
    if (state.get(n) === 2 || !deps.has(n)) return false
    state.set(n, 1)
    const found = deps.get(n)!.some(cyclic)
    state.set(n, 2)
    return found
  }
  return [...deps.keys()].some(cyclic)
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

  if (hasCycle(deps)) errors.push('work item dependencies form a cycle')
  return errors
}

/** Gherkin: Given, When, Then (And and But add a step), and each step ends in a <br>. */
export function criterionErrors(rid: string, li: Node): string[] {
  const steps = li
    .findAll('b')
    .map(b => b.text().trim())
    .filter(s => GHERKIN.includes(s))
  const missing = PRIMARY.filter(w => !steps.includes(w))
  const who = `${rid} acceptance criterion`
  return broken([
    [!missing.length, `${who} is missing ${missing.join('/')}`],
    [!steps.length || steps[0] === 'Given', `${who} must start with Given`],
    [
      missing.length || inOrder(steps.filter(s => PRIMARY.includes(s))),
      `${who} steps are out of order; write Given, then When, then Then`,
    ],
    [
      li.findAll('br').length >= steps.length,
      `${who}: put each Given/When/Then/And/But step on its own line, with <br> at its end`,
    ],
  ])
}

/** True when the primary steps are in the order Given, When, Then. */
const inOrder = (steps: string[]): boolean =>
  steps.every((s, i) => i === 0 || PRIMARY.indexOf(steps[i - 1]!) <= PRIMARY.indexOf(s))

/** The errors of one requirement. `before` has the ids of the requirements before it. */
function requirementErrors(req: Node, before: string[]): string[] {
  const rid = req.attrs.id ?? ''
  const items = req.findAll('ul', 'ac').flatMap(ul => ul.findAll('li'))
  return [
    ...broken([
      [REQ_ID.test(rid), `requirement id "${rid}" must look like FR-1 or NFR-1`],
      [!before.includes(rid), `duplicate requirement id ${rid}`],
      [items.length, `${rid} has no acceptance criteria (ul.ac)`],
    ]),
    ...items.flatMap(li => criterionErrors(rid, li)),
  ]
}

export function checkRequirements(doc: Node): { errors: string[]; reqIds: string[] } {
  const reqs = doc.findAll('article', 'req')
  const reqIds = reqs.map(req => req.attrs.id ?? '')
  const errors = reqs.flatMap((req, i) => requirementErrors(req, reqIds.slice(0, i)))
  if (!reqIds.some(r => r.startsWith('FR-'))) errors.push('no functional requirements (FR-n)')
  return { errors, reqIds }
}
