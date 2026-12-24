import { describe, expect, it } from 'vitest'
import {
  byScore,
  itemSlug,
  ranked,
  runErrors,
  score,
  summary,
  type Item,
  type Run,
} from '../../src/triage/core'

const RUN_DATE = '2026-12-01'

/** A healthy project: new, described, owned, with work. Its score is 0. */
export function item(over: Partial<Item> = {}, signals: Partial<Item['signals']> = {}): Item {
  return {
    id: 'ACME-1',
    type: 'project',
    title: 'Billing export',
    url: 'https://tracker.example.com/ACME/project/1',
    signals: {
      updated: '2026-11-20',
      description: 'ok',
      owner: 'Sam Rivera',
      openIssues: 3,
      doneIssues: 2,
      ...signals,
    },
    state: 'pending',
    ...over,
  }
}

export function run(over: Partial<Run> = {}): Run {
  return {
    title: 'ACME triage',
    owner: 'Sam Rivera',
    date: RUN_DATE,
    status: 'open',
    scope: 'space ACME, projects not done',
    tracker: { kind: 'linear', space: 'ACME' },
    items: [],
    changelog: [{ date: RUN_DATE, author: 'Sam Rivera', change: 'Started the run.' }],
    ...over,
  }
}

describe('score', () => {
  it('gives 0 to a healthy item', () => {
    expect(score(item(), RUN_DATE)).toEqual({ score: 0, reasons: [] })
  })

  it('takes the highest age band only', () => {
    const age = (updated: string) => score(item({}, { updated }), RUN_DATE).score
    expect(age('2026-11-01')).toBe(0) // 30 days
    expect(age('2026-10-31')).toBe(1) // 31 days
    expect(age('2026-09-01')).toBe(3) // 91 days
    expect(age('2026-06-03')).toBe(4) // 181 days
    expect(score(item({}, { updated: '2026-09-01' }), RUN_DATE).reasons).toEqual([
      'No update for 91 days',
    ])
  })

  it('adds the description, owner, target date and empty signals', () => {
    const s = score(
      item(
        {},
        {
          description: 'none',
          owner: '',
          targetDate: '2026-10-01',
          openIssues: 1,
        },
      ),
      RUN_DATE,
    )
    expect(s.score).toBe(3 + 2 + 2)
    expect(s.reasons).toEqual([
      'No description',
      'No owner',
      'Target date 2026-10-01 is past, with 1 open issue',
    ])
    expect(score(item({}, { description: 'short' }), RUN_DATE).score).toBe(1)
    expect(score(item({}, { openIssues: 0, doneIssues: 0 }), RUN_DATE)).toEqual({
      score: 1,
      reasons: ['No issues'],
    })
    // A past target date with no open issue is not late.
    expect(score(item({}, { targetDate: '2026-10-01', openIssues: 0 }), RUN_DATE).score).toBe(0)
  })
})

describe('ranked and summary', () => {
  it('puts a decided item first, so a stopped run continues its writes', () => {
    const verdict = { kind: 'close' as const, reason: 'Replaced by ACME-9.' }
    const items = [
      item({ id: 'ACME-1' }, { description: 'none', owner: '' }),
      item({
        id: 'ACME-2',
        state: 'decided',
        verdict,
        applied: [{ action: 'comment', date: RUN_DATE, detail: 'ACME-2' }],
      }),
      item({
        id: 'ACME-3',
        state: 'applied',
        verdict,
        applied: [{ action: 'comment', date: RUN_DATE, detail: 'ACME-3' }],
      }),
    ]
    expect(ranked(run({ items })).map(i => i.id)).toEqual(['ACME-2', 'ACME-1'])
  })

  const items = [
    item({ id: 'ACME-3' }, { updated: '2026-11-01' }),
    item({ id: 'ACME-2' }, { description: 'none' }),
    item({ id: 'ACME-1' }, { description: 'none' }),
    item({ id: 'ACME-4' }, { description: 'none', updated: '2026-11-10' }),
    item(
      { id: 'ACME-5', state: 'decided', verdict: { kind: 'keep', reason: 'On track.' } },
      { owner: '' },
    ),
  ]

  it('gives the decided items, then the pending items, worst first, then older update, then id', () => {
    expect(ranked(run({ items })).map(i => i.id)).toEqual([
      'ACME-5',
      'ACME-4',
      'ACME-1',
      'ACME-2',
      'ACME-3',
    ])
    expect(byScore(items, RUN_DATE)[0]!.id).toBe('ACME-4')
    expect(byScore(items, RUN_DATE).map(i => i.id)).toContain('ACME-5')
  })

  it('counts by state and by verdict kind', () => {
    expect(summary(run({ items }))).toEqual({
      states: { pending: 4, decided: 1, applied: 0, skipped: 0 },
      verdicts: { keep: 1 },
    })
  })

  it('makes an id safe for an element id', () => {
    expect(itemSlug('ACME-12')).toBe('acme-12')
    expect(itemSlug('team/Billing export')).toBe('team-billing-export')
  })
})

