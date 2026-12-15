// The steps of the process of one page, from the facts of the knowledge base: the pages of its
// project, their statuses, the tickets of the work items and the pull requests. No skill writes a
// step, so a skill that stops early leaves no wrong status. This file has no file access, like
// core.ts, so a test can use it with no files.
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

function featureSteps(node: TreeNode, ladders: Ladder[], all: Page[]): Draft[] {
  const pages = flatten(node).filter(live)
  const keys = new Set(pages.map(p => p.key))
  const of = (kind: string) => pages.filter(p => p.kind === kind)
  const prd = of('prd')[0]
  const adrs = of('adr')
  const items = of('prd').flatMap(p => (p.workItems ?? []).map(w => ({ ...w, prd: p.key })))
  const ticketed = items.filter(w => w.issue).length
  const mine = ladders.filter(l => l.parent !== undefined && keys.has(splitParent(l.parent)[0]))
  const merged = items.filter(w =>
    mine.some(l => l.state === 'merged' && l.parent === `${w.prd}#${w.id}`),
  ).length
  const shipped = prd?.state === 'shipped'
  const proof = [...of('qa-steps'), ...of('walkthrough')][0]
  // A release one-pager has the rank of an idea, so it is not below the idea in the tree.
  const onePager = all.find(
    p =>
      p.kind === 'one-pager' &&
      live(p) &&
      (keys.has(p.key) ||
        p.cites.some(k => keys.has(k)) ||
        pages.some(q => q.cites.includes(p.key))),
  )
  const idea = node.page
  return [
    {
      id: 'idea',
      title: 'Idea',
      skill: 'idea',
      key: idea.key,
      done: idea.state === 'accepted' || prd !== undefined,
      note: idea.status,
    },
    {
      id: 'prd',
      title: 'PRD',
      skill: 'prd',
      key: prd?.key,
      done: prd !== undefined && PRD_DONE.includes(prd.state),
      note: prd ? prd.status : 'No PRD yet',
    },
    {
      id: 'adr',
      title: 'Decisions',
      skill: 'adr',
      key: adrs.find(a => a.state === 'proposed')?.key ?? adrs[0]?.key,
      done: adrs.length ? adrs.every(a => a.state !== 'proposed') : undefined,
      note: adrs.length
        ? `${adrs.filter(a => a.state !== 'proposed').length} of ${adrs.length} ADRs are decided`
        : 'No ADR',
    },
    {
      id: 'tickets',
      title: 'Tickets',
      skill: 'tickets',
      done: items.length > 0 && ticketed === items.length,
      note: items.length
        ? `${ticketed} of ${items.length} work items have a ticket`
        : 'No work items yet',
    },
    {
      id: 'build',
      title: 'Build',
      skill: 'implement',
      done: shipped || (items.length > 0 && merged === items.length),
      note: items.length
        ? `${merged} of ${items.length} work items are merged`
        : 'No work items yet',
    },
    {
      id: 'prove',
      title: 'Prove',
      skill: 'qa-steps',
      key: proof?.key,
      done: proof !== undefined,
      note: proof ? proof.title : 'No Q/A steps and no walkthrough yet',
    },
    {
      id: 'rollout',
      title: 'Rollout',
      skill: onePager ? 'deploy' : 'one-pager',
      key: onePager?.key,
      done: shipped,
      note: shipped ? 'Shipped' : onePager ? 'The one-pager is there' : 'No release one-pager yet',
    },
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
