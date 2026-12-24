import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import {
  childCounts,
  emptyTree,
  layout,
  maintenanceReports,
  projectName,
  splitParent,
  techTree,
  treeErrors,
  whatsNew,
  workItemRange,
  type Ladder,
  type Page,
  type Rung,
  type TreeFile,
} from '../../src/tree/core'
import { factsOf } from '../../src/tree/facts'
import {
  findParent,
  healthText,
  ladderFacts,
  ladderKey,
  ladderTree,
  noPullRequest,
  orderLadder,
  rollText,
  rollUp,
  roundWords,
  rungLabel,
  rungOf,
  type PageRef,
} from '../../src/tree/ladders'
import { issueId, linksOf, linksText } from '../../src/tree/links'
import { stepsOf } from '../../src/tree/steps'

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
const rung = (over: Partial<Rung> = {}): Rung => ({
  round: 1,
  date: '2026-12-01',
  author: 'Sam',
  url: 'https://claude.ai/artifact/x',
  head: 'abc',
  health: [70, 80],
  open: {},
  ...over,
})
const ladder = (over: Partial<Ladder> = {}): Ladder => ({
  title: 'T',
  branch: 'b',
  state: 'open',
  rungs: [rung()],
  ...over,
})
const file = (over: Partial<TreeFile> = {}): TreeFile => ({ ...emptyTree(), ...over })
const change = (date: string, text = date) => ({ date, author: 'Sam', change: text })

describe('values that are not good in a page', () => {
  it('keeps the name of a project whose URL has a bad percent code', () => {
    const name = (url: string) => projectName({ title: 'https://t.dev/p', url })
    expect(name('https://t.dev/project/50%-off')).toBe('50% off')
    expect(name('https://t.dev/project/my%20plan-0fc3c3aea6e8/?x#y')).toBe('My plan')
    expect(name('https://t.dev/project/---')).toBe('https://t.dev/p')
    expect(projectName({ title: 'Plan', url: 'x' })).toBe('Plan')
  })

  it('leaves a changelog row with a month that does not exist out of the feed', () => {
    const p = page('prd/a', { changes: [change('2026-13-01'), change('2026-12-01'), change('x')] })
    expect(whatsNew([p]).map(r => r.change)).toEqual(['2026-12-01'])
    expect(whatsNew([page('prd/a')])).toEqual([])
  })

  it('takes an issue with a URL that is not valid, or with the name constructor, as its own ID', () => {
    expect(issueId('https://a.dev:port/x')).toBe('https://a.dev:port/x')
    const doc = parse('<article class="work" id="WI-1" data-issue="constructor"></article>')
    const links = linksOf([{ page: page('prd/a'), path: 'p', doc }], {}, () => undefined)
    expect(JSON.parse(linksText(links)).issues).toEqual({ constructor: ['prd/a#WI-1'] })
  })
})