describe('runErrors', () => {
  const errs = (items: Item[], over: Partial<Run> = {}) => runErrors(run({ items, ...over }))

  it('accepts a good run', () => {
    expect(
      errs([
        item(),
        item({
          id: 'ACME-2',
          state: 'applied',
          verdict: { kind: 'close', reason: 'Done elsewhere.' },
          applied: [{ action: 'status', date: RUN_DATE, detail: 'Set to Canceled.' }],
        }),
      ]),
    ).toEqual([])
  })

  it('flags an applied item with no applied entries and a decided item with no verdict', () => {
    const e = errs([
      item({ state: 'applied', verdict: { kind: 'keep', reason: 'Fine.' } }),
      item({ id: 'ACME-2', state: 'decided' }),
    ])
    expect(e).toContain('ACME-1: the state applied needs one applied entry or more')
    expect(e).toContain('ACME-2: the state decided needs a verdict')
  })

  it('flags a verdict with no field for its kind', () => {
    const v = (verdict: Item['verdict']) => errs([item({ state: 'decided', verdict })])
    expect(v({ kind: 'prd', reason: 'Big.' })).toEqual([
      'ACME-1: a prd verdict needs prd: later or inline',
    ])
    expect(v({ kind: 'describe', reason: 'Thin.' })).toEqual([
      'ACME-1: a describe verdict needs a description',
    ])
    expect(v({ kind: 'merge', reason: 'Same.' })).toEqual([
      'ACME-1: a merge verdict needs into: an id and an http(s) url',
    ])
    expect(v({ kind: 'split', reason: 'Two.', parts: ['One'] })).toEqual([
      'ACME-1: a split verdict needs parts: two titles or more',
    ])
    expect(v({ kind: 'keep', reason: ' ' })).toEqual(['ACME-1: the verdict needs a reason'])
    expect(v({ kind: 'defer', reason: 'Later.', until: 'soon' })).toEqual([
      'ACME-1: until must be YYYY-MM-DD',
    ])
  })

  it('flags a bad url, a duplicate id and a duplicate element id', () => {
    const e = errs([
      item({ url: 'javascript:alert(1)' }),
      item(),
      item({ id: 'acme-1' }),
      item({
        id: 'ACME-9',
        state: 'applied',
        verdict: { kind: 'keep', reason: 'Fine.' },
        applied: [{ action: 'comment', date: RUN_DATE, detail: 'Posted.', url: 'ftp://x' }],
      }),
    ])
    expect(e).toContain('ACME-1: url must be an absolute http(s) URL')
    expect(e).toContain('ACME-1: the id is in the run two times or more')
    expect(e).toContain('acme-1: the id gives the same element id as an other item')
    expect(e).toContain('ACME-9: applied 1: url must be an absolute http(s) URL')
  })

  it('flags a done run with an item that is pending or decided', () => {
    const e = errs(
      [item(), item({ id: 'ACME-2', state: 'decided', verdict: { kind: 'keep', reason: 'Ok.' } })],
      { status: 'done' },
    )
    expect(e).toContain('the run is done but ACME-1, ACME-2 are pending or decided')
  })

  it('gives one line for each bad field of an item, in order', () => {
    const bad = item(
      {
        type: 'task' as Item['type'],
        title: ' ',
        url: undefined as unknown as string,
        state: 'new' as Item['state'],
        verdict: { kind: 'maybe', reason: '' } as unknown as Item['verdict'],
        applied: [{ action: 'mail', date: '1 Dec', detail: '' }] as unknown as Item['applied'],
      },
      {
        updated: 'now',
        description: 'long',
        owner: null,
        targetDate: 'soon',
        openIssues: 1.5,
        doneIssues: -1,
      } as unknown as Item['signals'],
    )
    expect(errs([bad])).toEqual([
      'ACME-1: type must be project or epic',
      'ACME-1: title is empty',
      'ACME-1: url must be an absolute http(s) URL',
      'ACME-1: signals.updated must be YYYY-MM-DD',
      'ACME-1: signals.description must be none, short or ok',
      'ACME-1: signals.owner must be a string ("" for no owner)',
      'ACME-1: signals.targetDate must be YYYY-MM-DD',
      'ACME-1: signals.openIssues must be a whole number',
      'ACME-1: signals.doneIssues must be a whole number',
      'ACME-1: state must be one of pending, decided, applied, skipped',
      'ACME-1: the verdict kind must be one of prd, describe, close, keep, merge, split, defer',
      'ACME-1: the verdict needs a reason',
      'ACME-1: applied 1: action must be one of comment, status, description, move, create, label',
      'ACME-1: applied 1: date must be YYYY-MM-DD',
      'ACME-1: applied 1: detail is empty',
    ])
    expect(errs([item({ signals: 'x' as unknown as Item['signals'] }), item({ id: '' })])).toEqual([
      'ACME-1: it needs signals',
      'an item has no id',
    ])
    const good = (verdict: Item['verdict']) => errs([item({ state: 'decided', verdict })])
    expect(good({ kind: 'prd', reason: 'Big.', prd: 'later' })).toEqual([])
    expect(good({ kind: 'split', reason: 'Two.', parts: ['One', 'Two'] })).toEqual([])
    expect(
      good({ kind: 'merge', reason: 'Same.', into: { id: 'A', url: 'https://x.example.com' } }),
    ).toEqual([])
    expect(good({ kind: 'merge', reason: 'Same.', into: { id: 'A', url: 'x' } })).toHaveLength(1)
  })

  it('flags a bad link of the published page and an empty changelog', () => {
    const published = { url: 'x', date: RUN_DATE }
    const changelog = [{ date: RUN_DATE, author: '', change: 'x' }]
    expect(errs([], { published, changelog })).toEqual([
      'triage.json: published.url must be an http(s) URL',
      'triage.json: changelog needs one row or more of date, author and change',
    ])
  })

  it('flags a bad header', () => {
    const e = runErrors(run({ title: '', date: '1 Dec', status: 'shut' as Run['status'] }))
    expect(e).toEqual([
      'triage.json: title is empty',
      'triage.json: date must be YYYY-MM-DD',
      'triage.json: status must be open or done',
    ])
  })
})
