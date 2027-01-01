// The steps of the process of one page, from the facts of the knowledge base: the pages of its
// project, their statuses, the tickets of the work items and the pull requests. No skill writes a
// step, so a skill that stops early leaves no wrong status. This file has no file access, like
// core.ts, so a test can use it with no files.
import type { BuildItem } from '../build/waves'
import { OLD_STATES, splitParent, type Ladder, type Page, type TreeNode } from './core'

export type StepState = 'done' | 'current' | 'todo' | 'skipped'

export interface Step {
  id: string
  title: string
  state: StepState
  /** The skill that does the step, or the rest of it. */
  skill: string
  /** One short line about where the step is, for example "1 of 2 work items have a ticket". */
  note: string
  /** The key of the page of the step, when it has one. */
  key?: string
}

/** A step before the order is known: `done` is undefined for a step that the feature skips. */
type Draft = Omit<Step, 'state'> & { done: boolean | undefined }

const flatten = (n: TreeNode): Page[] => [n.page, ...n.children.flatMap(flatten)]
const live = (p: Page) => !OLD_STATES.includes(p.state)
const PRD_DONE = ['approved', 'building', 'shipped']

/** How far the pull requests of the work items are, with the notes of Build, Polish and Rollout. */
function stackOf(items: { id: string; prd: string }[], ladders: Ladder[], shipped: boolean) {
  const withPull = (is: (l: Ladder) => boolean) =>
    items.filter(w => ladders.some(l => l.parent === `${w.prd}#${w.id}` && is(l))).length
  const total = items.length
  const merged = withPull(l => l.state === 'merged')
  const pulls = withPull(l => l.state !== 'closed')
  // A merged pull request is past its polish. An open one has a rung for each round.
  const polished = withPull(l => l.state === 'merged' || (l.state === 'open' && l.rungs.length > 0))
  const each = (n: number) => shipped || (total > 0 && n === total)
  return {
    built: each(pulls),
    buildNote: total ? `${pulls} of ${total} work items have a pull request` : 'No work items yet',
    polished: each(polished),
    polishNote: pulls
      ? `${polished} of ${pulls} pull requests are polished`
      : 'No pull request yet',
    /** The stack is polished and waits for its merge. */
    mergeNote:
      each(polished) && !each(merged)
        ? `${merged} of ${total} work items are merged: land the stack from the bottom up`
        : undefined,
  }
}

/** The live PRDs at or below a page. */
const prdsOf = (node: TreeNode) => flatten(node).filter(p => live(p) && p.kind === 'prd')

/** Each work item of a feature, with its blockers and if it has a pull request. */
export function buildItems(node: TreeNode, ladders: Ladder[]): BuildItem[] {
  const pulls = new Set(ladders.filter(l => l.state !== 'closed').map(l => l.parent))
  return prdsOf(node).flatMap(p =>
    (p.workItems ?? []).map(({ id, title, issue, depends = [] }) => ({
      key: `${p.key}#${id}`,
      id,
      title,
      issue,
      depends: depends.map(d => `${p.key}#${d}`),
      built: pulls.has(`${p.key}#${id}`),
    })),
  )
}

/** What the steps of a feature read: the pages below the idea, their work items and their stack. */
interface Feature {
  idea: Page
  prd?: Page
  adrs: Page[]
  items: { issue: string }[]
  stack: ReturnType<typeof stackOf>
  /** The Q/A steps page, or the walkthrough. */
  proof?: Page
  /** The release one-pager. */
  onePager?: Page
  shipped: boolean
}

function featureOf(node: TreeNode, ladders: Ladder[], all: Page[]): Feature {
  const pages = flatten(node).filter(live)
  const keys = new Set(pages.map(p => p.key))
  const of = (kind: string) => pages.filter(p => p.kind === kind)
  const [prd] = of('prd')
  const items = of('prd').flatMap(p => (p.workItems ?? []).map(w => ({ ...w, prd: p.key })))
  const mine = ladders.filter(l => l.parent !== undefined && keys.has(splitParent(l.parent)[0]))
  const shipped = prd?.state === 'shipped'
  // A release one-pager has the rank of an idea, so it is not below the idea in the tree.
  const isOfFeature = (p: Page) =>
    [p.key, ...p.cites].some(k => keys.has(k)) || pages.some(q => q.cites.includes(p.key))
  return {
    idea: node.page,
    prd,
    adrs: of('adr'),
    items,
    stack: stackOf(items, mine, shipped),
    proof: [...of('qa-steps'), ...of('walkthrough')][0],
    onePager: all.find(p => p.kind === 'one-pager' && live(p) && isOfFeature(p)),
    shipped,
  }
}

