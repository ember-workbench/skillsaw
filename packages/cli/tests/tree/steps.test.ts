import { describe, expect, it } from 'vitest'
import {
  emptyTree,
  layout,
  type Ladder,
  type Page,
  type Rung,
  type TreeNode,
} from '../../src/tree/core'
import { nextStep, stepsOf } from '../../src/tree/steps'

const page = (key: string, over: Partial<Page> = {}): Page => ({
  key,
  kind: key.split('/')[0]!,
  title: key,
  status: 'Draft',
  state: 'draft',
  owner: 'Sam',
  summary: '',
  date: '2026-11-01',
  changes: [],
  cites: [],
  ...over,
})

const ladder = (over: Partial<Ladder>): Ladder => ({
  title: 'A pull request',
  branch: 'feat/x',
  state: 'open',
  rungs: [],
  ...over,
})

const rung: Rung = {
  round: 1,
  date: '2026-12-01',
  author: 'Sam',
  url: 'quality/2026-12-01-feat-x',
  head: '1d0c4e2',
  health: [70, 80],
  open: {},
}

const root = (pages: Page[]): TreeNode =>
  layout(pages, emptyTree())
    .groups.flatMap(g => g.nodes)
    .find(n => n.key === pages[0]!.key)!

const states = (pages: Page[], ladders: Ladder[] = []) =>
  Object.fromEntries(stepsOf(root(pages), ladders).map(s => [s.id, s.state]))

const idea = page('idea/export', { state: 'accepted', status: 'Accepted' })
const items = [
  { id: 'WI-1', title: 'One', issue: 'https://tracker.example.com/1' },
  { id: 'WI-2', title: 'Two', issue: 'https://tracker.example.com/2' },
]
const prd = (over: Partial<Page> = {}) =>
  page('prd/export', { cites: ['idea/export'], state: 'approved', workItems: items, ...over })