function ideaStep({ idea, prd }: Feature): Draft {
  const done = idea.state === 'accepted' || prd !== undefined
  return { id: 'idea', title: 'Idea', skill: 'idea', key: idea.key, done, note: idea.status }
}

const prdStep = ({ prd }: Feature): Draft => ({
  id: 'prd',
  title: 'PRD',
  skill: 'prd',
  key: prd?.key,
  done: prd !== undefined && PRD_DONE.includes(prd.state),
  note: prd ? prd.status : 'No PRD yet',
})

function decisionsStep({ adrs }: Feature): Draft {
  const step = { id: 'adr', title: 'Decisions', skill: 'adr' }
  const [first] = adrs
  if (!first) return { ...step, done: undefined, note: 'No ADR' }
  const open = adrs.filter(a => a.state === 'proposed')
  const decided = adrs.length - open.length
  return {
    ...step,
    key: (open[0] ?? first).key,
    done: !open.length,
    note: `${decided} of ${adrs.length} ADRs are decided`,
  }
}

function ticketsStep({ items }: Feature): Draft {
  const ticketed = items.filter(w => w.issue).length
  return {
    id: 'tickets',
    title: 'Tickets',
    skill: 'tickets',
    done: items.length > 0 && ticketed === items.length,
    note: items.length
      ? `${ticketed} of ${items.length} work items have a ticket`
      : 'No work items yet',
  }
}

const proofStep = ({ proof }: Feature): Draft => ({
  id: 'prove',
  title: 'Prove',
  skill: 'qa-steps',
  key: proof?.key,
  done: proof !== undefined,
  note: proof ? proof.title : 'No Q/A steps and no walkthrough yet',
})

function rolloutStep({ shipped, stack, onePager }: Feature): Draft {
  const page = onePager ? 'The one-pager is there' : 'No release one-pager yet'
  return {
    id: 'rollout',
    title: 'Rollout',
    skill: !onePager ? 'one-pager' : stack.mergeNote ? 'land' : 'deploy',
    key: onePager?.key,
    done: shipped,
    note: shipped ? 'Shipped' : (stack.mergeNote ?? page),
  }
}

function featureSteps(node: TreeNode, ladders: Ladder[], all: Page[]): Draft[] {
  const f = featureOf(node, ladders, all)
  const { built, buildNote, polished, polishNote } = f.stack
  return [
    ideaStep(f),
    prdStep(f),
    decisionsStep(f),
    ticketsStep(f),
    { id: 'build', title: 'Build', skill: 'implement', done: built, note: buildNote },
    { id: 'polish', title: 'Polish', skill: 'polish-stack', done: polished, note: polishNote },
    proofStep(f),
    rolloutStep(f),
  ]
}

const BUG_STEPS: [id: string, title: string, skill: string, from: string][] = [
  ['report', 'Report', 'bug-report', 'reported'],
  ['repro', 'Repro', 'repro', 'reproduced'],
  ['fix', 'Fix', 'quick', 'fixed'],
  ['release', 'Release', 'deploy', 'released'],
]

function bugSteps(page: Page): Draft[] {
  const at = BUG_STEPS.findIndex(s => s[3] === page.state)
  return BUG_STEPS.map(([id, title, skill], i) => ({
    id,
    title,
    skill,
    ...(i === 0 ? { key: page.key } : {}),
    done: i <= at,
    note: i === at ? page.status : '',
  }))
}

/**
 * The steps of the process of a page: a feature for an idea, a bug for a bug report, and no steps
 * for each other kind. The first step that is not done is `current`; each later one is `todo`.
 * `all` is each page of the repo: it finds the release one-pager of a feature.
 */
export function stepsOf(node: TreeNode, ladders: Ladder[], all: Page[] = []): Step[] {
  const kind = node.page.kind
  const drafts =
    kind === 'idea' ? featureSteps(node, ladders, all) : kind === 'bug' ? bugSteps(node.page) : []
  let open = false
  return drafts.map(({ done, key, ...rest }) => {
    const state: StepState =
      done === undefined ? 'skipped' : done ? 'done' : open ? 'todo' : 'current'
    if (state === 'current') open = true
    return { ...rest, state, ...(key ? { key } : {}) }
  })
}

/** The step to do next, or undefined when each step is done. */
export const nextStep = (steps: Step[]): Step | undefined => steps.find(s => s.state === 'current')