describe('the steps of a feature', () => {
  it('a draft idea is the current step, and each later step is not started', () => {
    const steps = stepsOf(root([page('idea/export')]), [])
    expect(steps.map(s => s.id)).toEqual([
      'idea',
      'prd',
      'adr',
      'tickets',
      'build',
      'polish',
      'prove',
      'rollout',
    ])
    expect(steps.map(s => s.state)).toEqual([
      'current',
      'todo',
      'skipped',
      'todo',
      'todo',
      'todo',
      'todo',
      'todo',
    ])
    expect(nextStep(steps)).toMatchObject({ id: 'idea', skill: 'idea' })
  })

  it('an accepted idea with no PRD has the PRD as the next step', () => {
    expect(nextStep(stepsOf(root([idea]), []))).toMatchObject({ id: 'prd', skill: 'prd' })
  })

  it('a draft PRD is the current step, and links its page', () => {
    const steps = stepsOf(root([idea, prd({ state: 'draft' })]), [])
    expect(nextStep(steps)).toMatchObject({ id: 'prd', key: 'prd/export' })
  })

  it('a proposed ADR is the current step, and an accepted ADR is done', () => {
    const adr = (state: string) => page('adr/0001-queue', { cites: ['prd/export'], state })
    expect(states([idea, prd(), adr('proposed')]).adr).toBe('current')
    expect(states([idea, prd(), adr('accepted')]).adr).toBe('done')
  })

  it('the tickets step counts the work items that have an issue', () => {
    const some = prd({ workItems: [items[0]!, { ...items[1]!, issue: '' }] })
    const steps = stepsOf(root([idea, some]), [])
    expect(nextStep(steps)).toMatchObject({ id: 'tickets', skill: 'tickets' })
    expect(nextStep(steps)!.note).toBe('1 of 2 work items have a ticket')
    expect(states([idea, prd()]).tickets).toBe('done')
  })

  it('the build step is done when each work item has a pull request, open or merged', () => {
    const one = ladder({ parent: 'prd/export#WI-1' })
    const closed = ladder({ parent: 'prd/export#WI-2', state: 'closed' })
    const two = ladder({ parent: 'prd/export#WI-2', state: 'merged' })
    expect(states([idea, prd()]).build).toBe('current')
    expect(nextStep(stepsOf(root([idea, prd()]), [one, closed]))).toMatchObject({
      id: 'build',
      skill: 'implement',
      note: '1 of 2 work items have a pull request',
    })
    expect(states([idea, prd()], [one, two]).build).toBe('done')
    expect(states([idea, prd({ state: 'shipped' })]).build).toBe('done')
  })

  it('the polish step comes after the last pull request, and wants a round on each one', () => {
    const open = items.map(i => ladder({ parent: `prd/export#${i.id}` }))
    expect(nextStep(stepsOf(root([idea, prd()]), open))).toMatchObject({
      id: 'polish',
      skill: 'polish-stack',
      note: '0 of 2 pull requests are polished',
    })
    const polished = open.map(l => ({ ...l, rungs: [rung] }))
    expect(states([idea, prd()], [polished[0]!, open[1]!]).polish).toBe('current')
    expect(states([idea, prd()], polished)).toMatchObject({ polish: 'done', prove: 'current' })
  })

  it('a polish of the first pull requests does not finish the step before the stack is complete', () => {
    const first = ladder({ parent: 'prd/export#WI-1', rungs: [rung] })
    expect(states([idea, prd()], [first])).toMatchObject({ build: 'current', polish: 'todo' })
  })

  it('a merged pull request needs no more polish, and a shipped PRD has each step done', () => {
    const merged = items.map(i => ladder({ parent: `prd/export#${i.id}`, state: 'merged' }))
    expect(states([idea, prd()], merged).polish).toBe('done')
    expect(states([idea, prd({ state: 'shipped' })]).polish).toBe('done')
  })

  it('ignores the pull requests of a different project', () => {
    const other = ladder({ parent: 'prd/other#WI-1', state: 'merged' })
    expect(nextStep(stepsOf(root([idea, prd()]), [other]))!.note).toBe(
      '0 of 2 work items have a pull request',
    )
  })

  it('the rollout step says when the stack is not merged', () => {
    const qa = page('qa-steps/export', { cites: ['prd/export'] })
    const polished = items.map(i => ladder({ parent: `prd/export#${i.id}`, rungs: [rung] }))
    expect(nextStep(stepsOf(root([idea, prd(), qa]), polished))).toMatchObject({
      id: 'rollout',
      note: '0 of 2 work items are merged: merge the stack from the bottom up',
    })
  })

  it('the prove step is done with a Q/A steps page or a walkthrough', () => {
    const qa = page('qa-steps/export', { cites: ['prd/export'] })
    expect(states([idea, prd(), qa]).prove).toBe('done')
  })

  it('the rollout step is current with a one-pager, and done when the PRD is shipped', () => {
    const onePager = page('one-pager/export', { cites: ['prd/export'] })
    const merged = items.map(i => ladder({ parent: `prd/export#${i.id}`, state: 'merged' }))
    const qa = page('qa-steps/export', { cites: ['prd/export'] })
    const all = [idea, prd(), qa, onePager]
    const steps = stepsOf(root(all), merged, all)
    expect(nextStep(steps)).toMatchObject({ id: 'rollout', skill: 'deploy' })
    const done = [idea, prd({ state: 'shipped' }), qa, onePager]
    const shipped = stepsOf(root(done), merged, done)
    expect(nextStep(shipped)).toBeUndefined()
  })

  it('has only one current step: the first step that is not done', () => {
    const steps = stepsOf(root([idea, prd({ state: 'draft', workItems: [] })]), [])
    expect(steps.filter(s => s.state === 'current').map(s => s.id)).toEqual(['prd'])
  })
})

describe('the steps of a bug', () => {
  const bug = (state: string) => root([page('bug/crash', { state })])
  it('follow the status of the bug page', () => {
    expect(stepsOf(bug('reported'), []).map(s => s.id)).toEqual([
      'report',
      'repro',
      'fix',
      'release',
    ])
    expect(nextStep(stepsOf(bug('reported'), []))).toMatchObject({ id: 'repro', skill: 'repro' })
    expect(nextStep(stepsOf(bug('reproduced'), []))).toMatchObject({ id: 'fix', skill: 'quick' })
    expect(nextStep(stepsOf(bug('fixed'), []))).toMatchObject({ id: 'release', skill: 'deploy' })
    expect(nextStep(stepsOf(bug('released'), []))).toBeUndefined()
  })
})

describe('a page of a different kind', () => {
  it('has no steps', () => {
    expect(stepsOf(root([page('note/x')]), [])).toEqual([])
  })
})
